import { access, constants, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { migrateFile, schedulingNotesOf, validateMigrated, type FileMigration, type SourceEdition } from '../migrate/tools.js';
import { parser3_2 } from '../migrate/edition-0-4.js';
import { SIDE_FILE_ROOT_MARKERS, sideFilePath, sideFileWithViews } from '../migrate/side-file.js';
import { withoutLanguageVersion } from './options.js';

export const MIGRATE_USAGE = 'swaml migrate [--write] [--allow-timer-ties] [--from 0.4|3.2] [--side-file-root directory] file.swaml|directory [more files or directories...]';
/** Directories a directory walk never enters. */
const SKIPPED = new Set(['node_modules', 'out', '.git']);

async function swamlFiles(path: string): Promise<string[]> {
    const info = await stat(path);
    if (!info.isDirectory())
        return [path];
    const out: string[] = [];
    for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
        if (entry.isDirectory() && !SKIPPED.has(entry.name) && !entry.name.startsWith('.'))
            out.push(...await swamlFiles(join(path, entry.name)));
        else if (entry.isFile() && entry.name.endsWith('.swaml'))
            out.push(join(path, entry.name));
    }
    return out;
}

/** Why a side-file root was chosen (VEW-M03): migrate prints it with the root. */
export type SideFileRootReason = 'option' | 'marker' | 'repository' | 'given';
/** True when path is folder or below it. */
function isWithin(path: string, folder: string): boolean {
    const r = relative(folder, path);
    return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}
/**
 * The side-file root of a source (VEW-M03, approver ruling on review G3): the nearest folder, from the source's own up to
 * the root of its git repository, that holds SIDE_FILE_ROOT_MARKERS (the editor's swaml folder, where the editor already
 * keeps this folder's presentation), else the repository root. It is never above the repository root, so migrate never
 * writes outside the repository. Outside a repository the search stops at the folder given on the command line (given:
 * the directory named, or the folder of the file named), and that folder is the root when no folder up to it holds the
 * marker. option, when set (--side-file-root), is the root, and the source must be below it.
 */
export function sideFileRoot(source: string, given?: string, option?: string): { root: string; reason: SideFileRootReason } | { root?: undefined; problem: string } {
    const start = dirname(resolve(source));
    if (option !== undefined) {
        const root = resolve(option);
        return isWithin(start, root) ? { root, reason: 'option' } : { problem: `it is not below the side-file root ${root} (--side-file-root)` };
    }
    let repository: string | undefined;
    for (let dir = start; ; dir = dirname(dir)) {
        if (existsSync(join(dir, '.git'))) {
            repository = dir;
            break;
        }
        if (dirname(dir) === dir)
            break;
    }
    const folder = given === undefined ? start : resolve(given);
    const bound = repository ?? (isWithin(start, folder) ? folder : start);
    for (let dir = start; ; dir = dirname(dir)) {
        if (SIDE_FILE_ROOT_MARKERS.some(marker => existsSync(join(dir, ...marker.split('/')))))
            return { root: dir, reason: 'marker' };
        if (dir === bound || dirname(dir) === dir)
            break;
    }
    return { root: bound, reason: repository ? 'repository' : 'given' };
}
/**
 * Whether git ignores a path (false when git or a repository is missing). git runs in the side-file root, which exists,
 * because the side file and its folders may not exist yet (review G1).
 */
function ignoredByGit(path: string, root: string): boolean {
    try {
        execFileSync('git', ['check-ignore', '-q', '--', path], { cwd: root, stdio: 'ignore' });
        return true;
    }
    catch {
        return false;
    }
}

/**
 * Writes every file or none (review m8): each existing target must be writable, each new text is written to a temporary
 * file beside it (a new file's directory is made first), then the temporary files replace the targets; a failure removes
 * the temporary files, puts back the targets already replaced and removes the new files already made. original is
 * undefined for a new file. Returns undefined on success, else what failed.
 */
