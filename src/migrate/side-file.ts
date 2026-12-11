/**
 * The saved views of the editor's diagram side file (ADR 0030, docs/MIGRATION_0_5.md): where the side file of a source
 * lives and how swaml migrate merges saved views into its text. Portable: no host I/O; the host reads the file, calls
 * sideFileWithViews and writes the text it returns.
 *
 * A side file is the editor's JSON for one source (`<root>/.vscode/swaml/diagrams/<source path>.json`). It holds the
 * presentation of the source's diagrams under anchors (a saved view's presentation under `@view:<package>::<name>`) and,
 * from version 13, its saved views under `views` (spec/saved-view.schema.json). The merge:
 *
 * - no file: a new file {version 13, structuredDefaults "inherited", anchors {}, views}, as the editor creates one;
 * - version 12: version becomes 13 (12 and 13 differ only by views), views are added;
 * - version 1 to 11, or no version (read as 1): the version is kept and views are added; the editor migrates the anchors
 *   of such a file when it next writes it and then writes 13 (views are read at every version);
 * - version above 13 (a newer editor), text that is not a JSON object, or a views member that is not an array: refused;
 * - every other key and every anchor is kept as it is, in its order; a saved view with the package and name of a new one
 *   is replaced in place (a view with another schema version under that identity is refused), others are kept.
 */
import { SAVED_VIEW_SCHEMA, type SavedView } from '../language/presentation.js';

/**
 * The folder of the side files below the side-file root: the folder the editor keeps diagram presentation in. It is the
 * one place the language repository names that folder (scripts/public-content-rules.mjs allows exactly this path).
 */
export const SIDE_FILE_FOLDER = '.vscode/swaml/diagrams';
/**
 * The marker of a side-file root: the swaml folder of the editor that holds SIDE_FILE_FOLDER, where the editor already
 * keeps presentation for that folder. Without it the root is the repository root (review G3: the editor finds side files
 * from its workspace folder, so no other marker is read). The marker is derived from SIDE_FILE_FOLDER on purpose: the one
 * path that names the editor's folder is the literal above, which the public-content rule allows exactly, and the marker
 * follows from it, so no second literal is needed (approver, 11 Dec 2026).
 */
export const SIDE_FILE_ROOT_MARKERS: readonly string[] = [SIDE_FILE_FOLDER.split('/').slice(0, 2).join('/')];
/** The side-file version that holds saved views. */
export const SIDE_FILE_VERSION = 13;
/** The path of the side file of a source, relative to the side-file root (the source path relative to the same root). */
export function sideFilePath(sourceRelPath: string): string {
    return `${SIDE_FILE_FOLDER}/${sourceRelPath.replace(/\\/g, '/').replace(/^\/+/, '')}.json`;
}
/** The text of a side file with saved views merged in, or why the merge is refused. */
export type SideFileUpdate =
    | { ok: true; text: string; created: boolean; version: { before?: number; after?: number }; added: string[]; replaced: string[] }
    | { ok: false; reason: string };
const identityOf = (v: { package?: unknown; name?: unknown }) => `${String(v.package)}::${String(v.name)}`;
/**
 * Merges saved views into the text of a side file (undefined when there is none yet). The result is the JSON text the
 * editor writes: two-space indentation and a final line end.
 */
export function sideFileWithViews(existing: string | undefined, views: readonly SavedView[]): SideFileUpdate {
    const entries = views.map(v => ({ ...v, schema: SAVED_VIEW_SCHEMA }));
    if (existing === undefined || !existing.trim()) {
        const file = { version: SIDE_FILE_VERSION, structuredDefaults: 'inherited', anchors: {}, views: entries };
        return { ok: true, text: JSON.stringify(file, null, 2) + '\n', created: true, version: { after: SIDE_FILE_VERSION }, added: entries.map(identityOf), replaced: [] };
    }
    let file: unknown;
    try {
        file = JSON.parse(existing);
    }
    catch (e) {
        return { ok: false, reason: `it is not valid JSON (${(e as Error).message})` };
    }
    if (!file || typeof file !== 'object' || Array.isArray(file))
        return { ok: false, reason: 'it is not a JSON object' };
    const record = file as Record<string, unknown>, before = typeof record.version === 'number' ? record.version : undefined;
    if (before !== undefined && before > SIDE_FILE_VERSION)
        return { ok: false, reason: `it has version ${before}, written by a newer editor; this swaml writes version ${SIDE_FILE_VERSION} and older files only` };
    if (record.views !== undefined && !Array.isArray(record.views))
        return { ok: false, reason: 'its views member is not a JSON array' };
    const list = [...(record.views as unknown[] | undefined) ?? []], added: string[] = [], replaced: string[] = [];
    for (const entry of entries) {
        const id = identityOf(entry), at = list.findIndex(v => !!v && typeof v === 'object' && identityOf(v as Record<string, unknown>) === id);
        if (at < 0) {
            list.push(entry);
            added.push(id);
            continue;
        }
        const old = list[at] as Record<string, unknown>;
        if (old.schema !== SAVED_VIEW_SCHEMA)
            return { ok: false, reason: `it already holds view ${id} with schema ${JSON.stringify(old.schema)}, which this swaml does not write` };
        list[at] = entry;
        replaced.push(id);
    }
    // A file without a numeric version is read by the editor as version 1, so it keeps that (no version is added).
    const after = before === 12 ? SIDE_FILE_VERSION : before;
    // Keys keep their order; version and views are set where they stand (views is appended when new).
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record))
        next[k] = k === 'version' && after !== undefined ? after : k === 'views' ? list : v;
    if (!('views' in next))
        next.views = list;
    return { ok: true, text: JSON.stringify(next, null, 2) + '\n', created: false, version: { before, after }, added, replaced };
}
