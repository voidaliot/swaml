// The release on merge (.github/workflows/release.yml, scripts/release-on-main.mjs): which commit releases which
// version, when nothing is released, how the notes read on the release page, and the workflow's own boundaries.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { changelogDate, decide, evaluate, findReleaseCommit, lastCommitOfVersion, olderThan, onFirstParentHistory, pinsEdition, previousVersion,
    previousVersionWarning, releaseBody, releasePlan, ReleaseError, workflowTokenCanTag }
    from '../../scripts/release-on-main.mjs';
import { releaseTag } from '../../scripts/release-tags.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const workflow = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');
const publication = readFileSync(new URL('../../.github/workflows/release-checks.yml', import.meta.url), 'utf8');

test('a minor release publishes its edition, a patch release only its notes', () => {
    assert.deepEqual(releasePlan('0.4.0'), {
        version: '0.4.0', tag: 'v0.4.0', edition: '0.4', notes: 'docs/RELEASE_0_4_0.md', publication: true,
        assets: ['output/pdf/SWAML-0.4-Specification.pdf', 'output/pdf/SWAML-0.4-Specification.manifest.json',
            'output/pdf/SWAML-0.4-Specification.sha256', 'docs/SWAML-0.4-Reference.md'],
        releaseFiles: ['docs/RELEASE_0_4_0.md', 'output/pdf/SWAML-0.4-Specification.pdf', 'output/pdf/SWAML-0.4-Specification.manifest.json',
            'output/pdf/SWAML-0.4-Specification.sha256', 'docs/SWAML-0.4-Reference.md'],
    });
    const patch = releasePlan('0.4.12');
    assert.equal(patch.publication, false);
    assert.deepEqual(patch.assets, []);
    assert.deepEqual(patch.releaseFiles, ['docs/RELEASE_0_4_12.md']);
    assert.equal(releasePlan('0.10.0').edition, '0.10');
    for (const version of ['0.4', '0.4.0-rc.1', 'v0.4.0', '00.4.0', '', undefined, null])
        assert.throws(() => releasePlan(version), ReleaseError, String(version));
});

test('the version in package.json releases under the tag the site links for its edition', () => {
    const plan = releasePlan(JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version);
    if (plan.publication) assert.equal(releaseTag(plan.edition).tag, plan.tag);
});

test('the pin of an edition is read from the frozen-publication check', () => {
    const module = readFileSync(new URL('../../scripts/check-frozen-publications.mjs', import.meta.url), 'utf8');
    assert.ok(pinsEdition(module, '0.5'));
    assert.ok(pinsEdition(module, '3.2'));
    assert.ok(pinsEdition(module, '2.0.0'));
    assert.ok(!pinsEdition(module, '9.9'));
    assert.ok(!pinsEdition("    ['0.4', {files: same('x')}],\n", '0.4'));
    assert.ok(!pinsEdition("    ['0x4', {pdf: 'x'}],\n", '0.4'));
    assert.ok(!pinsEdition(null, '0.4'));
});

test('the changelog section of the version gives its date', () => {
    const changelog = '# Changelog\n\n## Unreleased\n\n- x\n\n## 0.4.0 — 2026-12-10\n\n### Language\n\n## 0.3.3 — 2026-12-01\r\n\n## 0.5.0\n';
    assert.equal(changelogDate(changelog, '0.4.0'), '2026-12-10');
    assert.equal(changelogDate(changelog, '0.3.3'), '2026-12-01');
    assert.equal(changelogDate(changelog, '0.5.0'), 'Unreleased');
    assert.equal(changelogDate('## 0.5.0 — Unreleased\n', '0.5.0'), 'Unreleased');
    assert.equal(changelogDate(changelog, '0.4.1'), null);
    assert.equal(changelogDate(changelog, '0.4'), null);
    assert.throws(() => changelogDate('## 0.4.0 — 10 December 2026\n', '0.4.0'), ReleaseError);
});

const commit = 'a'.repeat(40), later = 'c'.repeat(40);
const ready = (overrides = {}) => ({
    plan: releasePlan('0.4.0'), released: false, tagCommit: null, commit, requested: false, source: commit, checksPassed: true, canTag: true,
    commitVersion: '0.4.0', standard: '0.4', notes: true, changelog: '2026-12-10', commitDay: '2026-12-10', pinned: true, ...overrides,
});
test('an edition ships its checked text and source inventory without a PDF', () => {
    const plan = releasePlan('0.5.0');
    assert.deepEqual(plan.assets,['docs/SWAML-0.5-Reference.md','docs/publications/0.5.json']);
    const facts = ready({plan,commitVersion:plan.version,standard:plan.edition});
    assert.deepEqual(decide(facts),{action:'release',createTag:true});
    assert.equal(decide({...facts,pinned:false}).action,'skip');
    assert.equal(decide({...facts,notes:false}).action,'skip');
    assert.throws(()=>decide({...facts,checksPassed:false}), /Language checks/);
    assert.match(publication,/pdf:\n    if: github.event_name == 'workflow_dispatch' && inputs.check_pdf == true/u);
    assert.doesNotMatch(publication.split('  pdf:\n')[0],/ci-pdf-requirements|check-spec-pdf/u);
});

const skip = facts => { const decision = decide(facts); assert.equal(decision.action, 'skip'); return decision; };

test('the run of the release commit\'s own push releases it, and a tag without its release is released on any run', () => {
    assert.deepEqual(decide(ready()), { action: 'release', createTag: true });
    assert.deepEqual(decide(ready({ source: '' })), { action: 'release', createTag: true });
    assert.deepEqual(decide(ready({ tagCommit: commit, source: later })), { action: 'release', createTag: false });
    // A tag is never created where the workflow token may not create it, but a tag pushed by hand is released.
    assert.deepEqual(decide(ready({ tagCommit: commit, canTag: false })), { action: 'release', createTag: false });
    // A patch release attaches nothing, so nothing needs pinning.
    assert.deepEqual(decide(ready({ plan: releasePlan('0.4.1'), commitVersion: '0.4.1', pinned: false })), { action: 'release', createTag: true });
    assert.deepEqual(decide(ready({ requested: true, source: '' })), { action: 'release', createTag: true });
});

