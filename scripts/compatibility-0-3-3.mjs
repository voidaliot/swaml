#!/usr/bin/env node
// Gate D of swa.ml 0.4 (docs/MIGRATION_0_4.md, docs/RELEASE_0_4_0.md): every example of the 3.2 language keeps its results
// after swaml migrate. test/fixtures/compatibility-0-3-3/recorded.json holds, recorded once, the results of release
// 0.3.3 (tag v0.3.3, the implementation built from a clean checkout and run on the Node.js version it names) for every
// run of examples/simulation/runs.json and every case of every example at the sources commit (main before the 0.4 work,
// which holds the examples of 0.3.3 and the later window-lifter tutorial): verdict, status, final stores, machine states,
// deployments, per-kind observation counts and one order-sensitive digest per component of the normalized trace. The
// check runs the same subjects from the workspace sources, which swaml migrate wrote (and three hand rewrites changed,
// see ACCEPTED), with this implementation, and compares.
//
// Normalization (both sides): ordinal, profile and languageVersion are left out, and so is every range and uri in an
// observation (migration moves text). Statement identities stay: migrate keeps every statement and only appends exit;
// to a state that 3.2 passed through. Every other difference must be listed in ACCEPTED with the rule or rewrite that
// makes it; an accepted difference that no longer differs fails as well.
//
//   node scripts/compatibility-0-3-3.mjs                                        check this build (out/)
//   node scripts/compatibility-0-3-3.mjs record <built v0.3.3 checkout> <commit>  record once, from a clean build of
//                                                                               v0.3.3 and the sources at <commit>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtureFile = join(root, 'test', 'fixtures', 'compatibility-0-3-3', 'recorded.json');
const RELEASE_COMMIT = '719b54ec6d25a55b42bbba4410b5e7fee5728596';
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const canonicalJson = value => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

/**
 * The accepted differences, by result id or by model (every result of that model): what may differ (any of verdict,
 * status, stores, machines, deployments, kinds, components) and why. Every other difference fails, and so does an
 * accepted difference that no result shows any more. None of them changes a verdict, a status or a final store.
 */
