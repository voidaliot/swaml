import { AstUtils, CstUtils, type AstNode } from 'langium';
import * as a from './generated/ast.js';
import { partDefinition, OCCURRENCE_LIMIT, occurrenceCount, body, flowStates, identity, isExecutable, members, occurrences, resolve, type Node } from './semantic.js';
export function documentationText(n: {
    documentation?: a.Documentation;
}): string | undefined { return n.documentation?.text.slice(3,-2).replace(/^\s*\* ?/gm, '').trim(); }
export function modelComments(model: a.Model): {
    text: string;
    offset: number;
}[] { return model.$cstNode ? CstUtils.flattenCst(model.$cstNode).filter(n => n.hidden && ['ML_COMMENT', 'SL_COMMENT'].includes(n.tokenType.name)).map(n => ({ text: n.text, offset: n.offset })).toArray() : []; }
export type ViewSubject = {
    path: string;
    name: string;
    kind: string;
    node: AstNode;
    definition: string;
};
export function viewCandidates(models: readonly a.Model[]): ViewSubject[] {
    const out: ViewSubject[] = [];
    const add = (n: Node, path: string) => {
        out.push({ path, name: n.name, kind: a.isComponentDef(n) || a.isComponentUsage(n) ? 'component' : isExecutable(n) ? 'operation' : a.isPortUsage(n) || a.isPortDef(n) ? 'port' : a.isPortMember(n) ? n.kind === 'operation' ? 'signature' : n.kind : a.isScenario(n) ? n.kind : a.isDataType(n) ? 'datatype' : a.isEnumType(n) ? 'enum' : n.$type.replace(/^[A-Z]/, c => c.toLowerCase()), node: n, definition: a.isComponentUsage(n) && partDefinition(n) ? identity(partDefinition(n)!) : a.isOperationUsage(n) && n.definition.ref ? identity(n.definition.ref) : identity(n) });
        if (a.isPortUsage(n))
            for (const m of n.definition?.ref?.members ?? n.members)
                add(m as Node, path + '.' + m.name);
        if (a.isPortDef(n))
            for (const m of n.members)
                add(m as Node, path + '.' + m.name);
        if (a.isDataType(n))
            for (const f of n.fields)
                add(f as Node, path + '.' + f.name);
        if (a.isRequirement(n))
            for (const at of n.attributes)
                add(at as Node, path + '.' + at.name);
        if (isExecutable(n)) {
            for (const op of body(n)?.operations ?? [])
                add(op as Node, `${path}.${op.name}`);
            // States in the flow are named in their operation, parents and inner states alike (names are unique there, SIF-S02).
            for (const state of flowStates(n))
                if (state.name !== undefined)
                    out.push({ path: `${path}.${state.name}`, name: state.name, kind: 'state', node: state as Node, definition: identity(state) });
        }
    };
    for (const m of models)
        for (const p of m.packages) {
            add(p as Node, p.name);
            for (const e of p.elements) {
                if (a.isComponentUsage(e))
                    for (const o of occurrenceCount(e) <= OCCURRENCE_LIMIT ? occurrences(e) : [{ path: e.name, structure: e, definition: e }]) {
                        const path = `${p.name}::${o.path}`;
                        add(o.structure as Node, path);
                        for (const member of members(o.structure) as Node[])
                            if (!a.isComponentUsage(member) && member.name)
                                add(member, `${path}.${member.name}`);
                    }
                else {
                    add(e as Node, `${p.name}::${e.name}`);
                    if (a.isComponentDef(e))
                        for (const n of members(e) as Node[])
                            if (n.name)
                                add(n, `${p.name}::${e.name}.${n.name}`);
                }
            }
        }
    return out;
}
/**
 * A view the editor keeps in its diagram side file (0.5, ADR 0030). Views are no part of the language: a saved view
 * names a selection of existing elements for a picture and changes nothing that runs. Its format is the tool format
 * spec/saved-view.schema.json; names and paths are decoded (as sidecar keys and filter values are). This helper is a
 * non-normative presentation export, shared by the editor, the CLI and swaml migrate.
 */