test('a released version, a version that is not ready and a later push release nothing', () => {
    assert.match(skip(ready({ released: true, tagCommit: commit })).reason, /v0\.4\.0 is released/u);
    assert.deepEqual(decide(ready({ released: true, tagCommit: commit, requested: true })), { action: 'published' });
    assert.match(skip(ready({ commit: null })).reason, /main has no commit with it/u);
    assert.match(skip(ready({ commitVersion: '0.3.3' })).reason, /carries version 0\.3\.3/u);
    assert.match(skip(ready({ notes: false })).reason, /RELEASE_0_4_0\.md is missing/u);
    assert.match(skip(ready({ changelog: null })).reason, /no 0\.4\.0 section/u);
    assert.match(skip(ready({ changelog: 'Unreleased' })).reason, /not dated/u);
    assert.match(skip(ready({ pinned: false })).reason, /not pinned/u);
    // Not ready comes first: a release that is not ready yet never fails a run, whatever else is wrong with it.
    assert.equal(skip(ready({ pinned: false, checksPassed: false, standard: '3.2' })).warning, undefined);
    // A later push warns, whether the release commit would be released or would fail, and fails no run.
    assert.match(skip(ready({ source: later })).warning, /release commit a{40} is not this push.*run Release by hand with the commit a{40}\./u);
    assert.match(skip(ready({ source: later, checksPassed: false })).warning, /Language checks have not passed/u);
    assert.match(skip(ready({ source: later, canTag: false })).warning, /git tag -a v0\.4\.0 -m "swa\.ml 0\.4\.0" a{40}/u);
    // A push before the release commit of its version (another merge of the version came after it) warns the same way.
    assert.match(skip(ready({ source: 'b'.repeat(40) })).warning, /release commit a{40} is not this push/u);
});

test('a tag pushed for a version fails every run of that version while its commit cannot release it', () => {
    const tagged = { tagCommit: commit, source: later };
    for (const [facts, reason] of [[{ notes: false }, /RELEASE_0_4_0\.md is missing/u], [{ changelog: 'Unreleased' }, /not dated/u],
        [{ changelog: null }, /no 0\.4\.0 section/u], [{ pinned: false }, /not pinned/u], [{ commitVersion: '0.3.3' }, /a{40} carries version 0\.3\.3/u]]) {
        for (const run of [tagged, { tagCommit: commit, source: commit }, { tagCommit: commit, source: '' }]) {
            assert.throws(() => decide(ready({ ...facts, ...run })), error => error instanceof ReleaseError
                && /^v0\.4\.0 names a{40}, which cannot release 0\.4\.0: /u.test(error.message) && reason.test(error.message)
                && /git push origin :refs\/tags\/v0\.4\.0/u.test(error.message), JSON.stringify({ ...facts, ...run }));
        }
    }
    // Without a tag, the same version is only not ready yet.
    assert.equal(skip(ready({ notes: false, source: later })).warning, undefined);
});

test('a tag on a ready commit other than the release commit is released from it, with a warning', () => {
    const found = 'b'.repeat(40);
    const decision = decide(ready({ tagCommit: commit, found, source: later }));
    assert.equal(decision.action, 'release');
    assert.match(decision.warning, /^v0\.4\.0 names a{40}, not b{40}, the release commit main has for 0\.4\.0: it is released from a{40}/u);
    assert.equal(decide(ready({ tagCommit: commit, found: commit })).warning, undefined);
    // The advice for a tag that cannot release names the release commit main has, when that is another commit.
    assert.throws(() => decide(ready({ tagCommit: commit, found, notes: false })), /Delete the tag \(git push origin :refs\/tags\/v0\.4\.0\): the merge that completes 0\.4\.0 tags its release commit; if that merge is on main already \(its release commit is now b{40}\), re-run the run of its push or run Release by hand with the commit b{40}, which names what it still lacks\./u);
});

test('a malformed changelog date fails the run of its own push, and only warns in another push', () => {
    const invalid = { changelog: 'invalid', changelogError: 'The 0.4.0 changelog heading needs a date YYYY-MM-DD: ## 0.4.0 — 10 December 2026' };
    assert.throws(() => decide(ready(invalid)), /heading needs a date/u);
    assert.match(skip(ready({ ...invalid, source: later })).warning, /heading needs a date/u);
    // Not ready still comes first.
    assert.equal(skip(ready({ ...invalid, notes: false })).warning, undefined);
});

test('a push of the next version warns while the version before looks passed over', () => {
    const next = { source: later };
    assert.equal(previousVersionWarning(ready({ ...next, released: true, tagCommit: commit })), null);
    // Not ready and not tagged: left for a later release, nothing to say.
    assert.equal(previousVersionWarning(ready({ ...next, notes: false })), null);
    assert.equal(previousVersionWarning(ready({ ...next, commit: null })), null);
    assert.match(previousVersionWarning(ready(next)),
        /^v0\.4\.0 is not released, and main has moved on to another version: its release commit a{40} is ready\. .*run Release by hand with the commit a{40}\./u);
    assert.match(previousVersionWarning(ready({ ...next, checksPassed: false })), /moved on to another version: Language checks have not passed .*re-run them/u);
    assert.match(previousVersionWarning(ready({ ...next, tagCommit: commit })), /^v0\.4\.0 names a{40} but is not released.*run Release by hand with the commit a{40}\./u);
    assert.match(previousVersionWarning(ready({ ...next, tagCommit: commit, notes: false })), /v0\.4\.0 names a{40}, which cannot release 0\.4\.0/u);
});

test('a version released after a newer one is not the latest release', () => {
    assert.ok(olderThan('0.4.1', 'v0.4.2'));
    assert.ok(olderThan('0.4.9', 'v0.5.0'));
    assert.ok(olderThan('0.9.0', 'v0.10.0'));
    assert.ok(!olderThan('0.4.2', 'v0.4.2'));
    assert.ok(!olderThan('0.4.2', 'v0.4.1'));
    assert.ok(!olderThan('0.4.1', null));
    assert.ok(!olderThan('0.4.1', 'archive/v0.1.0'));
});

