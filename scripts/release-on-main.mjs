#!/usr/bin/env node
// Decides whether a push to main, or a run by hand, releases a version, and prepares that release, for
// .github/workflows/release.yml.
//
// Owner rule (10 December 2026): merging a release creates its tag, as in the editor repository. A run for the push of
// a commit to main is about the version in that commit's package.json, never about main's head: a merge that changes
// the version while the run waits must not hide the release of the commit pushed. A run by hand is about the version of
// the commit given or, without one, of main's head. That version is released when vX.Y.Z has no GitHub release yet and
// its release commit is ready. The release commit is the last commit of main's first-parent history that carries the
// version and changed what the release is: the version in package.json, the edition in spec/standard.json, the date of
// the version's changelog section, its release notes docs/RELEASE_X_Y_Z.md or, for a minor release X.Y.0, the edition's
// reference, PDF, manifest, checksum or pin. A later merge that changes none of them (a tooling fix, an Unreleased
// changelog entry) never moves it, so the tag names the commit whose publication was reviewed. That commit is ready
// when it:
//
// - carries the version, the edition X.Y in spec/standard.json (docs/RELEASE_NUMBERS.md), its release notes and a
//   changelog section `## X.Y.Z — YYYY-MM-DD` dated for its own UTC day (a release carries the date of the day it is
//   made, AGENTS.md), and passed Language checks for its push to main;
// - for X.Y.0, has the edition's publication files pinned in its scripts/check-frozen-publications.mjs and
//   passes that check for the edition, the frozen reference and release notes included.
//
// A version that is not ready (no release notes, no dated changelog section, an X.Y.0 whose reference is not pinned yet)
// releases nothing. The Language checks run of the release commit's own push releases it, also when main has moved to
// a newer version meanwhile; another push of the same version never does (it reports what it sees as a warning), so a
// release that went wrong fails one run, not every run after it. Then re-run that run, or run Release by hand with the
// commit to release, which must be on main's first-parent history and ready; a commit given releases the version it
// carries, also when main has a newer one. A run whose release commit never came (its Language checks were cancelled
// or failed) is reported by the runs of the next version's pushes: they warn while the version before is ready or
// tagged but not released. A version released after a newer one is not made the latest release.
//
// A tag that exists without its release (pushed by hand, or by a run that stopped after tagging) is released from the
// commit it names by every run about its version, until that works, and fails them while that commit cannot release it;
// RELEASE_ON_MERGE=false or deleting the tag stops the attempts. GitHub refuses the workflow token a new ref on a
// commit that changed a workflow file unless the commit is still a branch head, so such a commit is tagged by hand,
// and a re-run of its run or a run of Release by hand with the commit releases it (so does the next merge, while main
// still carries its version).
//
// The workflow runs publication acceptance on the release commit of an X.Y.0 release, then tags it, creates the GitHub
// release with the notes and the edition's files, checks the files it serves and deploys the site.
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { releaseTag } from './release-tags.mjs';

export class ReleaseError extends Error {}

const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const WORKFLOWS = '.github/workflows';

/**
 * What release X.Y.Z publishes: its tag, edition (X.Y), release notes, its files on main, and the files attached to
 * the GitHub release (an X.Y.0 release publishes the edition's documents; a patch release has no PDF and no reference
 * of its own, docs/RELEASE_NUMBERS.md).
 */
export function releasePlan(version) {
    const match = VERSION.exec(typeof version === 'string' ? version : '');
    if (!match) throw new ReleaseError(`package.json needs a release version X.Y.Z, not ${JSON.stringify(version)}`);
    const [, major, minor, patch] = match;
    const edition = `${major}.${minor}`;
    const notes = `docs/RELEASE_${major}_${minor}_${patch}.md`;
    const publication = patch === '0';
    const specification = `output/pdf/SWAML-${edition}-Specification`;
    // The historical 0.4.0 package retains its original assets. New editions publish
    // the readable reference and its source manifest independently of optional exports.
    const assets = !publication ? [] : edition === '0.4'
        ? [`${specification}.pdf`, `${specification}.manifest.json`, `${specification}.sha256`, `docs/SWAML-${edition}-Reference.md`]
        : [`docs/SWAML-${edition}-Reference.md`, `docs/publications/${edition}.json`];
    return { version, tag: `v${version}`, edition, notes, publication, assets, releaseFiles: [notes, ...assets] };
}

