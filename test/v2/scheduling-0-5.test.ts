// swa.ml 0.5 (issue #72, ADR 0031): what may run between two statements. SCH-R01 every statement that runs to its end is
// one step; SCH-R02 preemption on one Core (a higher Task preempts a preemptive one, an ISR any; never into a lock the
// preempted activation holds; nesting by priority); SCH-R04 the parts of an activation on a Task run one at a time until
// they wait or end. Order dependences (SCH-R03) are tested in order-dependences.test.ts.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTests, simulate } from '../../src/simulation/simulator.js';
import { schedulingNotesOf } from '../../src/migrate/tools.js';
import { parse, valid } from './helpers.js';
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });
test('SCH-R01 dispatches each simultaneous release once and resumes every waiting flow', async () => {
    const { model } = await valid(`package P {
        component def Worker {
            attribute n: int = 0;
            operation work() { n = n + 1; wait 100us; n = n + 1; }
            schedule { on every 1ms work(); }
        }
        component root { component workers: Worker[64]; }
    }`);
    const run = simulate([model], 'P', { untilNs: 5_500_000, maxPending: 256 });
    assert.equal(run.status, 'horizon');
    assert.equal(run.trace.filter(t => t.kind === 'dispatch').length, 64 * 5);
    for (let i = 0; i < 64; i++)
        assert.equal(run.stores[`root.workers[${i}]`].n, 10);
});

const main = fileURLToPath(new URL('../../src/cli/main.js', import.meta.url));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Observation = { kind: string; [field: string]: any };
type TaskSpec = { kind?: 'basic' | 'extended' | 'isr'; priority?: number; periodNs?: string; preemptive?: boolean };
const task = (name: string, t: TaskSpec = {}) => `component ${name}: Task { ${[
    t.kind && `redefines const attribute kind: TaskKind = TaskKind.${t.kind};`,
    t.priority !== undefined && `redefines const attribute priority: uint = ${t.priority};`,
    t.periodNs && `redefines const attribute periodNs: uint = ${t.periodNs};`,
    t.preemptive !== undefined && `redefines const attribute preemptive: bool = ${t.preemptive};`].filter(Boolean).join(' ')} }`;
/** Package Test: the given component defs and root Demo, a Board with the given members and deployment D of Demo on it. */
const model = (defs: string, demo: string, board: string, deploys?: string) => `package Test {
  import Swaml::Platform;
  import Swaml::Os;
  port def P { provides event e(n: int); }
  ${defs}
  component Demo { ${demo} }
  component def Board specializes Node { ${board} }
  component hw: Board;
  ${deploys === undefined ? '' : `deployment D of Demo on hw { ${deploys} }`}
}`;
// Periodic entries are first released at 10 ms.
const run = async (source: string, untilNs = 15000000) => { const r = await valid(source); return simulate([r.model], 'Test::Demo', { untilNs }); };
const trace = (r: { trace: unknown[] }) => r.trace as Observation[];
const completions = (r: { trace: unknown[] }) => trace(r).filter(o => o.kind === 'complete').map(o => o.subject);
const preempts = (r: { trace: unknown[] }) => {
    const subjects = new Map(trace(r).filter(o => o.kind === 'release').map(o => [o.activation, o.subject]));
    return trace(r).filter(o => o.kind === 'preempt').map(o => `${o.subject} over ${subjects.get(o.preempted)}`);
};

// X.c (low) sends to Y; Y.a (mid) sends back to X.b (high, X's own entry), or in the nesting variant to Z (high).
const lockDefs = `
  component def X { port out: P; reversed port inp: P; attribute log: int = 0;
    operation c() { send out.e(1); log = log * 10 + 1; }
    operation b(v: int) { log = log * 10 + 2; }
    schedule { on every 10ms c(); on receive inp.e(v) b(v); } }
  component def Y { reversed port inp: P; port out: P; operation a(v: int) { send out.e(v); } schedule { on receive inp.e(v) a(v); } }`;
const lockDemo = 'component x: X; component y: Y; connect (x.out, y.inp); connect (y.out, x.inp);';
const nestDefs = `
  component def X { port out: P; attribute log: int = 0; operation c() { send out.e(1); log = log * 10 + 1; } schedule { on every 10ms c(); } }
  component def Y { reversed port inp: P; port out: P; operation a(v: int) { send out.e(v); } schedule { on receive inp.e(v) a(v); } }
  component def Z { reversed port inp: P; attribute got: int = 0; operation b(v: int) { got = v; } schedule { on receive inp.e(v) b(v); } }`;