test('a commit named by hand must be ready', () => {
    for (const facts of [{ notes: false }, { changelog: 'Unreleased' }, { pinned: false }, { commitVersion: '0.3.3' }])
        assert.throws(() => decide(ready({ requested: true, source: '', ...facts })), ReleaseError, JSON.stringify(facts));
});

test('an inconsistent release commit fails the run of its own push, a run by hand and the run of a tag', () => {
    const fails = (facts, message) => {
        for (const run of [{}, { source: '', requested: true }, { source: '' }])
            assert.throws(() => decide(ready({ ...facts, ...run })), error => error instanceof ReleaseError && message.test(error.message), JSON.stringify(run));
    };
    fails({ standard: '3.2' }, /edition 3\.2/u);
    fails({ changelog: '2026-12-09' }, /dated 2026-12-09, but its release commit .* is from 2026-12-10 \(UTC\)\. Date the section/u);
    fails({ checksPassed: false }, /Language checks have not passed for the push of a{40} to main \(yet\): once they pass, the run of that push releases it\. If they failed or were cancelled, re-run them for that commit, or run Release by hand with a later commit of main that carries 0\.4\.0/u);
    fails({ canTag: false }, /GitHub does not let the workflow token tag a{40}.*git push origin v0\.4\.0\), then re-run this run, or run Release by hand with the commit a{40}\./u);
    assert.throws(() => evaluate(ready({ tagCommit: 'b'.repeat(40) })), /names b{40}, not the release commit a{40}\. If the tag is wrong, delete it \(git push origin :refs\/tags\/v0\.4\.0\)/u);
    assert.throws(() => decide(ready({ released: true, tagCommit: null })), /release exists, but the tag/u);
    assert.throws(() => decide(ready({ released: true, tagCommit: 'b'.repeat(40), requested: true })), /released from b{40}, not from a{40}/u);
});

test('the release page links the files of the release and its tag', () => {
    const tag = 'v0.4.0', notes = 'docs/RELEASE_0_4_0.md', { assets } = releasePlan('0.4.0'), options = { repository: 'owner/repo', tag, notes, assets };
    const blob = path => `https://github.com/owner/repo/blob/v0.4.0/${path}`;
    const download = name => `https://github.com/owner/repo/releases/download/v0.4.0/${name}`;
    const body = releaseBody([
        'Its [complete reference](SWAML-0.4-Reference.md), [PDF](../output/pdf/SWAML-0.4-Specification.pdf) and [checksum](../output/pdf/SWAML-0.4-Specification.sha256 "sum").',
        'See [the guide](MIGRATION_0_4.md#regions-the-command-refuses), [ADR](decisions/0029-x.md), [readme](/README.md) and [notes](<RELEASE NOTES.md>).',
        'Kept: [site](https://example.com/a.md), [top](#states-rest), [mail](mailto:x@example.com), [up](../../x.md) and `[code](a.md)` and ``a `[b](c.md)` d``.',
        'A figure ![door [1]](figures/0.4/door.svg) in [a [nested] link](spec/01.md).',
        '',
        '```text',
        '[fenced](a.md)',
        '```',
        '[ref]: ../CHANGELOG.md',
        '[^1]: Inline parts are new.',
    ].join('\n'), options);
    assert.equal(body, [
        `Its [complete reference](${blob('docs/SWAML-0.4-Reference.md')}), [PDF](${download('SWAML-0.4-Specification.pdf')}) and [checksum](${download('SWAML-0.4-Specification.sha256')} "sum").`,
        `See [the guide](${blob('docs/MIGRATION_0_4.md')}#regions-the-command-refuses), [ADR](${blob('docs/decisions/0029-x.md')}), [readme](${blob('README.md')}) and [notes](<${blob('docs/RELEASE NOTES.md')}>).`,
        'Kept: [site](https://example.com/a.md), [top](#states-rest), [mail](mailto:x@example.com), [up](../../x.md) and `[code](a.md)` and ``a `[b](c.md)` d``.',
        `A figure ![door [1]](https://github.com/owner/repo/raw/v0.4.0/docs/figures/0.4/door.svg) in [a [nested] link](${blob('docs/spec/01.md')}).`,
        '',
        '```text',
        '[fenced](a.md)',
        '```',
        `[ref]: ${blob('CHANGELOG.md')}`,
        '[^1]: Inline parts are new.',
    ].join('\n'));
    // A link to a PDF with an anchor names the page of the file, not a download.
    assert.match(releaseBody('[p](../output/pdf/SWAML-0.4-Specification.pdf#page=2)', options), /blob\/v0\.4\.0\/output\/pdf\/SWAML-0\.4-Specification\.pdf#page=2/u);
});

const identity = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_AUTHOR_DATE: '2026-12-10T12:00:00Z', GIT_COMMITTER_DATE: '2026-12-10T12:00:00Z' };

