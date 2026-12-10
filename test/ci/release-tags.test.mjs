// The edition-to-tag table (scripts/release-tags.json) and its lookup, which must work while the releases are renumbered:
// with the tags the editions were published under, with the 0.x tags, and with both.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { publishedEditions } from '../../scripts/check-frozen-publications.mjs';
import { releaseTag, releaseTagName, releaseTags, resolveReleaseTag, withoutReleaseTags } from '../../scripts/release-tags.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));

test('the table lists every published edition once, with distinct tags and full commits', () => {
    // From 0.4 an edition is the MAJOR.MINOR of its release and has no row: the edition 0.4 is tagged v0.4.0 (releaseTag below).
    const numbered = edition => /^0\.\d+$/u.test(edition);
    assert.deepEqual([...releaseTags.keys()], [...publishedEditions.keys()].filter(edition => !numbered(edition)));
    for (const edition of [...publishedEditions.keys()].filter(numbered))
        assert.deepEqual(releaseTag(edition), { release: `${edition}.0`, tag: `v${edition}.0`, legacy: null, commit: null }, edition);
    const tags = [...releaseTags.values()].map(e => e.tag), legacy = [...releaseTags.values()].map(e => e.legacy);
    assert.equal(new Set(tags).size, tags.length);
    assert.equal(new Set(legacy).size, legacy.length);
    for (const [edition, { release, tag, legacy: old, commit }] of releaseTags) {
        assert.match(commit, /^[0-9a-f]{40}$/, edition);
        assert.equal(old, `v${edition}`, edition);
        assert.equal(tag, release === null ? `archive/v${edition}` : `v${release}`, edition);
        if (release !== null) assert.match(release, /^0\.[1-3]\.\d$/, edition);
    }
    // A 0.x name that was another edition's tag must name a different commit, which the lookup checks.
    for (const [edition, { tag, commit }] of releaseTags)
        for (const [other, entry] of releaseTags) if (other !== edition && entry.legacy === tag) assert.notEqual(entry.commit, commit);
    assert.deepEqual(releaseTag('0.4.0'), { release: '0.4.0', tag: 'v0.4.0', legacy: null, commit: null });
    // From 0.4 the edition is the MAJOR.MINOR of its release: the edition 0.4 is release 0.4.0 (docs/RELEASE_NUMBERS.md).
    assert.deepEqual(releaseTag('0.4'), { release: '0.4.0', tag: 'v0.4.0', legacy: null, commit: null });
    // releaseTag is keyed by edition (the number documents carry), not by release. A patch release such as 0.3.3 has no
    // edition of its own and no row, so its number as a key falls through to v0.3.3; the 3.2 documents keep the 0.3.2 tag.
    // No edition key may read as a 0.x release number other than the prototype 0.1.0, or this fallthrough would mislead.
    assert.deepEqual([...releaseTags.keys()].filter(edition => edition.startsWith('0.')), ['0.1.0']);
    assert.deepEqual(releaseTag('0.3.3'), { release: '0.3.3', tag: 'v0.3.3', legacy: null, commit: null });
    assert.equal(releaseTag('3.2').tag, 'v0.3.2');
});

