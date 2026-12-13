// The 0.6.0 baseline was collected from 1b64496 and verified against every
// published 0.5.0 observation before separating source text from behavior.
// Compare ordered traces, stores, diagnostics, targets and saved selections.
// Check embedded sources against the exact inputs of this run, including the
// runtime library, so a change of spelling does not mask a stale source.
import { historicalDoor } from '../out/test/v2/door-baseline.js';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const baseline = join(root, 'test/fixtures/behavior-0-6.json');
// The live example has a new component hierarchy and new cases. Replay the frozen
// model and views at their original URI here. check-simulations runs the current model.
const door = 'examples/showcase/autosar-classic-door-controller.swaml';
const originalDoor = historicalDoor();
const read = file => file === door ? originalDoor : readFileSync(join(root, file), 'utf8');
const models = readdirSync(join(root, 'examples'), { recursive: true })
    .map(p => 'examples/' + p.replaceAll('\\', '/')).sort();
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
 * Runs every subject with the implementation built at buildRoot; yields [id, model, result]. views(model, models)
 * returns the selections of the model's views as { 'Package::name': [paths] }, or undefined when it has none.
 */
async function* results(buildRoot, list, read, views) {
    const base = pathToFileURL(buildRoot.replace(/[\\/]?$/u, '/')).href;
    const { EmptyFileSystem } = await import(base + 'node_modules/langium/lib/index.js');
    const { parseHelper } = await import(base + 'node_modules/langium/lib/test/index.js');
    const { createSwamlServices } = await import(base + 'out/src/language/swaml-module.js');
    const { simulate, runCase, eachTest } = await import(base + 'out/src/simulation/simulator.js');
    const viewsDone = new Set();
    for (const subject of list) {
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const document = await parseHelper(Swaml)(read(subject.model), { documentUri: `file:///${subject.model}`, validation: true });
        if (!viewsDone.has(subject.model))
            yield [`diagnostics of ${subject.model}`, subject.model, document.diagnostics ?? []];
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
            for (const result of eachTest(models, subject.options))
                yield [`case ${result.case} of ${subject.model}`, subject.model, result];
        } else {
            const run = subject.case ? runCase(models, subject.case, subject.options) : simulate(models, subject.target, subject.options);
            yield [subject.id, subject.model, run];
        }
    }
}

async function savedSelections(model, models, base) {
    const { readSavedViews, selectView } = await import(base + 'out/src/language/presentation.js');
    const { sideFilePath } = await import(base + 'out/src/migrate/side-file.js');
    const file = model === door ? join(root, 'test/fixtures/states-in-flow/door-controller-0-6.views.json') : join(root, ...sideFilePath(model).split('/'));
    if (!existsSync(file))
        return undefined;
    const { views, problems } = readSavedViews(JSON.parse(readFileSync(file, 'utf8')).views);
    const out = Object.fromEntries(views.map(v => [`${v.package}::${v.name}`, selectView(v, models).map(s => s.path)]));
    for (const p of problems)
        out[`problem ${p}`] = [];
    return Object.keys(out).length ? out : undefined;
}

const librarySources = new Map([
    ['builtin:/swaml-2.0.swaml', read('libraries/foundation.swaml')],
    ['builtin:/swaml-3.0.swaml', read('libraries/runtime.swaml')],
]);
const observed = {};
const list = await subjects(read, exampleFiles(models), root);
for await (const [id, model, value] of results(root, list, read, savedSelections)) {
    assert(!Object.hasOwn(observed, id), 'duplicate subject ' + id);
    // Normalize only the reference run's profile. Store values, even ones
    // called profile or languageVersion, are part of the observed behavior.
    const run = value.run ?? value;
    if (Array.isArray(run.trace)) {
        assert.equal(run.profile, 'swaml-reference/0.7');
        run.profile = 'swaml-reference/0.6';
        for (const source of run.sources) {
            const expected = source.uri === 'file:///' + model ? read(model) : librarySources.get(source.uri);
            assert.ok(expected !== undefined, 'Unexpected run input ' + source.uri);
            assert.equal(source.text, expected, 'Stale embedded source ' + source.uri);
            delete source.text;
        }
    }
    const bytes = JSON.stringify(value);
    observed[id] = createHash('sha256').update(bytes).digest('hex');
}
const expected = JSON.parse(readFileSync(baseline, 'utf8'));
assert.deepEqual(Object.keys(observed).sort(), Object.keys(expected).sort());
const changed = Object.keys(expected).filter(id => expected[id] !== observed[id]);
assert.deepEqual(changed, [], '0.6 behavior changed in ' + changed.join(', '));
console.log('0.6.0 regression baseline, ' + Object.keys(expected).length + ' matches.');