/** A repository whose main gets merges of branches, as pull requests merge. */
function scratchRepository(t) {
    const root = mkdtempSync(join(tmpdir(), 'swaml-release-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const run = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env: { ...process.env, ...identity } }).trim();
    const write = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
    const merge = (branch, files, message = branch) => {
        run('checkout', '-q', '-b', branch, 'main');
        for (const [path, text] of Object.entries(files)) write(path, text);
        run('add', '-A');
        run('commit', '-q', '-m', `${message} (branch)`);
        run('checkout', '-q', 'main');
        run('merge', '-q', '--no-ff', '-m', message, branch);
        run('update-ref', 'refs/remotes/origin/main', 'main');
        return run('rev-parse', 'HEAD');
    };
    run('init', '-q', '-b', 'main');
    write('package.json', '{"version":"0.3.3"}\n');
    write('spec/standard.json', '{"version":"3.2"}\n');
    write('CHANGELOG.md', '# Changelog\n\n## 0.3.3 — 2026-12-01\n');
    write('.gitignore', 'scripts/release-*\n');
    run('add', '-A');
    run('commit', '-q', '-m', 'start');
    return { root, run, write, merge };
}

test('the release commit is the last main merge that changed what the release is', t => {
    const { root, run, merge } = scratchRepository(t);
    const plan = releasePlan('0.4.0');
    const start = run('rev-parse', 'HEAD');
    assert.equal(findReleaseCommit(root, 'main', plan), start);
    const notes = merge('notes', { 'docs/RELEASE_0_4_0.md': '# 0.4.0\n' });
    assert.equal(findReleaseCommit(root, 'main', plan), notes);
    const language = merge('language', { 'package.json': '{"version":"0.4.0"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.0\n\n## 0.3.3 — 2026-12-01\n' });
    assert.equal(findReleaseCommit(root, 'main', plan), language);
    const dated = merge('dated', { 'CHANGELOG.md': '# Changelog\n\n## 0.4.0 — 2026-12-10\n\n## 0.3.3 — 2026-12-01\n' });
    assert.equal(findReleaseCommit(root, 'main', plan), dated);
    assert.equal(merge('pdf', { 'output/pdf/SWAML-0.4-Specification.pdf': 'pdf', 'docs/SWAML-0.4-Reference.md': 'ref' }), findReleaseCommit(root, 'main', plan));
    // Pinning the edition is part of the release, even in a pull request of its own.
    const pdf = merge('pin', { 'scripts/check-frozen-publications.mjs': "export const publishedEditions = new Map([\n    ['0.4', {pdf: 'x'}],\n]);\n" });
    assert.equal(findReleaseCommit(root, 'main', plan), pdf);
    // Tooling, dependencies and an Unreleased entry never move the release commit.
    const tooling = merge('tooling', { '.github/workflows/release.yml': 'name: Release\n', 'package.json': '{"version":"0.4.0","x":1}\n',
        'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- tooling\n\n## 0.4.0 — 2026-12-10\n\n## 0.3.3 — 2026-12-01\n' });
    assert.equal(findReleaseCommit(root, 'main', plan), pdf);
    assert.ok(onFirstParentHistory(root, 'main', pdf));
    assert.ok(onFirstParentHistory(root, 'main', tooling));
    // A commit of a merged branch is on main, but not on its first-parent history: it was never main's tip.
    assert.ok(!onFirstParentHistory(root, 'main', run('rev-parse', 'pdf')));
    // The workflow token may tag main's head, or a commit that changed no workflow file and has main's workflow files.
    assert.ok(workflowTokenCanTag(root, tooling, tooling));
    assert.ok(workflowTokenCanTag(root, tooling, dated) === false);
    const fix = merge('fix', { 'src/fix.ts': 'fix' });
    assert.ok(workflowTokenCanTag(root, merge('fix2', { 'src/fix2.ts': 'fix' }), fix));
    assert.ok(!workflowTokenCanTag(root, run('rev-parse', 'HEAD'), tooling));
});

/** Runs the script from a scratch repository, against a fake gh that answers from state. */
function runScript(t, root, state, env = {}) {
    mkdirSync(join(root, 'scripts'), { recursive: true });
    for (const file of ['release-on-main.mjs', 'release-tags.mjs', 'release-tags.json'])
        copyFileSync(join(repository, 'scripts', file), join(root, 'scripts', file));
    const bin = mkdtempSync(join(tmpdir(), 'swaml-gh-'));
    const temp = mkdtempSync(join(tmpdir(), 'swaml-runner-'));
    t.after(() => { rmSync(bin, { recursive: true, force: true }); rmSync(temp, { recursive: true, force: true }); });
    writeFileSync(join(bin, 'state.json'), JSON.stringify(state));
    writeFileSync(join(bin, 'gh.cjs'), `const state = JSON.parse(require('node:fs').readFileSync(${JSON.stringify(join(bin, 'state.json'))}, 'utf8'));
const args = process.argv.slice(2), path = args.find(a => a.startsWith('repos/')) ?? '';
const missing = () => { process.stderr.write('gh: Not Found (HTTP 404)\\n'); process.exit(1); };
let m;
if ((state.fail ?? []).some(f => path.endsWith(f))) { process.stderr.write('gh: Bad Gateway (HTTP 502)\\n'); process.exit(1); }
else if ((m = /releases\\/tags\\/(.+)$/.exec(path))) state.releases.includes(m[1]) ? console.log(1) : missing();
else if (/releases\\/latest$/.test(path)) state.releases.length ? console.log(state.latest ?? state.releases.at(-1)) : missing();
else if ((m = /git\\/ref\\/tags\\/(.+)$/.exec(path))) state.tags[m[1]] ? console.log('commit ' + state.tags[m[1]]) : missing();
else if (/actions\\/workflows\\/ci\\.yml\\/runs$/.test(path)) console.log(state.passed.includes(args.find(a => a.startsWith('head_sha=')).slice(9)) ? 1 : 0);
else { process.stderr.write('unexpected gh ' + args.join(' ') + '\\n'); process.exit(2); }
`);
    // execFileSync without a shell cannot launch .cmd on Windows. Inject the same mock
    // into the test child only, so an installed gh.exe never receives fixture requests.
    const preload = join(bin, 'mock-gh.cjs');
    if (process.platform === 'win32') writeFileSync(preload, `const child = require('node:child_process');
const execute = child.execFileSync;
child.execFileSync = (command, args, options) => {
    if (command !== 'gh') return execute(command, args, options);
    const script = require.resolve('./gh.cjs');
    try { return execute(process.execPath, [script, ...args], options); }
    catch (error) {
        // Preserve the command a failed gh invocation would report on the runner.
        error.message = error.message.replace(process.execPath + ' ' + script, 'gh');
        throw error;
    }
};
require('node:module').syncBuiltinESMExports();
`);
    else { writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec "${process.execPath}" "${join(bin, 'gh.cjs')}" "$@"\n`); chmodSync(join(bin, 'gh'), 0o755); }
    const outputFile = join(temp, 'output');
    writeFileSync(outputFile, '');
    const result = spawnSync(process.execPath, [...process.platform === 'win32' ? ['--require', preload] : [], join(root, 'scripts', 'release-on-main.mjs')], { encoding: 'utf8',
        env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, REPOSITORY: 'owner/repo', RUNNER_TEMP: temp,
            GITHUB_OUTPUT: outputFile, GITHUB_STEP_SUMMARY: '', SOURCE_SHA: '', RELEASE_COMMIT: '',
            GITHUB_EVENT_NAME: env.SOURCE_SHA ? 'workflow_run' : 'workflow_dispatch', ...env } });
    const outputs = Object.fromEntries(readFileSync(outputFile, 'utf8').split('\n').filter(Boolean).map(line => line.split(/=(.*)/su).slice(0, 2)));
    return { ...result, outputs, read: path => readFileSync(path, 'utf8') };
}

const frozenModule = editions => `import { readFileSync } from 'node:fs';
export const publishedEditions = new Map(${JSON.stringify(editions.map(edition => [edition, {}]))});
export async function checkFrozenPublications(root, { editions }) {
    if (readFileSync(root + '/output/pdf/SWAML-0.4-Specification.pdf', 'utf8') !== 'pinned') throw Error('Published 0.4 file changed');
}
`;

test('the script releases the release commit of its own push and prepares its notes and files', t => {
    const { root, run, merge } = scratchRepository(t);
    const unpinned = merge('language', { 'package.json': '{"version":"0.4.0"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.0 — 2026-12-10\n', 'docs/RELEASE_0_4_0.md': 'The [PDF](../output/pdf/SWAML-0.4-Specification.pdf).\n',
        'scripts/check-frozen-publications.mjs': frozenModule([]) });
    const state = { releases: [], tags: {}, passed: [unpinned] };
    // The edition is not pinned yet: nothing is released, and the run passes.
    let result = runScript(t, root, state, { SOURCE_SHA: unpinned });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.outputs.release, 'false');
    assert.match(result.stdout, /not pinned/u);

    const pdf = merge('pdf', { 'output/pdf/SWAML-0.4-Specification.pdf': 'pinned', 'output/pdf/SWAML-0.4-Specification.manifest.json': '{}',
        'output/pdf/SWAML-0.4-Specification.sha256': 'x', 'docs/SWAML-0.4-Reference.md': 'ref', 'scripts/check-frozen-publications.mjs': frozenModule(['0.4']) });
    state.passed.push(pdf);
    result = runScript(t, root, state, { SOURCE_SHA: pdf });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual([result.outputs.release, result.outputs.sha, result.outputs['create-tag'], result.outputs.publication], ['true', pdf, 'true', 'true']);
    assert.equal(result.read(result.outputs.notes), 'The [PDF](https://github.com/owner/repo/releases/download/v0.4.0/SWAML-0.4-Specification.pdf).\n');
    const files = result.read(result.outputs.assets).trim().split('\n');
    assert.deepEqual(files.map(file => file.split(/[\\/]tree[\\/]/u)[1].replaceAll('\\', '/')), releasePlan('0.4.0').assets);
    assert.equal(readFileSync(files[0], 'utf8'), 'pinned');

    // A later push only warns; once the tag exists, any run releases it; once released, nothing runs again unless the
    // release job is re-run for the commit, which checks and deploys what is released.
    const later = merge('later', { 'src/x.ts': 'x' });
    state.passed.push(later);
    result = runScript(t, root, state, { SOURCE_SHA: later });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.outputs.release, 'false');
    assert.match(result.stdout, /::warning title=v0\.4\.0 is not released::v0\.4\.0 is not released: its release commit/u);
    // The notes and files come from the release commit, even when main has moved on and changed them: from the commit
    // the tag names, and from the commit the release job is given.
    const moved = merge('moved', { 'docs/RELEASE_0_4_0.md': 'Changed notes.\n', 'output/pdf/SWAML-0.4-Specification.pdf': 'rebuilt' });
    state.passed.push(moved);
    const fromRelease = result => {
        assert.match(result.read(result.outputs.notes), /^The \[PDF\]/u);
        assert.equal(readFileSync(result.read(result.outputs.assets).trim().split('\n')[0], 'utf8'), 'pinned');
    };
    result = runScript(t, root, state, { RELEASE_COMMIT: pdf });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha, result.outputs['create-tag']], [0, 'true', pdf, 'true']);
    fromRelease(result);
    state.tags['v0.4.0'] = pdf;
    result = runScript(t, root, state, { SOURCE_SHA: moved });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha, result.outputs['create-tag']], [0, 'true', pdf, 'false']);
    fromRelease(result);
    state.releases.push('v0.4.0');
    result = runScript(t, root, state, { SOURCE_SHA: later });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.published], [0, 'false', 'false']);
    result = runScript(t, root, state, { RELEASE_COMMIT: pdf });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.published], [0, 'false', 'true']);
    assert.equal(result.read(result.outputs.assets).trim().split('\n').length, 4);
});

test('a commit given releases its own version after main has moved to the next one', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const next = merge('next', { 'package.json': '{"version":"0.4.2"}\n', 'CHANGELOG.md': '# Changelog\n\n## 0.4.2\n\n## 0.4.1 — 2026-12-10\n' });
    const state = { releases: [], tags: {}, passed: [release, next] };
    let result = runScript(t, root, state, { RELEASE_COMMIT: release });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag, result.outputs.sha], [0, 'true', 'v0.4.1', release], result.stdout);
    // The release job of a run that tagged it before main moved on finishes it.
    result = runScript(t, root, { ...state, tags: { 'v0.4.1': release } }, { RELEASE_COMMIT: release });
    assert.deepEqual([result.status, result.outputs.release, result.outputs['create-tag']], [0, 'true', 'false']);
    // Without a commit, a run by hand is about main's own version: 0.4.2 is not ready.
    result = runScript(t, root, state, {});
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.4.2']);
});

test('the run of a release commit\'s own push releases its version after a merge moved main to the next one', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    // The next version merges while the Language checks of the release commit still run.
    const next = merge('next', { 'package.json': '{"version":"0.4.2"}\n', 'CHANGELOG.md': '# Changelog\n\n## 0.4.2\n\n## 0.4.1 — 2026-12-10\n' });
    const state = { releases: [], tags: {}, passed: [release, next] };
    let result = runScript(t, root, state, { SOURCE_SHA: release });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag, result.outputs.sha, result.outputs['create-tag']],
        [0, 'true', 'v0.4.1', release, 'true'], result.stdout + result.stderr);
    // The run of the next merge is about 0.4.2, which is not ready; while 0.4.1 is not released yet, it says so.
    result = runScript(t, root, state, { SOURCE_SHA: next });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.4.2']);
    assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 is not released::.*its release commit ${release} is ready`, 'u'));
    result = runScript(t, root, { ...state, releases: ['v0.4.1'], tags: { 'v0.4.1': release } }, { SOURCE_SHA: next });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.4.2']);
    assert.doesNotMatch(result.stdout, /::warning/u);
    // A tag pushed by hand for 0.4.1 after main moved on is released by a re-run of the release commit's run, or by a
    // run by hand with the commit.
    for (const env of [{ SOURCE_SHA: release }, { RELEASE_COMMIT: release }]) {
        result = runScript(t, root, { ...state, tags: { 'v0.4.1': release } }, env);
        assert.deepEqual([result.status, result.outputs.release, result.outputs.sha, result.outputs['create-tag']], [0, 'true', release, 'false']);
    }
});

