#!/usr/bin/env node
// Gate E of swa.ml 0.5 (docs/MIGRATION_0_5.md, ADR 0030, ADR 0031): every example of release 0.4.0 keeps its results
// after swaml migrate. test/fixtures/compatibility-0-4/recorded.json holds, recorded once, the results of release 0.4.0
// (tag v0.4.0, the implementation built from a clean checkout and run on the Node.js version it names) for every run of
// examples/simulation/runs.json and every case of every example at the sources commit (the release commit itself), with
// the normalization and summary of gate D (scripts/compatibility-0-3-3.mjs), and, for every view of every example, the
// subjects it selected. The check runs the same subjects from the workspace sources, which swaml migrate wrote, with this
// implementation, and compares; and it selects the saved views of each example's side file
// (.vscode/swaml/diagrams/<example>.json, VEW-M03) with the language package's helper and compares them with the views of
// 0.4. When the sources commit is in the clone, it also checks that each workspace example is exactly what swaml migrate
// makes of its 0.4.0 text (a shallow clone skips that part and says so). The view filters of the 0.4.0 examples hold no
// comment, so test/fixtures/compatibility-0-4/views/*.swaml are 0.4 sources written for this gate (review G2: comments
// in every place a filter holds one, strings that look like comments); views-recorded.json holds, recorded once with the
// same v0.4.0 build, what each of their views selects, and the check migrates each with swaml migrate --from 0.4 and
// selects the saved views it writes. Likewise test/fixtures/compatibility-0-4/runs/*.swaml are 0.4 sources written for
// behaviour that no 0.4.0 example shows (approver conditions on reviews H2 and H4: a spinning part on a Task, SCH-R04, and
// preemption at a send, SCH-R02); runs-recorded.json holds their case results recorded once with the same v0.4.0 build,
// and the check runs their cases after swaml migrate --from 0.4 and compares them like the examples, ACCEPTED included.
//
// Every difference must be listed in ACCEPTED with the rule that makes it; an accepted difference that no longer
// differs fails as well (gate E: an unnamed difference blocks).
//
//   node scripts/compatibility-0-4.mjs                                   check this build (out/)
//   node scripts/compatibility-0-4.mjs record <built v0.4.0 checkout>    record once, from a clean build of v0.4.0
//   node scripts/compatibility-0-4.mjs record-views <built v0.4.0 checkout>   the view fixtures, once, from the same build
//   node scripts/compatibility-0-4.mjs record-runs <built v0.4.0 checkout>    the run fixtures, once, from the same build
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { summary as summaryD } from './compatibility-0-3-3.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtureFile = join(root, 'test', 'fixtures', 'compatibility-0-4', 'recorded.json');
const viewFixtures = join(root, 'test', 'fixtures', 'compatibility-0-4', 'views');
const viewsFixtureFile = join(root, 'test', 'fixtures', 'compatibility-0-4', 'views-recorded.json');
const runFixtures = join(root, 'test', 'fixtures', 'compatibility-0-4', 'runs');
const runsFixtureFile = join(root, 'test', 'fixtures', 'compatibility-0-4', 'runs-recorded.json');
/** The options of every case of the run fixtures. */
const RUN_FIXTURE_OPTIONS = { untilNs: 100000000 };
const RELEASE_COMMIT = '7ef3631c3d9e32813b488ac236c169292efb4689';
const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const canonicalJson = value => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

/**
 * What gate E compares of one run or case result: gate D's summary and the identities the run names (approver condition
 * P9 of #84): the routes of every offer, the ports of every observation and the subjects of every sample, sorted and
 * unique. A 0.4 source keeps every route, port and sample identity in 0.5, so 0.4 binding files and view keys stay valid;
 * identities is never an accepted difference.
 */
export function summary(result) {
    const run = Array.isArray(result.trace) && 'status' in result ? result : result.run, routes = new Set(), ports = new Set(), samples = new Set();
    for (const event of run?.trace ?? []) {
        if (event.kind === 'offer' && event.subject !== undefined)
            routes.add(String(event.subject));
        if (event.kind === 'sample' && event.subject !== undefined)
            samples.add(String(event.subject));
        for (const key of ['sourcePort', 'targetPort'])
            if (event[key] !== undefined)
                ports.add(String(event[key]));
    }
    const sorted = set => [...set].sort();
    return { ...summaryD(result), identities: { routes: sorted(routes), ports: sorted(ports), samples: sorted(samples) } };
}