async function writeAll(files: [string, string, string | undefined][]): Promise<string | undefined> {
    const temporary = (file: string) => `${file}.swaml-migrate.tmp`;
    const written: string[] = [], replaced: [string, string | undefined][] = [], made: string[] = [];
    try {
        for (const [file, , original] of files)
            if (original !== undefined)
                await access(file, constants.W_OK);
            else {
                // The first folder mkdir made, if any: on a failure it goes again with everything below it (review G4).
                const first = await mkdir(dirname(file), { recursive: true });
                if (first)
                    made.push(first);
            }
        for (const [file, text] of files) {
            await writeFile(temporary(file), text, 'utf8');
            written.push(file);
        }
        for (const [file, , original] of files) {
            await rename(temporary(file), file);
            replaced.push([file, original]);
        }
        return undefined;
    }
    catch (error) {
        for (const file of written)
            if (!replaced.some(([f]) => f === file))
                await unlink(temporary(file)).catch(() => undefined);
        for (const [file, original] of replaced)
            await (original === undefined ? unlink(file) : writeFile(file, original, 'utf8')).catch(() => undefined);
        for (const folder of made.reverse())
            await rm(folder, { recursive: true, force: true }).catch(() => undefined);
        return `${(error as NodeJS.ErrnoException).code ?? 'error'} on ${(error as NodeJS.ErrnoException).path ?? 'a file'}: ${(error as Error).message}`;
    }
}

/** The changed lines of one file, old then new, per edit, with 1-based line numbers of the old text. */
function diff(m: FileMigration): string[] {
    const source = m.base!, out: string[] = [];
    for (const e of m.edits) {
        out.push(`@@ line ${source.slice(0, e.start).split('\n').length} @@`);
        if (e.end > e.start)
            out.push(...source.slice(e.start, e.end).replace(/\n$/, '').split('\n').map(l => `-${l}`));
        if (e.text)
            out.push(...e.text.replace(/\n$/, '').split('\n').map(l => `+${l}`));
    }
    return out;
}

// A 3.2 file with nothing to migrate keeps its text: a state in it with nothing to look at rests from 0.4 on (review nit 3).
const RESTING = 'A file left as it is gets no exit;: a state in it with nothing to look at rests from 0.4 on (SW2024), and its quick fix writes exit;.';
const EDITIONS: readonly SourceEdition[] = ['0.4', '3.2'];

/**
 * swaml migrate: rewrites sources to swa.ml 0.5 (docs/MIGRATION_0_5.md), for the given files and every .swaml file below
 * the given directories. A run reads every file as one source edition (VEW-M02): 0.4 by default, or 3.2 with --from 3.2
 * (the sources of release 0.3.3 and older; first to 0.4 as release 0.4.0 does, docs/MIGRATION_0_4.md: 2.2 state machines
 * as states in the flow, release guards written when (g) as if (g), the 3.2 forms 0.4 removes and exit; in every state
 * 3.2 passed through). With no --from, files that parse only as 3.2 (or 2.2) are read as 3.2, but a run that also holds
 * files that parse as 3.2 and as 0.4 or 0.5 is refused, since such a file means another thing in each edition: pass
 * --from. Every run prints the edition it reads. From 0.4 to 0.5 the views leave the sources: each view is written as a
 * saved view into the side file of its source (side-file.ts), at the side-file root (sideFileRoot: --side-file-root when
 * given, else the nearest folder holding the editor's swaml folder, never above the git repository's root, outside a
 * repository never above the folder given); every root is printed with why it was chosen, and every side file, with a
 * warning when git ignores it (commit it, or the views are lost to others). A file that is already 0.5 is left as it is. A dry run by default: it prints what would change and writes
 * nothing; --write writes the files and side files. Every migrated file is validated with the current language as one
 * workspace with the other files given; a file that is refused (with the reason and its line:column), does not validate
 * (with positions of the file) or whose side file cannot take its views is reported, and then nothing is written at all:
 * every file or none, side files included. Files that are separate models are migrated one at a time. Exit codes: 0 when
 * every file migrates or has nothing to migrate, 1 on a refusal or a migrated file with errors, 2 on a usage error or a
 * file that cannot be read.
 */