test('a later merge of the same version moves the release commit, also when main has moved on since', t => {
    const { root, merge } = scratchRepository(t);
    const first = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const fixed = merge('notes', { 'docs/RELEASE_0_4_1.md': 'fixed notes\n' });
    const tooling = merge('tooling', { 'src/x.ts': 'x' });
    const next = merge('next', { 'package.json': '{"version":"0.4.2"}\n' });
    assert.equal(lastCommitOfVersion(root, next, first, '0.4.1'), tooling);
    assert.equal(lastCommitOfVersion(root, next, next, '0.4.2'), next);
    assert.equal(lastCommitOfVersion(root, tooling, first, '0.4.1'), tooling);
    assert.equal(lastCommitOfVersion(root, next, first, '9.9.9'), first);
    const state = { releases: [], tags: {}, passed: [first, fixed, tooling, next] };
    // The first push of 0.4.1 is not its release commit any more: it warns and names it.
    let result = runScript(t, root, state, { SOURCE_SHA: first });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha], [0, 'false', fixed], result.stdout + result.stderr);
    assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 is not released::v0\\.4\\.1 is not released: its release commit ${fixed} is not this push`, 'u'));
    result = runScript(t, root, state, { SOURCE_SHA: fixed });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha], [0, 'true', fixed]);
    assert.equal(result.read(result.outputs.notes), 'fixed notes\n');
    result = runScript(t, root, state, { SOURCE_SHA: tooling });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha], [0, 'false', fixed]);
    assert.match(result.stdout, /::warning/u);
});

test('the run of a release commit that main has moved past fails, and names what to do, when the token may not tag it', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n', '.github/workflows/release-checks.yml': 'x\n' });
    const next = merge('next', { 'package.json': '{"version":"0.4.2"}\n' });
    const result = runScript(t, root, { releases: [], tags: {}, passed: [release, next] }, { SOURCE_SHA: release });
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, new RegExp(`::error::GitHub does not let the workflow token tag ${release}.*git tag -a v0\\.4\\.1 -m "swa\\.ml 0\\.4\\.1" ${release}`
        + `.*then re-run this run, or run Release by hand with the commit ${release}\\.`, 'u'));
});

test('a run for a push is about the commit pushed, which must be on main\'s first-parent history', t => {
    const { root, run, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const state = { releases: [], tags: {}, passed: [release] };
    const fails = (env, message) => {
        const result = runScript(t, root, state, env);
        assert.equal(result.status, 1, JSON.stringify(env) + result.stdout + result.stderr);
        assert.match(result.stdout, message);
        assert.equal(result.outputs.release, undefined);
    };
    fails({ GITHUB_EVENT_NAME: 'workflow_run' }, /::error::A run for a push to main needs SOURCE_SHA/u);
    fails({ SOURCE_SHA: run('rev-parse', 'release') }, /::error::[0-9a-f]{40}, whose push passed Language checks, is not a commit of main's first-parent history/u);
    fails({ SOURCE_SHA: 'f'.repeat(40) }, /::error::f{40}, whose push passed Language checks, is not a commit/u);
    fails({ SOURCE_SHA: release.slice(0, 12) }, /::error::SOURCE_SHA must be a full commit hash/u);
    fails({ SOURCE_SHA: release, RELEASE_COMMIT: release }, /::error::Give SOURCE_SHA .* or RELEASE_COMMIT .*, not both/u);
    // The release job of a run for a push names the commit the decide job chose.
    const result = runScript(t, root, state, { GITHUB_EVENT_NAME: 'workflow_run', RELEASE_COMMIT: release });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha], [0, 'true', release]);
});

test('a tag on a commit that cannot release its version fails the run instead of being passed over', t => {
    const { root, merge } = scratchRepository(t);
    const undated = merge('language', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const later = merge('later', { 'src/x.ts': 'x' });
    const state = { releases: [], tags: { 'v0.4.1': undated }, passed: [undated, later] };
    for (const env of [{ SOURCE_SHA: later }, { SOURCE_SHA: undated }, {}]) {
        const result = runScript(t, root, state, env);
        assert.equal(result.status, 1, JSON.stringify(env) + result.stdout + result.stderr);
        assert.match(result.stdout, new RegExp(`::error::v0\\.4\\.1 names ${undated}, which cannot release 0\\.4\\.1: its changelog section is not dated\\. `
            + 'Delete the tag \\(git push origin :refs/tags/v0\\.4\\.1\\)', 'u'));
    }
    // Without the tag, 0.4.1 is only not ready yet.
    const result = runScript(t, root, { ...state, tags: {} }, { SOURCE_SHA: later });
    assert.deepEqual([result.status, result.outputs.release], [0, 'false']);
    assert.match(result.stdout, /0\.4\.1 is not ready: its changelog section is not dated/u);
});

test('the next version\'s push warns when the run of the release before never ran, and stays quiet otherwise', t => {
    const { root, run, merge } = scratchRepository(t);
    const start = merge('start', { 'src/start.ts': 'x' });
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const next = merge('next', { 'package.json': '{"version":"0.4.2"}\n', 'CHANGELOG.md': '# Changelog\n\n## 0.4.2\n\n## 0.4.1 — 2026-12-10\n' });
    const tooling = merge('tooling', { 'src/x.ts': 'x' });
    assert.deepEqual(previousVersion(root, next), { plan: releasePlan('0.4.1'), base: release });
    assert.deepEqual(previousVersion(root, tooling), { plan: releasePlan('0.4.1'), base: release });
    assert.deepEqual(previousVersion(root, release), { plan: releasePlan('0.3.3'), base: start });
    // The Language checks of the release commit were cancelled by later pushes: its run never came.
    const state = { releases: ['v0.3.3'], tags: { 'v0.3.3': 'x' }, passed: [next, tooling] };
    for (const source of [next, tooling]) {
        const result = runScript(t, root, state, { SOURCE_SHA: source });
        assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.4.2'], result.stdout + result.stderr);
        assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 is not released::v0\\.4\\.1 is not released, and main has moved on to another `
            + `version: Language checks have not passed for the push of ${release} to main \\(yet\\)`, 'u'));
    }
    // Its checks passed but its run did not release it.
    let result = runScript(t, root, { ...state, passed: [release, next] }, { SOURCE_SHA: next });
    assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 is not released::.*its release commit ${release} is ready\\. .*`
        + `run Release by hand with the commit ${release}\\.`, 'u'));
    // Tagged by hand and not released.
    result = runScript(t, root, { ...state, passed: [release, next], tags: { ...state.tags, 'v0.4.1': release } }, { SOURCE_SHA: next });
    assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 is not released::v0\\.4\\.1 names ${release} but is not released`, 'u'));
    // Looking at the version before never fails this run, nor keeps it from releasing.
    result = runScript(t, root, { ...state, fail: ['releases/tags/v0.4.1'] }, { SOURCE_SHA: next });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.4.2'], result.stdout + result.stderr);
    assert.match(result.stdout, /::warning title=v0\.4\.1 is not checked::Could not check whether v0\.4\.1 is released: Command failed: gh api .*HTTP 502/u);
    // Released, or never ready: nothing to say, also when its tag is off main's first-parent history.
    for (const tagged of [release, run('rev-parse', 'release')]) {
        result = runScript(t, root, { ...state, releases: ['v0.3.3', 'v0.4.1'], tags: { ...state.tags, 'v0.4.1': tagged } }, { SOURCE_SHA: next });
        assert.deepEqual([result.status, result.outputs.release], [0, 'false']);
        assert.doesNotMatch(result.stdout, /::warning/u);
    }
});

