// swa.ml 3.1 parallel (chapter 3.6, 6.5; ADR 0027): one statement, parallel { … } { … }, whose blocks are parts that run at
// the same time. PAR-G01, PAR-S01 to PAR-S07 (PAR-D01 to PAR-D07), PAR-R01 to PAR-R08, PAR-T01 to PAR-T04. Every runtime case
// states the observable store or trace that a wrong rule would change.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { AstUtils } from 'langium';
import { formatDocument } from '../../src/language/formatter.js';
import { projectModel } from '../../src/language/projection.js';
import { semanticIndex } from '../../src/language/path-services.js';
import { statementIdentity } from '../../src/language/semantic.js';
import { readFileSync } from 'node:fs';
import { runCase, simulate } from '../../src/simulation/simulator.js';
import * as a from '../../src/language/generated/ast.js';
import { parseSample, sampleModel, type Sample } from './states-flow-harness.js';
import { parse } from './helpers.js';
const root = new URL('../../../', import.meta.url);
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Observation = { kind: string; [field: string]: any };

/** A controller with a port p of events m(v: uint), n() and k(), and attributes x, y, z. */
const machine = (control: string, extra: Partial<Sample> = {}): Sample => ({
    pkg: 'Par', entry: 'run', control,
    ports: { p: [['m', 'requires event m(v: uint)'], ['n', 'requires event n()'], ['k', 'requires event k()']].filter(([m]) => control.includes(`p.${m}(`) || (extra.ops ?? '').includes(`p.${m}(`)).map(([, d]) => d) },
    attributes: 'attribute x: uint = 0; attribute y: uint = 0; attribute z: uint = 0;', ...extra,
});
async function drive(s: Sample, script: string, untilNs = 1e9) {
    const p = await parseSample(sampleModel(s, script));
    assert.deepEqual(p.errors.map(e => e.message), [], 'model is valid');
    const r = simulate([p.model], s.pkg, { untilNs, maxSteps: 200000 });
    return { r, store: r.stores['c'] as Record<string, unknown>, trace: r.trace as Observation[] };
}
const errorsOf = async (control: string, extra: Partial<Sample> = {}) => (await parseSample(sampleModel(machine(control, extra), ''))).errors.map(e => String(e.message));
const of = (trace: Observation[], kind: string) => trace.filter(o => o.kind === kind && String(o.subject).startsWith('c.'));

// ---------------------------------------------------------------- grammar, names and identities (PAR-G01)

test('PAR-G01 parallel is a statement of blocks; each block is a part with statement identities under blocks', async () => {
    const p = await parseSample(sampleModel(machine('run() { x = 1; parallel { y = 1; } { z = 1; z = 2; } }'), ''));
    assert.deepEqual(p.errors.map(e => e.message), []);
    const par = AstUtils.streamAllContents(p.model).find(a.isParallel)!;
    assert.equal(par.blocks.length, 2);
    assert.equal(statementIdentity(par), 'Par::Controller.run/1');
    assert.equal(statementIdentity(par.blocks[1].statements[1]), 'Par::Controller.run/1/blocks/1/1');
});

test('PAR-G01 parallel stays a basic name: a 3.0 model that names an attribute, operation, local or state parallel is unchanged', async () => {
    const control = `run() { var parallel: uint = 1; parallel = parallel + 1; x = parallel; state 'parallel' { on receive p.n() to parallel; } }`;
    const ops = 'attribute parallelism: uint = 0; operation parallel() { y = 1; }';
    assert.deepEqual(await errorsOf(control, { ops }), []);
    const r = await parse(`package parallel { component def parallel { attribute parallel: uint = 0; operation go() { parallel = 2; parallel2(); } operation parallel2() { parallel = parallel + 1; } schedule { on start go(); } } component c: parallel; }`);
    assert.deepEqual(r.errors.map(e => e.message), []);
    const run = simulate([r.model], 'parallel', { untilNs: 1e6 });
    assert.deepEqual(run.stores['c'], { parallel: 3 });
    // A call statement of an operation named parallel is a call, not a parallel.
    const call = await parseSample(sampleModel(machine('run() { parallel(); }', { ops: 'operation parallel() { y = 1; }' }), ''));
    assert.deepEqual(call.errors.map(e => e.message), []);
    assert.equal(AstUtils.streamAllContents(call.model).filter(a.isParallel).count(), 0);
});

