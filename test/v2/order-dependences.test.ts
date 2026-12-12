// swa.ml 0.5 (issue #72, ADR 0031): SCH-R03 order dependences. Within one instant the order of the steps of different flows
// is open where no happens-before relation fixes it; the reference run takes one admissible order and lists the pairs of
// accesses whose order it chose (src/simulation/order.ts). The list is a result: it never changes a verdict, status or
// exit code, and an empty list proves nothing.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { run, valid } from './helpers.js';
import { runCase } from '../../src/simulation/simulator.js';
import { ORDER_DEPENDENCE_BOUND, type OrderDependence } from '../../src/simulation/order.js';
import { eachTest } from '../../src/simulation/simulator.js';
const trace = (r: { trace: unknown[] }) => r.trace as { kind: string }[];
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });
const brief = (d: OrderDependence[] | undefined) => (d ?? []).map(x => `${x.kind} ${x.place} @${x.timeNs / 1e6}ms: ${x.first.access} ${x.first.activation} / ${x.second.access} ${x.second.activation}`);

const level = (first: string, latency = '') => `package Test {
  port def Level { provides attribute value: int = 0; }
  component def Producer { port out: Level; attribute n: int = 0; operation tick() { send out.value(n + 1); n = n + 1; } schedule { on every 20ms tick(); } }
  component def Consumer { reversed port level: Level; attribute seen: int = -1; attribute slots: int = 0; operation slot() { seen = level.value; if (level.value > 0) { slots = slots + 1; } } schedule { on every 20ms slot(); } }
  component Demo { ${first} connect${latency} (p.out, c.level); }
}`;

test('SCH-R03: the worked example of WP6-R02 is an order dependence of the sample cell, in both reference orders', async () => {
    for (const first of ['component c: Consumer; component p: Producer;', 'component p: Producer; component c: Consumer;']) {
        const queued = level(first).replace('schedule { on every 20ms slot();', 'operation got(v: int) { } schedule { on receive level.value(v) got(v); on every 20ms slot();');
        const quoted = await run(level(first).replace(/\blevel\b/gu, "'level|1'"), 40000000);
        assert.equal(quoted.orderDependences?.[0]?.place, 'Demo.c.level|1.value');
        const both = await run(queued, 40000000);
        for (const d of both.orderDependences ?? []) {
            assert.equal(d.kind, 'portAttribute');
            assert.deepEqual([d.first.access, d.second.access].sort(), ['read', 'write']);
        }
        assert.ok(both.orderDependences?.length);
        const r = await run(level(first), 40000000);
        assert.deepEqual([...new Set((r.orderDependences ?? []).map(d => `${d.kind} ${d.place}`))], ['portAttribute Demo.c.level.value'], first);
        const d = r.orderDependences![0];
        assert.equal(d.timeNs, 20000000);
        assert.deepEqual([d.first.access, d.second.access].sort(), ['read', 'write']);
        assert.equal(r.orderDependencesOmitted, undefined);
    }
});

// Two senders and one receiver R whose entries write R.last; A and B are each released every 20 ms.
const race = (senders: string, receiver = '', demo = 'component a: A; component b: B; component r: R; connect (a.out, r.fromA); connect (b.out, r.fromB);') => `package Test {
  port def P { provides event e(n: int); }
  ${senders}
  component def R { reversed port fromA: P; reversed port fromB: P; attribute last: int = 0;
    operation gotA(n: int) { last = n; } operation gotB(n: int) { last = n * 10; }
    schedule { on receive fromA.e(n) gotA(n); on receive fromB.e(n) gotB(n); } ${receiver} }
  component Demo { ${demo} }
}`;
const twoSenders = `
  component def A { port out: P; operation t() { send out.e(1); } schedule { on every 20ms t(); } }
  component def B { port out: P; operation t() { send out.e(2); } schedule { on every 20ms t(); } }`;

