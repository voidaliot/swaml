/* eslint-disable @typescript-eslint/no-explicit-any */
import { AstUtils, EmptyFileSystem, URI, type AstNode, type LangiumDocument } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import { createSwamlServices } from '../language/swaml-module.js';
import { identity } from '../language/semantic.js';
import { RELEASE_GUARD_HINT, SwamlValueConverter } from '../language/swaml-syntax.js';
import { legacyMachineSyntax } from '../language/swaml-document-builder.js';
import { GRAMMAR_2_2 } from './grammar-2-2.js';
import { migrateSource, type MachineReport, type Identity, type Parse } from './machines.js';
import { type MigrationOptions, migrateTo0_4, parser3_2 } from './edition-0-4.js';
import { migrateTo0_5, parse0_5, parser0_4, type RemovedViewItem } from './edition-0-5.js';
import type { SavedView } from '../language/presentation.js';
import { preemptionNotes, spinningLoopNotes } from './preemption.js';
import type * as ast from '../language/generated/ast.js';
import type { RemovedForm } from '../language/swaml-document-builder.js';

/** The parser of the kept 2.2 grammar and the product identity, which migrateSource needs. */
export interface MigrationTools { parse: Parse; identity: Identity; }
let tools: Promise<MigrationTools> | undefined;
/** Builds (once per process) the parser of the kept 2.2 grammar, the grammar 2.2 machines are read with. */
export function migrationTools(): Promise<MigrationTools> {
    tools ??= (async () => {
        const kept = await createServicesForGrammar({ grammar: GRAMMAR_2_2, module: { parser: { ValueConverter: () => new SwamlValueConverter() } } } as any);
        return { parse: (text: string) => (kept as any).parser.LangiumParser.parse(text), identity };
    })();
    return tools;
}

/** One replaced range of a source: [start, end) offsets of the original text and the text written there. */
export interface MigrationEdit { start: number; end: number; text: string; }
/** Why a file is left unchanged, with the 1-based position it concerns. */
export interface MigrationRefusal { line: number; column: number; reason: string; }
/** The migration of one file. text is the new text when something changes and nothing is refused. */
export interface FileMigration {
    text?: string;
    edits: MigrationEdit[];
    machines: MachineReport[];
    /** Release guards spelled when (g) (the unreleased 3.0 candidate's spelling) rewritten to if (g), by 1-based line. */
    guards: { line: number; column: number }[];
    /**
     * 0.4 (docs/MIGRATION_0_4.md): the removed forms rewritten (KWR-D01), the states that get exit; because 3.2 passed
     * through them (RST-S01) and the interruptible regions rewritten as states. Their positions are those of the file,
     * except in a 2.2 file, where they are positions of the 3.0 text its machines became (positions: '3.0').
     */
    forms?: { form: RemovedForm; line: number; column: number }[];
    exits?: { line: number; column: number; state: string; operation: string }[];
    regions?: { line: number; column: number; operation: string; states: string[]; note?: string }[];
    positions?: 'file' | '3.0';
    /**
     * The 1-based position in the file (in a 2.2 file, in the 3.0 text its machines became) of a 1-based position of the
     * migrated text, for reporting what the migrated text's validation finds where the user can see it (review E-2).
     */
    sourceAt?: (line: number, column: number) => { line: number; column: number };
    /** True when the file is already 0.5: it parses as 0.5 (and, with --from 3.2, not as 3.2), so it has nothing to migrate. */
    current?: boolean;
    /** The edition the file was read as: 0.4 (the default), 3.2 (--from 3.2, or a file that parses only as 3.2) or 2.2. */
    edition?: SourceEdition | '2.2';
    /**
     * 0.5 (docs/MIGRATION_0_5.md, VEW-M01): the views removed, as saved views for the editor's diagram side file, and
     * everything removed (views, view defs, imports of Swaml::Views) at positions of the file (in a 2.2 file, of the 3.0
     * text its machines became).
     */
    views?: SavedView[];
    removedViews?: (Omit<RemovedViewItem, 'offset'> & { line: number; column: number })[];
    refused: MigrationRefusal[];
    /** The LF text the edits refer to and its migrated LF text (for a dry run's changed lines). */
    base?: string;
    baseText?: string;
    /** New statement identity -> 2.2 statement identity, for old traces and overlays. */
    map: Record<string, string>;
}