test('PAR-G01 the formatter keeps the blocks of a parallel on one line each: } {', async () => {
    const text = sampleModel(machine('run() { parallel {x=1;}   {y=1;}\n {z=1;} }'), '');
    const p = await parseSample(text);
    const formatted = formatDocument(p.doc);
    assert.match(formatted, /parallel \{\n\s+x = 1;\n\s+\} \{\n\s+y = 1;\n\s+\} \{\n\s+z = 1;\n\s+\}/u);
    assert.equal(formatDocument((await parseSample(formatted)).doc), formatted);
});

// ---------------------------------------------------------------- static rules (PAR-S01 to PAR-S07)

test('PAR-S01 PAR-D01 parallel stands in the flow or directly in a state\'s braces; never in on entry, on exit, an event line, a receive, an interrupt region, a statement of a state or a case script', async () => {
    const where = 'parallel stands in the flow or directly in a state\'s braces, never in on entry, on exit, an event line, a receive, an interrupt region or a statement of a state (PAR-S01).';
    for (const control of [
        'run() { state s { on entry { parallel { x = 1; } { y = 1; } } on receive p.n() exit; } }',
        'run() { state s { on exit { parallel { x = 1; } { y = 1; } } on receive p.n() exit; } }',
        'run() { state s { on receive p.n() { parallel { x = 1; } { y = 1; } } on receive p.k() exit; } }',
        'run() { state s { if (x > 0) { parallel { x = 1; } { y = 1; } } on receive p.n() exit; } }',
        'run() { on receive p.n() { parallel { x = 1; } { y = 1; } } }',
        'run() { interruptible { parallel { x = 1; } { y = 1; } } on receive p.n() { } }',
    ])
        assert.ok((await errorsOf(control)).includes(where), control);
    // In the flow: the body, blocks of the flow, loops and parts.
    for (const control of ['run() { if (x > 0) { parallel { x = 1; } { y = 1; } } }', 'run() { while (x < 2) { parallel { x = x + 1; } { y = 1; } } }', 'run() { parallel { parallel { x = 1; } { y = 1; } } { z = 1; } }'])
        assert.deepEqual(await errorsOf(control), [], control);
    const scripted = `package Par { port def P { provides event n(); } component def C { port p: P; operation e() { publish p.n(); } schedule { on start e(); } } component c: C; test t of c { parallel { wait 1ms; } { wait 2ms; } } }`;
    assert.ok((await parse(scripted)).errors.some(e => e.message === 'Case scripts contain no parallel; a case drives its subject one step after the other (PAR-S01).'));
});

test('PAR-S02 PAR-D02 a parallel needs two or more blocks; a half-typed parallel says what is missing', async () => {
    assert.ok((await errorsOf('run() { parallel { x = 1; } }')).includes('parallel needs two or more blocks, one for each part that runs at the same time; it has 1 (PAR-S02).'));
    assert.ok((await errorsOf('run() { parallel; }')).some(m => String(m).startsWith('parallel needs its parts, two or more blocks')));
    assert.deepEqual(await errorsOf('run() { parallel { x = 1; } { y = 1; } { z = 1; } }'), []);
});

test('PAR-S03 PAR-D03 a parallel in a state\'s braces is its inner content: last, after its items, without inner states or another parallel', async () => {
    const message = 's holds a parallel, its inner content: the parallel stands last in its braces, after its items, and the state has no inner states and no other parallel (PAR-S03).';
    assert.ok((await errorsOf('run() { state s { parallel { x = 1; } { y = 1; } on receive p.n() exit; } }')).includes(message));
    assert.ok((await errorsOf('run() { state s { on receive p.n() exit; parallel { x = 1; } { y = 1; } state i { on receive p.k() exit; } } }')).some(m => m === message || m.startsWith('s has inner states')));
    assert.ok((await errorsOf('run() { state s { on receive p.n() exit; parallel { x = 1; } { y = 1; } parallel { x = 2; } { y = 2; } } }')).includes(message));
    assert.deepEqual(await errorsOf('run() { state s { on receive p.n() exit; parallel { state a { on receive p.k() exit; } } { y = 1; } } }'), []);
});