const nestDemo = 'component x: X; component y: Y; component z: Z; connect (x.out, y.inp); connect (y.out, z.inp);';
const lockBoard = `${task('low', { priority: 1, periodNs: '10ms' })} ${task('mid', { priority: 5 })} ${task('high', { priority: 9 })}`;

test('SCH-R02 a preemptor never takes the lock the preempted activation holds: C (low) holds X, A (mid) preempts C, B (high) on X waits: A, C, B', async () => {
    const r = await run(model(lockDefs, lockDemo, lockBoard, 'deploy x on low; deploy x.b on high; deploy y on mid;'));
    assert.deepEqual(completions(r), ['Demo.y.a', 'Demo.x.c', 'Demo.x.b']);
    assert.equal(r.stores['Demo.x'].log, 12);
    // Only A preempts; B, released while C holds X's lock, neither preempts C nor A.
    assert.deepEqual(preempts(r), ['Demo.y.a over Demo.x.c']);
});

test('SCH-R02 preemptions nest by priority: C (low), A (mid) preempts C, B (high, another occurrence) preempts A; then A, then C go on', async () => {
    const r = await run(model(nestDefs, nestDemo, lockBoard, 'deploy x on low; deploy y on mid; deploy z on high;'));
    assert.deepEqual(completions(r), ['Demo.z.b', 'Demo.y.a', 'Demo.x.c']);
    assert.deepEqual(preempts(r), ['Demo.y.a over Demo.x.c', 'Demo.z.b over Demo.y.a']);
    // The preemption record names both activations, both Tasks and the Core.
    const p = trace(r).find(o => o.kind === 'preempt' && o.subject === 'Demo.z.b')!;
    assert.deepEqual([p.task, p.preemptedTask, p.core], ['hw.high', 'hw.mid', 'hw']);
});

test('SCH-R02 a preemptor that waits gives the Core back, and a ready activation between the two priorities preempts the one it preempted', async () => {
    const defs = `
  component def A { port toB: P; attribute log: int = 0; operation run() { send toB.e(1); log = 1; } schedule { on every 10ms run(); } }
  component def B { reversed port inp: P; port toD: P; operation go(v: int) { send toD.e(v); wait 1ms; } schedule { on receive inp.e(v) go(v); } }
  component def Dm { reversed port inp: P; attribute seen: int = -1; operation go(v: int) { seen = v; } schedule { on receive inp.e(v) go(v); } }`;
    const demo = 'component a: A; component b: B; component d: Dm; connect (a.toB, b.inp); connect (b.toD, d.inp);';
    const board = `${task('low', { priority: 1, periodNs: '10ms' })} ${task('mid', { priority: 5 })} ${task('high', { kind: 'extended', priority: 9 })}`;
    const r = await run(model(defs, demo, board, 'deploy a on low; deploy b on high; deploy d on mid;'));
    // B preempts A at its send; D, released by B, waits while B runs; B waits 1 ms, and D (priority 5) runs before A
    // (priority 1) continues; B ends at 1 ms.
    assert.deepEqual(preempts(r), ['Demo.b.go over Demo.a.run', 'Demo.d.go over Demo.a.run']);
    assert.deepEqual(completions(r), ['Demo.d.go', 'Demo.a.run', 'Demo.b.go']);
    const writes = trace(r).filter(o => o.kind === 'write').map(o => `${o.timeNs} ${o.subject}`);
    assert.deepEqual(writes.slice(0, 2), ['10000000 Demo.d.seen', '10000000 Demo.a.log']);
});

test('SCH-R02 an ISR preempts a non-preemptive Task; a basic Task of higher priority does not, nor does a Task of equal priority', async () => {
    const defs = `
  component def A { port toB: P; attribute log: int = 0; operation run() { send toB.e(1); log = log * 10 + 1; } schedule { on every 10ms run(); } }
  component def B { reversed port inp: P; operation go(v: int) { } schedule { on receive inp.e(v) go(v); } }`;
    const demo = 'component a: A; component b: B; connect (a.toB, b.inp);';
    const board = (b: TaskSpec) => `${task('low', { priority: 1, periodNs: '10ms', preemptive: false })} ${task('other', b)}`;
    const isr = await run(model(defs, demo, board({ kind: 'isr', priority: 9 }), 'deploy a on low; deploy b on other;'));
    assert.deepEqual(completions(isr), ['Demo.b.go', 'Demo.a.run']);
    assert.deepEqual(preempts(isr), ['Demo.b.go over Demo.a.run']);
    const basic = await run(model(defs, demo, board({ kind: 'basic', priority: 9 }), 'deploy a on low; deploy b on other;'));
    assert.deepEqual(completions(basic), ['Demo.a.run', 'Demo.b.go']);
    assert.deepEqual(preempts(basic), []);
    // Only a higher priority preempts, also for an ISR: a preemptive Task is not preempted by a lower one.
    const lower = await run(model(defs, demo, `${task('low', { priority: 2, periodNs: '10ms' })} ${task('other', { kind: 'isr', priority: 1 })}`, 'deploy a on low; deploy b on other;'));
    assert.deepEqual(completions(lower), ['Demo.a.run', 'Demo.b.go']);
    assert.deepEqual(preempts(lower), []);
});