/** The date of the version's changelog section (YYYY-MM-DD), 'Unreleased', or null when the changelog has none. */
export function changelogDate(changelog, version) {
    for (const line of changelog.split(/\r?\n/u)) {
        const heading = /^## (\S+)(?:\s+[—–-]\s+(.*?))?\s*$/u.exec(line);
        if (!heading || heading[1] !== version) continue;
        const date = heading[2] ?? '';
        if (date === '' || /^unreleased$/iu.test(date)) return 'Unreleased';
        if (!/^\d{4}-\d{2}-\d{2}$/u.test(date)) throw new ReleaseError(`The ${version} changelog heading needs a date YYYY-MM-DD: ${line}`);
        return date;
    }
    return null;
}

/** The commands that tag commit by hand; a re-run of its run, or a run of Release by hand with the commit, then releases the tag. */
export const tagByHand = (tag, version, commit) =>
    `git fetch origin && git tag -a ${tag} -m "swa.ml ${version}" ${commit} && git push origin ${tag}`;

/** What to do once the commit is tagged by hand. */
const afterTagByHand = commit => `re-run this run, or run Release by hand with the commit ${commit}`;

/**
 * Whether the commit, ignoring the run that is asking, is ready to be released and how. Returns {action: 'release',
 * createTag} or {action: 'skip', reason}; throws a ReleaseError when the commit must not be released as it is.
 *
 * facts: plan (releasePlan); tagCommit (the commit vX.Y.Z names, or null); commit (the release commit, or null when
 * main has none); found (the release commit main has for the version, whatever the tag names; null for a commit named
 * by hand); requested (the commit was named by hand); checksPassed; commitVersion; standard (spec/standard.json
 * version); notes (the release notes exist); changelog (changelogDate, or 'invalid' with changelogError);
 * commitDay (UTC day of the commit); pinned (the edition is in publishedEditions; read for X.Y.0 only); canTag (the
 * workflow token may create a ref on the commit).
 */
export function evaluate(facts) {
    const { plan } = facts;
    const { tag, version, edition } = plan;
    // A version that is not ready releases nothing, unless someone asked for its release: a commit named by hand, or a
    // tag pushed for it, fails the run instead of being passed over.
    const notReady = reason => {
        if (facts.requested) throw new ReleaseError(`${facts.commit ?? 'The requested commit'} cannot release ${version}: ${reason}`);
        if (facts.tagCommit) {
            const merged = facts.found && facts.found !== facts.tagCommit
                ? `; if that merge is on main already (its release commit is now ${facts.found}), re-run the run of its push or run Release `
                    + `by hand with the commit ${facts.found}, which names what it still lacks` : '';
            throw new ReleaseError(`${tag} names ${facts.tagCommit}, which cannot release ${version}: ${reason}. Delete the tag `
                + `(git push origin :refs/tags/${tag}): the merge that completes ${version} tags its release commit${merged}.`);
        }
        return { action: 'skip', reason: `${version} is not ready: ${reason}` };
    };
    if (!facts.commit) return notReady('main has no commit with it');
    if (facts.commitVersion !== version)
        return notReady(`${facts.commit} carries version ${facts.commitVersion}`);
    if (!facts.notes) return notReady(`${plan.notes} is missing`);
    if (facts.changelog === null) return notReady(`CHANGELOG.md has no ${version} section`);
    if (facts.changelog === 'Unreleased') return notReady(`its changelog section is not dated`);
    if (plan.publication && !facts.pinned)
        return notReady(edition === '0.4' ? `the ${edition} PDF, manifest and checksum are not pinned in scripts/check-frozen-publications.mjs`
            : `the ${edition} reference manifest is not pinned in scripts/check-frozen-publications.mjs`);
    if (facts.changelog === 'invalid') throw new ReleaseError(facts.changelogError);
    if (facts.standard !== edition)
        throw new ReleaseError(`spec/standard.json at ${facts.commit} names the edition ${facts.standard}, but release ${version} is edition ${edition}`);
    if (facts.changelog !== facts.commitDay)
        throw new ReleaseError(`The ${version} changelog section is dated ${facts.changelog}, but its release commit ${facts.commit} is from `
            + `${facts.commitDay} (UTC). Date the section for the release day in a pull request; its merge releases it.`);
    if (!facts.checksPassed)
        throw new ReleaseError(`Language checks have not passed for the push of ${facts.commit} to main (yet): once they pass, the run of `
            + `that push releases it. If they failed or were cancelled, re-run them for that commit, or run Release by hand with a later `
            + `commit of main that carries ${version} and whose checks passed.`);
    if (facts.tagCommit && facts.tagCommit !== facts.commit)
        throw new ReleaseError(`${tag} names ${facts.tagCommit}, not the release commit ${facts.commit}. If the tag is wrong, delete it `
            + `(git push origin :refs/tags/${tag}) and run again.`);
    if (!facts.tagCommit && !facts.canTag)
        throw new ReleaseError(`GitHub does not let the workflow token tag ${facts.commit}: it changed a workflow file and is no longer the `
            + `head of main. Tag it by hand (${tagByHand(tag, version, facts.commit)}), then ${afterTagByHand(facts.commit)}.`);
    return { action: 'release', createTag: !facts.tagCommit };
}