test('every release tag present in this checkout reaches the commit the table records', t => {
    const commit = name => { try { return execFileSync('git', ['-C', repository, 'rev-parse', '--verify', '--quiet', `refs/tags/${name}^{commit}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
    // A name reaches the commit of an edition that the table gives it: v0.1.0 is the prototype's before the renumbering
    // and 1.0.0's after it; every other name belongs to one edition.
    const owners = new Map();
    for (const entry of releaseTags.values()) for (const name of [entry.tag, entry.legacy]) owners.set(name, [...owners.get(name) ?? [], entry.commit]);
    let present = 0;
    for (const [name, commits] of owners) {
        const found = commit(name);
        if (!found) continue;
        present++;
        assert.ok(commits.includes(found), `${name} reaches ${found}, not ${commits.join(' or ')}`);
    }
    if (!present) t.skip('No release tags are available locally; fetch them to compare the table');
});

async function repositoryWithCommits(t, count) {
    const parent = resolve(tmpdir()), root = await mkdtemp(join(parent, 'swaml-tags-'));
    t.after(async () => { assert.equal(dirname(root), parent); assert.ok(basename(root).startsWith('swaml-tags-')); await rm(root, { recursive: true, force: true }); });
    const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', '-c', 'core.hooksPath=', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    git('init', '-q');
    const commits = [];
    for (let i = 0; i < count; i++) { await writeFile(join(root, 'file'), String(i)); git('add', '-A'); git('commit', '-q', '-m', String(i)); commits.push(git('rev-parse', 'HEAD')); }
    return { root, git, commits };
}

test('the lookup finds the legacy tag, the 0.x tag or both, and never a reused name at another commit', async t => {
    const { root, git, commits: [prototype, first, second] } = await repositoryWithCommits(t, 3);
    const entries = {
        '0.1.0': { tag: 'archive/v0.1.0', legacy: 'v0.1.0', commit: prototype },
        '1.0.0': { tag: 'v0.1.0', legacy: 'v1.0.0', commit: first },
        '2.0.0': { tag: 'v0.2.0', legacy: 'v2.0.0', commit: second },
    };
    const lookup = () => Object.fromEntries(Object.entries(entries).map(([edition, entry]) => [edition, resolveReleaseTag(root, edition, entry)]));
    assert.deepEqual(lookup(), { '0.1.0': null, '1.0.0': null, '2.0.0': null });
    // Before: the published tags, annotated and lightweight.
    git('tag', 'v0.1.0', prototype); git('tag', '-a', '-m', '1.0.0', 'v1.0.0', first); git('tag', 'v2.0.0', second);
    assert.deepEqual(lookup(), { '0.1.0': 'v0.1.0', '1.0.0': 'v1.0.0', '2.0.0': 'v2.0.0' });
    // During: the prototype is archived, then v0.1.0 names 1.0.0, while the old tags remain.
    git('tag', 'archive/v0.1.0', prototype);
    assert.deepEqual(lookup(), { '0.1.0': 'archive/v0.1.0', '1.0.0': 'v1.0.0', '2.0.0': 'v2.0.0' });
    git('tag', '-f', 'v0.1.0', 'v1.0.0'); git('tag', 'v0.2.0', second);
    assert.deepEqual(lookup(), { '0.1.0': 'archive/v0.1.0', '1.0.0': 'v0.1.0', '2.0.0': 'v0.2.0' });
    // After: only the new tags.
    git('tag', '-d', 'v1.0.0'); git('tag', '-d', 'v2.0.0');
    assert.deepEqual(lookup(), { '0.1.0': 'archive/v0.1.0', '1.0.0': 'v0.1.0', '2.0.0': 'v0.2.0' });
    // A clone that still holds the prototype's v0.1.0 and no archive tag finds no tag for 1.0.0, rather than the prototype.
    git('tag', '-d', 'archive/v0.1.0'); git('tag', '-f', 'v0.1.0', prototype);
    assert.deepEqual(lookup(), { '0.1.0': 'v0.1.0', '1.0.0': null, '2.0.0': 'v0.2.0' });
});

test('links name the tag present in the checkout, else the 0.x tag; tag names are not edition numbers', async t => {
    const name = releaseTagName(repository, '3.2');
    assert.ok(['v0.3.2', 'v3.2'].includes(name), name);
    const { root, git, commits: [commit] } = await repositoryWithCommits(t, 1);
    assert.equal(releaseTagName(root, '3.2'), 'v0.3.2');
    git('tag', 'v3.2', commit);
    assert.equal(releaseTagName(root, '3.2'), 'v0.3.2', 'a v3.2 tag at another commit is not the 3.2 release');
    assert.equal(withoutReleaseTags('blob/v0.3.2/x "v3.2" swa.ml 3.1 v0.3.20', ['3.2']), 'blob//x "" swa.ml 3.1 v0.3.20');
});