test('SCH-R02 an activation of the occurrence whose lock the running one holds waits for it, whatever its priority (B on A\'s occurrence)', async () => {
    const defs = `
  component def X { port out: P; reversed port inp: P; attribute log: int = 0;
    operation a() { send out.e(1); log = log * 10 + 1; log = log * 10 + 3; }
    operation b(v: int) { log = log * 10 + 2; }
    schedule { on every 10ms a(); on receive inp.e(v) b(v); } }`;
    const r = await run(model(defs, 'component x: X; connect (x.out, x.inp);', `${task('low', { priority: 1, periodNs: '10ms' })} ${task('isr', { kind: 'isr', priority: 9 })}`, 'deploy x on low; deploy x.b on isr;'));
    assert.equal(r.stores['Demo.x'].log, 132);
    assert.deepEqual(preempts(r), []);
});

test('SCH-R04 the parts of an activation on a Task run one at a time until they wait or end; unplaced, they take turns step by step (PAR-R03)', async () => {
    const defs = (parts: string) => `component def W { attribute trail: int = 0; operation run() { parallel ${parts} } schedule { on every 10ms run(); } }`;
    const plain = '{ trail = trail * 10 + 1; trail = trail * 10 + 2; } { trail = trail * 10 + 3; trail = trail * 10 + 4; }';
    const waiting = '{ trail = trail * 10 + 1; wait 1ms; trail = trail * 10 + 2; } { trail = trail * 10 + 3; trail = trail * 10 + 4; trail = trail * 10 + 5; }';
    const tasked = (parts: string) => run(model(defs(parts), 'component w: W;', task('t', { kind: 'extended', priority: 1, periodNs: '10ms' }), 'deploy w on t;'));
    const unplaced = (parts: string) => run(model(defs(parts), 'component w: W;', 'component n: Process;'));
    assert.equal((await tasked(plain)).stores['Demo.w'].trail, 1234);
    assert.equal((await unplaced(plain)).stores['Demo.w'].trail, 1324);
    // On a Task the first part runs to its wait, the second to its end, and the first goes on at 1 ms.
    assert.equal((await tasked(waiting)).stores['Demo.w'].trail, 13452);
    assert.equal((await unplaced(waiting)).stores['Demo.w'].trail, 13452);
    const turns = trace(await unplaced(waiting)).filter(o => o.kind === 'write').map(o => o.activation);
    assert.deepEqual(turns, ['a1.1', 'a1.2', 'a1.2', 'a1.2', 'a1.1']);
});

test('SCH-R04 a part on a Task waits for the Core like its activation: a higher Task preempts the parts between two statements', async () => {
    const defs = `
  component def W { port out: P; attribute trail: int = 0;
    operation run() { parallel { trail = trail * 10 + 1; send out.e(1); trail = trail * 10 + 2; } { trail = trail * 10 + 3; } }
    schedule { on every 10ms run(); } }
  component def H { reversed port inp: P; attribute at: int = 0; operation go(v: int) { at = v; } schedule { on receive inp.e(v) go(v); } }`;
    const r = await run(model(defs, 'component w: W; component h: H; connect (w.out, h.inp);', `${task('t', { priority: 1, periodNs: '10ms' })} ${task('ev', { priority: 9 })}`, 'deploy w on t; deploy h on ev;'));
    assert.equal(r.stores['Demo.w'].trail, 123);
    const writes = trace(r).filter(o => o.kind === 'write').map(o => o.subject);
    assert.deepEqual(writes, ['Demo.w.trail', 'Demo.h.at', 'Demo.w.trail', 'Demo.w.trail']);
    assert.deepEqual(preempts(r), ['Demo.h.go over Demo.w.run']);
});

