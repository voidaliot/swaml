import { AstUtils, DefaultDocumentBuilder, DefaultDocumentValidator, DocumentState, type LangiumCoreServices, type LangiumParser, type LangiumDocument, type AstNode, type BuildOptions, type LinkingError, type LangiumSharedCoreServices, type ValidationOptions } from 'langium';
import type { CancellationToken, Diagnostic } from 'vscode-languageserver';
import { isModel, isPackage, type Model, type Package } from './generated/ast.js';
import { LIBRARY_3_0_URI, isLibraryCopyDocument, invalidateSemanticCaches } from './semantic.js';
import { MESSAGE_SPELLING, formatQualifiedName } from './names.js';
import { BRACKET_NESTING_CLAUSE } from './swaml-syntax.js';
/** The packages of each built-in document as loaded, before any is hidden. */
const loadedPackages = new WeakMap<Model, Package[]>();
/**
 * WP3-L04: a workspace that declares a package named like a 3.0 library package (Swaml::Numeric, Swaml::Text,
 * Swaml::Time) uses its own; the library package is not available there. The built-in 3.0 document then lists
 * only its other packages, so scope, linking, resolution, validation and runs see exactly the 2.2 workspace.
 * A byte-equal copy of a built-in library is not a user package and hides nothing (it is a duplicate, as a copy of
 * the 2.2 library is). Hiding is workspace-global, as package resolution and duplicate detection are, and a
 * shadowing package cannot reach the library operations. Recomputed on every update (deletions included) and
 * every build before linking; returns the built-in documents whose visible packages changed.
 */
