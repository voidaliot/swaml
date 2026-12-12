import { access, constants, mkdir, readFile, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { declaresViewsPackage, migrateFile, schedulingNotesOf, validateMigrated, type FileMigration } from '../migrate/tools.js';
import { SIDE_FILE_ROOT_MARKERS, sideFilePath, sideFileWithViews } from '../migrate/side-file.js';
import { withoutLanguageVersion } from './options.js';

export const MIGRATE_USAGE = 'swaml migrate [--write] [--from 0.4] [--side-file-root directory] file.swaml|directory [more files or directories...]';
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

// Convert 0.4 views only. Reject retired options before reading or writing a file.
export async function migrateCommand(args: string[]): Promise<number> {
    let paths: string[], write = false, from: string | undefined, rootOption: string | undefined;
    try {
        const rest = withoutLanguageVersion(args);
        paths = [];
        for (let i = 0; i < rest.length; i++) {
            const a = rest[i];
            if (a === '--write')
                write = true;
            else if (a === '--from' || a.startsWith('--from=')) {
                if (from)
                    throw new Error('--from may be given only once');
                const value = a === '--from' ? rest[++i] : a.slice('--from='.length);
                if (value !== '0.4')
                    throw new Error('--from takes 0.4 only. For older models use the 0.5.0 release first.');
                from = value;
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
    const declaresViews = await declaresViewsPackage(sources.values());
    for (const file of files)
        results.set(file, await migrateFile(sources.get(file)!, declaresViews));
    const shown = (file: string) => relative(process.cwd(), file).split(sep).join('/') || file;
    console.log('Reading the files as swa.ml 0.4 (views only).');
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
            console.log(`${shown(file)}: no 0.4 views to extract. Validate time values separately for 0.7.`);
        if (r.text === undefined)
            continue;
        const removed = (kind: string) => (r.removedViews ?? []).filter(x => x.kind === kind).length;
        const parts = [
            removed('view') ? `${removed('view')} view(s) moved to the side file` : '', removed('import') ? `${removed('import')} import(s) of Swaml::Views removed` : '', removed('viewDef') ? `${removed('viewDef')} view def(s) removed` : ''].filter(x => x);
        console.log(`${shown(file)}: ${parts.join(' and ')}`);
        for (const x of r.removedViews ?? [])
            console.log(`  ${x.line}:${x.column} ${x.kind === 'view' ? `view ${x.package}::${x.name} -> saved view in the side file` : x.kind === 'viewDef' ? `view def ${x.package}::${x.name} removed (0.5 has no view definitions)` : 'import Swaml::Views; removed'}`);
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
                console.log(`${shown(file)}: the migrated text does not validate, nothing written (positions of the file)\n  ${errors.get(file)!.join('\n  ')}`);
            }
    }
    // ADR 0031 (approver rulings on review H4 and S4): every Core where 0.5 can preempt and 0.4 could not, and every loop of
    // a parallel part that waits for a sibling part without letting it run on a Task (SCH-D01), is noted for every file
    // given, also one with nothing to rewrite; migrate never adds the keeping line or rewrites the loop itself.
    {
        const texts = new Map(files.map(f => [f, results.get(f)!.text ?? sources.get(f)!]));
        const notes = await schedulingNotesOf(texts, new Map(migrated.map(f => [f, results.get(f)!.sourceAt])), shown);
        for (const file of files) {
            for (const n of notes.get(file) ?? [])
                console.log(`${shown(file)}:${n.line}:${n.column} note: ${n.message}`);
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
    // swaml migrate writes every file or none (review m8), and validates the files given as one workspace (review E-1).
    if (failed)
        console.log(`No file written: swaml migrate writes every file given or none. That holds for side files too. Fix the reasons above (or the source) and run swaml migrate again, or leave out the files refused. Files that are separate models, such as the steps of a tutorial that each declare the same package, are migrated one at a time, since the files given are validated as one workspace.`);
    else if (write)
        console.log(`Migrated ${migrated.length} file(s)${sideFiles.length ? ` and wrote ${sideFiles.length} side file(s)` : ''}; ${nothing} file(s) had nothing to migrate.`);
    else
        console.log(`Dry run: ${migrated.length} file(s)${sideFiles.length ? ` and ${sideFiles.length} side file(s)` : ''} would change, ${nothing} file(s) have nothing to migrate; nothing written (run again with --write).`);
    return failed ? 1 : 0;
}
