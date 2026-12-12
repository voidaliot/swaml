import { AstUtils, EmptyFileSystem, URI, type AstNode, type LangiumDocument } from 'langium';
import { createSwamlServices } from '../language/swaml-module.js';
import { isProjectViews, migrateTo0_5, parse0_5, parser0_4, type RemovedViewItem } from './edition-0-5.js';
import type { SavedView } from '../language/presentation.js';
import { preemptionNotes, spinningLoopNotes } from './preemption.js';
import type * as ast from '../language/generated/ast.js';
/** One replaced range of a source: [start, end) offsets of the original text and the text written there. */
export interface MigrationEdit { start: number; end: number; text: string; }
/** Why a file is left unchanged, with the 1-based position it concerns. */
export interface MigrationRefusal { line: number; column: number; reason: string; }
/** The migration of one file. text is the new text when something changes and nothing is refused. */
export interface FileMigration {
    text?: string;
    edits: MigrationEdit[];
    sourceAt?: (line: number, column: number) => { line: number; column: number };
    current?: boolean;
    edition?: '0.4';
    views?: SavedView[];
    removedViews?: (Omit<RemovedViewItem, 'offset'> & { line: number; column: number })[];
    refused: MigrationRefusal[];
    /** The LF text the edits refer to and its migrated LF text (for a dry run's changed lines). */
    base?: string;
    baseText?: string;
}
const position = (text: string, offset: number) => { const before = text.slice(0, offset), line = before.split('\n').length; return { line, column: offset - before.lastIndexOf('\n') }; };
/**
 * The changed lines between two LF texts (Myers' diff on lines), as replaced ranges of the first text: [start, end)
 * offsets of whole lines and the lines written instead.
 */
export function lineEdits(before: string, after: string): MigrationEdit[] {
    const a = before.split('\n'), b = after.split('\n'), n = a.length, m = b.length, max = n + m, v = new Map<number, number>([[1, 0]]), trace: Map<number, number>[] = [];
    let found = false;
    for (let d = 0; d <= max && !found; d++) {
        trace.push(new Map(v));
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || k !== d && v.get(k - 1)! < v.get(k + 1)! ? v.get(k + 1)! : v.get(k - 1)! + 1, y = x - k;
            while (x < n && y < m && a[x] === b[y])
                x++, y++;
            v.set(k, x);
            if (x >= n && y >= m) {
                found = true;
                break;
            }
        }
    }
    // Walk back to the pairs of equal lines, then join the lines between them into edits.
    const equal: [number, number][] = [];
    let x = n, y = m;
    for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
        const t = trace[d], k = x - y, prev = k === -d || k !== d && t.get(k - 1)! < t.get(k + 1)! ? k + 1 : k - 1, px = t.get(prev)!, py = px - prev;
        while (x > px && y > py)
            equal.push([--x, --y]);
        if (d > 0)
            x = px, y = py;
    }
    while (x > 0 && y > 0)
        equal.push([--x, --y]);
    equal.reverse();
    const offsets = [0];
    for (const line of a)
        offsets.push(offsets.at(-1)! + line.length + 1);
    const edits: MigrationEdit[] = [];
    let ai = 0, bi = 0;
    for (const [ea, eb] of [...equal, [n, m] as [number, number]]) {
        if (ea > ai || eb > bi)
            edits.push({ start: offsets[ai], end: Math.min(offsets[ea], before.length + 1), text: b.slice(bi, eb).map(l => l + '\n').join('') });
        ai = ea + 1;
        bi = eb + 1;
    }
    return edits;
}

/** The first syntax error of a parse, with its offset and one-line message. */
function firstError(parsed: { lexerErrors: unknown[]; parserErrors: unknown[] }): { offset: number; message: string } {
    const first = (parsed.lexerErrors[0] ?? parsed.parserErrors[0]) as any;
    return { offset: [first.offset, first.token?.startOffset, first.previousToken?.endOffset].find(x => Number.isFinite(x)) ?? 0, message: String(first.message).replace(/\s*\n\s*/g, ' ') };
}
// A current project can define its own Swaml::Views. Only an unresolved import
// denotes the former built-in package. Check the same snapshot used for edits.
export async function declaresViewsPackage(sources: Iterable<string>): Promise<boolean> {
    for (const text of sources) {
        if (!text.includes('Views')) continue;
        const parsed = parse0_5(text);
        if (!parsed.parserErrors.length && !parsed.lexerErrors.length) {
            if ((parsed.value as ast.Model).packages.some(isProjectViews)) return true;
        } else {
            const old = (await parser0_4())(text);
            if (!old.parserErrors.length && !old.lexerErrors.length && old.value.packages.some(isProjectViews)) return true;
        }
    }
    return false;
}

