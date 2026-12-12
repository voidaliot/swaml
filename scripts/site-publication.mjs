// The published edition that the site shows, and its exact files.
// The site reader shows the published book, never the working tree: book sources are read from the edition's tag when
// it is available and always verified against the sha256 digests of the edition's manifest.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releaseTag, resolveReleaseTag } from './release-tags.mjs';
import { editionRank } from '../out/src/language/edition.js';

import { publishedEditions, referenceEditions } from './check-frozen-publications.mjs';

const reference = (root, edition) => new URL(`docs/publications/${edition}.json`, root);
/** Latest reference publication by editionRank, including the historical books. */
export function publishedEdition(root) {
    const editions = [...publishedEditions.keys(), ...referenceEditions.keys()];
    if (!editions.length) throw Error('No published swa.ml edition found.');
    return editions.sort((x, y) => editionRank(x) - editionRank(y)).at(-1);
}

export function readManifest(root, edition) {
    if (referenceEditions.has(edition)) {
        if (!existsSync(reference(root, edition))) throw Error('Missing published reference for ' + edition);
        return JSON.parse(readFileSync(reference(root, edition), 'utf8'));
    }
    return JSON.parse(readFileSync(new URL(`output/pdf/SWAML-${edition}-Specification.manifest.json`, root), 'utf8'));
}

const git = (root, args, encoding) => execFileSync('git', args, { cwd: fileURLToPath(root), encoding, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
/** The edition's release tag present in the checkout (scripts/release-tags.mjs), or null. */
export function hasTag(root, edition) {
    return resolveReleaseTag(root, edition);
}

const tree = (root, ref) => new Set(git(root, ['ls-tree', '-r', '-t', '--name-only', ref], 'utf8').split('\n').filter(Boolean));

/**
 * Every file and directory of the edition tag. Without the tag: for the edition that spec/standard.json selects, which is
 * being released and whose tag is cut from this commit, the tree of HEAD; for an older edition, the manifest's files and
 * their directories.
 */
export function editionTree(root, edition, manifest = readManifest(root, edition)) {
    const tag = hasTag(root, edition);
    if (tag) return { fromTag: true, label: `tag ${tag}`, paths: tree(root, `refs/tags/${tag}`) };
    const standard = JSON.parse(readFileSync(new URL('spec/standard.json', root), 'utf8')).version;
    if (standard === edition) return { fromTag: false, label: `HEAD (tag ${releaseTag(edition).tag} not yet present)`, paths: tree(root, 'HEAD') };
    const paths = new Set();
    for (const { path } of manifest.sources) { const parts = path.split('/'); for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join('/')); }
    return { fromTag: false, label: `the ${edition} manifest (fetch tag ${releaseTag(edition).tag} to check other files)`, paths };
}

const canonical = (path, raw) => /\.(png|ttf)$/.test(path) ? raw : Buffer.from(raw.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');

/** A reader of published files: from the tag when present, else the working tree; manifest sources must match their digest. */
export function publishedReader(root, edition, manifest = readManifest(root, edition)) {
    const digests = new Map(manifest.sources.map(s => [s.path, s.sha256]));
    const tag = hasTag(root, edition);
    return {
        fromTag: Boolean(tag),
        tag,
        bytes(path) {
            const raw = canonical(path, tag ? git(root, ['show', `refs/tags/${tag}:${path}`]) : readFileSync(new URL(path, root)));
            const digest = digests.get(path);
            if (!digest) throw Error(`${path} is not a source of the published ${edition} book`);
            if (createHash('sha256').update(raw).digest('hex') !== digest)
                throw Error(`${path} differs from the published ${edition} book (manifest sha256). The published ${edition} text is frozen; the site shows the published edition.`);
            return raw;
        },
        text(path) { return this.bytes(path).toString('utf8'); },
    };
}