export async function migrateCommand(args: string[]): Promise<number> {
    let paths: string[], write = false, allowTimerTies = false, from: SourceEdition | undefined, rootOption: string | undefined;
    try {
        const rest = withoutLanguageVersion(args);
        paths = [];
        for (let i = 0; i < rest.length; i++) {
            const a = rest[i];
            if (a === '--allow-timer-ties') { allowTimerTies = true; continue; }
            if (a === '--write')
                write = true;
            else if (a === '--from' || a.startsWith('--from=')) {
                if (from)
                    throw new Error('--from may be given only once');
                const value = a === '--from' ? rest[++i] : a.slice('--from='.length);
                if (!EDITIONS.includes(value as SourceEdition))
                    throw new Error(`--from takes 0.4 or 3.2 (the sources of release 0.3.3 and older), not ${value ?? '(missing)'}`);
                from = value as SourceEdition;
            }
            else if (a === '--side-file-root' || a.startsWith('--side-file-root=')) {
                if (rootOption !== undefined)
                    throw new Error('--side-file-root may be given only once');
                const value = a === '--side-file-root' ? rest[++i] : a.slice('--side-file-root='.length);
                if (!value || !existsSync(value) || !statSync(value).isDirectory())
                    throw new Error(`--side-file-root takes an existing directory, not ${value || '(missing)'}`);
                rootOption = value;
            }
            else if (a.startsWith('-'))
                throw new Error(`Unknown option ${a}`);
            else
                paths.push(a);
        }
    }
    catch (error) {
        console.error(`${String(error)}\nUsage: ${MIGRATE_USAGE}`);
        return 2;
    }
    if (!paths.length) {
        console.error(`Usage: ${MIGRATE_USAGE}`);
        return 2;
    }
    // given: the folder each file was given with (the directory named, or the folder of the file named), where the search
    // for a side-file root stops outside a git repository (VEW-M03).
    const files: string[] = [], seen = new Set<string>(), given = new Map<string, string>();
    try {
        for (const p of paths) {
            const path = resolve(p), folder = (await stat(path)).isDirectory() ? path : dirname(path);
            for (const f of await swamlFiles(path)) {
                // One file named in two spellings (case on Windows, links) is migrated once (review m10).
                const real = realpathSync.native(f);
                if (!seen.has(real)) {
                    seen.add(real);
                    files.push(f);
                    given.set(f, folder);
                }
            }
        }
    }
    catch (error) {
        console.error(String(error));
        return 2;
    }
    const sources = new Map<string, string>(), results = new Map<string, FileMigration>();
    for (const file of files) {
        try {
            sources.set(file, await readFile(file, 'utf8'));
        }
        catch (error) {
            console.error(String(error));
            return 2;
        }
    }
    // Each file is migrated with the others of the run, where a region's operation may find what it calls (review E-3).
    const options = { allowTimerTies, peers: new Map() };
    for (const file of files)
        results.set(file, await migrateFile(sources.get(file)!, files.filter(f => f !== file).map(f => sources.get(f)!), from, options));
    const shown = (file: string) => relative(process.cwd(), file).split(sep).join('/') || file;
    // A run is one source edition (VEW-M02): with no --from, files read as 3.2 (or 2.2) beside files that were read as 0.4
    // or 0.5 but whose migration as 3.2 sources gives another result are refused as a whole, since such a file means
    // another thing in each edition. A file that both readings migrate alike (or leave alike) is no reason to refuse.
    const old = [...results].filter(([, r]) => r.edition === '3.2' || r.edition === '2.2').map(([f]) => f);
    if (!from && old.length) {
        const parse3_2 = await parser3_2(), ambiguous: string[] = [];
        const outcome = (r: FileMigration, source: string) => JSON.stringify([r.text ?? source, r.views ?? [], r.refused?.length ?? 0]);
        for (const [f, r] of results) {
            const source = sources.get(f)!;
            if (!(r.edition === '0.4' || r.current) || (p => p.lexerErrors.length || p.parserErrors.length)(parse3_2(source.replace(/\r\n/g, '\n'))))
                continue;
            const as32 = await migrateFile(source, files.filter(x => x !== f).map(x => sources.get(x)!), '3.2');
            if (outcome(as32, source) !== outcome(r, source))
                ambiguous.push(f);
        }
        if (ambiguous.length) {
            console.log(`Reading the files as: no single edition. ${old.length} file(s) parse only as swa.ml 3.2 or 2.2 (${old.slice(0, 3).map(shown).join(', ')}${old.length > 3 ? ', ...' : ''}), while ${ambiguous.length} file(s) also parse as 0.4 or 0.5 (${ambiguous.slice(0, 3).map(shown).join(', ')}${ambiguous.length > 3 ? ', ...' : ''}), and such a file means another thing in each edition (a state with nothing to look at passes through in 3.2 and rests from 0.4 on).`);
            console.log('No file written: a run of swaml migrate reads one source edition. Pass --from 3.2 when the files are sources of release 0.3.3 or older, or --from 0.4 when they are 0.4 sources (then a file that does not parse as 0.4 is refused).');
            return 1;
        }
    }
    const edition = from ?? (old.length ? '3.2' : '0.4');
    console.log(from === '3.2' ? 'Reading the files as swa.ml 3.2 (--from 3.2, the sources of release 0.3.3 and older; 2.2 state machines too): first to 0.4, then to 0.5.'
        : from === '0.4' ? 'Reading the files as swa.ml 0.4 (--from 0.4).'
            : old.length ? 'Reading the files as swa.ml 3.2: they do not parse as 0.4 (pass --from 3.2 to say so): first to 0.4, then to 0.5.'
                : 'Reading the files as swa.ml 0.4 (the default; pass --from 3.2 for the sources of release 0.3.3 and older).');
    let failed = false;
    const migrated = [...results].filter(([, r]) => r.text !== undefined).map(([f]) => f);
    for (const [file, r] of results) {
        if (r.refused.length) {
            failed = true;
            for (const x of r.refused)
                console.log(`${shown(file)}:${x.line}:${x.column} refused: ${x.reason}`);
            continue;
        }
        if (r.current)
            console.log(`${shown(file)}: already swa.ml 0.5 (it parses as 0.5${from === '3.2' ? ' and not as 3.2' : ''}), nothing to migrate`);
        if (r.text === undefined)
            continue;
        const counts = new Map<string, number>();
        for (const f of r.forms ?? [])
            counts.set(f.form, (counts.get(f.form) ?? 0) + 1);
        const forms = [...counts].map(([form, n]) => `${form} x${n}`).join(', ');
        const removed = (kind: string) => (r.removedViews ?? []).filter(x => x.kind === kind).length;
        const parts = [r.machines.length ? `${r.machines.length} state machine(s)` : '', r.guards.length ? `${r.guards.length} release guard(s) when -> if` : '',
            forms ? `3.2 forms rewritten (${forms})` : '', r.exits?.length ? `exit; added to ${r.exits.length} state(s)` : '',
            removed('view') ? `${removed('view')} view(s) moved to the side file` : '', removed('import') ? `${removed('import')} import(s) of Swaml::Views removed` : '', removed('viewDef') ? `${removed('viewDef')} view def(s) removed` : ''].filter(x => x);
        console.log(`${shown(file)}: ${parts.join(' and ')}`);
        for (const m of r.machines) {
            console.log(`  ${m.line}:${m.column} ${m.operation}: ${m.states} state(s)`);
            for (const [label, list] of [['removed transitions (never taken in 2.2)', m.removedTransitions], ['removed timers (never taken in 2.2)', m.removedTimers], ['renamed bindings', m.renamedBindings], ['exit actions copied into leaving blocks', m.copiedExits], ['notes', m.notes]] as const)
                if (list.length)
                    console.log(`    ${label}: ${list.join('; ')}`);
        }
        for (const g of r.guards)
            console.log(`  ${g.line}:${g.column} release guard when (…) -> if (…)`);
        // 0.4 (docs/MIGRATION_0_4.md): every exit; added and every region rewritten is listed with its state, so a change of
        // meaning is never silent. In a 2.2 file, the positions are those of the 3.0 text its machines became.
        const where = r.positions === '3.0' ? ' (in the 3.0 text of its machines)' : '';
        for (const x of r.exits ?? [])
            console.log(`  ${x.line}:${x.column}${where} ${x.operation}: state ${x.state} gets exit; (3.2 passed through it, 0.4 would rest there)`);
        for (const x of r.regions ?? []) {
            console.log(`  ${x.line}:${x.column}${where} ${x.operation}: interruptible region -> ${x.states.length ? `state ${x.states.join(', ')}` : 'its statements (it never waited, so its handler never ran)'}`);
            if (x.note)
                console.log(`    note: ${x.note}`);
        }
        for (const x of r.removedViews ?? [])
            console.log(`  ${x.line}:${x.column}${where} ${x.kind === 'view' ? `view ${x.package}::${x.name} -> saved view in the side file` : x.kind === 'viewDef' ? `view def ${x.package}::${x.name} removed (0.5 has no view definitions)` : 'import Swaml::Views; removed'}`);
        if (!write)
            for (const line of diff(r))
                console.log(`    ${line}`);
    }
    // Nothing is written unless every migrated file validates as part of the workspace given.
    if (migrated.length) {
        const texts = new Map(files.map(f => [f, results.get(f)!.text ?? sources.get(f)!]));
        const errors = await validateMigrated(texts, new Map(migrated.map(f => [f, results.get(f)!.sourceAt])));
        for (const file of migrated)
            if (errors.get(file)!.length) {
                failed = true;
                const where = results.get(file)!.positions === '3.0' ? ' (positions of the 3.0 text its machines became)' : ' (positions of the file)';
                console.log(`${shown(file)}: the migrated text does not validate, nothing written${where}\n  ${errors.get(file)!.join('\n  ')}`);
            }
    }
    // ADR 0031 (approver rulings on review H4 and S4): every Core where 0.5 can preempt and 0.4 could not, and every loop of
    // a parallel part that waits for a sibling part without letting it run on a Task (SCH-D01), is noted for every file
    // given, also one with nothing to rewrite; migrate never adds the keeping line or rewrites the loop itself.
    {
        const texts = new Map(files.map(f => [f, results.get(f)!.text ?? sources.get(f)!]));
        // A line a note names in a 2.2 file is a line of the 3.0 text its machines became, and the note says so.
        const named = (file: string) => results.get(file)!.positions === '3.0' ? `${shown(file)}, in the 3.0 text its machines became` : shown(file);
        const notes = await schedulingNotesOf(texts, new Map(migrated.map(f => [f, results.get(f)!.sourceAt])), named);
        for (const file of files) {
            // In a 2.2 file, the positions are those of the 3.0 text its machines became (as for the exits above).
            const where = results.get(file)!.positions === '3.0' ? ' (positions of the 3.0 text its machines became)' : '';
            for (const n of notes.get(file) ?? [])
                console.log(`${shown(file)}:${n.line}:${n.column}${where} note: ${n.message}`);
        }
    }
    // The side files (VEW-M03): one per source with views, merged into the file the editor already keeps.
    const sideFiles: [string, string, string | undefined][] = [], roots = new Set<string>();
    const why = (reason: SideFileRootReason, file: string) => reason === 'option' ? 'named with --side-file-root'
        : reason === 'marker' ? `the nearest folder of ${shown(file)} that holds the editor's swaml folder (${SIDE_FILE_ROOT_MARKERS[0]})`
            : reason === 'repository' ? `the root of the git repository of ${shown(file)}, since no folder between them holds the editor's swaml folder`
                : `${shown(file)} is in no git repository, so the folder it was given with`;
    for (const file of migrated) {
        const views = results.get(file)!.views ?? [];
        if (!views.length)
            continue;
        const found = sideFileRoot(file, given.get(file), rootOption);
        if (found.root === undefined) {
            failed = true;
            console.log(`${shown(file)}: its views have no side file: ${found.problem}; nothing written`);
            continue;
        }
        const root = found.root, target = join(root, sideFilePath(relative(root, file)));
        // Every root is printed once, with why it was chosen (VEW-M03); the editor reads the side files below the folder it
        // opens, so this root is the folder to open (docs/MIGRATION_0_5.md).
        if (!roots.has(root)) {
            roots.add(root);
            console.log(`Side-file root ${root}: ${why(found.reason, file)}. The editor reads these side files when this folder is the workspace folder it opens.`);
        }
        let existing: string | undefined;
        try {
            existing = existsSync(target) ? await readFile(target, 'utf8') : undefined;
        }
        catch (error) {
            console.error(String(error));
            return 2;
        }
        const update = sideFileWithViews(existing, views);
        if (!update.ok) {
            failed = true;
            console.log(`${shown(target)}: the side file of ${shown(file)} cannot take its views: ${update.reason}; nothing written`);
            continue;
        }
        sideFiles.push([target, update.text, existing]);
        const version = update.created ? `a new file, version ${update.version.after}` : update.version.before === update.version.after ? `version ${update.version.before ?? 'absent (read as 1)'} kept` : `version ${update.version.before} -> ${update.version.after}`;
        console.log(`${shown(target)}: ${write ? 'writes' : 'would write'} ${views.length} saved view(s) of ${shown(file)} (${version}${update.replaced.length ? `; replaces ${update.replaced.join(', ')}` : ''})`);
        if (ignoredByGit(target, root))
            console.log(`  warning: git ignores ${shown(target)}; commit it (git add -f), or the views of ${shown(file)} are lost to everyone else`);
    }
    if (write && !failed) {
        const problem = await writeAll([...migrated.map(file => [file, results.get(file)!.text!, sources.get(file)!] as [string, string, string]), ...sideFiles]);
        if (problem) {
            console.log(`No file written: ${problem}`);
            return 2;
        }
    }
    const nothing = files.length - migrated.length - [...results.values()].filter(r => r.refused.length).length;
    const resting = nothing && edition === '3.2' ? ` ${RESTING}` : '';
    // swaml migrate writes every file or none (review m8), and validates the files given as one workspace (review E-1).
    if (failed)
        console.log(`No file written: swaml migrate writes every file given or none. That holds for side files too. Fix the reasons above (or the source) and run swaml migrate again, or leave out the files refused. Files that are separate models, such as the steps of a tutorial that each declare the same package, are migrated one at a time, since the files given are validated as one workspace.`);
    else if (write)
        console.log(`Migrated ${migrated.length} file(s)${sideFiles.length ? ` and wrote ${sideFiles.length} side file(s)` : ''}; ${nothing} file(s) had nothing to migrate.${resting}`);
    else
        console.log(`Dry run: ${migrated.length} file(s)${sideFiles.length ? ` and ${sideFiles.length} side file(s)` : ''} would change, ${nothing} file(s) have nothing to migrate; nothing written (run again with --write).${resting}`);
    return failed ? 1 : 0;
}