/** 0.5 sources work unchanged. The only import converts 0.4 views to saved selections. */
export async function migrateFile(original: string, projectDeclaresViews = false): Promise<FileMigration> {
    if (typeof projectDeclaresViews !== 'boolean' || arguments.length > 2)
        throw new TypeError('Only 0.4 views can be imported. Pass the source and an optional project package flag.');
    // Line ends: the migration works on LF text and writes the file's own CRLF line ends back (review m9).
    const crlf = original.includes('\r\n'), source = crlf ? original.replace(/\r\n/g, '\n') : original;
    const back = (text: string) => crlf ? text.replace(/\n/g, '\r\n') : text;
    const now = parse0_5(source), isCurrent = !now.lexerErrors.length && !now.parserErrors.length
        && (projectDeclaresViews || (now.value as ast.Model).packages.some(isProjectViews)
            || !(now.value as ast.Model).packages.some(pkg => pkg.imports.some(i => i.namespace === 'Swaml::Views')));
    if (isCurrent)
        return { edits: [], refused: [], current: true };
    const old = (await parser0_4())(source);
    if (!old.lexerErrors.length && !old.parserErrors.length) {
        const m = await migrateTo0_5(source, projectDeclaresViews), at = (offset: number) => position(source, offset);
        const offsetIn = (t: string, line: number, column: number) => { let o = 0; for (let l = 1; l < line && o >= 0; l++) o = t.indexOf('\n', o) + 1; return Math.min(t.length, Math.max(0, o) + column - 1); };
        return {
            text: m.text !== source ? back(m.text) : undefined, base: source, baseText: m.text, edits: lineEdits(source, m.text), refused: [], edition: '0.4',
            views: m.views, removedViews: m.removed.map(({ offset, ...r }) => ({ ...r, ...at(offset) })), sourceAt: (line, column) => at(m.toSource(offsetIn(m.text, line, column)))
        };
    }
    const first = firstError(old);
    return { edits: [], refused: [{ ...position(source, first.offset), reason: `syntax error that the 0.4 grammar reports: ${first.message}` }] };
}

/**
 * Validates the migrated files as one workspace with the current language, beside the files given unchanged; returns the
 * errors of each file (an empty list when it validates), as "line:column code message".
 */
export async function validateMigrated(texts: Map<string, string>, sourceAt?: Map<string, ((line: number, column: number) => { line: number; column: number }) | undefined>): Promise<Map<string, string[]>> {
    const { shared, Swaml } = createSwamlServices(EmptyFileSystem);
    const documents: LangiumDocument[] = [...texts].map(([file, text], i) => Swaml.shared.workspace.LangiumDocumentFactory.fromString(text, URI.parse(`file:///migrated/${i}/${encodeURIComponent(file)}`)));
    for (const d of documents)
        shared.workspace.LangiumDocuments.addDocument(d);
    await shared.workspace.DocumentBuilder.build(documents, { validation: true });
    // A position is given in the file when sourceAt maps it there (review E-2), else in the migrated text.
    const where = (file: string, line: number, column: number) => { const p = sourceAt?.get(file)?.(line, column); return p ? `${p.line}:${p.column}` : `${line}:${column}`; };
    return new Map([...texts.keys()].map((file, i) => [file, (documents[i].diagnostics ?? []).filter(d => d.severity === 1).map(d => `${where(file, d.range.start.line + 1, d.range.start.character + 1)} ${d.code ?? ''} ${d.message}`)]));
}
/**
 * The scheduling notes of texts read as one workspace (src/migrate/preemption.ts, ADR 0031): per file, each Core where 0.5
 * can preempt and 0.4 could not, at the line of its first lower Task, and each loop of a parallel part that waits for a
 * sibling part without letting it run on a Task (SCH-D01), at the loop; in line order, mapped back into the file by
 * sourceAt as validateMigrated maps positions, also the lines named inside a note (a Task in another file is named with
 * that file, as shown gives it). A host prints them for every file, also one with nothing to rewrite.
 */
export async function schedulingNotesOf(texts: Map<string, string>, sourceAt?: Map<string, ((line: number, column: number) => { line: number; column: number }) | undefined>, shown: (file: string) => string = file => file): Promise<Map<string, { line: number; column: number; message: string }[]>> {
    const { shared, Swaml } = createSwamlServices(EmptyFileSystem);
    const files = [...texts.keys()];
    const documents: LangiumDocument[] = files.map((file, i) => Swaml.shared.workspace.LangiumDocumentFactory.fromString(texts.get(file)!, URI.parse(`file:///migrated/${i}/${encodeURIComponent(file)}`)));
    for (const d of documents)
        shared.workspace.LangiumDocuments.addDocument(d);
    await shared.workspace.DocumentBuilder.build(documents, { validation: false });
    const out = new Map<string, { line: number; column: number; message: string }[]>();
    const models = documents.map(d => d.parseResult.value as ast.Model);
    // A line a note names is mapped into its file like the note's own position; one in another file names that file.
    const place = (node: AstNode, from: ast.Model): string | undefined => {
        const start = node.$cstNode?.range.start, i = documents.findIndex(d => d.parseResult.value === AstUtils.getDocument(node).parseResult.value);
        if (!start || i < 0)
            return undefined;
        const p = sourceAt?.get(files[i])?.(start.line + 1, start.character + 1) ?? { line: start.line + 1 };
        return documents[i].parseResult.value === from ? `line ${p.line}` : `line ${p.line} of ${shown(files[i])}`;
    };
    for (const note of [...preemptionNotes(models, place), ...spinningLoopNotes(models)].sort((x, y) => x.line - y.line || x.column - y.column)) {
        const i = documents.findIndex(d => d.parseResult.value === note.model);
        if (i < 0)
            continue;
        const file = files[i], p = sourceAt?.get(file)?.(note.line, note.column) ?? { line: note.line, column: note.column };
        out.set(file, [...out.get(file) ?? [], { ...p, message: note.message }]);
    }
    return out;
}