/**
 * The decision of this run. facts adds to those of evaluate: released (the GitHub release exists) and source (the
 * commit whose push passed Language checks, for an automatic run; plan is the version that commit carries). Returns
 * {action: 'release', createTag, warning} (warning when a tag names a commit other than the release commit found),
 * {action: 'published'} (the release exists and names the commit requested), or {action: 'skip', reason, warning}.
 */
export function decide(facts) {
    const { tag } = facts.plan;
    if (facts.released) {
        if (!facts.tagCommit) throw new ReleaseError(`The ${tag} release exists, but the tag ${tag} does not`);
        if (facts.requested && facts.commit !== facts.tagCommit)
            throw new ReleaseError(`${tag} is released from ${facts.tagCommit}, not from ${facts.commit}`);
        return facts.requested ? { action: 'published' } : { action: 'skip', reason: `${tag} is released` };
    }
    // Only the run of the release commit's own push releases it (or any run of its version, once its tag exists).
    const otherPush = Boolean(facts.source) && !facts.tagCommit && facts.source !== facts.commit;
    let verdict;
    try {
        verdict = evaluate(facts);
    } catch (error) {
        if (!(error instanceof ReleaseError) || !otherPush) throw error;
        return { action: 'skip', reason: `${tag} is not released`, warning: error.message };
    }
    if (otherPush && verdict.action === 'release')
        return { action: 'skip', reason: `${tag} is not released`, warning: `${tag} is not released: its release commit ${facts.commit} is not `
            + `this push. The run of its own push releases it; if that run did not, run Release by hand with the commit ${facts.commit}.` };
    // A tag pushed by hand is released from the commit it names, which may not be the release commit main has for it.
    if (verdict.action === 'release' && facts.tagCommit && facts.found && facts.found !== facts.tagCommit)
        return { ...verdict, warning: `${tag} names ${facts.tagCommit}, not ${facts.found}, the release commit main has for ${facts.plan.version}: `
            + `it is released from ${facts.tagCommit}, whose release files are checked as those of any release commit.` };
    return verdict;
}

/**
 * What a run for a push says about the version main carried before the version of the commit pushed (this run releases
 * nothing of it; the runs of its own pushes do): a warning when that version looks passed over, or null. A version
 * that is released, or not ready and not tagged (left for the next one), is not reported. facts are those of decide.
 */
