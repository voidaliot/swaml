/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * swaml migrate, 0.4 to 0.5 (docs/MIGRATION_0_5.md, ADR 0030): views leave the language. Every view of a 0.4 source,
 * read with the kept 0.4 grammar, is removed from the text and returned as a saved view (spec/saved-view.schema.json)
 * for the host to write into the editor's diagram side file; every obsolete import of Swaml::Views and every view def are removed
 * too. Portable: no host I/O. Every rewrite removes text of the source, so comments, layout and every other token are
 * kept. Nothing else in a 0.4 source changes meaning in 0.5 by its text: the scheduling rule of 0.5 (ADR 0031) orders some
 * runs differently, which no text can keep, and the release notes name those runs.
 */
import { CstUtils, EmptyFileSystem } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import { createSwamlServices } from '../language/swaml-module.js';
import { SwamlValueConverter } from '../language/swaml-syntax.js';
import { documentationText, SAVED_VIEW_SCHEMA, type SavedView, type SavedViewKind } from '../language/presentation.js';
import { GRAMMAR_0_4 } from './grammar-0-4.js';

/**
 * The text of a 0.4 where filter without its comments (review G2): its tokens as written, with the layout between two of
 * them kept when it is spaces or tabs on one line and written as one space otherwise (a comment, a line break). The filter
 * grammar of a saved view has no comments, so a comment kept in the text would make the filter unreadable.
 */
function filterText(filter: any, source: string): string {
    const leaves = [...CstUtils.flattenCst(filter.$cstNode)].filter(l => !l.hidden);
    let out = '';
    leaves.forEach((leaf, i) => {
        if (i) {
            const gap = source.slice(leaves[i - 1].end, leaf.offset);
            out += /^[ \t]*$/.test(gap) ? gap : ' ';
        }
        out += leaf.text;
    });
    return out;
}
/** A parse result of either grammar. */
// A copy of the old built-in package contains only view definitions.
// Preserve even an empty user-defined package in a current project.
export const isProjectViews = (pkg: {name: string; elements: { $type: string }[]}) =>
    pkg.name === 'Swaml::Views' && (!pkg.elements.length || pkg.elements.some(e => e.$type !== 'ViewDef'));

export type Parsed = { value: any; lexerErrors: unknown[]; parserErrors: unknown[] };
let kept: Promise<(text: string) => Parsed> | undefined;
/** The parser of the kept 0.4 grammar (test/fixtures/compatibility-0-4/swaml-0.4.langium), built once per process. */
export function parser0_4(): Promise<(text: string) => Parsed> {
    kept ??= (async () => {
        const services = await createServicesForGrammar({ grammar: GRAMMAR_0_4, module: { parser: { ValueConverter: () => new SwamlValueConverter() } } } as any);
        return (text: string) => (services as any).parser.LangiumParser.parse(text) as Parsed;
    })();
    return kept;
}
const current = (() => { let s: ReturnType<typeof createSwamlServices>['Swaml'] | undefined; return () => (s ??= createSwamlServices(EmptyFileSystem).Swaml); })();
/** The parse of text with the current (0.5) grammar. */
export const parse0_5 = (text: string): Parsed => current().parser.LangiumParser.parse(text) as Parsed;

/** What one 0.4 source loses in 0.5, at an offset of the source. */
export interface RemovedViewItem {
    /** A view (moved to the side file), a view def (only the library had valid ones) or an import of Swaml::Views. */
    kind: 'view' | 'viewDef' | 'import';
    offset: number;
    /** The package and name of a view or view def. */
    package?: string;
    name?: string;
}
/** The result of one 0.4 source migrated to 0.5. Offsets are offsets of the source given. */
export interface Edition05Migration {
    /** The migrated text (the source when nothing changes). */
    text: string;
    /** The views removed, as saved views in source order (VEW-M01). */
    views: SavedView[];
    /** Everything removed, in source order. */
    removed: RemovedViewItem[];
    /** Maps an offset of text to the source: a position at a removal maps to the text after the removed text. */
    toSource: (offset: number) => number;
}
type Edit = { start: number; end: number };
/**
 * The range a removal takes: the node's text, widened to its whole lines when nothing else stands on them (the
 * indentation before it and the line end after it), so a removed view leaves no blank line behind.
 */