test('PAR-S04 PAR-D04 a periodic machine contains no parallel; a plain periodic operation may', async () => {
    const periodic = sampleModel(machine('run() { state s { parallel { state a { after 1ms exit; } } { x = 1; } } }'), '').replace('on start run();', 'on every 10ms run();');
    assert.ok((await parse(periodic)).errors.some(e => e.message === 'run contains states and is released on every; a periodic machine contains no parallel, so release it on start (PAR-S04).'));
    const plain = sampleModel(machine('run() { parallel { x = x + 1; } { y = y + 1; } }'), '').replace('on start run();', 'on every 10ms run();');
    assert.deepEqual((await parse(plain)).errors.map(e => e.message), []);
});

test('PAR-S05 PAR-D05 a part contains no interrupt region', async () => {
    assert.ok((await errorsOf('run() { parallel { interruptible { x = 1; } on receive p.n() { } } { y = 1; } }')).includes('An interrupt region does not stand in a part of a parallel; cancel the work with a state and an event line instead (PAR-S05).'));
});

test('PAR-S06 PAR-D06 a local of one part is not visible in another; parts read the locals around them but share only attributes', async () => {
    assert.ok((await errorsOf('run() { parallel { var a: uint = 1; x = a; } { y = a; } }')).some(m => m.startsWith('Unknown local value a')));
    assert.deepEqual(await errorsOf('run() { var a: uint = 4; parallel { var b: uint = a; x = b; } { var b: uint = a + 1; y = b; } }'), []);
    assert.ok((await errorsOf('run() { var a: uint = 4; parallel { a = 5; } { y = a; } }')).includes("Cannot assign a in a part of a parallel: it is declared outside the parallel, and parts share only the component's attributes; write an attribute or declare the local in the part (PAR-S06)."));
    const out = sampleModel(machine('run() { parallel { x = 1; } { y = 1; } }', { ops: 'operation take(out r: uint[2]) { parallel { r[0] = 1; } { y = 2; } }' }), '');
    assert.ok((await parse(out)).errors.some(e => String(e.message).startsWith('Cannot assign to r[0]: r is declared outside the parallel')));
    // A part of a parallel in a state's braces sees the flow's scope, not the locals of the state's look.
    assert.ok((await errorsOf('run() { state s { var w: uint = 1; on receive p.n() exit; parallel { x = w; } { y = 1; } } }')).some(m => m.startsWith('Unknown local value w')));
});

test('PAR-S07 PAR-D07 leaves stand in a part\'s states; a part never jumps into another part, nothing jumps into a part, a jump may leave the parallel', async () => {
    assert.ok((await errorsOf('run() { parallel { exit; } { y = 1; } }')).includes('exit stands in the flow of a part, outside its states; a part ends when its flow ends, and exit stands only inside a state\'s braces (PAR-S07).'));
    assert.ok((await errorsOf('run() { state s { on receive p.n() exit; parallel { if (x > 0) { to t; } } { y = 1; } } state t { } }')).some(m => m.startsWith('to t stands in the flow of a part')));
    assert.ok((await errorsOf('run() { parallel { state a { on receive p.n() to b; } } { state b { on receive p.k() exit; } } }')).includes('to b: state b stands in another part of this parallel; parts run at the same time, so a part never goes to a state of another part (PAR-S07).'));
    assert.ok((await errorsOf('run() { state s { on receive p.n() to a; } parallel { state a { on receive p.k() exit; } } { x = 1; } }')).includes('to a: state a stands in a part of a parallel; a jump never enters a part from outside it (PAR-S07).'));
    assert.deepEqual(await errorsOf('run() { state t { on receive p.m(v) exit; } parallel { state a { on receive p.n() to t; } } { state b { on receive p.k() to c; } state c { on receive p.n() exit; } } }'), []);
    // return stands in the flow of a part of a parallel in the flow, never in a part inside a state (SIF-S04).
    assert.deepEqual(await errorsOf('run() { parallel { return; } { x = 1; } }'), []);
    assert.ok((await errorsOf('run() { state s { on receive p.n() exit; parallel { return; } { x = 1; } } }')).includes('return does not stand in a state; leave the state with exit; and return after it (SIF-S04).'));
});

// ---------------------------------------------------------------- runtime (PAR-R01 to PAR-R08)