export function previousVersionWarning(facts) {
    const { tag } = facts.plan;
    if (facts.released) return null;
    let verdict;
    try {
        verdict = evaluate(facts);
    } catch (error) {
        if (!(error instanceof ReleaseError)) throw error;
        return `${tag} is not released, and main has moved on to another version: ${error.message}`;
    }
    if (verdict.action !== 'release') return null;
    return facts.tagCommit
        ? `${tag} names ${facts.tagCommit} but is not released, and main has moved on to another version: re-run the run of the push of `
            + `${facts.tagCommit}, or run Release by hand with the commit ${facts.tagCommit}.`
        : `${tag} is not released, and main has moved on to another version: its release commit ${facts.commit} is ready. The run of its `
            + `own push releases it; if that run did not, run Release by hand with the commit ${facts.commit}.`;
}

/** Code spans of one line kept as they are; fn rewrites the text between them. */
function outsideCodeSpans(line, fn) {
    let result = '', text = '', i = 0;
    while (i < line.length) {
        if (line[i] !== '`') { text += line[i++]; continue; }
        let run = 1;
        while (line[i + run] === '`') run++;
        const fence = '`'.repeat(run);
        let close = line.indexOf(fence, i + run);
        while (close >= 0 && line[close + run] === '`') {
            let end = close;
            while (line[end] === '`') end++;
            close = line.indexOf(fence, end);
        }
        if (close < 0) { text += line.slice(i, i + run); i += run; continue; }
        result += fn(text) + line.slice(i, close + run);
        text = '';
        i = close + run;
    }
    return result + fn(text);
}

/** Whether the `]` at index closes the text of an image `![…]`. */
function closesImage(text, index) {
    for (let depth = 0, i = index; i >= 0; i--) {
        if (text[i] === ']') depth++;
        else if (text[i] === '[' && --depth === 0) return text[i - 1] === '!';
    }
    return false;
}

/**
 * The release notes as the GitHub release shows them: a link relative to the notes file names a file of the release
 * commit (github.com/<repository>/blob/<tag>/<path>, an image its raw file), or the attached copy of a PDF, manifest
 * or checksum that the release attaches (Markdown stays on the page GitHub renders). Absolute URLs, anchors, footnotes
 * and code are kept.
 */