const current = (() => { let s: ReturnType<typeof createSwamlServices>['Swaml'] | undefined; return () => (s ??= createSwamlServices(EmptyFileSystem).Swaml); })();
/** The edition a migration reads a file as (VEW-M02): 0.4 by default, 3.2 (and 2.2 machines) with --from 3.2. */
export type SourceEdition = '0.4' | '3.2';
const position = (text: string, offset: number) => { const before = text.slice(0, offset), line = before.split('\n').length; return { line, column: offset - before.lastIndexOf('\n') }; };

/**
 * Release guards written when (g) after the call of a schedule entry, which the current grammar reports with the release
 * guard hint, rewritten to if (g). Returns the edits (in source order) and the text after them.
 */
export function migrateReleaseGuards(source: string): { text: string; edits: MigrationEdit[] } {
    const starts: number[] = [];
    let text = source;
    // Each pass fixes every guard the parser reports; recovery may hide a later one behind an earlier error, so repeat.
    for (let pass = 0; pass < 64; pass++) {
        const errors = current().parser.LangiumParser.parse(text).parserErrors as any[];
        const found = [...new Set(errors.filter(e => e.token?.image === 'when' && String(e.message).endsWith(RELEASE_GUARD_HINT)).map(e => e.token.startOffset as number))]
            .filter(o => text.slice(o, o + 4) === 'when').sort((a, b) => a - b);
        if (!found.length)
            break;
        // Offsets in the original text: every earlier rewrite before an offset shortened the text by two characters.
        const sorted = starts.slice().sort((a, b) => a - b);
        for (const c of found) {
            let o = c;
            for (const s of sorted)
                if (s < o)
                    o += 2;
            starts.push(o);
        }
        for (const offset of found.reverse())
            text = text.slice(0, offset) + 'if' + text.slice(offset + 4);
    }
    return { text, edits: starts.sort((a, b) => a - b).map(start => ({ start, end: start + 4, text: 'if' })) };
}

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
/**
 * Migrates one file to 0.5 (docs/MIGRATION_0_5.md). A file that parses as 0.5 is current: nothing to migrate. Otherwise it
 * is read as the edition from says, 0.4 by default (VEW-M02):
 *
 * - 0.4: its views, view defs and imports of Swaml::Views are removed and the views returned as saved views (VEW-M01).
 * - 3.2 (from '3.2', or with no from a file that does not parse as 0.4): first to 0.4 as release 0.4.0 does
 *   (docs/MIGRATION_0_4.md): release guards written when (g) become if (g); 2.2 state machines become states in the
 *   flow (read with the kept 2.2 grammar); the 3.2 forms that 0.4 removes are rewritten and every state that 3.2 passed
 *   through gets exit; (read with the kept 3.2 grammar). Then from 0.4 to 0.5 as above.
 *
 * A 3.2 file whose text is also valid 0.4 cannot be told apart from a 0.4 file, and states that 3.2 passed through rest in
 * 0.4, so such a file needs from '3.2'; a run of swaml migrate is one source edition (cli/migrate.ts). A source that parses
 * with no grammar is refused at its first syntax error; a machine or region that cannot be migrated is refused at its
 * first word, and the file is left unchanged as a whole. workspace holds the texts of the other files of the run: a
 * region's operation may call an operation declared there, such as one inherited from a base definition, and whether
 * that call waits decides whether the region can be rewritten.
 */