export interface SavedView {
    /** The schema identity and version, SAVED_VIEW_SCHEMA; written by every tool that writes a saved view. */
    schema?: typeof SAVED_VIEW_SCHEMA;
    /** The package whose scope resolves the view's paths (its imports included). */
    package: string;
    name: string;
    kind: SavedViewKind;
    /** The one subject of a view written `of`. */
    of?: string;
    /** The selections of a view written with include clauses, in order. */
    include?: SavedViewSelection[];
    documentation?: string;
}
export interface SavedViewSelection { path: string; recursive?: boolean; where?: string; }
/** The identity and version of the saved-view format (spec/saved-view.schema.json), independent of the language edition. */
export const SAVED_VIEW_SCHEMA = 'swaml-saved-view/1';
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const VIEW_KEYS = new Set(['schema', 'package', 'name', 'kind', 'of', 'include', 'documentation']), SELECTION_KEYS = new Set(['path', 'recursive', 'where']);
/**
 * Reads the views member of a diagram side file (spec/saved-view.schema.json): the entries that are saved views of this
 * schema version, and one sentence for each entry that is not (an unknown schema version is named, never guessed at).
 * An absent member reads as no views.
 */
export function readSavedViews(value: unknown): { views: SavedView[]; problems: string[] } {
    const views: SavedView[] = [], problems: string[] = [];
    if (value === undefined)
        return { views, problems };
    if (!Array.isArray(value))
        return { views, problems: ['The views of a diagram side file are a JSON array.'] };
    value.forEach((v, i) => {
        const at = `views[${i}]`;
        if (!isObject(v))
            return problems.push(`${at} is not a JSON object.`);
        if (v.schema !== SAVED_VIEW_SCHEMA)
            return problems.push(`${at} has schema ${JSON.stringify(v.schema)}, not ${SAVED_VIEW_SCHEMA}; it is left as it is.`);
        const extra = Object.keys(v).filter(k => !VIEW_KEYS.has(k));
        if (typeof v.package !== 'string' || !v.package || typeof v.name !== 'string' || !v.name || typeof v.kind !== 'string')
            return problems.push(`${at} needs a package, a name and a kind.`);
        if (extra.length)
            return problems.push(`${at} has properties that ${SAVED_VIEW_SCHEMA} does not define: ${extra.join(', ')}.`);
        if (v.of !== undefined && typeof v.of !== 'string' || v.documentation !== undefined && typeof v.documentation !== 'string')
            return problems.push(`${at}: of and documentation are strings.`);
        if (v.include !== undefined && (!Array.isArray(v.include) || !v.include.every(s => isObject(s) && typeof s.path === 'string' && (s.recursive === undefined || typeof s.recursive === 'boolean') && (s.where === undefined || typeof s.where === 'string') && Object.keys(s).every(k => SELECTION_KEYS.has(k)))))
            return problems.push(`${at}: include is an array of selections, each a path with an optional recursive (true or false) and where (a filter text).`);
        views.push(v as unknown as SavedView);
    });
    return { views, problems };
}
/** The seven projections a saved view can be: the editor's diagram kinds (Browser is navigation, not a view kind). */
export const SAVED_VIEW_KINDS = ['General', 'Interconnect', 'Case', 'Sequence', 'Grid', 'Flow', 'Timing'] as const;
export type SavedViewKind = typeof SAVED_VIEW_KINDS[number];
/** A parsed where filter: comparisons of name, kind or path with a string, and/or/not and parentheses. */
export type ViewFilter = { kind: 'compare'; field: 'name' | 'kind' | 'path'; operator: '==' | '!='; value: string } | { kind: 'not'; operand: ViewFilter } | { kind: 'and' | 'or'; left: ViewFilter; right: ViewFilter };
/** Why a where filter text does not parse, at a 0-based offset of the text. */
export class ViewFilterError extends Error { constructor(message: string, readonly offset: number) { super(message); } }
/**
 * Parses the text of a where filter, the grammar of the 0.4 view filters (chapter 4.3 up to 0.4): or binds loosest, then
 * and, then not; a comparison is name, kind or path, == or !=, and a string literal with the escapes \" \\ \n \r \t.
 */
