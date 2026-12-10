// The release tag of every published edition, from scripts/release-tags.json, and how to find it in a checkout.
// Every script, test and workflow step that names an edition's tag uses this module instead of building v<edition>.
//
// The releases were renumbered to 0.x on 30 November 2026 (docs/VERSIONING.md). Until the old tags are deleted a
// checkout may hold the 0.x tags, the tags the editions were published under, or both, so a tag is looked up by its
// 0.x name first and by its legacy name second. A name counts only when it reaches the commit the table records: the
// name v0.1.0 first named the prototype and then names 1.0.0, so a stale tag can never select the wrong commit.
// Once the old tags are deleted, remove the legacy names from the table and the legacy lookup below.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const table = JSON.parse(readFileSync(new URL('./release-tags.json', import.meta.url), 'utf8'));

/** Edition (the number its documents carry) to { release, tag, legacy, commit }. */
export const releaseTags = new Map(Object.entries(table.editions));

/**
 * The table entry of an edition. An edition the table does not list is tagged v<release> and has no legacy name. From
 * 0.4 on the edition is the MAJOR.MINOR of its release (docs/RELEASE_NUMBERS.md), so the edition 0.4 is released as
 * 0.4.0, tagged v0.4.0; any other unlisted edition is its own release number.
 */
export function releaseTag(edition) {
    const listed = releaseTags.get(edition);
    if (listed)
        return listed;
    const release = /^0\.\d+$/.test(edition) ? `${edition}.0` : edition;
    return { release, tag: `v${release}`, legacy: null, commit: null };
}

const directory = root => root instanceof URL ? fileURLToPath(root) : root;
function taggedCommit(root, name) {
    try {
        return execFileSync('git', ['rev-parse', '--verify', '--quiet', `refs/tags/${name}^{commit}`],
            { cwd: directory(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { return null; }
}

/**
 * The name of the edition's tag in the checkout at root: the 0.x tag, else the legacy tag, whichever reaches the
 * recorded commit; null when neither does (tags not fetched, or a stale tag of the same name).
 */
export function resolveReleaseTag(root, edition, { tag, legacy, commit } = releaseTag(edition)) {
    // The legacy name is the fallback to remove once the old tags are deleted.
    for (const name of [tag, legacy]) {
        if (!name) continue;
        const found = taggedCommit(root, name);
        if (found && (!commit || found === commit)) return name;
    }
    return null;
}

/** The tag that links to the edition name: the one present in the checkout, else the 0.x tag. */
export function releaseTagName(root, edition) {
    return resolveReleaseTag(root, edition) ?? releaseTag(edition).tag;
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The text without the tag names of these editions, so that a tag such as v0.3.2 in a link does not read as edition 0.3. */
export function withoutReleaseTags(text, editions) {
    const names = editions.flatMap(edition => { const { tag, legacy } = releaseTag(edition); return [tag, legacy]; }).filter(Boolean);
    return names.reduce((rest, name) => rest.replace(new RegExp(`(?<![\\w.])${escape(name)}(?![\\w.])`, 'g'), ''), text);
}