// Review H4 (approver ruling): the probe. x on Task low (priority 1, 10 ms) sends to z on Task high (priority 9) of the same
// Core, then writes log twice. 0.4 ran x.c to its end first; 0.5 preempts at the send unless low is not preemptive.
const probe = (low: TaskSpec = {}, high: TaskSpec = {}) => model(`
  component def X { port out: P; attribute log: int = 0;
    operation c() { send out.e(1); log = log * 10 + 1; log = log * 10 + 2; } schedule { on every 10ms c(); } }
  component def Z { reversed port inp: P; attribute seen: int = -1; operation b(v: int) { seen = v; } schedule { on receive inp.e(v) b(v); } }`,
    'component x: X; component z: Z; connect (x.out, z.inp);',
    `${task('low', { priority: 1, periodNs: '10ms', ...low })} ${task('high', { priority: 9, ...high })}`, 'deploy x on low; deploy z on high;');

test('SCH-R02 (review H4): the probe preempts at the send in 0.5; preemptive = false on the lower Task keeps the 0.4 order; an isr still preempts', async () => {
    const r = await run(probe());
    assert.deepEqual(completions(r), ['Demo.z.b', 'Demo.x.c']);
    assert.deepEqual(preempts(r), ['Demo.z.b over Demo.x.c']);
    const kept = await run(probe({ preemptive: false }));
    assert.deepEqual([completions(kept), preempts(kept)], [['Demo.x.c', 'Demo.z.b'], []]);
    const isr = await run(probe({ preemptive: false }, { kind: 'isr' }));
    assert.deepEqual([completions(isr), preempts(isr)], [['Demo.z.b', 'Demo.x.c'], ['Demo.z.b over Demo.x.c']]);
    for (const x of [r, kept, isr])
        assert.equal(x.stores['Demo.x'].log, 12);
});
test('SCH-R02 (review H4): swaml migrate notes each Core where 0.5 can preempt, also for a file with nothing to rewrite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-preempt-'));
    try {
        const cases: [string, string, RegExp | undefined][] = [
            ['plain.swaml', probe(), /^plain\.swaml:(\d+):\d+ note: on the implicit core of hw, swa\.ml 0\.5 lets a higher Task run between two statements of a lower one \(SCH-R02\), where 0\.4 ran each activation to its wait or end first: hw\.low \(priority 1, line \1\) by hw\.high \(priority 9\)\. To keep the 0\.4 order, write redefines const attribute preemptive: bool = false; in the lower Task\.$/mu],
            ['kept.swaml', probe({ preemptive: false }), undefined],
            ['isr.swaml', probe({ preemptive: false }, { kind: 'isr' }), /^isr\.swaml:\d+:\d+ note: .* hw\.low \(priority 1, line \d+\) by hw\.high \(isr, priority 9\)\. To keep the 0\.4 order, write redefines const attribute preemptive: bool = false; in the lower Task; the preemption by an isr cannot be turned off\.$/mu],
        ];
        for (const [name, text, note] of cases) {
            writeFileSync(join(dir, name), text);
            const r = spawnSync(process.execPath, [main, 'migrate', name], { cwd: dir, encoding: 'utf8', timeout: 60000 });
            assert.equal(r.status, 0, r.stdout + r.stderr);
            assert.match(r.stdout, new RegExp(`^${name.replace('.', '\\.')}: already swa\\.ml 0\\.6`, 'mu'));
            if (note) {
                const m = note.exec(r.stdout);
                assert.ok(m, r.stdout);
                // The note stands at the lower Task's declaration.
                const line = Number(/^\S+?:(\d+):/u.exec(m[0])![1]);
                assert.match(text.split('\n')[line - 1], /component low: Task/u);
            }
            else
                assert.doesNotMatch(r.stdout, /note:/u);
        }
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('SCH-R03: swaml test says where the order analysis stopped at its work bound', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-bound-'));
    try {
        writeFileSync(join(dir, 'ping.swaml'), `package Test {
  port def P { provides event e(n: int); }
  component def A { port out: P; reversed port inp: P; attribute n: int = 0;
    operation go() { send out.e(0); } operation got(k: int) { n = k; send out.e(k + 1); }
    schedule { on start go(); on receive inp.e(k) got(k); } }
  component def B { port out: P; reversed port inp: P; attribute n: int = 0; operation got(k: int) { n = k; send out.e(k + 1); } schedule { on receive inp.e(k) got(k); } }
  component a: A;
  component b: B;
  connect (a.out, b.inp);
  connect (b.out, a.inp);
  test 'Ping' of a { wait 1ms; }
}`);
        writeFileSync(join(dir, 'options.json'), JSON.stringify({ untilNs: 10000000, maxSteps: 30000 }));
        const r = spawnSync(process.execPath, [main, 'test', '--options', 'options.json', 'ping.swaml'], { cwd: dir, encoding: 'utf8', timeout: 120000 });
        assert.match(r.stdout, /^ {13}order dependences not analysed past their work bound in 1 instant\(s\) from 0 ns \(SCH-R03\)$/mu, r.stdout + r.stderr);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('SCH-R02 (review H4): the Tasks of a Core are gathered over every deployment given, and a line a note names is a line of the file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-preempt-'));
    try {
        // Two deployments on one platform: x on low, z on high. Each alone has one Task on the Core.
        const two = model(`
  component def X { attribute n: int = 0; operation c() { n = n + 1; } schedule { on every 10ms c(); } }
  component A { component x: X; }
  component B { component z: X; }`, '', `${task('low', { priority: 1, periodNs: '10ms' })} ${task('high', { priority: 9, periodNs: '10ms' })}`)
            .replace(/\n\}$/u, '\n  deployment D1 of A on hw { deploy x on low; }\n  deployment D2 of B on hw { deploy z on high; }\n}');
        // A 0.4 file whose views migrate removes above the Tasks: positions and the line inside the note are the file's.
        const views = probe().replace('  import Swaml::Os;\n', '  import Swaml::Os;\n  import Swaml::Views;\n  view overview: General of Demo;\n');
        for (const [name, text] of [['two.swaml', two], ['views.swaml', views]]) {
            writeFileSync(join(dir, name), text);
            const r = spawnSync(process.execPath, [main, 'migrate', name], { cwd: dir, encoding: 'utf8', timeout: 60000 });
            assert.equal(r.status, 0, r.stdout + r.stderr);
            const notes = r.stdout.split('\n').filter(l => l.includes(' note: '));
            const low = text.split('\n').findIndex(l => l.includes('component low: Task')) + 1;
            assert.deepEqual(notes.map(l => l.replace(/ note: .*$/u, '')), [`${name}:${low}:${text.split('\n')[low - 1].indexOf('component low') + 1}`], r.stdout);
            assert.ok(notes[0].includes(`hw.low (priority 1, line ${low}) by hw.high (priority 9)`), notes[0]);
        }
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
test('SCH-R02 (review H4): two platforms at one position of two files get a note each', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-preempt-'));
    try {
        writeFileSync(join(dir, 'a.swaml'), probe());
        writeFileSync(join(dir, 'b.swaml'), probe().replace('package Test {', 'package Tset {'));
        const r = spawnSync(process.execPath, [main, 'migrate', 'a.swaml', 'b.swaml'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.deepEqual(r.stdout.split('\n').filter(l => l.includes(' note: ')).map(l => l.split(':')[0]), ['a.swaml', 'b.swaml']);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// Review S4 finding (approver ruling): example 60 with a Spin part whose first part loops until its sibling sets a flag.
// 0.4 let the parts take turns step by step, so every case passed. On a Task (SCH-R04) the loop holds the Core and the
// sibling never runs: every case of the model ends at the step limit, and the message names the part and the loop.
// Unplaced, the parts still take turns and every case passes. SCH-D01 warns at the loop whatever the placement.
const spinProbe = (placed: boolean) => readFileSync(fileURLToPath(new URL('../../../examples/60-shared-message.swaml', import.meta.url)), 'utf8')
    .replace(/^package SharedMessage \{\n(.*\n)/u, `package SharedMessage {\n$1  import Swaml::Platform;\n  import Swaml::Os;\n`)
    .replace(/\n\}\s*$/u, `
  component def Spin {
    attribute flag: bool = false;
    attribute count: int = 0;
    attribute seen: bool = false;
    operation go() {
      parallel {
        while (not flag) {
          count = count + 1;
        }
        seen = true;
      } {
        flag = true;
      }
    }
    schedule {
      on start go();
    }
  }
  component spin: Spin;
  component def Ecu specializes Node {
    component u: Task {
      redefines const attribute priority: uint = 7;
    }
  }
  component ecu: Ecu;
  ${placed ? 'deployment D of spin on ecu {\n    deploy on u;\n  }\n' : ''}  test 'The flag ends the spin' of spin {
    wait 1ms;
    assert spin.seen and spin.count == 1;
  }
}
`);

test('SCH-R04 (review S4): a part that loops until its sibling sets a flag holds its Task: every case ends at the step limit, naming the part and the loop; unplaced, every case passes', async () => {
    const placed = await valid(spinProbe(true)), unplaced = await valid(spinProbe(false));
    const cases = (r: Awaited<ReturnType<typeof valid>>) => runTests([r.model], { untilNs: 10000000 });
    const free = cases(unplaced);
    assert.deepEqual(free.map(c => [c.case, c.result]), [
        ['SharedMessage::Both parts get off', 'pass'], ['SharedMessage::Only the light sees the door', 'pass'], ['SharedMessage::The flag ends the spin', 'pass']]);
    const held = cases(placed);
    assert.deepEqual(held.map(c => [c.result, c.reason]), [['inconclusive', 'limit'], ['inconclusive', 'limit'], ['inconclusive', 'limit']]);
    const loopLine = spinProbe(true).split('\n').findIndex(l => l.includes('while (not flag)')) + 1, parallelLine = loopLine - 1;
    for (const c of held)
        assert.equal(c.message, `The step limit came before the script completed. Part 1 of the parallel at line ${parallelLine} in spin.go held the Core of Task ecu.u in the loop while (not flag) at line ${loopLine}: on a Task the parts of an activation run one at a time until they wait or end (SCH-R04), so no other part of that parallel ran while it looped (SW2026).`);
    assert.equal(held[0].run!.stores['spin'].flag, false);
    // SCH-D01 (SW2026, warning) at the loop in both models, independent of placement.
    for (const r of [placed, unplaced]) {
        const w = r.warnings.filter(d => d.code === 'SW2026');
        assert.deepEqual(w.map(d => [d.range.start.line + 1, d.message]), [[loopLine, 'This loop of part 1 reads flag, which part 2 of the parallel writes, and nothing in it waits: on a Swaml::Os Task the parts of an activation run one at a time until they wait or end (SCH-R04), so part 2 cannot run before the loop ends and the loop never sees its write. Restructure the parts, or let the loop wait a positive time on an extended Task (SCH-D01).']]);
    }
});

test('SCH-D01: a nested fork suspends its owner before the following assignment', async () => {
    const source = spinProbe(true).replace(/while \(not flag\)[\s\S]*?flag = true;/u,
        'parallel { count = 1; } { count = 2; } flag = true; } { while (not flag) { count = count + 1; } seen = true;');
    const { warnings } = await valid(source);
    const warning = /loop of part 2 reads flag, which part 1 of the parallel writes/iu;
    assert.match(String(warnings.find(d => d.code === 'SW2026')?.message), warning);
    const notes = await schedulingNotesOf(new Map([['spin.swaml', source]]));
    assert.match(String(notes.get('spin.swaml')?.find(n => n.message.includes('SW2026'))?.message), warning);
});

test('SCH-D01 (review S4): only a loop whose own condition reads what a sibling part writes, with nothing in it that waits, is flagged', async () => {
    const warned = async (parts: string, extra = '') => (await parse(`package Test {
  component def W {
    attribute flag: bool = false;
    attribute stop: bool = false;
    attribute n: int = 0;
    ${extra}
    operation run() { parallel ${parts} }
    schedule { on start run(); }
  }
  component w: W;
}`)).warnings.filter(d => d.code === 'SW2026').map(d => String(d.message).replace(/, and nothing in it waits.*$/u, ''));
    // Flagged: until with a limit (it ends at the limit without seeing the write), a loop nested in an if, two writers.
    assert.deepEqual(await warned('{ until (flag, 100) { n = n + 1; } } { flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    assert.deepEqual(await warned('{ if (n == 0) { while (not flag and not stop) { n = n + 1; } } } { flag = true; } { stop = true; }'), ['This loop of part 1 reads flag and stop, which parts 2 and 3 of the parallel write']);
    // Not flagged: a bounded loop over its own counter, a loop whose condition no sibling writes, a loop that waits or calls
    // an operation that waits, a sibling write of another attribute, a part local that hides the attribute.
    assert.deepEqual(await warned('{ for (var i: int = 0; i < 10; i = i + 1) { n = n + i; } } { flag = true; }'), []);
    assert.deepEqual(await warned('{ while (n < 10) { n = n + 1; } } { flag = true; }'), []);
    assert.deepEqual(await warned('{ while (not flag) { wait 1ms; } } { flag = true; }'), []);
    assert.deepEqual(await warned('{ while (not flag) { pause(); } } { flag = true; }', 'operation pause() { wait 1ms; }'), []);
    assert.deepEqual(await warned('{ while (not flag) { n = n + 1; } } { stop = true; }'), []);
    assert.deepEqual(await warned('{ var flag: bool = false; while (not flag) { flag = n > 3; n = n + 1; } } { flag = true; }'), []);
    // Review: a loop that assigns what it reads moves on by its own write; an earlier part that writes before anything that
    // may wait runs first on a Task, so its write comes before the loop. A write after a wait, or inside an if, may not.
    assert.deepEqual(await warned('{ while (not flag) { flag = n > 3; n = n + 1; } } { flag = true; }'), []);
    assert.deepEqual(await warned('{ flag = true; } { while (not flag) { n = n + 1; } }'), []);
    assert.deepEqual(await warned('{ wait 1ms; flag = true; } { while (not flag) { n = n + 1; } }'), ['This loop of part 2 reads flag, which part 1 of the parallel writes']);
    assert.deepEqual(await warned('{ if (n == 0) { flag = true; } } { while (not flag) { n = n + 1; } }'), ['This loop of part 2 reads flag, which part 1 of the parallel writes']);
    assert.deepEqual(await warned('{ flag = true; } { while (not flag) { n = n + 1; } } { flag = false; }'), ['This loop of part 2 reads flag, which part 3 of the parallel writes']);
    // Second review: only the writes before the first thing that may wait are discounted, a later write of that part counts;
    // a wait of a written duration before the loop lets every part run first; a loop's own write counts only when it does
    // not depend on what a sibling writes (its value or an if around it).
    assert.deepEqual(await warned('{ flag = false; wait 1ms; flag = true; } { while (not flag) { n = n + 1; } }'), ['This loop of part 2 reads flag, which part 1 of the parallel writes']);
    assert.deepEqual(await warned('{ wait 1ms; while (not flag) { n = n + 1; } } { flag = true; }'), []);
    assert.deepEqual(await warned('{ while (not flag) { flag = stop; } } { stop = true; flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    assert.deepEqual(await warned('{ while (not flag) { if (stop) { flag = true; } } } { stop = true; flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    assert.deepEqual(await warned('{ while (not flag) { flag = false; if (stop) { flag = true; } } } { stop = true; flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    // Review: a loop with an empty body ends no step (SCH-R01), so it holds its flow whether or not it runs on a Task.
    assert.deepEqual(await warned('{ while (not flag) { } } { flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes, and its body is empty: a round of a loop is no step (SCH-R01), so part 2 cannot run before the loop ends, on a Swaml::Os Task or not, and the loop never sees its write. Restructure the parts (SCH-D01).']);
    // Unplaced, an earlier part takes one step before such a loop starts: only its first statement surely ran.
    assert.deepEqual((await warned('{ n = 1; flag = true; } { while (not flag) { } }')).map(m => m.replace(/, and its body is empty.*$/u, '')), ['This loop of part 2 reads flag, which part 1 of the parallel writes']);
    assert.deepEqual(await warned('{ flag = true; } { while (not flag) { } }'), []);
    // Third review: a part that has statements before the empty loop gives the earlier parts more turns (C-E below).
    assert.deepEqual(await warned('{ n = 1; flag = true; } { stop = false; while (not flag) { } }'), []);
    // Which placements hold the flow decides the message: unplaced only, or on a Task only (the ordinary message).
    assert.deepEqual(await warned('{ n = 1; flag = true; } { while (not flag) { } }'), ['This loop of part 2 reads flag, which part 1 of the parallel writes, and its body is empty: a round of a loop is no step (SCH-R01), so part 1 cannot run before the loop ends, where the parts take turns step by step (unplaced), and the loop never sees its write. Restructure the parts (SCH-D01).']);
    assert.deepEqual(await warned('{ n = 1; while (not flag) { } } { flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    // Third review C: an own write that depends only on what the loop itself assigns counts, so a bounded loop is no spin.
    assert.deepEqual(await warned('{ while (not flag) { if (n > 3) { flag = true; } n = n + 1; } } { n = 0; flag = true; }'), []);
    // Third review D: an own write that depends on a sibling's write through a local does not count.
    assert.deepEqual(await warned('{ while (not flag) { var s: bool = stop; flag = s; } } { stop = true; flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
    assert.deepEqual(await warned('{ while (not flag) { var s: bool = stop; if (s) { flag = true; } } } { stop = true; flag = true; }'), ['This loop of part 1 reads flag, which part 2 of the parallel writes']);
});
test('SCH-R04 (review): the step-limit message names the loop only when the flow that reached the limit is a part in a loop SW2026 flags; an empty body holds the flow unplaced too', async () => {
    const spin = (loop: string, deploys?: string) => model(`
  component def Spin { attribute flag: bool = false; attribute n: int = 0; attribute seen: bool = false;
    operation go() {
      parallel {
        ${loop}
        seen = true;
      } {
        flag = true;
      }
    }
    schedule { on start go(); } }`, 'component spin: Spin;', task('t', { priority: 1 }), deploys);
    const limit = async (text: string) => {
        const r = await run(text);
        assert.equal(r.status, 'limit');
        return String(trace(r).find(o => o.kind === 'violation')?.message ?? '');
    };
    const empty = spin('while (not flag) { }'), loopLine = empty.split('\n').findIndex(l => l.includes('while (not flag)')) + 1;
    assert.ok((await limit(empty)).endsWith(` Part 1 of the parallel at line ${loopLine - 1} in Demo.spin.go looped in while (not flag) at line ${loopLine}, whose body is empty: a round of a loop is no step (SCH-R01), so no other part of that parallel ran while it looped (SW2026).`));
    // A loop SW2026 does not flag (its condition reads nothing a sibling writes) is not named, on a Task either.
    for (const text of [spin('while (true) { n = n + 1; }'), spin('while (true) { n = n + 1; }', 'deploy spin on t;')])
        assert.doesNotMatch(await limit(text), /Part \d of the parallel/u);
    assert.match(await limit(spin('while (not flag) { n = n + 1; }', 'deploy spin on t;')), / Part 1 of the parallel at line \d+ in Demo\.spin\.go held the Core of Task hw\.t in the loop while \(not flag\) at line \d+: /u);
    // Second review: also when the step that reaches the limit is in an operation the loop calls, whatever the step count.
    const called = model(`
  component def Spin { attribute flag: bool = false; attribute n: int = 0; attribute m: int = 0;
    operation bump() { n = n + 1; m = m + 1; m = m + 1; }
    operation go() { parallel { while (not flag) { bump(); } } { flag = true; } }
    schedule { on start go(); } }`, 'component spin: Spin;', task('t', { priority: 1 }), 'deploy spin on t;');
    for (const maxSteps of [20000, 20001, 20002, 20003]) {
        const r = simulate([(await valid(called)).model], 'Test::Demo', { untilNs: 15000000, maxSteps });
        assert.match(String(trace(r).find(o => o.kind === 'violation')?.message), / Part 1 of the parallel at line \d+ in Demo\.spin\.go held the Core of Task hw\.t in the loop while \(not flag\) at line \d+: /u, String(maxSteps));
    }
});

test('SCH-D01 (review S4): swaml migrate notes each such loop, also in a file with nothing to rewrite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'swaml-spin-'));
    try {
        const text = spinProbe(true);
        writeFileSync(join(dir, 'spin.swaml'), text);
        const r = spawnSync(process.execPath, [main, 'migrate', 'spin.swaml'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 0, r.stdout + r.stderr);
        assert.match(r.stdout, /^spin\.swaml: already swa\.ml 0\.6/mu);
        const loopLine = text.split('\n').findIndex(l => l.includes('while (not flag)')) + 1;
        // A loop with an empty body that holds its flow unplaced did so in 0.4 too: SW2026 warns, migrate notes nothing.
        writeFileSync(join(dir, 'empty.swaml'), text.replace(/while \(not flag\) \{[^}]*\}/u, 'while (not flag) { }'));
        const e = spawnSync(process.execPath, [main, 'migrate', 'empty.swaml'], { cwd: dir, encoding: 'utf8', timeout: 60000 });
        assert.equal(e.status, 0, e.stdout + e.stderr);
        assert.doesNotMatch(e.stdout, /this loop of part/u);
        assert.ok(r.stdout.includes(`spin.swaml:${loopLine}:9 note: this loop of part 1 reads flag, which part 2 of the parallel writes, and nothing in it waits: swa.ml 0.5 runs the parts of an activation on a Swaml::Os Task one at a time until they wait or end (SCH-R04), where 0.4 let them take turns step by step, so on a Task part 2 cannot run before the loop ends and the loop never sees its write (SW2026). There is no automatic rewrite: restructure the parts, or let the loop wait a positive time on an extended Task.`), r.stdout);
    }
    finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