test('SCH-R03 (review: the same-occurrence dispatch race): two activations of one occurrence released by unordered sends write one attribute', async () => {
    const r = await run(race(twoSenders), 25000000);
    assert.deepEqual(brief(r.orderDependences).map(s => s.replace(/a\d+/gu, 'a')), ['attribute Demo.r.last @20ms: write a / write a']);
    assert.deepEqual([r.orderDependences![0].first.source, r.orderDependences![0].second.source], ['Test::R.gotA/0', 'Test::R.gotB/0']);
    assert.equal(r.outcome, 'no-failure-observed');
});
test('SCH-R03: a happens-before relation orders them: one sender sends both (the lock order follows the release order), or the second send follows the first through a message', async () => {
    const one = race(`
  component def A { port out: P; port second: P; operation t() { send out.e(1); send second.e(2); } schedule { on every 20ms t(); } }`, '', 'component a: A; component r: R; connect (a.out, r.fromA); connect (a.second, r.fromB);');
    assert.deepEqual(brief((await run(one, 25000000)).orderDependences), []);
    const chained = race(`
  component def A { port out: P; port toB: P; operation t() { send out.e(1); send toB.e(1); } schedule { on every 20ms t(); } }
  component def B { port out: P; reversed port fromA: P; operation t(n: int) { send out.e(2); } schedule { on receive fromA.e(n) t(n); } }`, '', 'component a: A; component b: B; component r: R; connect (a.out, r.fromA); connect (a.toB, b.fromA); connect (b.out, r.fromB);');
    assert.deepEqual(brief((await run(chained, 25000000)).orderDependences), []);
});
test('SCH-R03: two unordered sends to one member that a waiting state takes are a dependence of the input of the operation that takes it; two sends of one flow are not', async () => {
    const source = (body: string) => `package Test {
  port def P { provides event e(n: int); }
  component def S { port out: P; operation t() { ${body} } schedule { on every 20ms t(); } }
  component def R { reversed port inp: P; attribute log: int = 0;
    operation m() { while (true) { state Wait { on receive inp.e(n) { log = log * 10 + n; exit; } } } } schedule { on start m(); } }
  component Demo { component s1: S; component s2: S; component r: R; connect (s1.out, r.inp); connect (s2.out, r.inp); }
}`;
    const r = await run(source('send out.e(1);'), 25000000);
    assert.ok(brief(r.orderDependences).includes('queue Demo.r.m input @20ms: send a2 / send a3'), brief(r.orderDependences).join('\n'));
    assert.deepEqual(brief((await run(source('send out.e(1);').replace('component s2: S; ', '').replace(' connect (s2.out, r.inp);', '').replace('send out.e(1);', 'send out.e(1); send out.e(2);'), 25000000)).orderDependences), []);
});
test('SCH-R03 (review O3): two unordered sends to two members that one waiting state, or one receive statement, takes are open: it takes the first delivered', async () => {
    const source = (taker: string) => `package Test {
  port def PA { provides event a(n: int); }
  port def PB { provides event b(n: int); }
  component def S1 { port out: PA; operation t() { send out.a(1); } schedule { on every 20ms t(); } }
  component def S2 { port out: PB; operation t() { send out.b(2); } schedule { on every 20ms t(); } }
  component def R { reversed port i1: PA; reversed port i2: PB; attribute log: int = 0;
    operation m() { ${taker} } schedule { on start m(); } }
  component Demo { component s1: S1; component s2: S2; component r: R; connect (s1.out, r.i1); connect (s2.out, r.i2); }
}`;
    const state = await run(source('while (true) { state Wait { on receive i1.a(n) { log = log * 10 + n; exit; } on receive i2.b(n) { log = log * 10 + n; exit; } } }'), 25000000);
    assert.ok(brief(state.orderDependences).some(d => /^queue Demo\.r\.m input @20ms: send a\d+ \/ send a\d+$/u.test(d)), brief(state.orderDependences).join('\n'));
    const receive = await run(source('while (true) { on receive i1.a(n) { log = log * 10 + n; } or receive i2.b(n) { log = log * 10 + n; } }'), 25000000);
    assert.ok(brief(receive.orderDependences).some(d => /^queue Demo\.r\.m input @20ms: send a\d+ \/ send a\d+$/u.test(d)), brief(receive.orderDependences).join('\n'));
    // Members that entries release are places of their own: the two releases are open through what they access, not here.
    const entries = await run(source('').replace('operation m() {  } schedule { on start m(); }', 'operation ga(n: int) { } operation gb(n: int) { } schedule { on receive i1.a(n) ga(n); on receive i2.b(n) gb(n); }'), 25000000);
    assert.deepEqual(brief(entries.orderDependences), []);
});
test('SCH-R03 (review O1): two activations of one occurrence released by time at one instant take its lock in the reference order only: their writes are open', async () => {
    const r = await run(`package Test {
  component def C { attribute x: int = 0;
    operation p() { x = 1; } operation q() { x = 2; }
    schedule { on every 20ms p(); on every 20ms q(); } }
  component Demo { component c: C; }
}`, 25000000);
    assert.deepEqual(brief(r.orderDependences).map(s => s.replace(/a\d+/gu, 'a')), ['attribute Demo.c.x @20ms: write a / write a']);
    assert.deepEqual(r.stores['Demo.c'], { x: 2 });
});
test('SCH-R03: the analysis is bounded in work; a zero-time loop to the step limit costs about what the run costs and the result says where the analysis stopped', async () => {
    const pingPong = `package Test {
  port def P { provides event e(n: int); }
  component def A { port out: P; reversed port inp: P; attribute n: int = 0;
    operation go() { send out.e(0); } operation got(k: int) { n = k; send out.e(k + 1); }
    schedule { on start go(); on receive inp.e(k) got(k); } }
  component def B { port out: P; reversed port inp: P; attribute n: int = 0; operation got(k: int) { n = k; send out.e(k + 1); } schedule { on receive inp.e(k) got(k); } }
  component Demo { component a: A; component b: B; connect (a.out, b.inp); connect (b.out, a.inp); }
}`;
    const started = Date.now();
    const r = await run(pingPong, 10000000, { maxSteps: 30000 });
    // 0.4.0 ran this in about 0.2 s; quadratic tracking took minutes before the bound.
    assert.ok(Date.now() - started < 20000, `${Date.now() - started} ms`);
    assert.equal(r.status, 'limit');
    assert.deepEqual(r.orderDependencesLimit, { timeNs: 0, instants: 1, run: false });
    assert.equal((await run(pingPong, 10000000, { maxSteps: 3000 })).orderDependencesLimit, undefined);
});
test('SCH-R03 (review): a case script\'s read of a live attribute pairs with an unordered write of that instant', async () => {
    const source = (wait: string) => `package Test {
  component def C { attribute x: int = 0; operation set() { x = x + 1; } schedule { on every 20ms set(); } }
  component m: C;
  test 'T' of m { ${wait} assert m.x >= 1; }
}`;
    const [open] = [...eachTest([(await valid(source('wait 20ms;'))).model], { untilNs: 30000000 })];
    assert.equal(open.result, 'pass');
    assert.deepEqual(open.run!.orderDependences?.map(d => [d.place, d.first.access, d.second.access]), [['m.x', 'write', 'read']]);
    // Read after the instant: ordered by time.
    const [later] = [...eachTest([(await valid(source('wait 25ms;'))).model], { untilNs: 30000000 })];
    assert.equal(later.run!.orderDependences, undefined);
});
test('SCH-R03: the parts of an unplaced parallel interleave, so their writes of one attribute are open; the fork and the join order the owner', async () => {
    const source = (parts: string) => `package Test {
  component def C { attribute x: int = 0; attribute y: int = 0;
    operation run() { x = 1; parallel { ${parts} } { y = x + 2; } x = y; }
    schedule { on start run(); } }
  component Demo { component c: C; }
}`;
    const open = await run(source('x = 5;'));
    assert.deepEqual(brief(open.orderDependences).map(s => s.replace(/a\d+\.\d/g, 'part')), ['attribute Demo.c.x @0ms: write part / read part']);
    // Only the parts' accesses pair: the owner's write before the fork and its read after the join are ordered.
    assert.deepEqual(brief((await run(source('y = y;'))).orderDependences).map(s => s.replace(/a\d+\.\d/g, 'part')), ['attribute Demo.c.y @0ms: read part / write part']);
});
test('SCH-R03: a write that wakes a waiting state happens before the look it wakes', async () => {
    const r = await run(`package Test {
  component def C { attribute x: int = 0; attribute seen: int = 0;
    operation watch() { state Wait { if (x > 0) { seen = x; exit; } } }
    operation set() { x = 3; }
    schedule { on start watch(); on every 20ms set(); } }
  component Demo { component c: C; }
}`, 25000000);
    assert.deepEqual(r.stores['Demo.c'], { x: 3, seen: 3 });
    assert.deepEqual(brief(r.orderDependences), []);
});