export function parseViewFilter(text: string): ViewFilter {
    const tokens: { t: string; v?: string; at: number }[] = [];
    for (let i = 0; i < text.length;) {
        const c = text[i];
        if (/\s/.test(c)) { i++; continue; }
        if (c === '(' || c === ')') { tokens.push({ t: c, at: i }); i++; continue; }
        if (text.startsWith('==', i) || text.startsWith('!=', i)) { tokens.push({ t: text.slice(i, i + 2), at: i }); i += 2; continue; }
        if (c === '"') {
            let v = '', j = i + 1;
            for (; j < text.length && text[j] !== '"'; j++) {
                if (text.charCodeAt(j) < 0x20)
                    throw new ViewFilterError('A string in a filter has no line breaks or control characters.', j);
                if (text[j] === '\\') {
                    const e = text[++j], m: Record<string, string> = { '"': '"', '\\': '\\', n: '\n', r: '\r', t: '\t' };
                    if (!(e in m))
                        throw new ViewFilterError(`Unknown escape \\${e ?? ''} in a filter string.`, j - 1);
                    v += m[e];
                }
                else
                    v += text[j];
            }
            if (j >= text.length)
                throw new ViewFilterError('A string in a filter is not closed.', i);
            tokens.push({ t: 'string', v, at: i });
            i = j + 1;
            continue;
        }
        const word = /^[A-Za-z_]\w*/.exec(text.slice(i));
        if (!word)
            throw new ViewFilterError(`Unexpected ${JSON.stringify(c)} in a filter.`, i);
        tokens.push({ t: word[0], at: i });
        i += word[0].length;
    }
    let k = 0;
    const peek = () => tokens[k], at = () => tokens[k]?.at ?? text.length;
    const expect = (t: string) => { if (peek()?.t !== t)
        throw new ViewFilterError(`Expected ${t} in a filter.`, at()); k++; };
    const or = (): ViewFilter => { let left = and(); while (peek()?.t === 'or') { k++; left = { kind: 'or', left, right: and() }; } return left; };
    const and = (): ViewFilter => { let left = primary(); while (peek()?.t === 'and') { k++; left = { kind: 'and', left, right: primary() }; } return left; };
    const primary = (): ViewFilter => {
        const t = peek();
        if (t?.t === 'not') { k++; return { kind: 'not', operand: primary() }; }
        if (t?.t === '(') { k++; const inner = or(); expect(')'); return inner; }
        if (t && (t.t === 'name' || t.t === 'kind' || t.t === 'path')) {
            k++;
            const op = peek();
            if (op?.t !== '==' && op?.t !== '!=')
                throw new ViewFilterError(`Expected == or != after ${t.t} in a filter.`, at());
            k++;
            const value = peek();
            if (value?.t !== 'string')
                throw new ViewFilterError('Expected a string after the comparison in a filter.', at());
            k++;
            return { kind: 'compare', field: t.t, operator: op.t as '==' | '!=', value: value.v! };
        }
        throw new ViewFilterError('Expected name, kind, path, not or ( in a filter.', at());
    };
    const result = or();
    if (k < tokens.length)
        throw new ViewFilterError(`Unexpected ${tokens[k].t === 'string' ? 'string' : tokens[k].t} in a filter.`, tokens[k].at);
    return result;
}
function filter(f: ViewFilter, s: ViewSubject): boolean {
    if (f.kind === 'compare')
        return f.operator === '==' ? s[f.field] === f.value : s[f.field] !== f.value;
    if (f.kind === 'not')
        return !filter(f.operand, s);
    return f.kind === 'and' ? filter(f.left, s) && filter(f.right, s) : filter(f.left, s) || filter(f.right, s);
}
/** The selections of a saved view: its one subject, or its include clauses. */
function selections(v: SavedView): SavedViewSelection[] { return v.of !== undefined ? [{ path: v.of }] : v.include ?? []; }
/** The identity path a selection path names in the scope of the view's package, if it names one. */
function selectionPath(v: SavedView, path: string, models: readonly a.Model[]): string | undefined {
    const packages = models.flatMap(m => m.packages), scope = packages.find(p => p.name === v.package);
    // A path that names a package names it, unless it also starts with an element in scope (then it is ambiguous).
    const [head, ...tail] = path.split('.'), decl = scope ? resolve(scope, head, models) : undefined, pack = packages.find(p => p.name === path);
    return decl && pack ? undefined : decl ? [identity(decl), ...tail].join('.') : pack?.name;
}
/**
 * The subjects a saved view selects (chapter 4.3 up to 0.4, now a tool rule): the union of its selections in
 * first-selection order, each the element its path names, with recursive its descendants, kept when the where filter
 * holds. A selection whose path names nothing or whose filter does not parse selects nothing; viewProblems says why.
 */
