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
/** Mask comments, strings and quoted name contents without moving offsets. Preserve the quotes so NAME still matches. */
const codeOnly = (text: string) => text.replace(/'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.startsWith("'") ? "'" + ' '.repeat(m.length - 2) + "'" : m.replace(/[^\n]/g, ' '));
const NAME = String.raw`(?:[A-Za-z_]\w*|'(?:[^'\\\n]|\\.)*')`;
type RemovedForm = 'view' | 'viewImport';
const REMOVED_FORMS: readonly { form: RemovedForm; pattern: RegExp; message: string }[] = [
    // 0.5 (VEW-D01): a view, a view def and the import of Swaml::Views. The pattern needs a name between view and its
    // colon, so an element, member or local named view (view: T, view = v) never matches.
    { form: 'view', pattern: new RegExp(String.raw`(?<=[;{}]\s*)(view)\s+(?:def\s+${NAME}\s*;|${NAME}\s*:\s*${NAME}(?:\s*::\s*${NAME})*\s*(?:of\b[^;{}]*;|\{[^{}]*\}))`, 'dg'), message: 'A view is 0.4 syntax: 0.5 keeps views in the editor\'s diagram side file, not in source.' },
    { form: 'viewImport', pattern: /(?<=[;{}]\s*)(import)\s+Swaml\s*::\s*Views\s*;/dg, message: 'import Swaml::Views is 0.4 syntax: 0.5 has no view definitions, since views are kept in the editor\'s diagram side file.' }
];
/** The end of every removed-form message: what rewrites the source. */
export const REMOVED_FORM_HINT = ' swaml migrate <file> rewrites it.';
export function removedForms(text: string): { form: RemovedForm; offset: number; length: number; message: string; end: number }[] {
    const code = codeOnly(text), found: { form: RemovedForm; offset: number; length: number; message: string; end: number }[] = [];
    for (const { form, pattern, message } of REMOVED_FORMS)
        for (const m of code.matchAll(pattern))
            found.push({ form, offset: m.indices![1][0], length: m[1].length, message, end: m.index + m[0].length });
    return found.sort((x, y) => x.offset - y.offset);
}
// Mask imports, views and inline counts so recovery reports unrelated errors at the original offsets.
function withoutRemovedForms(text: string, forms: readonly { offset: number; end: number }[], counts: readonly { offset: number; length: number }[]) {
    const ranges = [...forms, ...counts.map(c => ({ offset: c.offset, end: c.offset + c.length }))].sort((a,b) => a.offset - b.offset);
    let out = '', start = 0;
    for (const { offset, end } of ranges) {
        if (offset < start) continue;
        out += text.slice(start, offset) + text.slice(offset, end).replace(/[^\n]/g, ' ');
        start = end;
    }
    return out + text.slice(start);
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
        const parsing = document.parseResult.parserErrors.length > 0;
        const at = (offset: number) => document.textDocument.positionAt(offset), covers = (d: Diagnostic, f: { offset: number; length: number }) => document.textDocument.offsetAt(d.range.start) <= f.offset && document.textDocument.offsetAt(d.range.end) >= f.offset + f.length;
        // An import of Swaml::Views parses too: its error replaces the validator's unknown package there (VEW-D01).
        const unknownImport = (d: Diagnostic) => d.code === 'SW2001' && String(d.message).startsWith('Unknown imported package Swaml::Views.');
        // Valid 0.5 and 0.6 models need no scan for former syntax.
        const forms = parsing || diagnostics.some(unknownImport) ? removedForms(document.textDocument.getText()) : [];
        const reported = forms.filter(f => parsing || f.form === 'viewImport' && diagnostics.some(d => unknownImport(d) && covers(d, f)));
        // A count after a part without a definition (INL-D02) replaces the parser's errors the same way.
        const counts = parsing ? inlineCounts(document.textDocument.getText()) : [];
        if (reported.length || counts.length) {
            const syntax = counts.length > 0 || reported.some(f => f.form === 'view');
            const countErrors = counts.map(c => ({ severity: 1, range: { start: at(c.offset), end: at(c.offset + c.length) }, message: c.message, data: { code: 'parsing-error', inlineCount: true }, source: 'swaml' }) as Diagnostic);
            const rest: Diagnostic[] = [];
            if (syntax) {
                const clean = withoutRemovedForms(document.textDocument.getText(), reported, counts), result = this.parser.parse(clean);
                for (const error of result.parserErrors) {
                    const token = error.token, start = Number.isNaN(token.startOffset) ? clean.length : token.startOffset, end = Number.isNaN(token.startOffset) ? start : (token.endOffset ?? token.startOffset) + 1;
                    rest.push({ severity: 1, range: { start: at(start), end: at(Math.max(start, end)) }, message: error.message, data: { code: 'parsing-error' }, source: 'swaml' } as Diagnostic);
                }
            }
            diagnostics = [...[...reported.map(f => ({ severity: 1, range: { start: at(f.offset), end: at(f.offset + f.length) }, message: f.message + REMOVED_FORM_HINT, data: { code: 'parsing-error', removedForm: f.form }, source: 'swaml' }) as Diagnostic), ...countErrors, ...rest].sort((x, y) => document.textDocument.offsetAt(x.range.start) - document.textDocument.offsetAt(y.range.start)),
                ...diagnostics.filter(d => !(syntax && d.data?.code === 'parsing-error') && !(unknownImport(d) && reported.some(f => f.form === 'viewImport' && covers(d, f))))];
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