export function releaseBody(markdown, { repository, tag, notes, assets = [] }) {
    const site = `https://github.com/${repository}`;
    const directory = posix.dirname(notes);
    const downloads = new Map(assets.filter(path => !path.endsWith('.md'))
        .map(path => [path, `${site}/releases/download/${tag}/${posix.basename(path)}`]));
    const target = (href, image = false) => {
        if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/iu.test(href) || href === '') return href;
        const hash = href.indexOf('#');
        const path = hash < 0 ? href : href.slice(0, hash);
        const fragment = hash < 0 ? '' : href.slice(hash);
        const resolved = posix.normalize(path.startsWith('/') ? path.slice(1) : posix.join(directory, path));
        if (resolved === '..' || resolved.startsWith('../') || resolved === '.') return href;
        if (image) return `${site}/raw/${tag}/${resolved}`;
        if (!fragment && downloads.has(resolved)) return downloads.get(resolved);
        return `${site}/blob/${tag}/${resolved}${fragment}`;
    };
    const destination = (href, image) => href.startsWith('<') && href.endsWith('>') ? `<${target(href.slice(1, -1), image)}>` : target(href, image);
    const inline = text => text.replace(/\]\((\s*)(<[^>\n]*>|[^\s()]+)/gu,
        (_, space, href, offset) => `](${space}${destination(href, closesImage(text, offset))}`);
    let fence = null;
    return markdown.split('\n').map(line => {
        const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
        if (fence) {
            if (marker && marker[0] === fence[0] && marker.length >= fence.length && /^ {0,3}[`~]+\s*$/u.test(line)) fence = null;
            return line;
        }
        if (marker) { fence = marker; return line; }
        const reference = /^( {0,3}\[(?!\^)[^\]]+\]:[ \t]*)(<[^>]*>|\S+)(.*)$/u.exec(line);
        if (reference) return reference[1] + destination(reference[2], false) + reference[3];
        return outsideCodeSpans(line, inline);
    }).join('\n');
}

function git(root, ...args) {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitOrNull(root, ...args) {
    try { return git(root, ...args); } catch { return null; }
}

function jsonVersion(text) {
    try { return JSON.parse(text ?? '').version ?? null; } catch { return null; }
}

/** Whether the text of scripts/check-frozen-publications.mjs pins the edition's publication files. */
export function pinsEdition(module, edition) {
    return new RegExp(`^\\s*\\['${edition.replaceAll('.', '\\.')}',\\s*\\{\\s*(?:pdf|reference):`, 'mu').test(module ?? '');
}

/** What a commit says about release version: the facts whose last change on main makes its release commit. */
function releaseState(root, commit, plan) {
    let date;
    try { date = changelogDate(gitOrNull(root, 'show', `${commit}:CHANGELOG.md`) ?? '', plan.version); } catch { date = 'invalid'; }
    return JSON.stringify([
        jsonVersion(gitOrNull(root, 'show', `${commit}:package.json`)),
        jsonVersion(gitOrNull(root, 'show', `${commit}:spec/standard.json`)),
        date,
        git(root, 'ls-tree', commit, '--', ...plan.releaseFiles),
        plan.publication && pinsEdition(gitOrNull(root, 'show', `${commit}:scripts/check-frozen-publications.mjs`), plan.edition),
    ]);
}

/**
 * The release commit of plan's version: the last commit of base's first-parent history that changed the version, the
 * edition, the date of the version's changelog section, one of its release files or, for X.Y.0, the pin of the
 * edition; null when none did.
 */
export function findReleaseCommit(root, base, plan, limit = 2000) {
    const history = git(root, 'rev-list', '--first-parent', `--max-count=${limit + 1}`, base).split('\n').filter(Boolean);
    let state = releaseState(root, history[0], plan);
    for (let i = 0; i < history.length; i++) {
        if (i + 1 === history.length) return history.length > limit ? null : history[i];
        const before = releaseState(root, history[i + 1], plan);
        if (before !== state) return history[i];
        state = before;
    }
    return null;
}

/**
 * The last commit of head's first-parent history, from head back to oldest, whose package.json carries version (oldest
 * when none after it does). A commit after it carries another version, so it neither releases this version nor
 * changes its release commit: findReleaseCommit starts from here.
 */
export function lastCommitOfVersion(root, head, oldest, version) {
    for (const commit of git(root, 'rev-list', '--first-parent', head, `^${oldest}`).split('\n').filter(Boolean))
        if (jsonVersion(gitOrNull(root, 'show', `${commit}:package.json`)) === version) return commit;
    return oldest;
}

/** Whether commit is on base's first-parent history. */
export function onFirstParentHistory(root, base, commit) {
    return git(root, 'rev-list', '--first-parent', base).split('\n').includes(commit);
}

/**
 * Whether the workflow token may create a ref on commit (GitHub changelog, 2 November 2023: a new ref on a commit that
 * changes a workflow file needs the workflows permission unless the commit already has a ref; reports also show
 * refusals where the commit's workflow files differ from main's). True for main's head, or for a commit that changed no
 * workflow file and has main's workflow files.
 */
export function workflowTokenCanTag(root, head, commit) {
    if (commit === head) return true;
    const parent = gitOrNull(root, 'rev-parse', '--verify', '--quiet', `${commit}^1`)?.trim();
    const unchanged = (from, to) => gitOrNull(root, 'diff', '--quiet', from, to, '--', WORKFLOWS) !== null;
    return Boolean(parent) && unchanged(parent, commit) && unchanged(commit, head);
}

function api(...args) {
    return execFileSync('gh', ['api', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function apiOrNull(...args) {
    try {
        return api(...args);
    } catch (error) {
        if (/HTTP 404/u.test(String(error.stderr ?? ''))) return null;
        throw error;
    }
}

/** The commit the remote tag names, following an annotated tag; null when there is no such tag. */
function remoteTagCommit(repository, tag) {
    const ref = apiOrNull(`repos/${repository}/git/ref/tags/${tag}`, '--jq', '[.object.type, .object.sha] | join(" ")');
    if (ref === null) return null;
    let [type, sha] = ref.split(' ');
    for (let depth = 0; type === 'tag' && depth < 5; depth++)
        [type, sha] = api(`repos/${repository}/git/tags/${sha}`, '--jq', '[.object.type, .object.sha] | join(" ")').split(' ');
    if (type !== 'commit') throw new ReleaseError(`${tag} does not name a commit`);
    return sha;
}

function checksPassed(repository, commit) {
    const count = api('-X', 'GET', `repos/${repository}/actions/workflows/ci.yml/runs`, '-f', `head_sha=${commit}`, '-f', 'event=push',
        '-f', 'branch=main', '-f', 'status=success', '-f', 'per_page=1', '--jq', '.total_count');
    return Number(count) > 0;
}

function output(values) {
    const lines = Object.entries(values).map(([key, value]) => `${key}=${value}`);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
    console.log(lines.join('\n'));
}

function summary(text) {
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

const escapeCommand = text => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

/**
 * The facts about plan's version for decide: the release commit (the commit named by hand, the commit the version's
 * tag names, or the one found back from base) and whether it is ready; for X.Y.0, the release commit's tree, whose
 * frozen-publication check runs when the decision is to release.
 */
async function examine({ root, repository, head, firstParent }, plan, { named = null, base = head, source = '' }) {
    const released = apiOrNull(`repos/${repository}/releases/tags/${plan.tag}`, '--jq', '.id') !== null;
    const tagCommit = remoteTagCommit(repository, plan.tag);
    if (tagCommit && !released && !firstParent(tagCommit))
        throw new ReleaseError(`${plan.tag} names ${tagCommit}, which is not a commit of main's first-parent history`);
    // A released version needs only its tag; the release commit is looked for otherwise.
    const found = named || released ? null : findReleaseCommit(root, base, plan);
    const commit = named ?? tagCommit ?? found;
    const read = path => commit ? gitOrNull(root, 'show', `${commit}:${path}`) : null;
    const facts = { plan, released, tagCommit, commit, found, requested: Boolean(named), source };
    if (commit && !released) {
        facts.commitVersion = jsonVersion(read('package.json'));
        facts.standard = jsonVersion(read('spec/standard.json'));
        facts.notes = read(plan.notes) !== null;
        try {
            facts.changelog = changelogDate(read('CHANGELOG.md') ?? '', plan.version);
        } catch (error) {
            if (!(error instanceof ReleaseError)) throw error;
            Object.assign(facts, { changelog: 'invalid', changelogError: error.message });
        }
        facts.commitDay = new Date(Number(git(root, 'show', '-s', '--format=%ct', commit).trim()) * 1000).toISOString().slice(0, 10);
        facts.checksPassed = checksPassed(repository, commit);
        facts.canTag = workflowTokenCanTag(root, head, commit);
    }

    // The release commit's own tree: its frozen-publication check and the files the release attaches.
    let tree = null;
    const checkout = () => {
        tree = join(mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'release-')), 'tree');
        git(root, 'worktree', 'add', '--detach', tree, commit);
        const frozen = join(tree, 'scripts', 'check-frozen-publications.mjs');
        return existsSync(frozen) ? import(pathToFileURL(frozen).href) : null;
    };
    if (commit && !released && plan.publication) {
        const module = await checkout();
        facts.pinned = Boolean(module?.publishedEditions?.has(plan.edition) || module?.referenceEditions?.has(plan.edition));
        if (facts.pinned && decide(facts).action === 'release') {
            try {
                await module.checkFrozenPublications(tree, { editions: [plan.edition], releaseDate: facts.changelog });
            } catch (error) {
                throw new ReleaseError(`The ${plan.edition} publication of ${commit} fails its frozen check: ${error.message}`);
            }
        }
    }
    const releaseTree = async () => {
        if (!tree && plan.publication) await checkout();
        return tree;
    };
    return { facts, commit, read, releaseTree };
}

/**
 * The version main carried before the version of commit, and the last commit that carried it: the first parent of the
 * last first-parent commit up to commit that changed the version in package.json. Null when there is none, or when
 * that version is no release version X.Y.Z.
 */
export function previousVersion(root, commit) {
    const version = of => jsonVersion(gitOrNull(root, 'show', `${of}:package.json`));
    for (const changed of git(root, 'rev-list', '--first-parent', commit, '--', 'package.json').split('\n').filter(Boolean)) {
        const parent = gitOrNull(root, 'rev-parse', '--verify', '--quiet', `${changed}^1`)?.trim();
        if (!parent) return null;
        const before = version(parent);
        if (before === version(changed)) continue;
        try {
            return { plan: releasePlan(before), base: parent };
        } catch {
            return null;
        }
    }
    return null;
}

/** Whether version X.Y.Z is lower than the version of tag vX.Y.Z (false when tag names no such version). */
export function olderThan(version, tag) {
    const parse = text => /^(\d+)\.(\d+)\.(\d+)$/u.exec(text ?? '')?.slice(1).map(Number) ?? null;
    const a = parse(version), b = parse(/^v(.*)$/u.exec(tag ?? '')?.[1]);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
    return false;
}

function warn(title, text) {
    console.log(`::warning title=${title}::${escapeCommand(text)}`);
    summary(text);
}

async function main() {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const repository = process.env.REPOSITORY ?? '';
    if (!/^[\w.-]+\/[\w.-]+$/u.test(repository)) throw new ReleaseError('REPOSITORY must name owner/repository');
    const head = gitOrNull(root, 'rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main^{commit}')?.trim();
    if (!head) throw new ReleaseError('The checkout needs origin/main with its history (fetch-depth: 0)');
    const source = process.env.SOURCE_SHA ?? '';
    if (source && !/^[0-9a-f]{40}$/u.test(source)) throw new ReleaseError('SOURCE_SHA must be a full commit hash');
    const requestedName = (process.env.RELEASE_COMMIT ?? '').trim();
    if (requestedName && !/^[0-9a-f]{7,40}$/u.test(requestedName)) throw new ReleaseError('The commit to release must be a commit hash');
    if (source && requestedName) throw new ReleaseError('Give SOURCE_SHA (a run for a push) or RELEASE_COMMIT (the commit to release), not both');
    // A run for a push is about the commit pushed. Without it, the run would take the version of main's head instead,
    // which a later merge may have changed, and pass over the release of the commit pushed.
    if (!source && !requestedName && process.env.GITHUB_EVENT_NAME === 'workflow_run')
        throw new ReleaseError('A run for a push to main needs SOURCE_SHA, the commit whose push passed Language checks');

    const firstParent = commit => gitOrNull(root, 'cat-file', '-e', `${commit}^{commit}`) !== null && onFirstParentHistory(root, head, commit);
    if (source && !firstParent(source))
        throw new ReleaseError(`${source}, whose push passed Language checks, is not a commit of main's first-parent history`);
    // A commit named by hand, or chosen by the decide job, releases its own version, even once main has a newer one.
    let named = null;
    if (requestedName) {
        named = gitOrNull(root, 'rev-parse', '--verify', '--quiet', `${requestedName}^{commit}`)?.trim() ?? null;
        if (!named || !firstParent(named)) throw new ReleaseError(`${requestedName} is not a commit of main's first-parent history`);
    }
    const context = { root, repository, head, firstParent };

    // A run for a push also says when the version main carried before looks passed over: the run of its release commit
    // may not have run (its Language checks were cancelled or failed) before a merge moved main to the next version.
    // This run is about its own version: what goes wrong while looking at the version before is only reported.
    if (source) {
        let previous = null;
        try {
            previous = previousVersion(root, source);
            const warning = previous && previousVersionWarning((await examine(context, previous.plan, { base: previous.base, source })).facts);
            if (warning) warn(`${previous.plan.tag} is not released`, warning);
        } catch (error) {
            const what = previous ? previous.plan.tag : 'the version before';
            if (error instanceof ReleaseError) warn(`${what} is not released`, `${what} is not released, and main has moved on to another version: ${error.message}`);
            else {
                // execFileSync puts the command's stderr (gh's reason, such as HTTP 502) on the lines after the first.
                const cause = String(error?.message ?? '').trim().replaceAll(/\s*\n\s*/gu, ': ');
                warn(`${what} is not checked`, `Could not check whether ${what} is released: ${cause || String(error)}`);
            }
        }
    }

    // The version of this run: that of the commit named, of the commit pushed, or (a run by hand without a commit) of
    // main's head.
    const plan = releasePlan(jsonVersion(git(root, 'show', `${named ?? (source || head)}:package.json`)));
    if (plan.publication && releaseTag(plan.edition).tag !== plan.tag)
        throw new ReleaseError(`scripts/release-tags.mjs tags the edition ${plan.edition} as ${releaseTag(plan.edition).tag}, not ${plan.tag}`);
    const base = source ? lastCommitOfVersion(root, head, source, plan.version) : head;
    const { facts, commit, read, releaseTree } = await examine(context, plan, { named, base, source });

    const decision = decide(facts);
    if (decision.warning) warn(decision.action === 'skip' ? `${plan.tag} is not released` : `${plan.tag} names another commit`, decision.warning);
    if (decision.action === 'skip') {
        console.log(`Nothing to release: ${decision.reason}.`);
        summary(`Nothing to release: ${decision.reason}.`);
        output({ release: 'false', published: 'false', tag: plan.tag, version: plan.version, sha: commit ?? '', publication: String(plan.publication) });
        return;
    }

    // The notes and files of the release, as the release commit has them.
    const directory = process.env.RUNNER_TEMP || mkdtempSync(join(tmpdir(), 'release-'));
    const notes = join(directory, `release-${plan.version}.md`);
    const body = releaseBody(read(plan.notes) ?? '', { repository, tag: plan.tag, notes: plan.notes, assets: plan.assets });
    writeFileSync(notes, body.endsWith('\n') ? body : `${body}\n`);
    const assets = join(directory, `release-${plan.version}-assets.txt`);
    const tree = await releaseTree();
    const files = plan.assets.map(path => resolve(tree, ...path.split('/')));
    for (const file of files) if (!existsSync(file)) throw new ReleaseError(`The release file ${file} is missing`);
    writeFileSync(assets, files.map(file => `${file}\n`).join(''));

    const release = decision.action === 'release';
    // A version released after a newer one (its run came late) does not become the latest release.
    const latest = !release || !olderThan(plan.version, apiOrNull(`repos/${repository}/releases/latest`, '--jq', '.tag_name'));
    const what = !release ? `${plan.tag} is released from ${commit}`
        : decision.createTag ? `Release ${plan.tag} from ${commit}, tagging it` : `Release ${plan.tag}, which names ${commit}`;
    const contents = plan.publication ? `edition ${plan.edition}, with its reference and publication files` : 'notes only';
    console.log(`${what}: swa.ml ${plan.version}, ${contents}${latest ? '' : ', not as the latest release'}.`);
    summary(`### ${what}\n\nswa.ml ${plan.version}, ${contents}${latest ? '' : ', not as the latest release'}.\n\n<details><summary>Release notes</summary>\n\n${body}\n\n</details>`);
    output({ release: String(release), published: String(!release), tag: plan.tag, version: plan.version, sha: commit,
        publication: String(plan.publication), 'create-tag': String(release && decision.createTag), latest: String(latest), notes, assets });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        await main();
    } catch (error) {
        if (!(error instanceof ReleaseError)) throw error;
        console.log(`::error::${escapeCommand(error.message)}`);
        process.exitCode = 1;
    }
}