test('a version abandoned for the next one is not reported', t => {
    const { root, merge } = scratchRepository(t);
    const unfinished = merge('unfinished', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1\n' });
    const next = merge('next', { 'package.json': '{"version":"0.5.0"}\n', 'CHANGELOG.md': '# Changelog\n\n## 0.5.0\n' });
    const result = runScript(t, root, { releases: [], tags: {}, passed: [unfinished, next] }, { SOURCE_SHA: next });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.tag], [0, 'false', 'v0.5.0'], result.stdout + result.stderr);
    assert.doesNotMatch(result.stdout, /::warning/u);
});

test('a tag that cannot release names the release commit that a merge on main already completed', t => {
    const { root, merge } = scratchRepository(t);
    const early = merge('early', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n' });
    const notes = merge('notes', { 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const later = merge('later', { 'src/x.ts': 'x' });
    const result = runScript(t, root, { releases: [], tags: { 'v0.4.1': early }, passed: [early, notes, later] }, { SOURCE_SHA: notes });
    assert.equal(result.status, 1);
    assert.match(result.stdout, new RegExp(`::error::v0\\.4\\.1 names ${early}, which cannot release 0\\.4\\.1: docs/RELEASE_0_4_1\\.md is missing\\. `
        + `Delete the tag .*its release commit is now ${notes}\\), re-run the run of its push or run Release by hand with the commit ${notes}, which names`, 'u'));
});

test('a tag pushed by hand on a ready commit after the release commit is released from it, with a warning', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const tooling = merge('tooling', { 'src/x.ts': 'x' });
    const result = runScript(t, root, { releases: [], tags: { 'v0.4.1': tooling }, passed: [release, tooling] }, { SOURCE_SHA: tooling });
    assert.deepEqual([result.status, result.outputs.release, result.outputs.sha, result.outputs['create-tag']], [0, 'true', tooling, 'false']);
    assert.match(result.stdout, new RegExp(`::warning title=v0\\.4\\.1 names another commit::v0\\.4\\.1 names ${tooling}, not ${release}`, 'u'));
});

test('a malformed changelog date fails the run of the release commit\'s push only', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 10 December 2026\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const tooling = merge('tooling', { 'src/x.ts': 'x' });
    const state = { releases: [], tags: {}, passed: [release, tooling] };
    let result = runScript(t, root, state, { SOURCE_SHA: release });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::error::The 0\.4\.1 changelog heading needs a date YYYY-MM-DD/u);
    result = runScript(t, root, state, { SOURCE_SHA: tooling });
    assert.deepEqual([result.status, result.outputs.release], [0, 'false'], result.stdout + result.stderr);
    assert.match(result.stdout, /::warning title=v0\.4\.1 is not released::The 0\.4\.1 changelog heading needs a date/u);
});