export function selectView(v: SavedView, models: readonly a.Model[], candidates: readonly ViewSubject[] = viewCandidates(models)): ViewSubject[] {
    const result = new Map<string, ViewSubject>();
    for (const sel of selections(v)) {
        const path = selectionPath(v, sel.path, models);
        let where: ViewFilter | undefined;
        try {
            where = sel.where !== undefined ? parseViewFilter(sel.where) : undefined;
        }
        catch {
            continue;
        }
        if (!path)
            continue;
        for (const s of candidates)
            if ((s.path === path || sel.recursive && (s.path.startsWith(`${path}.`) || s.path.startsWith(`${path}::`))) && (!where || filter(where, s)))
                result.set(s.path, s);
    }
    return [...result.values()];
}
/**
 * What is wrong with a saved view, as sentences for the editor to show (the checks 0.4 made as SW2010): an unknown
 * kind or package, no selection, both of and include, a path that names nothing or is ambiguous, a filter that does
 * not parse, a view that selects nothing, and a subject its kind does not draw. An empty list means none.
 */
export function viewProblems(v: SavedView, models: readonly a.Model[], candidates: readonly ViewSubject[] = viewCandidates(models)): string[] {
    const out: string[] = [];
    if (!(SAVED_VIEW_KINDS as readonly string[]).includes(v.kind))
        out.push(`Unknown view kind ${v.kind}: a view is one of ${SAVED_VIEW_KINDS.join(', ')}.`);
    if (!models.some(m => m.packages.some(p => p.name === v.package)))
        out.push(`Unknown package ${v.package}.`);
    if (v.of !== undefined && v.include?.length)
        out.push('A view has either one subject (of) or include clauses, not both.');
    if (v.of === undefined && !v.include?.length)
        out.push('A view needs one subject (of) or at least one include clause.');
    for (const sel of selections(v)) {
        if (!selectionPath(v, sel.path, models))
            out.push(`Unknown or ambiguous view subject ${sel.path}.`);
        if (sel.where !== undefined)
            try {
                parseViewFilter(sel.where);
            }
            catch (e) {
                out.push(`The filter of ${sel.path} does not parse: ${(e as Error).message}`);
            }
    }
    const selected = selectView(v, models, candidates);
    if (!selected.length && !out.length)
        out.push('View selects no subjects.');
    const kind = v.kind;
    for (const item of selected)
        // Flow and Timing show executables, operations and cases; Sequence also starts from an operation.
        if (['Flow', 'Timing'].includes(kind) && !isExecutable(item.node) && !a.isScenario(item.node) || kind === 'Interconnect' && !a.isComponentUsage(item.node) && !a.isComponentDef(item.node) || ['Case', 'Sequence'].includes(kind) && !a.isScenario(item.node) && !a.isComponentUsage(item.node) && !a.isComponentDef(item.node) && !a.isPackage(item.node) && !(kind === 'Sequence' && isExecutable(item.node)))
            out.push(`Subject ${item.path} is not valid for ${kind}.`);
    return out;
}