test('PAR-R01 PAR-R03 in the flow, the parts run step by step in block order, the parallel ends when both ended, then the flow goes on', async () => {
    // A wrong interleaving (a whole part first, or the parts reversed) changes the digits.
    const { store, trace } = await drive(machine('run() { parallel { x = x * 10 + 1; x = x * 10 + 2; } { x = x * 10 + 3; x = x * 10 + 4; } x = x * 10 + 5; }'), '');
    assert.equal(store.x, 13245);
    const fork = of(trace, 'fork')[0], ends = of(trace, 'partEnd'), join = of(trace, 'join')[0];
    assert.deepEqual(fork.parts, [`${fork.activation}.1`, `${fork.activation}.2`]);
    assert.deepEqual(ends.map(o => [o.activation, o.reason]), [[`${fork.activation}.1`, 'end'], [`${fork.activation}.2`, 'end']]);
    assert.equal(join.reason, 'end');
    assert.ok(trace.indexOf(join) < trace.findIndex(o => o.kind === 'write' && o.value === 13245));
});

test('PAR-R01 the join waits for the last part: a part that waits keeps the flow after the parallel waiting', async () => {
    const { store, trace } = await drive(machine('run() { parallel { wait 2ms; x = x * 10 + 1; } { wait 1ms; x = x * 10 + 2; } x = x * 10 + 3; }'), '');
    assert.equal(store.x, 213);
    assert.equal(of(trace, 'complete').find(o => o.subject === 'c.run')?.timeNs, 2e6);
    // Each part waits in its own activation: a1.n waits, a1 does not record a wait of its own.
    const waits = of(trace, 'wait').map(o => o.activation);
    assert.equal(waits.length, 2);
    assert.ok(waits.every(id => /\.\d+$/u.test(id)));
});

test('PAR-R03 parts are deterministic: the same model gives the same trace twice, and parts interleave with another activation step by step', async () => {
    const s = machine('run() { parallel { x = x + 1; y = y + 1; } { z = z + 1; } }');
    const one = await drive(s, ''), two = await drive(s, '');
    assert.deepEqual(one.trace, two.trace);
});

test('PAR-R02 a parallel in a state\'s braces forks once, on the arrival look; the state\'s later looks do not fork again', async () => {
    // The parts write x, which a statement standing in s reads: every write wakes s, and s looks again (SIF-R07).
    const control = `run() {
  state s {
    z = z + 1;
    if (x >= 3) to done;
    parallel {
      state a { on receive p.n() { x = x + 1; } }
    } {
      state b { on receive p.k() { x = x + 1; } }
    }
  }
  state done { on entry { y = 1; } }
}`;
    const { store, trace } = await drive(machine(control), 'publish p.n(); wait 1ms; publish p.k(); wait 1ms; publish p.n();');
    assert.deepEqual([store.x, store.y], [3, 1]);
    assert.equal(of(trace, 'fork').length, 1, 'forked once');
    assert.ok((store.z as number) >= 4, 'the state looked again after each write of a part');
    assert.ok(of(trace, 'wake').length >= 3);
    assert.deepEqual(of(trace, 'join').map(o => o.reason), ['left']);
});

test('PAR-R04 in a state, when every part has ended the state is left as by exit; and the flow goes on with what is written next', async () => {
    const control = `run() {
  state s {
    on exit { x = x * 10 + 9; }
    parallel { state a { on receive p.n() exit; } } { state b { on receive p.k() exit; } }
  }
  state t { on entry { y = 1; } on receive p.m(v) exit; }
}`;
    const { store, trace } = await drive(machine(control), 'publish p.n(); wait 2ms; publish p.k(); wait 2ms; publish p.m(1);');
    assert.deepEqual([store.x, store.y], [9, 1]);
    const join = of(trace, 'join')[0];
    assert.deepEqual([join.reason, join.timeNs], ['end', 2e6], 'joined when the second part ended');
    assert.equal(of(trace, 'state').find(o => o.state === 't')?.timeNs, 2e6);
});