test('a version released after a newer one is created as not the latest release', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n' });
    const state = { releases: [], tags: {}, passed: [release] };
    assert.equal(runScript(t, root, state, { SOURCE_SHA: release }).outputs.latest, 'true');
    assert.equal(runScript(t, root, { ...state, releases: ['v0.4.0'] }, { SOURCE_SHA: release }).outputs.latest, 'true');
    const result = runScript(t, root, { ...state, releases: ['v0.4.2'] }, { RELEASE_COMMIT: release });
    assert.deepEqual([result.outputs.release, result.outputs.latest], ['true', 'false']);
    assert.match(result.stdout, /swa\.ml 0\.4\.1, notes only, not as the latest release\./u);
});

test('the script fails the run of a release whose published bytes changed', t => {
    const { root, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.0"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.0 — 2026-12-10\n', 'docs/RELEASE_0_4_0.md': 'notes\n', 'docs/SWAML-0.4-Reference.md': 'ref',
        'output/pdf/SWAML-0.4-Specification.pdf': 'rebuilt', 'output/pdf/SWAML-0.4-Specification.manifest.json': '{}',
        'output/pdf/SWAML-0.4-Specification.sha256': 'x', 'scripts/check-frozen-publications.mjs': frozenModule(['0.4']) });
    const result = runScript(t, root, { releases: [], tags: {}, passed: [release] }, { SOURCE_SHA: release });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::error::The 0\.4 publication of [0-9a-f]{40} fails its frozen check: Published 0\.4 file changed/u);
});

