// swa.ml 0.5 (issue #72, ADR 0031): SCH-R03 order dependences. Within one instant the order of the steps of different flows
// is open where no happens-before relation fixes it; the reference run takes one admissible order and lists the pairs of
// accesses whose order it chose (src/simulation/order.ts). The list is a result: it never changes a verdict, status or
// exit code, and an empty list proves nothing.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { run, valid } from './helpers.js';
import { runCase } from '../../src/simulation/simulator.js';
import { ORDER_DEPENDENCE_BOUND, type OrderDependence } from '../../src/simulation/order.js';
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
test('SCH-R03: two unordered sends to one member of one port occurrence are a queue dependence; two sends of one flow are not', async () => {
    const source = (body: string) => `package Test {
  port def P { provides event e(n: int); }
  component def S { port out: P; operation t() { ${body} } schedule { on every 20ms t(); } }
  component def R { reversed port inp: P; attribute log: int = 0;
    operation m() { while (true) { state Wait { on receive inp.e(n) { log = log * 10 + n; exit; } } } } schedule { on start m(); } }
  component Demo { component s1: S; component s2: S; component r: R; connect (s1.out, r.inp); connect (s2.out, r.inp); }
}`;
    const r = await run(source('send out.e(1);'), 25000000);
    assert.ok(brief(r.orderDependences).includes('queue Demo.r.inp.e @20ms: send a2 / send a3'), brief(r.orderDependences).join('\n'));
    assert.deepEqual(brief((await run(source('send out.e(1);').replace('component s2: S; ', '').replace(' connect (s2.out, r.inp);', '').replace('send out.e(1);', 'send out.e(1); send out.e(2);'), 25000000)).orderDependences), []);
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
    const same = brief((await run(source(0), 25000000)).orderDependences);
    assert.ok(same.includes('queue Demo.r.inp[0].e @20ms: send a2 / send a3'), same.join('\n'));
    assert.deepEqual(same.filter(s => s.startsWith('queue')), ['queue Demo.r.inp[0].e @20ms: send a2 / send a3']);
    const two = brief((await run(source(1), 25000000)).orderDependences);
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