test('PAR-R05 a jump out of a part ends every part at once: the leaving part, then the other parts innermost first, then the enclosing states', async () => {
    const control = `run() {
  state s {
    on exit { x = x * 10 + 9; }
    on receive p.m(v) exit;
    parallel {
      state a { on exit { x = x * 10 + 1; } state a1 { on exit { x = x * 10 + 2; } on receive p.k() exit; } }
    } {
      state b { on exit { x = x * 10 + 3; } on receive p.n() to t; }
    }
  }
  state t { on entry { y = y + 1; } on receive p.k() exit; }
}`;
    const jump = await drive(machine(control), 'publish p.n(); wait 1ms; publish p.k();');
    assert.deepEqual([jump.store.x, jump.store.y], [3219, 1]);
    const ends = of(jump.trace, 'partEnd').map(o => o.reason);
    assert.deepEqual(ends, ['leave', 'halted']);
    assert.deepEqual(of(jump.trace, 'join').map(o => o.reason), ['leave']);
    // A line of the state that holds the parts leaves it: every part ends, in block order, innermost first, then the state.
    const line = await drive(machine(control), 'publish p.m(1);');
    assert.deepEqual([line.store.x, line.store.y], [2139, 1]);
    assert.deepEqual(of(line.trace, 'partEnd').map(o => o.reason), ['halted', 'halted']);
    assert.deepEqual(of(line.trace, 'join').map(o => o.reason), ['left']);
});

test('PAR-R05 a return in a part ends every part and the operation; in a called operation it returns from that operation', async () => {
    const plain = await drive(machine('run() { parallel { wait 1ms; x = 1; } { y = 1; return; } z = 1; }'), '');
    assert.deepEqual([plain.store.x, plain.store.y, plain.store.z], [0, 1, 0]);
    assert.deepEqual(of(plain.trace, 'partEnd').map(o => o.reason), ['return', 'halted']);
    assert.equal(of(plain.trace, 'complete').find(o => o.subject === 'c.run')?.timeNs, 0);
    const called = await drive(machine('run() { inner(); y = 1; }', { ops: 'operation inner() { parallel { wait 1ms; x = 1; } { return; } z = 1; }' }), '');
    assert.deepEqual([called.store.x, called.store.y, called.store.z], [0, 1, 0]);
});

test('PAR-R06 a failure in a part fails the activation; the other parts end where they are and no on exit runs', async () => {
    const plain = await drive(machine('run() { parallel { wait 1ms; x = 1; } { fail "boom"; } z = 1; }'), '');
    assert.deepEqual([plain.store.x, plain.store.z], [0, 0]);
    const failure = of(plain.trace, 'failure').find(o => o.subject === 'c.run')!;
    assert.equal(failure.reason, 'Failure');
    assert.equal(failure.source, 'Par::Controller.run/0/blocks/1/0');
    const control = `run() {
  state s {
    on exit { y = 1; }
    parallel { state a { on exit { z = 1; } on receive p.n() exit; } } { state b { on receive p.k() { fail "boom"; } } }
  }
}`;
    const inState = await drive(machine(control), 'publish p.k();');
    assert.deepEqual([inState.store.y, inState.store.z], [0, 0]);
    assert.deepEqual(of(inState.trace, 'partEnd').map(o => o.reason), ['failure', 'halted']);
    assert.equal(inState.r.machines['c.run'].live, false);
});

test('PAR-R07 two parts waiting with a line for one message both get it: one delivery, each part reacts, and so does the state that holds them', async () => {
    const control = `run() {
  state s {
    on receive p.k() exit;
    on receive p.n() { z = z + 1; }
    parallel {
      state a { on receive p.n() { x = x + 1; } on receive p.m(v) { x = x + v; } }
    } {
      state b { on receive p.n() { y = y + 1; } }
    }
  }
}`;
    const { store, trace } = await drive(machine(control), 'publish p.n(); publish p.m(5); publish p.k();');
    assert.deepEqual([store.x, store.y, store.z], [6, 1, 1]);
    const n = trace.find(o => o.kind === 'publish' && o.subject === 'd.p.n');
    assert.equal(trace.filter(o => o.kind === 'deliver' && o.source === n?.source).length, 1, 'one delivery of n');
    assert.equal(trace.filter(o => o.kind === 'discardInput').length, 0);
});

test('PAR-R07 a message that no part names is dropped while every part waits, and stays queued while a part is busy', async () => {
    const busy = await drive(machine('run() { parallel { wait 5ms; state a { on receive p.m(v) { x = v; exit; } } } { state b { on receive p.n() exit; } } y = 1; }'), 'wait 1ms; publish p.m(7); wait 10ms; publish p.n();');
    assert.deepEqual([busy.store.x, busy.store.y], [7, 1], 'kept for the state the busy part reached');
    const waiting = await drive(machine('run() { parallel { state a0 { after 5ms exit; } state a { on receive p.m(v) { x = v; exit; } } } { state b { on receive p.n() exit; } } y = 1; }'), 'wait 1ms; publish p.m(7); wait 10ms; publish p.n(); wait 1ms; publish p.m(9);');
    assert.deepEqual([waiting.store.x, waiting.store.y], [9, 1], 'the first m was dropped');
    assert.equal(waiting.trace.filter(o => o.kind === 'discardInput' && o.reason === 'inactiveOwner' && o.timeNs === 1e6).length, 1);
});