test('the script fails the run of a release it may not make, and names what to do', t => {
    const { root, run, merge } = scratchRepository(t);
    const release = merge('release', { 'package.json': '{"version":"0.4.1"}\n', 'spec/standard.json': '{"version":"0.4"}\n',
        'CHANGELOG.md': '# Changelog\n\n## 0.4.1 — 2026-12-10\n', 'docs/RELEASE_0_4_1.md': 'notes\n', '.github/workflows/release-checks.yml': 'x\n' });
    const later = merge('workflow', { '.github/workflows/release.yml': 'name: Release\n' });
    const state = { releases: [], tags: {}, passed: [release, later] };
    // The release commit changed a workflow file and main moved on: the workflow token may not tag it.
    let result = runScript(t, root, state, { RELEASE_COMMIT: release.slice(0, 12) });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /::error::GitHub does not let the workflow token tag .*git tag -a v0\.4\.1 -m "swa\.ml 0\.4\.1".*then re-run this run, or run Release by hand with the commit/u);
    // Its own push run, when it ran late, fails the same way; a later push only warns.
    result = runScript(t, root, state, { SOURCE_SHA: release });
    assert.equal(result.status, 1);
    result = runScript(t, root, state, { SOURCE_SHA: later });
    assert.equal(result.status, 0);
    assert.match(result.stdout, /::warning/u);
    // Once tagged by hand, it is released.
    result = runScript(t, root, { ...state, tags: { 'v0.4.1': release } }, { SOURCE_SHA: later });
    assert.deepEqual([result.status, result.outputs.release, result.outputs['create-tag']], [0, 'true', 'false']);
    // A commit, or a version tag, that is not on main's first-parent history is refused.
    result = runScript(t, root, state, { RELEASE_COMMIT: run('rev-parse', 'release') });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /not a commit of main's first-parent history/u);
    result = runScript(t, root, { ...state, tags: { 'v0.4.1': run('rev-parse', 'release') } });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /v0\.4\.1 names .* which is not a commit of main's first-parent history/u);
});

test('the release runs only for a passed push to main or by hand on main, and never puts event text in a shell', () => {
    assert.match(workflow, /workflow_run:\n\s+workflows: \[Language checks\]\n\s+types: \[completed\]\n\s+branches: \[main\]/u);
    // A push, of a branch or a tag, would run the workflow file of the pushed commit.
    assert.doesNotMatch(workflow, /^\s+push:/mu);
    assert.match(workflow, /github\.event\.workflow_run\.conclusion == 'success'/u);
    assert.match(workflow, /github\.event\.workflow_run\.event == 'push'/u);
    assert.match(workflow, /github\.event\.workflow_run\.head_branch == 'main'/u);
    assert.match(workflow, /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/u);
    assert.match(workflow, /github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'/u);
    assert.match(workflow, /vars\.RELEASE_ON_MERGE != 'false'/u);
    assert.doesNotMatch(workflow, /pull_request|persist-credentials: true/u);
    // Every job checks out main, never the commit or tag of the event.
    assert.equal(workflow.match(/uses: actions\/checkout@/gu).length, workflow.match(/with:\n\s+ref: main\n\s+fetch-depth: 0\n\s+persist-credentials: false/gu).length);
    // The decide job of a run for a push is about the commit pushed; the release job only about the commit it chose.
    assert.equal(workflow.match(/SOURCE_SHA: /gu).length, 1);
    assert.match(workflow, /- name: Decide\n\s+id: decide\n\s+env:\n(?:\s+\w+: .*\n)*?\s+SOURCE_SHA: \$\{\{ github\.event\.workflow_run\.head_sha \}\}\n/u);
    assert.match(workflow, /\n\s+RELEASE_COMMIT: \$\{\{ needs\.decide\.outputs\.sha \}\}\n\s+run: node scripts\/release-on-main\.mjs/u);
    // A version released after a newer one is not marked the latest release.
    assert.match(workflow, /RELEASE_LATEST: \$\{\{ steps\.release\.outputs\.latest \}\}\n\s+run: \|\n(?:.*\n){1,2}.*--latest="\$RELEASE_LATEST"/u);
    // Only the job that tags, releases and dispatches Pages may write, one run at a time.
    assert.equal(workflow.match(/contents: write/gu).length, 1);
    assert.match(workflow, /concurrency:\n\s+group: release-on-main\n\s+cancel-in-progress: false\n\s+permissions:\n\s+contents: write\n\s+actions: write/u);
    // Expressions go through env, never into a run script.
    const scripts = [...workflow.matchAll(/^(\s+)run: \|\n((?:\1  .*\n|\s*\n)+)|^\s+run: (.+)$/gmu)].map(m => m[2] ?? m[3]);
    assert.ok(scripts.length >= 6);
    for (const script of scripts) assert.doesNotMatch(script, /\$\{\{/u, script);
    // An X.Y.0 release waits for publication acceptance on the commit it tags.
    assert.match(workflow, /uses: \.\/\.github\/workflows\/release-checks\.yml\n\s+with:\n\s+ref: \$\{\{ needs\.decide\.outputs\.sha \}\}/u);
    assert.match(workflow, /needs\.publication\.result == 'success' \|\| \(needs\.publication\.result == 'skipped' && needs\.decide\.outputs\.publication == 'false'\)/u);
});

test('publication acceptance checks the commit it is given', () => {
    assert.match(publication, /workflow_dispatch:\n\s+inputs:\n\s+ref:/u);
    assert.match(publication, /workflow_call:\n\s+inputs:\n\s+ref:/u);
    const checkouts = [...publication.matchAll(/uses: actions\/checkout@[0-9a-f]{40} # v4\n\s+with:\n\s+ref: \$\{\{ inputs\.ref \}\}\n/gu)];
    assert.equal(checkouts.length, publication.match(/uses: actions\/checkout@/gu).length);
});
