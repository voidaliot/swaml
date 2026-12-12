// States in the flow, compatibility gates B and C (docs/proposals/STATES_IN_FLOW_PROPOSAL.md 7.4): every recorded run and
// case of a 2.2 source that contains a 2.2 state machine is run again after migration (scripts/migrate-machines.mjs, from
// the recorded 2.2 bytes, with the kept 2.2 grammar) and compared with the recorded 2.2 behaviour after mapping statement
// identities through the migrator's identity map. Gate A (2.2 sources without machines) stays gates 1 to 3 of
// scripts/compatibility-2-2.mjs and the extended sets of scripts/compatibility-2-2-extended.mjs.
//
//   node scripts/compatibility-machines.mjs           gate B: compares with test/fixtures/compatibility-2-2/machines.json
//   node scripts/compatibility-machines.mjs record    records machines.json, only from an implementation that still runs
//                                                     2.2 machines and whose raw traces equal the 3.1.0 recordings
//
// The baseline holds, per result, what gate B compares: the verdict, status, final stores, the current state of every
// machine, the per-kind observation counts and one order-sensitive digest per component of the normalized trace (stores
// and components as SHA-256 of canonical JSON). It is
// recorded from the 2.2 source, and every recorded raw trace must have the SHA-256 that the 3.1.0 fixture holds for it
// (behaviour.json, behaviour-supplement.json, recorded*.json of the extended sets): the baseline is 3.1.0's behaviour.
//
// Normalization (both sides, the documented differences of 7.4 only): ordinal, profile and languageVersion are left out
// (an observation's position is in the per-component order); range and uri of emitter and caller are left out (the text
// moved); the trigger of a state observation is left out (SIF-T01, new), and so is the leave observation (SIF-T09, new:
// the flow goes on outside every state, after a final state for example). On the migrated side, every statement identity
// (source) is mapped to its 2.2 identity through the identity map. The one accepted difference is r10 (gate C): input for
// two members queued while the machine is busy is served in delivery order; its final store is listed in the baseline.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { canonicalJson, comparedTrace, containsMachine, execute, fixtureDirectory, loader, migrator, recordedSource, root, sha256, sourceSha256, subjectsOf } from './compatibility-2-2.mjs';
import { SETS } from './compatibility-2-2-extended.mjs';
import { migrateSource, migrationTools } from './migrate-machines.mjs';

const fixtureFile = join(root, ...fixtureDirectory.split('/'), 'machines.json');
const extendedDirectory = join(root, 'test', 'fixtures', 'compatibility-2-2-extended');
const EXTENDED_OPTIONS = { untilNs: 100000000 };
/**
 * Gate C: the one accepted difference, by result id, with the reason. Its final store and the order of its observations
 * (which serve the two members in another order) may differ; its verdict, status, machines and per-kind counts are compared.
 */
/**
 * swa.ml 0.4: a migrated 2.2 machine is read as swaml migrate writes it for 0.4 (N2 of scripts/compatibility-2-2.mjs). The
 * 2.2 machines that also hold an interruptible region are excluded and named here: 0.4 rewrites the region as states or
 * refuses it, and gate D compares their hand-migrated sources with the 0.3.3 recording.
 */
const MACHINE_REGIONS = ['examples/showcase/autosar-adaptive-v2x-telemetry.swaml', 'examples/showcase/autosar-classic-door-controller.swaml'];
const ACCEPTED = { stores: { 'ext models-wp5.json r10 input for two members queued while the machine is busy: the queue created first is served first, the 2.2 queue walk (runs) run': 'r10: input for two members queued while the machine is busy is served in delivery order (2.2 served the queue created first)' } };