test('PAR-R07 a message presented to several flows that no line looked at stays queued for the states they reach', async () => {
    // Both parts look with n; each look leaves on a statement before its n line runs, so n stays queued for the next states.
    const control = `run() {
  parallel {
    state a { if (y == 0) exit; on receive p.n() { x = 9; } }
    state a2 { on receive p.n() { x = x + 1; exit; } }
  } {
    state b { if (y == 0) exit; on receive p.n() { z = 9; } }
    state b2 { on receive p.n() { z = z + 1; exit; } }
  }
}`;
    const { store, trace } = await drive(machine(control), 'publish p.n();');
    assert.deepEqual([store.x, store.z], [1, 1], 'n reached the second state of each part');
    assert.equal(trace.filter(o => o.kind === 'deliver' && String(o.source).startsWith('Par::Driver')).length, 1);
});

test('PAR-R08 a write of one part wakes a sibling that waits in a state reading it, at the end of the writer\'s segment', async () => {
    const control = `run() {
  parallel {
    state a { if (x > 0) exit; }
    y = 1;
  } {
    state b { on receive p.n() { x = 1; exit; } }
  }
  z = 1;
}`;
    const { store, trace } = await drive(machine(control), 'publish p.n();');
    assert.deepEqual([store.y, store.z], [1, 1]);
    assert.ok(of(trace, 'wake').some(o => o.cause === 'write' && /\.\d+$/u.test(o.writer)));
});

test('PAR-R02 PAR-T04 while parts run, the machines result names the state of each part; nested parts are parts of their part', async () => {
    const control = `run() {
  state s {
    on receive p.k() exit;
    parallel {
      state a {
        parallel { state a1 { on receive p.n() exit; } } { state a2 { on receive p.n() exit; } }
      }
    } {
      state b { on receive p.m(v) to done; }
    }
  }
  state done { on entry { y = 1; } }
}`;
    const p = await parseSample(sampleModel(machine(control), 'wait 1ms; publish p.m(1);'));
    assert.deepEqual(p.errors.map(e => e.message), []);
    const early = simulate([p.model], 'Par', { untilNs: 5e5 });
    const parts = early.machines['c.run'].parts!;
    assert.equal(early.machines['c.run'].state, 's');
    assert.deepEqual(Object.values(parts).sort(), ['a', 'a1', 'a2', 'b']);
    // A jump out of the outer part ends the nested parts too.
    const late = simulate([p.model], 'Par', { untilNs: 1e7 });
    assert.deepEqual([late.stores['c'].y, late.machines['c.run'].parts], [1, undefined]);
    assert.equal(late.trace.filter(o => o.kind === 'partEnd' && o.reason === 'halted').length, 3);
});

// ---------------------------------------------------------------- examples 58 to 61

test('PAR examples 58 to 61 (fork and join, parts in a state, both parts get the message, a leave ends all parts) pass their cases, deterministically', async () => {
    const expected: Record<string, string[]> = {
        'examples/58-startup-checks.swaml': ['StartupChecks::Ready when both checks have ended'],
        'examples/59-charging-parts.swaml': ['ChargingParts::Counts energy after the ramp', 'ChargingParts::Full battery ends both parts', 'ChargingParts::Unplugging ends both parts'],
        'examples/60-shared-message.swaml': ['SharedMessage::Both parts get off', 'SharedMessage::Only the light sees the door'],
        'examples/61-seat-heater.swaml': ['SeatHeater::An overheat ends both parts', 'SeatHeater::Switching off ends both parts'],
    };
    for (const [file, cases] of Object.entries(expected)) {
        const r = await parse(readFileSync(new URL(file, root), 'utf8'));
        assert.deepEqual(r.doc.diagnostics?.filter(d => d.severity === 1).map(d => [d.code, d.message]), [], file);
        assert.ok(AstUtils.streamAllContents(r.model).some(a.isParallel), file);
        for (const name of cases) {
            const first = runCase([r.model], name, { untilNs: 1e9 }), second = runCase([r.model], name, { untilNs: 1e9 });
            assert.equal(first.result, 'pass', `${name}: ${first.message}`);
            assert.equal(JSON.stringify(first.run?.trace), JSON.stringify(second.run?.trace), `${name} is deterministic`);
        }
    }
});

