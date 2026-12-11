// swa.ml 0.5 (issue #72, ADR 0031): what may run between two statements. SCH-R01 every statement that runs to its end is
// one step; SCH-R02 preemption on one Core (a higher Task preempts a preemptive one, an ISR any; never into a lock the
// preempted activation holds; nesting by priority); SCH-R04 the parts of an activation on a Task run one at a time until
// they wait or end. Order dependences (SCH-R03) are tested in order-dependences.test.ts.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../../src/simulation/simulator.js';
import { valid } from './helpers.js';
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });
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