// Two Tasks: the senders on the given placements, R unplaced or on a Task.
const platformRace = (board: string, deploys: string) => race(twoSenders, '', 'component a: A; component b: B; component c: B; component r: R; connect (a.out, r.fromA); connect (b.out, r.fromA); connect (c.out, r.fromB);')
    .replace('package Test {', 'package Test {\n  import Swaml::Platform;\n  import Swaml::Os;')
    .replace(/\n\}$/u, `\n  component def Board specializes Node { ${board} }\n  component hw: Board;\n  deployment D of Demo on hw { ${deploys} }\n}`);
test('SCH-R03: on one Core the order is the Core\'s (no dependence); between two Cores it is open', async () => {
    const tasks = 'component t1: Task { redefines const attribute priority: uint = 1; } component t2: Task { redefines const attribute priority: uint = 2; }';
    const oneCore = await run(platformRace(tasks, 'deploy a on t1; deploy b on t1; deploy c on t1; deploy r.gotA on t1; deploy r.gotB on t2;'), 25000000);
    assert.deepEqual(brief(oneCore.orderDependences), []);
    // Two sends to r.fromA from Cores k1 and k2 are open. r runs on k1 (one Core per occurrence): its activations made ready
    // by b and c (both on k2, b first in the scan) keep their order, but the one made ready by a (k1) may come before or
    // after them, so its write of last pairs with both: gotA/gotA (a and b) and gotA/gotB (a and c).
    const twoCores = await run(platformRace(`component k1: Core { ${tasks.replace('t2', 'u2')} } component k2: Core { ${tasks.replace('t1', 'u1')} }`, 'deploy a on k1.t1; deploy b on k2.t2; deploy c on k2.t2; deploy r on k1.u2;'), 25000000);
    assert.deepEqual(twoCores.orderDependences?.map(d => [d.kind, d.place, d.first.source, d.second.source]), [
        ['queue', 'Demo.r.fromA.e', 'Test::B.t/0', 'Test::A.t/0'], ['attribute', 'Demo.r.last', 'Test::R.gotA/0', 'Test::R.gotA/0'], ['attribute', 'Demo.r.last', 'Test::R.gotB/0', 'Test::R.gotA/0']]);
});
// Second review N1, N2: a preemptor's segment has a readiness and a start of its own.
const os = (defs: string, demo: string, board: string, deploys: string) => `package Test {
  import Swaml::Platform;
  import Swaml::Os;
  port def P { provides event e(n: int); }
  ${defs}
  component Demo { ${demo} }
  component def Board specializes Node { ${board} }
  component hw: Board;
  deployment D of Demo on hw { ${deploys} }
}`;
const prio = (name: string, priority: number) => `component ${name}: Task { redefines const attribute priority: uint = ${priority}; }`;
test('SCH-R03 (second review N1): later takers of a Core are not ordered after a preemptor by a readiness it never had', async () => {
    const r = await run(os(`
  component def S { attribute n: int = 0; port toP: P; operation a() { n = 1; n = 2; send toP.e(n); } schedule { on every 20ms a(); } }
  component def H { attribute m: int = 0; operation a() { ${Array.from({ length: 12 }, (_, i) => `m = ${i};`).join(' ')} } schedule { on every 20ms a(); } }
  component def Y { port out: P; operation a() { send out.e(2); } schedule { on every 20ms a(); } }
  component def Pr { reversed port inp: P; port out: P; operation a(k: int) { send out.e(1); } schedule { on receive inp.e(k) a(k); } }
  component def T { reversed port inp: P; attribute last: int = 0; operation a(k: int) { last = k; } schedule { on receive inp.e(k) a(k); } }`,
    'component s: S; component h: H; component y: Y; component p: Pr; component t: T; connect (s.toP, p.inp); connect (y.out, t.inp); connect (p.out, t.inp);',
    `component k1: Core { ${prio('lo', 1)} ${prio('hi', 2)} } component k2: Core { ${prio('ts', 5)} }`,
    'deploy s on k2.ts; deploy h on k1.lo; deploy y on k1.lo; deploy p on k1.hi; deploy t on k2.ts;'), 25000000);
    assert.ok(trace(r).some(o => o.kind === 'preempt'), 'p preempts h');
    // S runs on another Core: in another admissible order h and y finish before s sends, so y's and p's sends are open.
    assert.ok(brief(r.orderDependences).some(d => d.startsWith('queue Demo.t.inp.e @20ms: send')), brief(r.orderDependences).join('\n'));
});
test('SCH-R03 (second review N2): a holder\'s statements after a preemptor its own step made ready follow the preemptor', async () => {
    const r = await run(os(`
  component def X { port out: P; port out2: P; operation c() { send out.e(1); send out2.e(1); } schedule { on every 20ms c(); } }
  component def Y { reversed port inp: P; port out: P; operation a(k: int) { send out.e(2); } schedule { on receive inp.e(k) a(k); } }
  component def T { reversed port inp: P; attribute last: int = 0; operation a(k: int) { last = k; } schedule { on receive inp.e(k) a(k); } }`,
    'component x: X; component y: Y; component t: T; connect (x.out, y.inp); connect (y.out, t.inp); connect (x.out2, t.inp);',
    `${prio('low', 1)} ${prio('high', 9)} ${prio('tt', 5)}`, 'deploy x on low; deploy y on high; deploy t on tt;'), 25000000);
    assert.ok(trace(r).some(o => o.kind === 'preempt'), 'y preempts x');
    assert.deepEqual(brief(r.orderDependences).filter(d => d.startsWith('queue')), []);
});
test('SCH-R03 (third review B): a preemptor made ready through a flow on another Core may come at another point of the holder: no edge', async () => {
    const r = await run(os(`
  component def X { port out: P; port out2: P; attribute n: int = 0; operation c() { send out.e(1); n = 1; n = 2; n = 3; send out2.e(1); } schedule { on every 20ms c(); } }
  component def R { reversed port inp: P; port out: P; operation a(k: int) { send out.e(k); } schedule { on receive inp.e(k) a(k); } }
  component def Y { reversed port inp: P; port out: P; operation a(k: int) { send out.e(2); } schedule { on receive inp.e(k) a(k); } }
  component def T { reversed port inp: P; attribute last: int = 0; operation a(k: int) { last = k; } schedule { on receive inp.e(k) a(k); } }`,
    'component x: X; component r: R; component y: Y; component t: T; connect (x.out, r.inp); connect (r.out, y.inp); connect (y.out, t.inp); connect (x.out2, t.inp);',
    `component k1: Core { ${prio('low', 1)} ${prio('high', 9)} ${prio('tt', 5)} } component k2: Core { ${prio('rr', 5)} }`,
    'deploy x on k1.low; deploy r on k2.rr; deploy y on k1.high; deploy t on k1.tt;'), 25000000);
    assert.ok(trace(r).some(o => o.kind === 'preempt'), 'y preempts x');
    assert.ok(brief(r.orderDependences).some(d => d.startsWith('queue Demo.t.inp.e @20ms:')), brief(r.orderDependences).join('\n'));
});
test('SCH-R03 (third review A): another flow of the taking activation that runs in the same hold is not ordered by it: it may have become ready on its own', async () => {
    const r = await run(`package Test {
  port def P { provides event e(n: int); }
  component def B { port out: P; operation b() { send out.e(1); } schedule { on every 20ms b(); } }
  component def C { reversed port inp: P; attribute x: int = 0; attribute seen: int = 0; attribute got: int = 0;
    operation watch() { parallel { while (true) { state Wait { if (x > seen) { seen = x; exit; } } } } { while (true) { state R { on receive inp.e(n) { got = x; exit; } } } } }
    operation set() { x = 3; } schedule { on start watch(); on every 20ms set(); } }
  component Demo { component c: C; component b: B; connect (b.out, c.inp); }
}`, 25000000);
    // Part 2 reads x after b's message, which another order delivers before set() takes the lock.
    assert.ok(brief(r.orderDependences).some(d => /^attribute Demo\.c\.x @20ms: write a\d+ \/ read a\d+\.2$/u.test(d)), brief(r.orderDependences).join('\n'));
});
test('SCH-R03 (second review N3): a lock is ordered after every earlier holder at the instant, not only the last', async () => {
    const r = await run(`package Test {
  port def P { provides event e(n: int); }
  component def C { port out: P; reversed port back: P; attribute x: int = 0;
    operation p() { send out.e(1); x = 1; } operation r() { } operation q(n: int) { x = 2; }
    schedule { on every 20ms p(); on every 20ms r(); on receive back.e(n) q(n); } }
  component def D { reversed port inp: P; port out: P; operation b(n: int) { send out.e(n); } schedule { on receive inp.e(n) b(n); } }
  component Demo { component c: C; component d: D; connect (c.out, d.inp); connect (d.out, c.back); }
}`, 25000000);
    assert.deepEqual(brief(r.orderDependences).filter(d => d.startsWith('attribute Demo.c.x')), []);
});
test('SCH-R03: the list is bounded; the rest is counted; verdicts and exit codes never change', async () => {
    const writes = (v: number) => Array.from({ length: 11 }, (_, i) => `if (true) { x = ${v * 100 + i}; }`).join(' ');
    const r = await run(`package Test {
  port def P { provides event e(n: int); }
  component def S { port out: P; operation t() { send out.e(1); } schedule { on every 20ms t(); } }
  component def C { reversed port i1: P; reversed port i2: P; attribute x: int = 0;
    operation p(n: int) { ${writes(1)} } operation q(n: int) { ${writes(2)} }
    schedule { on receive i1.e(n) p(n); on receive i2.e(n) q(n); } }
  component Demo { component s1: S; component s2: S; component c: C; connect (s1.out, c.i1); connect (s2.out, c.i2); }
}`, 25000000);
    assert.equal(r.orderDependences!.length, ORDER_DEPENDENCE_BOUND);
    assert.equal(r.orderDependencesOmitted, 11 * 11 - ORDER_DEPENDENCE_BOUND);
    assert.equal(r.outcome, 'no-failure-observed');
});