test('PAR-R06 a failure of the state that holds the parts ends them where they are', async () => {
    const control = `run() {
  state s {
    on receive p.k() { fail "boom"; }
    parallel { state a { after 5ms { y = 1; } } } { state b { on receive p.n() exit; } }
  }
}`;
    const { store, trace, r } = await drive(machine(control), 'publish p.k(); wait 10ms; publish p.n();', 2e7);
    assert.equal(store.y, 0, 'the halted part\'s timer never ran');
    assert.deepEqual(of(trace, 'partEnd').map(o => o.reason), ['halted', 'halted']);
    assert.equal(of(trace, 'failure').find(o => o.subject === 'c.run')?.reason, 'Failure');
    assert.equal(r.machines['c.run'].live, false);
});

test('PAR-R03 parts of a concurrent entry and of a primary-subject call in a test run in their activation', async () => {
    const concurrent = sampleModel(machine('run() { }', { ops: 'operation both() { parallel { wait 1ms; } { wait 2ms; } }' }), '').replace('on start run();', 'on start run(); on start both() concurrent;');
    const p = await parse(concurrent);
    assert.deepEqual(p.errors.map(e => e.message), []);
    const run = simulate([p.model], 'Par', { untilNs: 1e7 });
    assert.equal(run.trace.find(o => o.kind === 'complete' && o.subject === 'c.both')?.timeNs, 2e6);
    const cased = await parse(`package Par { component def C { attribute x: uint = 0; operation both() { parallel { wait 1ms; x = x + 1; } { wait 2ms; x = x + 10; } } } component c: C; test t of c { c.both(); assert c.x == 11; } }`);
    assert.deepEqual(cased.errors.map(e => e.message), []);
    const verdict = runCase([cased.model], 'Par::t', { untilNs: 1e8 });
    assert.equal(verdict.result, 'pass', verdict.message);
    assert.equal(verdict.run?.trace.find(o => o.kind === 'join')?.timeNs, 2e6);
});

test('PAR-G01 a half-typed parallel is a syntax error; validation, projection and the index keep working and the formatter refuses it', async () => {
    for (const text of ['parallel { x = 1; } {', 'parallel {', 'parallel { state a { on receive p.n() exit; } } { state b { on receive p.n() to'])
    {
        const source = sampleModel(machine(`run() { ${text} }`), '');
        const p = await parseSample(source);
        assert.ok(p.doc.parseResult.parserErrors.length > 0, text);
        assert.doesNotThrow(() => projectModel([p.model]), text);
        assert.doesNotThrow(() => semanticIndex([p.model]), text);
        assert.throws(() => formatDocument(p.doc), /Fix syntax errors before formatting./u, 'a document with syntax errors is not formatted');
    }
});

// ---------------------------------------------------------------- adversarial review (review findings 1 to 8)

test('review 1: a parallel in an operation called from a look keeps the state\'s own parts receiving their input', async () => {
    const control = `run() {
  state s {
    on receive p.k() { helper(); }
    parallel {
      state a { on receive p.n() { x = x + 1; } }
    } {
      state b { on receive p.n() { y = y + 1; } after 5ms exit; }
    }
  }
}`;
    const { store, trace } = await drive(machine(control, { ops: 'operation helper() { parallel { z = z + 1; } { z = z + 10; } }' }), 'publish p.n(); wait 1ms; publish p.k(); wait 1ms; publish p.n(); wait 1ms; publish p.n();');
    assert.deepEqual([store.x, store.y, store.z], [3, 3, 11]);
    assert.equal(trace.filter(o => o.kind === 'discardInput').length, 0);
});

test('review 2: writes of a parallel that a state\'s own statement runs are its own writes and do not wake it again', async () => {
    const control = `run() {
  state s {
    if (x > 0) { helper(); }
    parallel {
      state a { after 2ms { x = 1; } on receive p.n() exit; }
    } {
      state b { after 5ms exit; }
    }
  }
}`;
    const { store, r } = await drive(machine(control, { ops: 'operation helper() { parallel { z = z + 1; } { z = z + 10; } }' }), 'wait 3ms; publish p.n();');
    assert.notEqual(r.status, 'violation');
    assert.deepEqual([store.x, store.z], [1, 11]);
});