function lineRange(text: string, start: number, end: number): Edit {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1, nl = text.indexOf('\n', end), lineEnd = nl < 0 ? text.length : nl;
    if (/^[ \t]*$/.test(text.slice(lineStart, start)) && /^[ \t]*(?:\r)?$/.test(text.slice(end, lineEnd)))
        return { start: lineStart, end: nl < 0 ? lineEnd : nl + 1 };
    // Only the node and the spaces after it on its line.
    const after = /^[ \t]*/.exec(text.slice(end))![0].length;
    return { start, end: end + after };
}
/**
 * Migrates one 0.4 source to 0.5 (VEW-M01): removes each view, view def and import of Swaml::Views, and returns the views
 * as saved views. The source must parse with the kept 0.4 grammar; a source that does not is returned unchanged with
 * nothing removed (the caller reports the syntax error).
 */
export async function migrateTo0_5(source: string, projectDeclaresViews = false): Promise<Edition05Migration> {
    const parsed = (await parser0_4())(source);
    const identity: Edition05Migration = { text: source, views: [], removed: [], toSource: offset => offset };
    if (parsed.lexerErrors.length || parsed.parserErrors.length)
        return identity;
    const edits: Edit[] = [], views: SavedView[] = [], removed: RemovedViewItem[] = [];
    const preserveImports = projectDeclaresViews || parsed.value.packages.some(isProjectViews);
    for (const pkg of parsed.value.packages ?? []) {
        for (const i of pkg.imports ?? [])
            if (i.namespace === 'Swaml::Views' && !preserveImports) {
                removed.push({ kind: 'import', offset: i.$cstNode.offset });
                edits.push(lineRange(source, i.$cstNode.offset, i.$cstNode.end));
            }
        for (const e of pkg.elements ?? []) {
            if (e.$type === 'ViewDef') {
                removed.push({ kind: 'viewDef', offset: e.$cstNode.offset, package: pkg.name, name: e.name });
                edits.push(lineRange(source, e.$cstNode.offset, e.$cstNode.end));
            }
            if (e.$type !== 'View')
                continue;
            // The kind is the view def it names: one of the seven of Swaml::Views (0.4 refused any other, SW2010).
            const kind = String(e.definition?.$refText ?? '').split('::').pop()!.trim().replace(/^'(.*)'$/, '$1') as SavedViewKind;
            const view: SavedView = { schema: SAVED_VIEW_SCHEMA, package: pkg.name, name: e.name, kind };
            if (e.subject !== undefined)
                view.of = e.subject;
            else
                view.include = (e.selections ?? []).map((s: any) => ({ path: s.subject, ...(s.recursive ? { recursive: true } : {}), ...(s.filter ? { where: filterText(s.filter, source) } : {}) }));
            const doc = documentationText(e);
            if (doc)
                view.documentation = doc;
            views.push(view);
            removed.push({ kind: 'view', offset: e.$cstNode.offset, package: pkg.name, name: e.name });
            edits.push(lineRange(source, e.$cstNode.offset, e.$cstNode.end));
        }
    }
    if (!edits.length)
        return identity;
    edits.sort((x, y) => x.start - y.start);
    let text = '', from = 0;
    const kept: { at: number; removed: number }[] = [];
    for (const e of edits) {
        if (e.start < from)
            continue;
        text += source.slice(from, e.start);
        kept.push({ at: text.length, removed: e.end - e.start });
        from = e.end;
    }
    text += source.slice(from);
    const toSource = (offset: number) => {
        let delta = 0;
        for (const k of kept) {
            if (offset < k.at)
                break;
            delta += k.removed;
        }
        return offset + delta;
    };
    return { text, views, removed: removed.sort((x, y) => x.offset - y.offset), toSource };
}