export async function migrateFile(original: string, workspace: readonly string[] = [], from?: SourceEdition, options: MigrationOptions = {}): Promise<FileMigration> {
    // Line ends: the migration works on LF text and writes the file's own CRLF line ends back (review m9).
    const crlf = original.includes('\r\n'), source = crlf ? original.replace(/\r\n/g, '\n') : original;
    const back = (text: string) => crlf ? text.replace(/\n/g, '\r\n') : text;
    const now = parse0_5(source), isCurrent = !now.lexerErrors.length && !now.parserErrors.length
        && !(now.value as ast.Model).packages.some(pkg => pkg.imports.some(i => i.namespace === 'Swaml::Views'));
    if (from !== '3.2') {
        if (isCurrent)
            return { edits: [], machines: [], guards: [], map: {}, refused: [], current: true };
        const old = (await parser0_4())(source);
        if (!old.lexerErrors.length && !old.parserErrors.length) {
            const m = await migrateTo0_5(source), at = (offset: number) => position(source, offset);
            const offsetIn = (t: string, line: number, column: number) => { let o = 0; for (let l = 1; l < line && o >= 0; l++) o = t.indexOf('\n', o) + 1; return Math.min(t.length, Math.max(0, o) + column - 1); };
            return {
                text: m.text !== source ? back(m.text) : undefined, base: source, baseText: m.text, edits: lineEdits(source, m.text), machines: [], guards: [], refused: [], map: {}, edition: '0.4', positions: 'file',
                views: m.views, removedViews: m.removed.map(({ offset, ...r }) => ({ ...r, ...at(offset) })), sourceAt: (line, column) => at(m.toSource(offsetIn(m.text, line, column)))
            };
        }
        if (from === '0.4') {
            const first = firstError(old);
            return { edits: [], machines: [], guards: [], map: {}, refused: [{ ...position(source, first.offset), reason: `syntax error that the 0.4 grammar reports: ${first.message}` }] };
        }
    }
    const guards = migrateReleaseGuards(source);
    const guardLines = guards.edits.map(e => position(source, e.start));
    const kept = await parser3_2(), parsed = kept(guards.text);
    let base = guards.text, machines: MachineReport[] = [], map: Record<string, string> = {}, edition: SourceEdition | '2.2' = '3.2';
    if (parsed.lexerErrors.length || parsed.parserErrors.length) {
        if (isCurrent)
            return { edits: [], machines: [], guards: [], map: {}, refused: [], current: true };
        const { parse, identity: id } = await migrationTools();
        const old = parse(source);
        if (old.lexerErrors.length || old.parserErrors.length) {
            // No grammar reads it. A file with 2.2 machine syntax is reported with the 2.2 grammar's first error, any other
            // file with the 3.2 grammar's (with no from, the 0.4 grammar's: the edition it was read as first), each with its
            // location and whole message (review m7).
            const machine = !!legacyMachineSyntax(source), first = firstError(machine ? old : from === '3.2' ? parsed : (await parser0_4())(source));
            return { edits: [], machines: [], guards: [], map: {}, refused: [{ ...position(source, first.offset), reason: machine ? `syntax error that the 2.2 grammar reports in a file with 2.2 state-machine syntax: ${first.message}` : `syntax error${from === '3.2' ? ' that the 3.2 grammar reports' : ''}: ${first.message}` }] };
        }
        const r = migrateSource(source, parse, id);
        if (!r.machines.length)
            return { edits: [], machines: [], guards: [], map: {}, refused: [{ line: 1, column: 1, reason: 'the source parses only as swa.ml 2.2, but contains no state machine to migrate; check it with swaml' }] };
        const refused = r.machines.flatMap(m => m.refused.map(reason => ({ line: m.line ?? 1, column: m.column ?? 1, reason: `${m.operation}: ${reason}` })));
        if (refused.length)
            return { edits: [], machines: r.machines, guards: [], map: {}, refused };
        base = r.text!;
        machines = r.machines;
        map = r.map;
        edition = '2.2';
    }
    const m = await migrateTo0_4(base, workspace, options), at = (offset: number) => position(base, offset);
    const positions = base === guards.text ? 'file' : '3.0';
    if (m.refused.length)
        return { edits: [], machines, guards: [], map: {}, refused: m.refused.map(x => ({ ...at(x.offset), reason: positions === 'file' ? x.reason : `${x.reason} (a position of the 3.0 text its machines became)` })) };
    // Then 0.4 to 0.5: the views leave the 0.4 text (VEW-M01); their positions map back through the 0.4 migration.
    const v = await migrateTo0_5(m.text!), text = v.text, to04 = (offset: number) => m.toSource ? m.toSource(offset) : offset;
    const report = {
        forms: m.forms.map(f => ({ form: f.form, ...at(f.offset) })), exits: m.exits.map(e => ({ ...at(e.offset), state: e.state, operation: e.operation })),
        regions: m.regions.map(r => ({ ...at(r.offset), operation: r.operation, states: r.states, ...(r.note ? { note: r.note } : {}) })), positions: positions as 'file' | '3.0',
        views: v.views, removedViews: v.removed.map(({ offset, ...r }) => ({ ...r, ...at(to04(offset)) }))
    };
    const offsetIn = (t: string, line: number, column: number) => { let o = 0; for (let l = 1; l < line && o >= 0; l++) o = t.indexOf('\n', o) + 1; return Math.min(t.length, Math.max(0, o) + column - 1); };
    const sourceAt = (line: number, column: number) => at(to04(v.toSource(offsetIn(text, line, column))));
    return { text: text !== source ? back(text) : undefined, base: source, baseText: text, edits: lineEdits(source, text), machines, guards: guardLines, refused: [], map, sourceAt, edition, ...report };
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
