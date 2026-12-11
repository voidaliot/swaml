/* eslint-disable @typescript-eslint/no-explicit-any */
import { EmptyFileSystem, URI, type LangiumDocument } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import { createSwamlServices } from '../language/swaml-module.js';
import { identity } from '../language/semantic.js';
import { RELEASE_GUARD_HINT, SwamlValueConverter } from '../language/swaml-syntax.js';
import { legacyMachineSyntax } from '../language/swaml-document-builder.js';
import { GRAMMAR_2_2 } from './grammar-2-2.js';
import { migrateSource, type MachineReport, type Identity, type Parse } from './machines.js';
import { type MigrationOptions, migrateTo0_4, parse0_4, parser3_2 } from './edition-0-4.js';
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
    /** True when the file is already 0.4: it parses as 0.4 and not as 3.2, so it has nothing to migrate. */
    current?: boolean;
    refused: MigrationRefusal[];
    /** The LF text the edits refer to and its migrated LF text (for a dry run's changed lines). */
    base?: string;
    baseText?: string;
    /** New statement identity -> 2.2 statement identity, for old traces and overlays. */
    map: Record<string, string>;
}

const current = (() => { let s: ReturnType<typeof createSwamlServices>['Swaml'] | undefined; return () => (s ??= createSwamlServices(EmptyFileSystem).Swaml); })();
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

/**
 * Migrates one file to 0.4 (docs/MIGRATION_0_4.md): release guards written when (g) become if (g); 2.2 state machines
 * become states in the flow (read with the kept 2.2 grammar); then the 3.2 forms that 0.4 removes are rewritten and every
 * state that 3.2 passed through gets exit; (read with the kept 3.2 grammar). A file that parses as 0.4 and not as 3.2 is
 * already 0.4 and has nothing to migrate. A source that parses with no grammar is refused at its first syntax error; a
 * machine or region that cannot be migrated is refused at its first word, and the file is left unchanged as a whole.
 * workspace holds the texts of the other files of the run: a region's operation may call an operation declared there,
 * such as one inherited from a base definition, and whether that call waits decides whether the region can be rewritten.
 */
export async function migrateFile(original: string, workspace: readonly string[] = [], options: MigrationOptions = {}): Promise<FileMigration> {
    // Line ends: the migration works on LF text and writes the file's own CRLF line ends back (review m9).
    const crlf = original.includes('\r\n'), source = crlf ? original.replace(/\r\n/g, '\n') : original;
    const back = (text: string) => crlf ? text.replace(/\n/g, '\r\n') : text;
    const guards = migrateReleaseGuards(source);
    const guardLines = guards.edits.map(e => position(source, e.start));
    const kept = await parser3_2(), parsed = kept(guards.text);
    let base = guards.text, machines: MachineReport[] = [], map: Record<string, string> = {};
    if (parsed.lexerErrors.length || parsed.parserErrors.length) {
        const now = parse0_4(source);
        if (!now.lexerErrors.length && !now.parserErrors.length)
            return { edits: [], machines: [], guards: [], map: {}, refused: [], current: true };
        const { parse, identity: id } = await migrationTools();
        const old = parse(source);
        if (old.lexerErrors.length || old.parserErrors.length) {
            // No grammar reads it. A file with 2.2 machine syntax is reported with the 2.2 grammar's first error, any other
            // file with the 3.2 grammar's, each with its location and whole message (review m7).
            const machine = !!legacyMachineSyntax(source), errors = machine ? old : parsed;
            const first = (errors.lexerErrors[0] ?? errors.parserErrors[0]) as any;
            const offset = [first.offset, first.token?.startOffset, first.previousToken?.endOffset].find(x => Number.isFinite(x)) ?? 0;
            const message = String(first.message).replace(/\s*\n\s*/g, ' ');
            return { edits: [], machines: [], guards: [], map: {}, refused: [{ ...position(source, offset), reason: machine ? `syntax error that the 2.2 grammar reports in a file with 2.2 state-machine syntax: ${message}` : `syntax error: ${message}` }] };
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
    }
    const m = await migrateTo0_4(base, workspace, options), at = (offset: number) => position(base, offset);
    const positions = base === guards.text ? 'file' : '3.0';
    if (m.refused.length)
        return { edits: [], machines, guards: [], map: {}, refused: m.refused.map(x => ({ ...at(x.offset), reason: positions === 'file' ? x.reason : `${x.reason} (a position of the 3.0 text its machines became)` })) };
    const text = m.text!, report = {
        forms: m.forms.map(f => ({ form: f.form, ...at(f.offset) })), exits: m.exits.map(e => ({ ...at(e.offset), state: e.state, operation: e.operation })),
        regions: m.regions.map(r => ({ ...at(r.offset), operation: r.operation, states: r.states, ...(r.note ? { note: r.note } : {}) })), positions: positions as 'file' | '3.0'
    };
    const offsetIn = (t: string, line: number, column: number) => { let o = 0; for (let l = 1; l < line && o >= 0; l++) o = t.indexOf('\n', o) + 1; return Math.min(t.length, Math.max(0, o) + column - 1); };
    const sourceAt = (line: number, column: number) => at(m.toSource ? m.toSource(offsetIn(text, line, column)) : offsetIn(text, line, column));
    return { text: text !== source ? back(text) : undefined, base: source, baseText: text, edits: lineEdits(source, text), machines, guards: guardLines, refused: [], map, sourceAt, ...report };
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