const normalized = (trace, map) => {
    const keys = map ? Object.keys(map).sort((x, y) => y.length - x.length) : [];
    const mapId = s => { if (typeof s !== 'string' || !map) return s; for (const k of keys) if (s === k || s.startsWith(k + '/')) return map[k] + s.slice(k.length); return s; };
    // leave (SIF-T09) is new: it records that the flow goes on outside every state, which 2.2 had no observation for.
    return comparedTrace(trace).filter(e => e.kind !== 'leave').map(({ ordinal: _o, trigger: _t, ...e }) => {
        for (const k of ['emitter', 'caller'])
            if (e[k] && typeof e[k] === 'object') {
                const { range: _r, uri: _u, ...rest } = e[k];
                e[k] = rest;
            }
        if (map)
            e.source = mapId(e.source);
        if (e.source === undefined)
            delete e.source;
        return e;
    });
};
/** What gate B compares of one result. */
function summary(result, map) {
    const run = result.run ?? result, trace = run.trace ? normalized(run.trace, map) : [], kinds = {}, per = {};
    for (const e of trace) {
        kinds[e.kind] = (kinds[e.kind] ?? 0) + 1;
        (per[String(e.subject ?? '').split('.')[0]] ??= []).push(canonicalJson(e));
    }
    const verdict = result.result !== undefined || result.threw !== undefined ? { result: result.result ?? null, reason: result.reason ?? null, message: result.message ?? null, threw: result.threw ?? null } : undefined;
    return { ...(verdict ? { verdict } : {}), status: run.status ?? null, stores: run.stores ? sha256(canonicalJson(run.stores)) : null,
        machines: Object.fromEntries(Object.entries(run.machines ?? {}).map(([k, v]) => [k, v.state]).sort()),
        kinds: Object.fromEntries(Object.entries(kinds).sort()), components: Object.fromEntries(Object.entries(per).sort().map(([c, l]) => [c, sha256(l.join('\n'))])) };
}

/** Every 2.2 source with a machine and the results recorded for it: corpus entries and extended models. */
async function subjects(parse) {
    const hasMachine = text => { const r = parse(text); return !r.parserErrors.length && !r.lexerErrors.length && containsMachine(r.value); };
    const fixturePath = name => join(root, ...fixtureDirectory.split('/'), name);
    const base = JSON.parse(readFileSync(fixturePath('behaviour.json'), 'utf8')), supplement = JSON.parse(readFileSync(fixturePath('behaviour-supplement.json'), 'utf8'));
    const sources = { ...base.sources, ...supplement.sources }, entries = [...base.entries, ...supplement.entries], out = [];
    for (const subject of subjectsOf(entries).values()) {
        const source = recordedSource(subject.model, sources[subject.model]);
        if (!source || !hasMachine(source.text))
            continue;
        const recorded = new Map(entries.filter(e => e.model === subject.model).map(e => [e.id, e.run?.traceSha256 ?? null]));
        out.push({ kind: 'corpus', subject, text: source.text, sha256: sources[subject.model], recorded });
    }
    for (const set of SETS) {
        const models = JSON.parse(readFileSync(join(extendedDirectory, set.models), 'utf8')).models, recordedSet = JSON.parse(readFileSync(join(extendedDirectory, set.recorded), 'utf8')).files;
        models.forEach((m, index) => {
            const recorded = recordedSet[m.name];
            if (!hasMachine(m.text) || !recorded || recorded.diagnostics.some(d => d.startsWith('error ')))
                return;
            out.push({ kind: 'extended', set: set.models, index, model: m, text: m.text, sha256: sourceSha256(m.text), recorded });
        });
    }
    return out;
}
/** Runs one subject on a text; yields [id, result, raw trace digest]. */
async function* results(s, text, load) {
    if (s.kind === 'corpus') {
        for await (const [id, actual] of execute(s.subject, text, load))
            yield [id, { ...actual.fields, ...(actual.summary ? { run: { ...actual.summary, trace: actual.trace } } : {}) }, actual.summary?.traceSha256 ?? null];
        return;
    }
    const { simulate, runCase } = await import('../out/src/simulation/simulator.js');
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import('../out/src/language/swaml-module.js');
    const { Swaml } = createSwamlServices(EmptyFileSystem);
    const document = await parseHelper(Swaml)(text, { validation: true, documentUri: `file:///${s.index + 1}.swaml` });
    const errors = (document.diagnostics ?? []).filter(d => d.severity === 1);
    if (errors.length)
        throw Error(`ext ${s.set} ${s.model.name}: ${errors.map(e => e.message).join('; ')}`);
    const models = [document.parseResult.value], digest = trace => sha256(canonicalJson(comparedTrace(trace)));
    const attempt = f => { try { return f(); } catch (error) { return { threw: `${error?.constructor?.name}: ${error?.message}` }; } };
    if (s.model.target) {
        const r = attempt(() => simulate(models, s.model.target, EXTENDED_OPTIONS));
        yield [`ext ${s.set} ${s.model.name} run`, r, r.trace ? digest(r.trace) : null];
    }
    for (const t of s.model.tests ?? []) {
        const c = attempt(() => runCase(models, t, EXTENDED_OPTIONS));
        yield [`ext ${s.set} ${s.model.name} case ${t}`, c, c.run ? digest(c.run.trace) : null];
    }
}
const recordedDigest = (s, id) => s.kind === 'corpus' ? s.recorded.get(id) ?? null : id.endsWith(' run') ? s.recorded.run?.traceSha256 ?? null : s.recorded.cases?.[id.replace(/^.* case /u, '')]?.traceSha256 ?? null;