/**
 * The accepted differences, by result id or by model (every result of that model): what may differ (any of verdict,
 * status, stores, machines, deployments, kinds, components, views, source; never identities) and why. Every other difference fails, and so
 * does an accepted difference that no result shows any more.
 */
export const ACCEPTED = {
    'examples/56-cooling-fan.swaml': { differs: ['components'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes; every verdict, final store and state is kept' },
    'examples/showcase/autosar-adaptive-v2x-telemetry.swaml': { differs: ['components'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes; every verdict, final store and state is kept' },
    'examples/showcase/autosar-classic-door-controller.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
    'examples/showcase/cloud-fleet-monitoring.swaml': { differs: ['components'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes; every verdict, final store and state is kept' },
    'examples/tutorial/window-lifter/steps/step6-requirements.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
    'examples/tutorial/window-lifter/steps/step7-views.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
    'test/fixtures/compatibility-0-4/runs/s4-spinning-part.swaml': { differs: ['components', 'kinds', 'stores'],
        reason: 'SCH-R04 (0.5, ADR 0031): the parts of an activation on a Task run one at a time until they wait or end, so a part that spins until its sibling sets a flag runs to its loop limit before the sibling starts (count 1 in 0.4, 100 in 0.5, 99 more writes); the loop limit exits silently and the case still passes; 0.5 warns at the loop (SW2026, SCH-D01) and swaml migrate notes it (docs/MIGRATION_0_5.md, docs/RELEASE_0_5_0.md)' },
    'test/fixtures/compatibility-0-4/runs/h4-preemption-probe.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R02 (0.5, ADR 0031): a higher Task preempts a preemptive lower one at its send, so z.b completes before x.c ends (one preempt observation; the order of observations changes, the stores and the verdict are kept); redefines const attribute preemptive: bool = false; on the lower Task keeps the 0.4 order, and swaml migrate notes the Core' },
    'examples/tutorial/window-lifter/window-lifter.swaml': { differs: ['components', 'kinds'],
        reason: 'SCH-R01 (0.5, ADR 0031): the test of an if in the braces of a state is a step like every other statement, so work of other occurrences ready at the same instant may run after it; the order of observations within some components changes, and a machine that waited for its input in 0.4 finds it already delivered (one receiveWait and one unlock fewer); every verdict, final store and state is kept' },
};

/** The subjects: every run of runs.json and the cases of every example (not under an invalid directory), with options. */
async function subjects(read, examples, buildRoot) {
    const { caseOptions } = await import(pathToFileURL(join(buildRoot, 'scripts', 'simulation-cases.mjs')).href);
    const runs = JSON.parse(read('examples/simulation/runs.json')), cases = JSON.parse(read('examples/simulation/cases.json'));
    const out = runs.map(run => ({ id: `run ${run.case ?? run.target} of ${run.model}`, model: run.model, ...(run.case ? { case: run.case } : { target: run.target }), options: JSON.parse(read(run.options)) }));
    for (const model of examples)
        out.push({ id: `cases of ${model}`, model, tests: true, options: caseOptions(cases, model) });
    return out;
}
const exampleFiles = paths => paths.filter(p => p.startsWith('examples/') && p.endsWith('.swaml') && !p.split('/').includes('invalid')).sort();

/**
 * Runs every subject with the implementation built at buildRoot; yields [id, model, summary]. views(model, models)
 * returns the selections of the model's views as { 'Package::name': [paths] }, or undefined when it has none.
 */
async function* results(buildRoot, list, read, views) {
    const base = pathToFileURL(buildRoot.replace(/[\\/]?$/u, '/')).href;
    const { EmptyFileSystem } = await import(base + 'node_modules/langium/lib/index.js');
    const { parseHelper } = await import(base + 'node_modules/langium/lib/test/index.js');
    const { createSwamlServices } = await import(base + 'out/src/language/swaml-module.js');
    const { simulate, runCase, eachTest } = await import(base + 'out/src/simulation/simulator.js');
    const attempt = f => { try { return f(); } catch (error) { return { threw: `${error?.constructor?.name}: ${error?.message}` }; } };
    const viewsDone = new Set();
    for (const subject of list) {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(read(subject.model), { documentUri: `file:///${subject.model}`, validation: true });
        const errors = (document.diagnostics ?? []).filter(d => d.severity === 1);
        if (errors.length) {
            yield [subject.id, subject.model, { invalid: errors.map(e => e.message).slice(0, 3) }];
            continue;
        }
        const models = [document.parseResult.value];
        if (!viewsDone.has(subject.model)) {
            viewsDone.add(subject.model);
            const selected = await views(subject.model, models, base);
            if (selected)
                yield [`views of ${subject.model}`, subject.model, { views: selected }];
        }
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

/** The views of a 0.4 model, selected with the 0.4 implementation (the View elements of its packages). */
async function views0_4(_model, models, base) {
    const { selectView } = await import(base + 'out/src/language/presentation.js');
    const out = {};
    for (const p of models[0].packages)
        for (const e of p.elements)
            if (e.$type === 'View')
                out[`${p.name}::${e.name}`] = selectView(e, models).map(s => s.path);
    return Object.keys(out).length ? out : undefined;
}
/** The saved views of a 0.5 model: its side file's views, selected with the language package's helper. */
async function views0_5(model, models, base) {
    const { readSavedViews, selectView } = await import(base + 'out/src/language/presentation.js');
    const { sideFilePath } = await import(base + 'out/src/migrate/side-file.js');
    const file = join(root, ...sideFilePath(model).split('/'));
    if (!existsSync(file))
        return undefined;
    const { views, problems } = readSavedViews(JSON.parse(readFileSync(file, 'utf8')).views);
    const out = Object.fromEntries(views.map(v => [`${v.package}::${v.name}`, selectView(v, models).map(s => s.path)]));
    for (const p of problems)
        out[`problem ${p}`] = [];
    return Object.keys(out).length ? out : undefined;
}

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 }).trim();
/** The package.json of buildRoot, after checking that it is a clean checkout of v0.4.0. */
function releaseBuild(buildRoot) {
    const pkg = JSON.parse(readFileSync(join(buildRoot, 'package.json'), 'utf8'));
    if (git(buildRoot, 'rev-parse', 'HEAD') !== RELEASE_COMMIT || pkg.version !== '0.4.0' || git(buildRoot, 'status', '--porcelain', '--', 'src', 'libraries', 'langium-config.json', 'package.json', 'package-lock.json'))
        throw Error(`Record only from a clean, built checkout of v0.4.0 (${RELEASE_COMMIT}).`);
    return pkg;
}
/** The view fixtures: test/fixtures/compatibility-0-4/views/*.swaml, as paths relative to the repository root. */
const viewFixtureFiles = () => existsSync(viewFixtures) ? readdirSync(viewFixtures).filter(f => f.endsWith('.swaml')).sort().map(f => `test/fixtures/compatibility-0-4/views/${f}`) : [];
/** The run fixtures: test/fixtures/compatibility-0-4/runs/*.swaml, as paths relative to the repository root. */
const runFixtureFiles = () => existsSync(runFixtures) ? readdirSync(runFixtures).filter(f => f.endsWith('.swaml')).sort().map(f => `test/fixtures/compatibility-0-4/runs/${f}`) : [];
const runFixtureSubjects = files => files.map(model => ({ id: `cases of ${model}`, model, tests: true, options: RUN_FIXTURE_OPTIONS }));
async function recordRuns(buildRoot) {
    if (existsSync(runsFixtureFile))
        throw Error('The run fixtures of gate E are recorded once; runs-recorded.json exists.');
    const pkg = releaseBuild(buildRoot), files = runFixtureFiles(), entries = {}, sources = {};
    const read = model => readFileSync(join(root, ...model.split('/')), 'utf8').replaceAll('\r\n', '\n');
    for (const model of files)
        sources[model] = sha256(read(model));
    for await (const [id, model, result] of results(buildRoot, runFixtureSubjects(files), read, views0_4)) {
        if (result.invalid)
            throw Error(`${model} is not a valid 0.4 source: ${result.invalid.join('; ')}`);
        entries[id] = { model, ...result };
    }
    writeFileSync(runsFixtureFile, JSON.stringify({
        gate: 'E (swa.ml 0.5): the case results of the 0.4 run fixtures in release 0.4.0 (approver conditions on reviews H2 and H4)',
        recordedWith: { release: 'v0.4.0', implementation: pkg.version, commit: RELEASE_COMMIT, node: process.version, options: RUN_FIXTURE_OPTIONS, command: 'node scripts/compatibility-0-4.mjs record-runs <clean, built checkout of v0.4.0>' },
        sources, entries: '@' }, null, 2).replace('"entries": "@"', '"entries": {\n' + Object.entries(entries).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n  }') + '\n');
    return `Recorded the run fixtures of gate E: ${Object.keys(entries).length} results of ${files.length} file(s) from v0.4.0 (${RELEASE_COMMIT}) on Node.js ${process.version}.`;
}
/** Parses one source with the implementation built at buildRoot; returns { models, errors }. */
async function parsed(buildRoot, model, text) {
    const base = pathToFileURL(buildRoot.replace(/[\\/]?$/u, '/')).href;
    const { EmptyFileSystem } = await import(base + 'node_modules/langium/lib/index.js');
    const { parseHelper } = await import(base + 'node_modules/langium/lib/test/index.js');
    const { createSwamlServices } = await import(base + 'out/src/language/swaml-module.js');
    const { Swaml } = createSwamlServices(EmptyFileSystem);
    const document = await parseHelper(Swaml)(text, { documentUri: `file:///${model}`, validation: true });
    return { models: [document.parseResult.value], errors: (document.diagnostics ?? []).filter(d => d.severity === 1).map(d => `${d.range.start.line + 1}: ${d.message}`), base };
}
async function recordViews(buildRoot) {
    if (existsSync(viewsFixtureFile))
        throw Error('The view fixtures of gate E are recorded once; views-recorded.json exists.');
    const pkg = releaseBuild(buildRoot), entries = {};
    for (const model of viewFixtureFiles()) {
        const text = readFileSync(join(root, ...model.split('/')), 'utf8').replaceAll('\r\n', '\n');
        const { models, errors, base } = await parsed(buildRoot, model, text);
        if (errors.length)
            throw Error(`${model} is not a valid 0.4 source: ${errors.join('; ')}`);
        entries[model] = { source: sha256(text), views: await views0_4(model, models, base) };
    }
    writeFileSync(viewsFixtureFile, JSON.stringify({
        gate: 'E (swa.ml 0.5): what each view of the 0.4 view fixtures selects in release 0.4.0 (review G2: comments in filters)',
        recordedWith: { release: 'v0.4.0', implementation: pkg.version, commit: RELEASE_COMMIT, node: process.version, command: 'node scripts/compatibility-0-4.mjs record-views <clean, built checkout of v0.4.0>' },
        entries }, null, 2) + '\n');
    return `Recorded the view fixtures of gate E: ${Object.values(entries).reduce((n, e) => n + Object.keys(e.views ?? {}).length, 0)} views of ${Object.keys(entries).length} file(s) from v0.4.0 (${RELEASE_COMMIT}) on Node.js ${process.version}.`;
}
/** The view fixtures checked with this build: each is migrated with swaml migrate --from 0.4 and its saved views selected. */
async function checkViews() {
    const failures = [], fixture = existsSync(viewsFixtureFile) ? JSON.parse(readFileSync(viewsFixtureFile, 'utf8')) : { entries: {} };
    const { migrateFile } = await import(pathToFileURL(join(root, 'out', 'src', 'migrate', 'tools.js')).href);
    const { sideFileWithViews } = await import(pathToFileURL(join(root, 'out', 'src', 'migrate', 'side-file.js')).href);
    const { readSavedViews, selectView } = await import(pathToFileURL(join(root, 'out', 'src', 'language', 'presentation.js')).href);
    let same = 0, total = 0;
    const files = viewFixtureFiles();
    for (const model of files.filter(m => !fixture.entries[m]))
        failures.push(`${model}: a view fixture that views-recorded.json does not hold (record it with record-views from v0.4.0)`);
    for (const [model, recorded] of Object.entries(fixture.entries)) {
        total += Object.keys(recorded.views ?? {}).length;
        if (!files.includes(model)) {
            failures.push(`${model}: recorded, but no longer in the workspace`);
            continue;
        }
        const text = readFileSync(join(root, ...model.split('/')), 'utf8').replaceAll('\r\n', '\n');
        if (sha256(text) !== recorded.source) {
            failures.push(`${model}: its text is not the text recorded with v0.4.0`);
            continue;
        }
        const m = await migrateFile(text, [], '0.4');
        if (m.refused.length || m.text === undefined) {
            failures.push(`${model}: swaml migrate --from 0.4 refuses it: ${m.refused.map(r => `${r.line}:${r.column} ${r.reason}`).join('; ')}`);
            continue;
        }
        const { models, errors } = await parsed(root, model, m.text);
        if (errors.length) {
            failures.push(`${model}: the migrated text does not validate: ${errors.join('; ')}`);
            continue;
        }
        const update = sideFileWithViews(undefined, m.views ?? []);
        const { views, problems } = readSavedViews(JSON.parse(update.text).views);
        const actual = Object.fromEntries(views.map(v => [`${v.package}::${v.name}`, selectView(v, models).map(x => x.path)]));
        for (const p of problems)
            failures.push(`${model}: the saved views it writes have a problem: ${p}`);
        for (const id of new Set([...Object.keys(recorded.views ?? {}), ...Object.keys(actual)])) {
            if (canonicalJson(recorded.views?.[id]) === canonicalJson(actual[id]))
                same++;
            else
                failures.push(`view ${id} of ${model}: selects ${canonicalJson(actual[id] ?? null).slice(0, 400)}, 0.4.0 selected ${canonicalJson(recorded.views?.[id] ?? null).slice(0, 400)}`);
        }
    }
    return { report: `${same} of ${total} views of ${Object.keys(fixture.entries).length} view fixture(s) select what 0.4.0 selected`, failures };
}

async function record(buildRoot) {
    if (existsSync(fixtureFile))
        throw Error('Gate E is recorded once; recorded.json exists.');
    const pkg = releaseBuild(buildRoot);
    const examples = exampleFiles(git(buildRoot, 'ls-tree', '-r', '--name-only', RELEASE_COMMIT, 'examples/').split('\n'));
    // The exact bytes at the release commit (git show without trimming).
    const text = path => execFileSync('git', ['-C', buildRoot, 'show', `${RELEASE_COMMIT}:${path}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
    const list = await subjects(text, examples, buildRoot), entries = {}, sources = {};
    for (const s of list)
        sources[s.model] = sha256(text(s.model).replaceAll('\r\n', '\n'));
    for await (const [id, model, result] of results(buildRoot, list, text, views0_4))
        entries[id] = { model, ...result };
    const fixture = {
        gate: 'E (swa.ml 0.5): the examples of release 0.4.0 keep their results and the subjects of their views after swaml migrate',
        recordedWith: { release: 'v0.4.0', implementation: pkg.version, commit: RELEASE_COMMIT, node: process.version, sourcesCommit: RELEASE_COMMIT, script: `scripts/compatibility-0-4.mjs sha256 ${sha256(readFileSync(fileURLToPath(import.meta.url), 'utf8').replaceAll('\r\n', '\n'))}`,
            command: 'node scripts/compatibility-0-4.mjs record <clean, built checkout of v0.4.0>' },
        normalization: 'as gate D: ordinal, profile and languageVersion left out, and every range and uri at any depth of an observation; per-component digests are SHA-256 of the canonical observations of that component joined by newlines; views: the identity paths each view selects, in order',
        sources, entries: '@' };
    mkdirSync(dirname(fixtureFile), { recursive: true });
    writeFileSync(fixtureFile, JSON.stringify(fixture, null, 2).replace('"entries": "@"', '"entries": {\n' + Object.entries(entries).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n  }') + '\n');
    return `Recorded gate E: ${Object.keys(entries).length} results of ${Object.keys(sources).length} examples from v0.4.0 (${RELEASE_COMMIT}) on Node.js ${process.version}.`;
}

/** Whether each workspace example is what swaml migrate makes of its 0.4.0 text; undefined when the commit is not here. */
async function sources(fixture) {
    try {
        execFileSync('git', ['-C', root, 'cat-file', '-e', `${fixture.recordedWith.sourcesCommit}^{commit}`], { stdio: 'ignore' });
    }
    catch {
        return undefined;
    }
    const { migrateFile } = await import(pathToFileURL(join(root, 'out', 'src', 'migrate', 'tools.js')).href);
    const out = [];
    for (const model of Object.keys(fixture.sources)) {
        const file = join(root, ...model.split('/'));
        if (!existsSync(file))
            continue;
        const old = execFileSync('git', ['-C', root, 'show', `${fixture.recordedWith.sourcesCommit}:${model}`], { encoding: 'utf8', maxBuffer: 1 << 28 });
        const m = await migrateFile(old, [], '0.4'), expected = m.current ? old : m.text, actual = readFileSync(file, 'utf8');
        if (m.refused.length || expected === undefined)
            out.push([model, `swaml migrate --from 0.4 refuses its 0.4.0 text: ${m.refused.map(r => `${r.line}:${r.column} ${r.reason}`).join('; ')}`]);
        else if (expected !== actual)
            out.push([model, 'the workspace file is not what swaml migrate makes of its 0.4.0 text']);
    }
    return out;
}

/** Gate E: compares this build on the workspace sources with the recording; returns the report and the failures. */
export async function check() {
    const fixture = JSON.parse(readFileSync(fixtureFile, 'utf8')), failures = [], accepted = [], seen = new Set();
    const read = path => readFileSync(join(root, ...path.split('/')), 'utf8');
    const models = [...new Set(Object.values(fixture.entries).map(e => e.model))];
    const missingModels = models.filter(m => !existsSync(join(root, ...m.split('/'))));
    failures.push(...missingModels.map(m => `${m}: recorded, but no longer in the workspace`));
    const list = (await subjects(read, exampleFiles(models), root)).filter(s => !missingModels.includes(s.model) && (s.tests || fixture.entries[s.id]));
    let same = 0;
    const shown = new Map();
    const compare = (id, model, actual, entries = fixture.entries) => {
        seen.add(id);
        const expected = entries[id];
        if (!expected) {
            failures.push(`${id}: not in the 0.4.0 recording`);
            return;
        }
        const { model: _m, ...recorded } = expected;
        const differs = Object.keys({ ...recorded, ...actual }).filter(k => canonicalJson(recorded[k]) !== canonicalJson(actual[k])).sort();
        const key = ACCEPTED[id] ? id : ACCEPTED[model] ? model : undefined, allowed = key && ACCEPTED[key];
        if (allowed?.differs.includes('identities'))
            failures.push(`${id}: ACCEPTED lists identities, which is never an accepted difference (a 0.4 source keeps every route, port and sample identity)`);
        if (allowed) {
            accepted.push(id);
            for (const k of differs)
                (shown.get(key) ?? shown.set(key, new Set()).get(key)).add(k);
            const unexpected = differs.filter(k => !allowed.differs.includes(k));
            if (unexpected.length)
                failures.push(`${id}: differs from 0.4.0 beyond its accepted difference (${allowed.differs.join(', ')}): ${unexpected.map(k => `${k}: ${canonicalJson(recorded[k]).slice(0, 300)} -> ${canonicalJson(actual[k]).slice(0, 300)}`).join('; ')}`);
        }
        else if (differs.length)
            failures.push(`${id}: differs from 0.4.0: ${differs.map(k => `${k}: ${canonicalJson(recorded[k]).slice(0, 400)} -> ${canonicalJson(actual[k]).slice(0, 400)}`).join('; ')}`);
        else
            same++;
    };
    for await (const [id, model, actual] of results(root, list, read, views0_5))
        compare(id, model, actual);
    // The run fixtures, after swaml migrate --from 0.4, against their 0.4.0 recording.
    const runs = existsSync(runsFixtureFile) ? JSON.parse(readFileSync(runsFixtureFile, 'utf8')) : { sources: {}, entries: {} }, runFiles = runFixtureFiles();
    const { migrateFile: migrate } = await import(pathToFileURL(join(root, 'out', 'src', 'migrate', 'tools.js')).href);
    const migratedRuns = new Map();
    for (const model of runFiles) {
        const text = readFileSync(join(root, ...model.split('/')), 'utf8').replaceAll('\r\n', '\n');
        if (runs.sources[model] !== sha256(text)) {
            failures.push(`${model}: ${runs.sources[model] ? 'its text is not the text recorded with v0.4.0' : 'a run fixture that runs-recorded.json does not hold (record it with record-runs from v0.4.0)'}`);
            continue;
        }
        const m = await migrate(text, [], '0.4');
        if (m.refused.length)
            failures.push(`${model}: swaml migrate --from 0.4 refuses it`);
        else
            migratedRuns.set(model, m.current ? text : m.text);
    }
    for (const model of Object.keys(runs.sources).filter(m => !runFiles.includes(m)))
        failures.push(`${model}: recorded, but no longer in the workspace`);
    for await (const [id, model, actual] of results(root, runFixtureSubjects([...migratedRuns.keys()]), model => migratedRuns.get(model), views0_5))
        compare(id, model, actual, runs.entries);
    for (const id of Object.keys(runs.entries))
        if (!seen.has(id) && migratedRuns.has(runs.entries[id].model))
            failures.push(`${id}: recorded, not run`);
    for (const id of Object.keys(fixture.entries))
        if (!seen.has(id) && !missingModels.includes(fixture.entries[id].model))
            failures.push(`${id}: recorded, not run`);
    const migrated = await sources(fixture);
    for (const [model, problem] of migrated ?? []) {
        const allowed = ACCEPTED[model];
        if (allowed?.differs.includes('source'))
            (shown.get(model) ?? shown.set(model, new Set()).get(model)).add('source');
        else
            failures.push(`${model}: ${problem}`);
    }
    for (const [key, allowed] of Object.entries(ACCEPTED)) {
        if (!fixture.entries[key] && !models.includes(key) && !runs.sources[key])
            failures.push(`${key}: accepted, but not recorded`);
        const gone = allowed.differs.filter(k => !shown.get(key)?.has(k) && (k !== 'source' || migrated));
        if (gone.length)
            failures.push(`${key}: no result shows the accepted difference ${gone.join(', ')} any more; remove it from ACCEPTED`);
    }
    const viewCheck = await checkViews();
    failures.push(...viewCheck.failures);
    const report = `Gate E (examples of 0.4.0 after swaml migrate): ${same} of ${Object.keys(fixture.entries).length + Object.keys(runs.entries).length} results identical (${Object.keys(fixture.entries).length} results of examples, ${Object.keys(runs.entries).length} of ${Object.keys(runs.sources).length} run fixture(s)), ${accepted.length} with an accepted difference (${Object.values(ACCEPTED).map(a => a.reason).filter((r, i, all) => all.indexOf(r) === i).length} reasons); ${migrated ? `${Object.keys(fixture.sources).length - migrated.length} of ${Object.keys(fixture.sources).length} workspace examples are exactly what swaml migrate makes of their 0.4.0 text` : `the 0.4.0 sources commit is not in this clone, so the migrated texts were not compared`}; ${viewCheck.report}; ${failures.length} failure(s).`;
    return { report, failures };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    if (process.argv[2] === 'record')
        console.log(await record(process.argv[3]));
    else if (process.argv[2] === 'record-views')
        console.log(await recordViews(process.argv[3]));
    else if (process.argv[2] === 'record-runs')
        console.log(await recordRuns(process.argv[3]));
    else {
        const { report, failures } = await check();
        console.log(report);
        if (failures.length) {
            console.error(failures.join('\n'));
            process.exitCode = 1;
        }
    }
}