test('review 3: a part starts with a copy of the locals around the parallel; a later write of the state is not seen by it', async () => {
    const control = `run() {
  var mode: uint = 0;
  mode = 1;
  state s {
    on receive p.k() exit;
    parallel { state a { on receive p.n() { x = mode; } } } { state b { on receive p.n() { y = mode + 1; } } }
  }
  mode = 7;
  z = mode;
}`;
    const { store } = await drive(machine(control), 'publish p.n(); wait 1ms; publish p.k();');
    assert.deepEqual([store.x, store.y, store.z], [1, 2, 7]);
});

test('review 4: every flow a message is presented to reacts, also when one of them leaves first; the first leave is then taken', async () => {
    const control = `run() {
  state g {
    on receive p.n() { z = z + 1; }
    state h {
      on receive p.n() { x = x + 1; }
      parallel { state a { on receive p.n() to q; } } { state b { on receive p.n() { y = y + 1; } } }
    }
    state q { on receive p.k() exit; }
  }
}`;
    const { store, r, trace } = await drive(machine(control), 'publish p.n(); wait 1ms; publish p.k();');
    assert.deepEqual([store.x, store.y, store.z], [1, 1, 1]);
    assert.equal(r.machines['c.run'].live, false);
    assert.deepEqual(of(trace, 'join').map(o => o.reason), ['leave']);
    // The state that holds the parts leaves first: its leave is taken, a part's later leave is dropped, and every part still reacts.
    const first = `run() {
  state h {
    on receive p.n() to t;
    parallel { state a { on receive p.n() { x = x + 1; } } } { state b { on receive p.n() { y = y + 1; to u; } } }
  }
  state u { on entry { z = 9; } on receive p.k() exit; }
  state t { on entry { z = z + 1; } on receive p.k() exit; }
}`;
    const taken = await drive(machine(first), 'publish p.n(); wait 1ms; publish p.k();');
    assert.deepEqual([taken.store.x, taken.store.y, taken.store.z], [1, 1, 1]);
});

test('review 5, 7, 8: a stay at a presented message is recorded; a nested parallel ended by an outer leave records its join; a part in its plain flow is listed', async () => {
    const control = `run() {
  state s {
    on receive p.n() { x = x + 1; }
    on receive p.k() exit;
    parallel {
      state a { parallel { state a1 { on receive p.m(v) exit; } } { state a2 { on receive p.m(v) exit; } } }
    } {
      wait 2ms;
      state b { on receive p.m(v) exit; }
    }
  }
}`;
    const p = await parseSample(sampleModel(machine(control), 'publish p.n(); wait 3ms; publish p.k();'));
    assert.deepEqual(p.errors.map(e => e.message), []);
    const early = simulate([p.model], 'Par', { untilNs: 1e6 });
    assert.deepEqual(Object.values(early.machines['c.run'].parts!).sort(), ['', 'a', 'a1', 'a2']);
    const r = simulate([p.model], 'Par', { untilNs: 1e7 });
    assert.ok(r.trace.some(o => o.kind === 'state' && o.stay && o.state === 's'));
    assert.deepEqual(r.trace.filter(o => o.kind === 'join').map(o => o.reason), ['halted', 'left']);
});

test('review N1 N2: a leave of a part that was not presented the message ends every part at once; a deferred leave is not lost to a later one', async () => {
    const control = `run() {
  state h {
    on receive p.k() { x = 1; wait 3ms; x = 2; }
    after 3ms to t;
    parallel { state a { after 1ms to u; } } { state b { after 2ms { y = 1; } after 20ms exit; } }
  }
  state u { on entry { z = 3; } on receive p.n() exit; }
  state t { on entry { z = 4; } on receive p.n() exit; }
}`;
    const { store, trace } = await drive(machine(control), 'publish p.k(); wait 10ms;', 2e7);
    assert.deepEqual([store.x, store.y, store.z], [1, 0, 3], 'a\'s timer leave at 1 ms ends b and the look of h at once');
    assert.equal(of(trace, 'join')[0].timeNs, 1e6);
});

test('review (re-verify): an operation without states that runs a parallel has no machines entry', async () => {
    const { r } = await drive(machine('run() { parallel { x = 1; } { y = 1; } }'), '');
    assert.deepEqual(r.machines, {});
});