// Review X2 (ADR 0032 with ADR 0031): a place of a port family is its concrete element. Two unordered sends to one element's
// queue are one place; sends to two elements are two places and never a pair. The same holds for an element's sample cell.
test('SCH-R03 PRT-S02 (review X2): a queue place is a concrete element of a port family', async () => {
    const source = (second: number) => `package Test {
  port def P { provides event e(n: int); }
  component def S { port out: P; operation t() { send out.e(1); } schedule { on every 20ms t(); } }
  component def R { optional reversed port inp: P[2]; attribute log: int = 0;
    operation m() { while (true) { state Wait { on receive inp[k].e(n) { log = log * 10 + n + k; exit; } } } } schedule { on start m(); } }
  component Demo { component s1: S; component s2: S; component r: R; connect (s1.out, r.inp[0]); connect (s2.out, r.inp[${second}]); }
}`;
    const shared = brief((await run(source(1), 25000000)).orderDependences);
    assert.deepEqual(shared.filter(s => s.startsWith('queue')), ['queue Demo.r.m input @20ms: send a2 / send a3']);
    const scheduled = (second: number) => source(second).replace(/operation m\(\).*schedule \{ on start m\(\); \}/u,
        'operation take(k: uint, n: int) { log = log * 10 + k + n; } schedule { on receive inp[k].e(n) take(k, n); }');
    const same = brief((await run(scheduled(0), 25000000)).orderDependences);
    assert.ok(same.includes('queue Demo.r.inp[0].e @20ms: send a1 / send a2'), same.join('\n'));
    assert.deepEqual(same.filter(s => s.startsWith('queue')), ['queue Demo.r.inp[0].e @20ms: send a1 / send a2']);
    const two = brief((await run(scheduled(1), 25000000)).orderDependences);
    assert.deepEqual(two.filter(s => s.startsWith('queue')), [], two.join('\n'));
});
test('SCH-R03 PRT-S02 (review X2): a sample cell place is a concrete element of a port family', async () => {
    const source = (read: number) => `package Test {
  port def Level { provides attribute value: int = 0; }
  component def Producer { port out: Level[2]; attribute n: int = 0; operation tick() { send out[0].value(n + 1); send out[1].value(n + 2); n = n + 1; } schedule { on every 20ms tick(); } }
  component def Consumer { reversed port level: Level[2]; attribute seen: int = -1; operation slot() { seen = level[${read}].value; } schedule { on every 20ms slot(); } }
  component Demo { component c: Consumer; component p: Producer; connect (p.out, c.level); }
}`;
    for (const read of [0, 1]) {
        const places = [...new Set((await run(source(read), 40000000)).orderDependences?.map(d => `${d.kind} ${d.place}`) ?? [])];
        assert.deepEqual(places, [`portAttribute Demo.c.level[${read}].value`], `read ${read}`);
    }
});