async function record() {
    const { parse, identity: _ } = await migrationTools(), load = await loader(), entries = {}, problems = [];
    for (const s of await subjects(parse))
        for await (const [id, result, raw] of results(s, s.text, load)) {
            if (raw !== recordedDigest(s, id))
                problems.push(`${id}: the raw trace differs from the 3.1.0 recording`);
            entries[id] = summary(result);
        }
    if (problems.length)
        throw Error(`Record gate B only from an implementation whose 2.2 machine runs equal 3.1.0:\n  ${problems.join('\n  ')}`);
    const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
    if (git('status', '--porcelain', '--', 'src', 'libraries', 'langium-config.json', 'package-lock.json'))
        throw Error('Record gate B only from a committed implementation.');
    const fixture = { rule: 'SIF gates B and C (docs/proposals/STATES_IN_FLOW_PROPOSAL.md 7.4)', recordedWith: { commit: git('rev-parse', 'HEAD'), node: process.version }, recordedFrom: 'the 2.2 sources of the gate-2 corpus and of the extended sets that contain a 2.2 machine; every raw trace equal to its 3.1.0 recording',
        normalization: 'ordinal, profile, languageVersion, trigger, emitter and caller range and uri left out; per-component digests are SHA-256 of the canonical observations joined by newlines', accepted: ACCEPTED, entries: '@' };
    writeFileSync(fixtureFile, JSON.stringify(fixture, null, 2).replace('"entries": "@"', '"entries": {\n' + Object.entries(entries).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n') + '\n  }') + '\n');
    return `Recorded gate B: ${Object.keys(entries).length} results of 2.2 machines, each equal to its 3.1.0 trace.`;
}

async function check() {
    const { parse, identity } = await migrationTools(), load = await loader(), fixture = JSON.parse(readFileSync(fixtureFile, 'utf8')), migrate04 = await migrator();
    const rows = { missing: [], refused: [], verdict: [], stores: [], status: [], machines: [], kinds: [], order: [] }, accepted = [], seen = new Set(), regions = new Set(), skipped = new Set();
    let same = 0;
    for (const s of await subjects(parse)) {
        const migrated = migrateSource(s.text, parse, identity);
        if (migrated.text === undefined) {
            rows.refused.push(`${s.kind === 'corpus' ? s.subject.model : `${s.set} ${s.model.name}`}: ${migrated.refused.join('; ')}`);
            continue;
        }
        const edition04 = await migrate04(migrated.text), label = s.kind === 'corpus' ? s.subject.model : `${s.set} ${s.model.name}`;
        if (edition04.regions.length) {
            regions.add(label);
            for (const id of Object.keys(fixture.entries).filter(id => s.kind === 'corpus' ? id.endsWith(` of ${s.subject.model}`) : id.startsWith(`ext ${s.set} ${s.model.name} `)))
                skipped.add(id);
            continue;
        }
        for await (const [id, result] of results(s, s.kind === 'corpus' ? migrated.text : edition04.text, load)) {
            seen.add(id);
            const expected = fixture.entries[id], actual = summary(result, migrated.map);
            if (!expected) {
                rows.missing.push(`${id}: not in machines.json`);
                continue;
            }
            const differs = key => canonicalJson(expected[key]) !== canonicalJson(actual[key]);
            if (differs('verdict')) {
                rows.verdict.push(`${id}: ${canonicalJson(expected.verdict)} -> ${canonicalJson(actual.verdict)}`);
                continue;
            }
            if (differs('stores')) {
                if (ACCEPTED.stores[id])
                    accepted.push(id);
                else {
                    rows.stores.push(`${id}: ${canonicalJson((result.run ?? result).stores)}`);
                    continue;
                }
            }
            if (differs('status'))
                rows.status.push(`${id}: ${expected.status} -> ${actual.status}`);
            else if (differs('machines'))
                rows.machines.push(`${id}: ${canonicalJson(expected.machines)} -> ${canonicalJson(actual.machines)}`);
            else if (differs('kinds'))
                rows.kinds.push(`${id}: ${Object.keys({ ...expected.kinds, ...actual.kinds }).filter(k => expected.kinds[k] !== actual.kinds[k]).map(k => `${k} ${expected.kinds[k] ?? 0} -> ${actual.kinds[k] ?? 0}`).join(', ')}`);
            else if (differs('components') && !ACCEPTED.stores[id])
                rows.order.push(`${id}: components ${Object.keys({ ...expected.components, ...actual.components }).filter(c => expected.components[c] !== actual.components[c]).join(', ')}`);
            else if (!ACCEPTED.stores[id])
                same++;
        }
    }
    for (const id of Object.keys(fixture.entries))
        if (!seen.has(id) && !skipped.has(id))
            rows.missing.push(`${id}: recorded, not run`);
    if (JSON.stringify([...regions].sort()) !== JSON.stringify([...MACHINE_REGIONS].sort()))
        rows.refused.push(`the machines with an interruptible region are ${JSON.stringify([...regions].sort())}, pinned ${JSON.stringify(MACHINE_REGIONS)} (MACHINE_REGIONS)`);
    const failures = Object.entries(rows).flatMap(([k, v]) => v.map(x => `${k}: ${x}`));
    const missingAccepted = Object.keys(ACCEPTED.stores).filter(id => !accepted.includes(id));
    failures.push(...missingAccepted.map(id => `accepted: ${id} no longer differs; remove it from ACCEPTED (gate C)`));
    return { failures, report: `Gate B (2.2 machines after migration to 3.0 and 0.4): ${same} of ${Object.keys(fixture.entries).length - skipped.size} results identical after mapping identities, ${accepted.length} accepted difference of store and order (r10, gate C); ${failures.length} other differences. Excluded, machines with an interruptible region (gate D): ${skipped.size} results of ${regions.size} sources (${[...regions].sort().join(', ')}).` };
}

/**
 * The accepted behaviour changes of the migration, pinned by models (test/fixtures/compatibility-2-2/accepted): the list
 * accepted.json names each model and the kind of difference it shows; recorded-2.2.json holds its 3.1.0 result (recorded
 * from 213f583) and expected-3.0.json its result now. The gate fails when the models in the directory, the list and the two
 * result files are not the same set, when a result now is not the pinned one, or when a model no longer differs from 2.2 as
 * its kind says (review 5 N7): stores (the final store differs), componentOrder (stores equal, the order of observations of
 * some component differs) or globalOrder (stores and every component's order equal, the order across components differs).
 * r10 (owned input looked at in delivery order, which also decides what is dropped) is pinned so; C-3 (an if test in a
 * migrated block was no scheduling step) is closed in 0.5 (closedDifferences), and two of its models show r10 alone.
 */
export async function acceptedDifferences({ write = false, dir = join(root, 'test', 'fixtures', 'compatibility-2-2', 'accepted') } = {}) {
    const tools = await migrationTools(), failures = [], now = [], migrate04 = await migrator();
    const list = JSON.parse(readFileSync(join(dir, 'accepted.json'), 'utf8')).models;
    const recorded = JSON.parse(readFileSync(join(dir, 'recorded-2.2.json'), 'utf8')).results;
    const files = readdirSync(dir).filter(f => f.endsWith('.swaml')).sort(), named = list.map(m => m.file).sort();
    if (canonicalJson(files) !== canonicalJson(named) || canonicalJson(recorded.map(r => r.file).sort()) !== canonicalJson(named))
        failures.push(`accepted: the models ${canonicalJson(files)}, the list ${canonicalJson(named)} and the recorded results ${canonicalJson(recorded.map(r => r.file).sort())} differ`);
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import(new URL('../out/src/language/swaml-module.js', import.meta.url).href);
    const { simulate } = await import(new URL('../out/src/simulation/simulator.js', import.meta.url).href);
    for (const old of recorded) {
        const migrated = migrateSource(readFileSync(join(dir, old.file), 'utf8'), tools.parse, tools.identity);
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        // Read as swaml migrate writes it for 0.4 (N2).
        const doc = await parseHelper(Swaml)((await migrate04(migrated.text)).text, { validation: true, documentUri: `file:///accepted/${old.file}` });
        const r = simulate([doc.parseResult.value], old.target, { untilNs: 80e6, maxSteps: 200000 });
        now.push({ file: old.file, status: r.status, stores: r.stores, order: r.trace.filter(e => ['write', 'publish', 'discardInput'].includes(e.kind)).map(e => `${e.timeNs} ${e.kind} ${e.subject}`) });
    }
    const expectedFile = join(dir, 'expected-3.0.json');
    if (write)
        writeFileSync(expectedFile, JSON.stringify({ results: now }, null, 1) + '\n');
    const expected = JSON.parse(readFileSync(expectedFile, 'utf8')).results;
    if (canonicalJson(expected.map(r => r.file).sort()) !== canonicalJson(named))
        failures.push('accepted: expected-3.0.json does not hold exactly the listed models');
    const perComponent = order => { const by = {}; for (const line of order) (by[line.split(' ')[2].split('.')[0]] ??= []).push(line); return canonicalJson(Object.entries(by).sort()); };
    for (const r of now) {
        const pinned = expected.find(x => x.file === r.file), old = recorded.find(x => x.file === r.file), kind = list.find(m => m.file === r.file)?.kind;
        if (!pinned || canonicalJson(r) !== canonicalJson(pinned))
            failures.push(`accepted ${r.file}: the result is not the pinned one`);
        const stores = canonicalJson(old.stores) !== canonicalJson(r.stores), component = perComponent(old.order) !== perComponent(r.order), global = canonicalJson(old.order) !== canonicalJson(r.order);
        const shows = { stores, componentOrder: !stores && component, globalOrder: !stores && !component && global }[kind];
        if (!shows)
            failures.push(`accepted ${r.file}: no longer differs from 2.2 as its kind ${kind} says`);
    }
    return { failures, report: `Accepted differences of the migration, pinned: ${list.map(m => `${m.file} (${m.kind})`).join(', ')}.` };
}

/**
 * Accepted differences a later edition closed (test/fixtures/compatibility-2-2/closed): closed.json names each model, what it
 * showed and the rule that closed it, recorded-2.2.json holds its 3.1.0 result. Each model must now have exactly that result
 * (status, stores and the order of writes, publishes and discards), so a closed difference that opens again fails the gate.
 * C-3 (an if test in a migrated block was no step, SIF-R12) is closed by SCH-R01 in 0.5 (ADR 0031). Measured on 9ce68c7
 * (review of 0.5.0, 11 December 2026) with two switches in a scratch copy: with the 0.5 rules and 2.2's queue order (the
 * delivery-order sort of flowHeads dropped), c3-component-order-7129 and c3-store-5299 give their 3.1.0 results and the r10
 * entries vanish, nothing else moves, so their remaining difference is r10 alone; with the 0.4 if-test rule and 2.2's queue
 * order both still differ (C-3, as their 0.4 reasons said); with the 0.4 if-test rule alone c3-if-test-not-a-step differs
 * again and both pins change. The approver accepted this measurement for the condition that C-3 leaves only when measured.
 */
export async function closedDifferences({ dir = join(root, 'test', 'fixtures', 'compatibility-2-2', 'closed') } = {}) {
    const tools = await migrationTools(), failures = [], migrate04 = await migrator();
    const list = JSON.parse(readFileSync(join(dir, 'closed.json'), 'utf8')).models;
    const recorded = JSON.parse(readFileSync(join(dir, 'recorded-2.2.json'), 'utf8')).results;
    const files = readdirSync(dir).filter(f => f.endsWith('.swaml')).sort(), named = list.map(m => m.file).sort();
    if (canonicalJson(files) !== canonicalJson(named) || canonicalJson(recorded.map(r => r.file).sort()) !== canonicalJson(named))
        failures.push(`closed: the models ${canonicalJson(files)}, the list ${canonicalJson(named)} and the recorded results ${canonicalJson(recorded.map(r => r.file).sort())} differ`);
    const { EmptyFileSystem } = await import('langium');
    const { parseHelper } = await import('langium/test');
    const { createSwamlServices } = await import(new URL('../out/src/language/swaml-module.js', import.meta.url).href);
    const { simulate } = await import(new URL('../out/src/simulation/simulator.js', import.meta.url).href);
    for (const old of recorded) {
        const migrated = migrateSource(readFileSync(join(dir, old.file), 'utf8'), tools.parse, tools.identity);
        const { Swaml } = createSwamlServices(EmptyFileSystem);
        const doc = await parseHelper(Swaml)((await migrate04(migrated.text)).text, { validation: true, documentUri: `file:///closed/${old.file}` });
        const r = simulate([doc.parseResult.value], old.target, { untilNs: 80e6, maxSteps: 200000 });
        const now = { file: old.file, target: old.target, status: r.status, stores: r.stores, order: r.trace.filter(e => ['write', 'publish', 'discardInput'].includes(e.kind)).map(e => `${e.timeNs} ${e.kind} ${e.subject}`) };
        if (canonicalJson(now) !== canonicalJson(old))
            failures.push(`closed ${old.file}: differs from its 3.1.0 result again (${list.find(m => m.file === old.file)?.closedBy ?? 'no rule named'})`);
    }
    return { failures, report: `Closed differences, now equal to 3.1.0: ${list.map(m => `${m.file} (${m.closedBy.split(':')[0]})`).join(', ')}.` };
}

// Run as a script only, so that tests can import acceptedDifferences.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    if (process.argv[2] === 'record')
        console.log(await record());
    else if (process.argv[2] === 'pin-accepted')
        console.log((await acceptedDifferences({ write: true })).report);
    else {
        const { failures, report } = await check();
        const pinned = await acceptedDifferences(), closed = await closedDifferences();
        failures.push(...pinned.failures, ...closed.failures);
        console.log(report + '\n' + pinned.report + '\n' + closed.report);
        if (failures.length) {
            console.error(failures.join('\n'));
            process.exitCode = 1;
        }
    }
}