export const ACCEPTED = {
    'run States::Demo of examples/04-stateful-function.swaml': { differs: ['components'],
        reason: 'RST-S01: migrate writes exit; in the state Done, which 3.2 passed through; the leave observation names that exit; as its source' },
    'examples/19-interruptible-function.swaml': { differs: ['components', 'kinds', 'machines'],
        reason: 'KWR-G01: migrate rewrites the interruptible region as the state Region1, whose event line on receive cancels the wait; state and leave observations replace arm and interrupt, and the receiver keeps its state' },
    'examples/32-calibration-bench.swaml': { differs: ['components', 'kinds', 'machines'],
        reason: 'KWR-G01: the interruptible region of listen, which migrate refuses (it stands in a receive branch, and listen waits outside it), is rewritten by hand as the states Waiting, Converting and Done (docs/MIGRATION_0_4.md); every verdict and final store is kept' },
    'examples/showcase/autosar-adaptive-v2x-telemetry.swaml': { differs: ['components', 'kinds', 'machines'],
        reason: 'KWR-G01: the interruptible region of backoff, which migrate refuses (backoff has a parameter), is rewritten by hand as the states Idle and Waiting released on start; every verdict and final store is kept; from 0.5 also SCH-R01, the if test of a state is a step (ADR 0031)' },
    'examples/showcase/autosar-classic-door-controller.swaml': { differs: ['components', 'kinds', 'machines'],
        reason: 'KWR-G01: the interruptible region of writeAllJob, which migrate refuses (it is released by a request), is rewritten by hand as the states Idle, Programming and Hanging released on start; every verdict and final store is kept; from 0.5 also SCH-R01, the if test of a state is a step (ADR 0031)' },
    'examples/56-cooling-fan.swaml': { differs: ['components'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes; every verdict, final store and state is kept' },
    'examples/showcase/cloud-fleet-monitoring.swaml': { differs: ['components'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes; every verdict, final store and state is kept' },
    'examples/tutorial/window-lifter/steps/step6-requirements.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
    'examples/tutorial/window-lifter/steps/step7-views.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
    'examples/tutorial/window-lifter/window-lifter.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
};

/** An observation without ordinal, profile, languageVersion and every range and uri, at any depth. */
function normalizedEvent(event) {
    const strip = value => {
        if (Array.isArray(value))
            return value.map(strip);
        if (!value || typeof value !== 'object')
            return value;
        return Object.fromEntries(Object.entries(value).filter(([k]) => !['range', 'uri'].includes(k)).map(([k, v]) => [k, strip(v)]));
    };
    const { ordinal: _o, profile: _p, languageVersion: _l, ...rest } = event;
    return strip(rest);
}
/** What gate D compares of one run or case result. */
export function summary(result) {
    const isRun = Array.isArray(result.trace) && 'status' in result, run = isRun ? result : result.run, kinds = {}, per = {};
    for (const event of (run?.trace ?? []).map(normalizedEvent)) {
        kinds[event.kind] = (kinds[event.kind] ?? 0) + 1;
        (per[String(event.subject ?? '').split('.')[0]] ??= []).push(canonicalJson(event));
    }
    const verdict = isRun ? null : { result: result.result ?? null, reason: result.reason ?? null, message: result.message ?? null, threw: result.threw ?? null };
    return { verdict, status: run?.status ?? null, stores: run?.stores ?? null, machines: Object.fromEntries(Object.entries(run?.machines ?? {}).map(([k, v]) => [k, v.state]).sort()),
        deployments: run?.deployments ?? null, kinds: Object.fromEntries(Object.entries(kinds).sort()),
        components: Object.fromEntries(Object.entries(per).sort().map(([c, lines]) => [c, sha256(lines.join('\n'))])) };
}

/** The subjects: every run of runs.json and the cases of every example (not under an invalid directory), with options. */
async function subjects(read, examples) {
    const { caseOptions } = await import('./simulation-cases.mjs');
    const runs = JSON.parse(read('examples/simulation/runs.json')), cases = JSON.parse(read('examples/simulation/cases.json'));
    const out = runs.map(run => ({ id: `run ${run.case ?? run.target} of ${run.model}`, model: run.model, ...(run.case ? { case: run.case } : { target: run.target }), options: JSON.parse(read(run.options)) }));
    for (const model of examples)
        out.push({ id: `cases of ${model}`, model, tests: true, options: caseOptions(cases, model) });
    return out;
}
const exampleFiles = paths => paths.filter(p => p.startsWith('examples/') && p.endsWith('.swaml') && !p.split('/').includes('invalid')).sort();

/** Runs every subject with the implementation built at buildRoot; yields [id, model, summary]. */
async function* results(buildRoot, list, read) {
    const base = pathToFileURL(buildRoot.replace(/[\\/]?$/u, '/')).href;
    const { EmptyFileSystem } = await import(base + 'node_modules/langium/lib/index.js');
    const { parseHelper } = await import(base + 'node_modules/langium/lib/test/index.js');
    const { createSwamlServices } = await import(base + 'out/src/language/swaml-module.js');
    const { simulate, runCase, eachTest } = await import(base + 'out/src/simulation/simulator.js');
    const attempt = f => { try { return f(); } catch (error) { return { threw: `${error?.constructor?.name}: ${error?.message}` }; } };
    for (const subject of list) {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(read(subject.model), { documentUri: `file:///${subject.model}`, validation: true });
        const errors = (document.diagnostics ?? []).filter(d => d.severity === 1);
        if (errors.length) {
            yield [subject.id, subject.model, { invalid: errors.map(e => e.message).slice(0, 3) }];
            continue;
        }
        const models = [document.parseResult.value];
        if (subject.tests) {
            const all = attempt(() => [...eachTest(models, subject.options)]);
            if (!Array.isArray(all))
                yield [subject.id, subject.model, summary(all)];
            else
                for (const result of all)
                    yield [`case ${result.case} of ${subject.model}`, subject.model, summary(result)];
        }
        else if (subject.case)
            yield [subject.id, subject.model, summary(attempt(() => runCase(models, subject.case, subject.options)))];
        else
            yield [subject.id, subject.model, summary(attempt(() => simulate(models, subject.target, subject.options)))];
    }
}

async function record(buildRoot, commit) {
    if (existsSync(fixtureFile))
        throw Error('Gate D is recorded once; recorded.json exists.');
    const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
    const pkg = JSON.parse(readFileSync(join(buildRoot, 'package.json'), 'utf8'));
    if (git(buildRoot, 'rev-parse', 'HEAD') !== RELEASE_COMMIT || pkg.version !== '0.3.3' || git(buildRoot, 'status', '--porcelain', '--', 'src', 'libraries', 'langium-config.json', 'package.json', 'package-lock.json'))
        throw Error(`Record only from a clean, built checkout of v0.3.3 (${RELEASE_COMMIT}).`);
    const sourcesCommit = git(root, 'rev-parse', `${commit}^{commit}`);
    const examples = exampleFiles(git(root, 'ls-tree', '-r', '--name-only', sourcesCommit, 'examples/').split('\n'));
    // The exact bytes at the sources commit (git show without trimming).
    const text = path => execFileSync('git', ['-C', root, 'show', `${sourcesCommit}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const list = await subjects(text, examples), entries = {}, sources = {};
    for (const s of list)
        sources[s.model] = sha256(text(s.model).replaceAll('\r\n', '\n'));
    for await (const [id, model, result] of results(buildRoot, list, text))
        entries[id] = { model, ...result };
    const fixture = {
        gate: 'D (swa.ml 0.4): the examples of the 3.2 language keep their results after swaml migrate',
        recordedWith: { release: 'v0.3.3', implementation: pkg.version, commit: RELEASE_COMMIT, node: process.version, sourcesCommit, script: `scripts/compatibility-0-3-3.mjs sha256 ${sha256(readFileSync(fileURLToPath(import.meta.url), 'utf8').replaceAll('\r\n', '\n'))}`,
            command: `node scripts/compatibility-0-3-3.mjs record <clean, built checkout of v0.3.3> ${sourcesCommit}` },
        normalization: 'ordinal, profile and languageVersion left out, and every range and uri at any depth of an observation; per-component digests are SHA-256 of the canonical observations of that component joined by newlines',
        sources, entries: '@' };
    mkdirSync(dirname(fixtureFile), { recursive: true });
    writeFileSync(fixtureFile, JSON.stringify(fixture, null, 2).replace('"entries": "@"', '"entries": {\n' + Object.entries(entries).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n  }') + '\n');
    return `Recorded gate D: ${Object.keys(entries).length} results of ${Object.keys(sources).length} examples from v0.3.3 (${RELEASE_COMMIT}) on Node.js ${process.version}, sources at ${sourcesCommit}.`;
}

/** Gate D: compares this build on the workspace sources with the recording; returns the report and the failures. */
export async function check() {
    const fixture = JSON.parse(readFileSync(fixtureFile, 'utf8')), failures = [], accepted = [], seen = new Set();
    const read = path => readFileSync(join(root, ...path.split('/')), 'utf8');
    const models = [...new Set(Object.values(fixture.entries).map(e => e.model))];
    const missingModels = models.filter(m => !existsSync(join(root, ...m.split('/'))));
    failures.push(...missingModels.map(m => `${m}: recorded, but no longer in the workspace`));
    const list = (await subjects(read, exampleFiles(models))).filter(s => !missingModels.includes(s.model) && (s.tests || fixture.entries[s.id]));
    let same = 0;
    const shown = new Map();
    for await (const [id, model, actual] of results(root, list, read)) {
        seen.add(id);
        const expected = fixture.entries[id];
        if (!expected) {
            failures.push(`${id}: not in the 0.3.3 recording`);
            continue;
        }
        const { model: _m, ...recorded } = expected;
        const differs = Object.keys({ ...recorded, ...actual }).filter(k => canonicalJson(recorded[k]) !== canonicalJson(actual[k])).sort();
        const key = ACCEPTED[id] ? id : ACCEPTED[model] ? model : undefined, allowed = key && ACCEPTED[key];
        if (allowed) {
            accepted.push(id);
            for (const k of differs)
                (shown.get(key) ?? shown.set(key, new Set()).get(key)).add(k);
            const unexpected = differs.filter(k => !allowed.differs.includes(k));
            if (unexpected.length)
                failures.push(`${id}: differs from 0.3.3 beyond its accepted difference (${allowed.differs.join(', ')}): ${unexpected.map(k => `${k}: ${canonicalJson(recorded[k]).slice(0, 300)} -> ${canonicalJson(actual[k]).slice(0, 300)}`).join('; ')}`);
        }
        else if (differs.length)
            failures.push(`${id}: differs from 0.3.3: ${differs.map(k => `${k}: ${canonicalJson(recorded[k]).slice(0, 400)} -> ${canonicalJson(actual[k]).slice(0, 400)}`).join('; ')}`);
        else
            same++;
    }
    for (const id of Object.keys(fixture.entries))
        if (!seen.has(id) && !missingModels.includes(fixture.entries[id].model))
            failures.push(`${id}: recorded, not run`);
    for (const [key, allowed] of Object.entries(ACCEPTED)) {
        if (!fixture.entries[key] && !models.includes(key))
            failures.push(`${key}: accepted, but not recorded`);
        const gone = allowed.differs.filter(k => !shown.get(key)?.has(k));
        if (gone.length)
            failures.push(`${key}: no result shows the accepted difference ${gone.join(', ')} any more; remove it from ACCEPTED`);
    }
    const report = `Gate D (examples of 0.3.3 after swaml migrate): ${same} of ${Object.keys(fixture.entries).length} results identical, ${accepted.length} with an accepted difference (${Object.values(ACCEPTED).map(a => a.reason).filter((r, i, all) => all.indexOf(r) === i).length} reasons); ${failures.length} other differences. Recorded with ${fixture.recordedWith.release} (${fixture.recordedWith.commit}) on Node.js ${fixture.recordedWith.node}, sources at ${fixture.recordedWith.sourcesCommit}.`;
    return { report, failures };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    if (process.argv[2] === 'record')
        console.log(await record(process.argv[3], process.argv[4] ?? 'HEAD'));
    else {
        const { report, failures } = await check();
        console.log(report);
        if (failures.length) {
            console.error(failures.join('\n'));
            process.exitCode = 1;
        }
    }
}