test('SCH-R03 (review round 3) a met expectation happens after the offer that met it, so the script\'s next send does not pair with the sender\'s', async () => {
    const source = (script: string) => `package P {
  port def A { provides event a(); }
  port def C { provides event c(); }
  component def X { port o: A; port o2: C; operation go() { send o2.c(); send o.a(); } schedule { on every 10ms go(); } }
  component def Sink { reversed port i: A; reversed port k: C; attribute n: uint = 0; operation t() { n = n + 1; } operation u() { n = n + 2; }
    schedule { on receive i.a() t(); on receive k.c() u(); } }
  component def S { reversed port k: C; component x: X; component sink: Sink; connect (x.o, sink.i); connect (x.o2, sink.k); connect (k, sink.k); }
  component def Act { port out: C; }
  component s: S; component act: Act; connect (act.out, s.k);
  use case U of s { ${script} }
  associate act to U;
}`;
    const places = async (script: string) => {
        const r = await valid(source(script));
        const result = runCase([r.model], 'P::U', { untilNs: 15_000_000 });
        assert.equal(result.result, 'pass');
        return (result.run?.orderDependences ?? []).map(d => `${d.kind} ${d.place} ${d.first.source} / ${d.second.source}`);
    };
    assert.deepEqual(await places('wait 5ms; expect s.x.o.a() to s.sink within 10ms; send act.out.c();'), []);
    // Without the expectation the script's send and go's are unordered.
    assert.deepEqual(await places('wait 10ms; send act.out.c();'), ['queue s.sink.k.c P::X.go/0 / P::U/1']);
});