export function hideShadowedLibraryPackages(documents: Iterable<LangiumDocument>): LangiumDocument[] {
    const all = [...documents], own = new Set<string>(), changed: LangiumDocument[] = [];
    for (const d of all)
        if (d.uri.scheme !== 'builtin' && isModel(d.parseResult.value) && !isLibraryCopyDocument(d))
            for (const p of d.parseResult.value.packages)
                own.add(p.name);
    for (const d of all) {
        const model = d.parseResult.value;
        if (d.uri.toString() !== LIBRARY_3_0_URI || !isModel(model))
            continue;
        const loaded = loadedPackages.get(model) ?? loadedPackages.set(model, [...model.packages]).get(model)!;
        const visible = loaded.filter(p => !own.has(p.name));
        if (visible.length === model.packages.length && visible.every((p, i) => model.packages[i] === p))
            continue;
        model.packages.splice(0, model.packages.length, ...visible);
        // Keep node paths (the AST node locator reads $containerIndex) consistent with the visible list.
        visible.forEach((p, i) => (p as { $containerIndex?: number }).$containerIndex = i);
        changed.push(d);
    }
    return changed;
}
/** Semantic string paths and negative lookups participate in workspace invalidation. */
export class SwamlDocumentBuilder extends DefaultDocumentBuilder {
    constructor(services: LangiumSharedCoreServices) {
        super(services);
        // On update (a deletion-only update passes no document through a build phase) and again after indexing,
        // when changed documents hold their new parse. A change re-indexes the built-in document's exports.
        const hide = async () => {
            for (const library of hideShadowedLibraryPackages(this.langiumDocuments.all))
                await this.indexManager.updateContent(library);
        };
        this.onUpdate(hide);
        this.onBuildPhase(DocumentState.IndexedContent, hide);
        // What the semantic algorithms remember belongs to one state of the workspace (re-review NEW-1).
        this.onUpdate(() => invalidateSemanticCaches());
        this.onBuildPhase(DocumentState.Parsed, () => invalidateSemanticCaches());
        this.onBuildPhase(DocumentState.Linked, () => invalidateSemanticCaches());
    }
    override async build<T extends AstNode>(documents: LangiumDocument<T>[], options?: BuildOptions, cancelToken?: CancellationToken): Promise<void> {
        const libraries = this.langiumDocuments.all.filter(d => d.uri.scheme === 'builtin' && !documents.some(x => x === d)).toArray();
        await super.build<AstNode>([...documents, ...libraries], options, cancelToken);
    }
    protected override shouldRelink(document: LangiumDocument, changedUris: Set<string>): boolean { return changedUris.size > 0 && isModel(document.parseResult.value) || super.shouldRelink(document, changedUris); }
}
/** 2.2 state-machine syntax: initial S; in an operation, final state, or a transition when (g) to T (a release guard written with when keeps its own hint). */
const LEGACY_MACHINE = /(?<=[;{}]\s*)initial\s+(?:[A-Za-z_]\w*|'(?:[^'\\\n]|\\.)*')\s*;|(?<=[;{}]\s*)final\s+state\s+(?:[A-Za-z_]\w*|'(?:[^'\\\n]|\\.)*')\s*\{|\bwhen\s*\([^;{}]*\)\s*to\b/;
/** Mask comments, strings and quoted name contents without moving offsets. Preserve the quotes so NAME still matches. */
const codeOnly = (text: string) => text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith("'") ? "'" + ' '.repeat(m.length - 2) + "'" : m.replace(/[^\n]/g, ' '));
/** Where text holds 2.2 state-machine syntax outside comments and strings, if anywhere. */
export function legacyMachineSyntax(text: string): RegExpExecArray | null { return LEGACY_MACHINE.exec(codeOnly(text)); }
const NAME = String.raw`(?:[A-Za-z_]\w*|'(?:[^'\\\n]|\\.)*')`;
/**
 * The 3.2 forms that 0.4 removes (KWR-D01), each with the word reported and what 0.4 writes instead. The pattern
 * matches the form; the reported range is the removed word, which is the first word that the pattern captures.
 */
const REMOVED_FORMS: readonly { form: RemovedForm; pattern: RegExp; message: string }[] = [
    { form: 'record', pattern: new RegExp(String.raw`\b(record)\s+${NAME}(?:\s*::\s*${NAME})*\s*\{`, 'dg'), message: 'record T { … } is 3.2 syntax: 0.4 writes a value in braces, { f = v; }, whose data type comes from its place.' },
    { form: 'void', pattern: /\breturns\s+(void)\b/dg, message: 'returns void is 3.2 syntax: 0.4 leaves the result out, and an operation without returns has no result.' },
    { form: 'publish', pattern: new RegExp(String.raw`(?<=[;{}]\s*)(publish)\s+${NAME}\s*\.`, 'dg'), message: 'publish is 3.2 syntax: 0.4 sends an event with send, as it sends an attribute value.' },
    { form: 'call', pattern: new RegExp(String.raw`\bon\s+(call)\s+${NAME}\s*\.`, 'dg'), message: 'on call is 3.2 syntax: 0.4 writes on receive, which answers a request when the member is an operation.' },
    { form: 'times', pattern: /\b(?:while|until)\s*\([^;{}]*,[^;{}]*?[\w')\]]\s+(times)\s*\)/dg, message: 'A limit with times is 3.2 syntax: 0.4 writes the limit alone, as in while (c, 5).' },
    { form: 'idempotent', pattern: /\b(?:provides|requires)\s+(idempotent)\s+(?:attribute|event|operation)\b/dg, message: 'idempotent is 3.2 syntax: 0.4 has no idempotent operations, and a connection with delivery atLeastOnce may serve a request more than once.' },
    { form: 'interruptible', pattern: /(?<=[;{}]\s*)(interruptible)\s*\{/dg, message: 'interruptible is 3.2 syntax: 0.4 cancels work with a state whose event line on receive leaves it.' },
    // 0.5 (VEW-D01): a view, a view def and the import of Swaml::Views. The pattern needs a name between view and its
    // colon, so an element, member or local named view (view: T, view = v) never matches.
    { form: 'view', pattern: new RegExp(String.raw`(?<=[;{}]\s*)(view)\s+(?:def\s+${NAME}\s*;|${NAME}\s*:\s*${NAME}(?:\s*::\s*${NAME})*\s*(?:of\b[^;{}]*;|\{[^{}]*\}))`, 'dg'), message: 'A view is 0.4 syntax: 0.5 keeps views in the editor\'s diagram side file, not in source.' },
    { form: 'viewImport', pattern: /(?<=[;{}]\s*)(import)\s+Swaml\s*::\s*Views\s*;/dg, message: 'import Swaml::Views is 0.4 syntax: 0.5 has no view definitions, since views are kept in the editor\'s diagram side file.' }
];
/**
 * A form that a later edition removes: a 3.2 form that 0.4 removes (KWR-D01), or a 0.4 view or Swaml::Views import that
 * 0.5 removes (VEW-D01).
 */
export type RemovedForm = 'record' | 'void' | 'publish' | 'call' | 'times' | 'idempotent' | 'interruptible' | 'view' | 'viewImport';
/** The removed forms that parse as 0.5 source and are reported in place of the error they cause, not as syntax errors. */
const PARSED_FORMS: ReadonlySet<RemovedForm> = new Set(['void', 'viewImport']);
/** The end of every removed-form message: what rewrites the source. */
export const REMOVED_FORM_HINT = ' swaml migrate <file> rewrites it.';
/**
 * The 3.2 forms in text that 0.4 removes (KWR-D01), outside comments and strings, in text order: the form, the offset
 * and length of its removed word, and the message without REMOVED_FORM_HINT.
 */
export function removedForms(text: string): { form: RemovedForm; offset: number; length: number; message: string; end: number }[] {
    const code = codeOnly(text), found: { form: RemovedForm; offset: number; length: number; message: string; end: number }[] = [];
    for (const { form, pattern, message } of REMOVED_FORMS)
        for (const m of code.matchAll(pattern))
            found.push({ form, offset: m.indices![1][0], length: m[1].length, message, end: m.index + m[0].length });
    return found.sort((x, y) => x.offset - y.offset);
}
/**
 * text with each removed form (KWR-D01) and each inline count (INL-D02) written as 0.4 would parse it, and the map from
 * an offset of that text back to text: record T { and a count become blanks, publish becomes send, on call becomes
 * on receive, times and idempotent become blanks, and interruptible becomes if (true), so the protected body and its
 * handler parse as an if and a receive. Only the parser errors this text still has are errors of the source apart from
 * its removed forms (review C-2).
 */
export function withoutRemovedForms(text: string, forms: readonly { form: RemovedForm; offset: number; length: number; end: number }[], counts: readonly { offset: number; length: number }[] = []): { text: string; back: (offset: number) => number } {
    const edits = [...forms.flatMap(f => {
        switch (f.form) {
            case 'record': return [{ start: f.offset, end: f.end - 1, text: ' '.repeat(f.end - 1 - f.offset) }];
            case 'publish': return [{ start: f.offset, end: f.offset + f.length, text: 'send   ' }];
            case 'call': return [{ start: f.offset, end: f.offset + f.length, text: 'receive' }];
            case 'interruptible': return [{ start: f.offset, end: f.offset + f.length, text: 'if (true)    ' }];
            case 'view': case 'viewImport': return [{ start: f.offset, end: f.end, text: text.slice(f.offset, f.end).replace(/[^\n]/g, ' ') }];
            case 'times': case 'idempotent': return [{ start: f.offset, end: f.offset + f.length, text: ' '.repeat(f.length) }];
            default: return [];
        }
    }), ...counts.map(c => ({ start: c.offset, end: c.offset + c.length, text: ' '.repeat(c.length) }))].sort((x, y) => x.start - y.start);
    let out = '', from = 0;
    const shifts: { at: number; by: number; start: number }[] = [];
    for (const e of edits) {
        if (e.start < from)
            continue;
        out += text.slice(from, e.start) + e.text;
        shifts.push({ at: out.length, by: e.text.length - (e.end - e.start), start: e.start });
        from = e.end;
    }
    out += text.slice(from);
    const back = (offset: number) => {
        let delta = 0;
        for (const x of shifts) {
            if (offset < x.at - (x.by > 0 ? x.by : 0))
                break;
            if (offset < x.at)
                return x.start;
            delta += x.by;
        }
        return offset - delta;
    };
    return { text: out, back };
}
/**
 * A count written after a part that names no definition (0.4, INL-D02), as in component cells[2] { … }: the grammar
 * takes a count only after a definition, so this is a syntax error, reported at the count with what to write instead.
 */
export function inlineCounts(text: string): { name: string; offset: number; length: number; message: string }[] {
    return [...codeOnly(text).matchAll(new RegExp(String.raw`\bcomponent\s+(${NAME})\s*(\[[^\]\n;{}]*\]?)`, 'dg'))].map(m => {
        const name = text.slice(...m.indices![1]);
        return { name, offset: m.indices![2][0], length: m[2].length,
        message: `A part written without a definition has no count: write a component def with its members, then component ${name}: Def${m[2].endsWith(']') ? m[2] : '[n]'}; (INL-D02).` };
    });
}
export const LEGACY_MACHINE_MESSAGE = 'This is swa.ml 2.2 state-machine syntax (initial S;, final state, ordered transitions with when and to T { … }), which 3.0 replaces by states that are steps of the flow; swaml migrate <file> rewrites it.';
/** The portable service supplies the same stable diagnostics to CLI and LSP hosts. */
export class SwamlDocumentValidator extends DefaultDocumentValidator {
    private readonly parser: LangiumParser;
    constructor(services: LangiumCoreServices) {
        super(services);
        this.parser = services.parser.LangiumParser;
    }
    /** An ambiguous short name also points at each declaration that shares it. */
    protected override processLinkingErrors(document: LangiumDocument, diagnostics: Diagnostic[], options: ValidationOptions): void {
        const start = diagnostics.length;
        super.processLinkingErrors(document, diagnostics, options);
        const errors = document.references.map(r => r.error as (LinkingError & { declarations?: AstNode[] }) | undefined).filter(e => !!e);
        errors.forEach((error, i) => {
            const d = diagnostics[start + i];
            if (d && error.declarations)
                d.relatedInformation = error.declarations.filter(n => n.$cstNode).map(n => ({ location: { uri: AstUtils.getDocument(n).uri.toString(), range: n.$cstNode!.range }, message: 'Declaration ' + formatQualifiedName((AstUtils.getContainerOfType(n, isPackage)?.name ?? '') + '::' + (n as AstNode & { name: string }).name, MESSAGE_SPELLING) }));
        });
    }
    override async validateDocument(document: LangiumDocument, options?: ValidationOptions, cancelToken?: CancellationToken): Promise<Diagnostic[]> {
        let diagnostics = await super.validateDocument(document, options, cancelToken);
        // A 2.2 state machine (initial S;, final state, transitions with when) is a syntax error in 3.0: one error that says
        // so and names the migration replaces the parser's errors (review 1 D-1).
        const machine = document.parseResult.parserErrors.length ? legacyMachineSyntax(document.textDocument.getText()) : null;
        if (machine) {
            const start = document.textDocument.positionAt(machine.index), end = document.textDocument.positionAt(machine.index + machine[0].length);
            diagnostics = [{ severity: 1, range: { start, end }, message: LEGACY_MACHINE_MESSAGE, data: { code: 'parsing-error' }, source: 'swaml' } as Diagnostic, ...diagnostics.filter(d => d.data?.code !== 'parsing-error')];
        }
        // A 3.2 form that 0.4 removes (KWR-D01) is an error that names it, what 0.4 writes and swaml migrate. The forms
        // other than returns void are syntax errors: when the parser reports any, one error per form replaces them. A
        // returns void parses as a reference to a type named void: its error replaces the linking error there, and it
        // is reported with the other forms when the parser reports errors.
        const forms = removedForms(document.textDocument.getText()), parsing = document.parseResult.parserErrors.length > 0;
        const at = (offset: number) => document.textDocument.positionAt(offset), covers = (d: Diagnostic, f: { offset: number; length: number }) => document.textDocument.offsetAt(d.range.start) <= f.offset && document.textDocument.offsetAt(d.range.end) >= f.offset + f.length;
        // An import of Swaml::Views parses too: its error replaces the validator's unknown package there (VEW-D01).
        const unknownImport = (d: Diagnostic) => d.code === 'SW2001' && String(d.message).startsWith('Unknown imported package Swaml::Views.');
        const reported = forms.filter(f => parsing || f.form === 'void' && diagnostics.some(d => d.data?.code === 'linking-error' && covers(d, f)) || f.form === 'viewImport' && diagnostics.some(d => unknownImport(d) && covers(d, f)));
        // A count after a part without a definition (INL-D02) replaces the parser's errors the same way.
        const counts = parsing ? inlineCounts(document.textDocument.getText()) : [];
        if (reported.length || counts.length) {
            const syntax = counts.length > 0 || reported.some(f => !PARSED_FORMS.has(f.form));
            const countErrors = counts.map(c => ({ severity: 1, range: { start: at(c.offset), end: at(c.offset + c.length) }, message: c.message, data: { code: 'parsing-error', inlineCount: true }, source: 'swaml' }) as Diagnostic);
            // The source parsed with its removed forms and counts written as 0.4 would parse them keeps the syntax errors
            // that are not theirs, at their own places (review C-2); the errors these forms caused are dropped.
            const rest: Diagnostic[] = [];
            if (syntax && !diagnostics.some(d => d.message === LEGACY_MACHINE_MESSAGE)) {
                const clean = withoutRemovedForms(document.textDocument.getText(), reported, counts), result = this.parser.parse(clean.text);
                for (const error of result.parserErrors) {
                    const token = error.token, start = Number.isNaN(token.startOffset) ? clean.text.length : token.startOffset, end = Number.isNaN(token.startOffset) ? start : (token.endOffset ?? token.startOffset) + 1;
                    rest.push({ severity: 1, range: { start: at(clean.back(start)), end: at(Math.max(clean.back(start), clean.back(end))) }, message: error.message, data: { code: 'parsing-error' }, source: 'swaml' } as Diagnostic);
                }
            }
            diagnostics = [...diagnostics.filter(d => d.message === LEGACY_MACHINE_MESSAGE), ...[...reported.map(f => ({ severity: 1, range: { start: at(f.offset), end: at(f.offset + f.length) }, message: f.message + REMOVED_FORM_HINT, data: { code: 'parsing-error', removedForm: f.form }, source: 'swaml' }) as Diagnostic), ...countErrors, ...rest].sort((x, y) => document.textDocument.offsetAt(x.range.start) - document.textDocument.offsetAt(y.range.start)),
                ...diagnostics.filter(d => d.message !== LEGACY_MACHINE_MESSAGE && !(syntax && d.data?.code === 'parsing-error') && !(d.data?.code === 'linking-error' && reported.some(f => f.form === 'void' && covers(d, f))) && !(unknownImport(d) && reported.some(f => f.form === 'viewImport' && covers(d, f))))];
        }
        return diagnostics.map(d => {
            if (d.code !== undefined)
                return d;
            const code = d.data?.code === 'linking-error' ? 'SW2001'
                : d.data?.code === 'lexing-error' && String(d.message).startsWith(BRACKET_NESTING_CLAUSE) ? 'SW2013'
                : ['lexing-error', 'parsing-error'].includes(d.data?.code) ? 'SW2000' : undefined;
            return code ? { ...d, code } : d;
        });
    }
}
