// swa.ml 3.2 additive usages (chapter 1.2, 3.4, 6; ADR 0028): a part written again without redefines adds to the part it
// inherits. ADD-G01, ADD-S01 to ADD-S07 (ADD-D01 to ADD-D04), ADD-R01 to ADD-R03, ADD-M01, ADD-M02 and ADD-C01. Every
// runtime case states the observable store or trace that a wrong rule would change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AstUtils, URI } from 'langium';
import * as a from '../../src/language/generated/ast.js';
import { additionTarget, members, memberOrigins, occurrences, partDefinition, partSize, schedule, scheduleOrigins, identity, type Structure } from '../../src/language/semantic.js';
import { projectModel } from '../../src/language/projection.js';
import { formatDocument } from '../../src/language/formatter.js';
import { runCase, simulate } from '../../src/simulation/simulator.js';
import { parse, valid, workspace } from './helpers.js';

const IO = `
  component def IoHwAbInput {
    attribute reads: uint = 0;
    operation read() { reads = reads + 1; }
    schedule { on every 10ms read(); }
  }
  component def DoorControlUnit {
    component ioIn: IoHwAbInput {
      attribute glitches: uint = 0;
      operation filterGlitch() { glitches = glitches + 1; }
      schedule { on every 5ms filterGlitch(); }
    }
  }`;
const door = (instance: string, extra = '') => `package Door {${IO}
  component dcu: DoorControlUnit {${instance}}${extra}
}`;
const ADD = `
    component ioIn {
      attribute tests: uint = 0;
      operation selfTest() { filterGlitch(); tests = tests + 1; }
      schedule { on every 100ms selfTest(); }
    }`;
const errors = async (source: string) => (await parse(source)).errors.map(e => `${e.code} ${e.message}`);
const find = <T extends a.ComponentUsage>(model: a.Model, path: string): T => {
    const [head, ...rest] = path.split('.');
    let s: Structure = model.packages[0].elements.find((e): e is a.ComponentUsage => a.isComponentUsage(e) && e.name === head)!;
    for (const name of rest)
        s = s.members.find((m): m is a.ComponentUsage => a.isComponentUsage(m) && m.name === name)!;
    return s as T;
};

// ---------------------------------------------------------------- ADD-S01, ADD-R02: the owner's door example

test('ADD-S01 the door example: dcu.ioIn keeps filterGlitch and its 5 ms entry and gains selfTest with its entry', async () => {
    const r = await valid(door(ADD));
    const ioIn = find(r.model, 'dcu.ioIn');
    assert.equal(additionTarget(ioIn)?.$container.$type, 'ComponentDef');
    assert.deepEqual(members(ioIn).map(m => (m as { name?: string }).name), ['reads', 'read', 'glitches', 'filterGlitch', 'tests', 'selfTest']);
    assert.deepEqual(schedule(ioIn).map(e => `${e.period?.value}${e.period?.unit} ${e.operation}`), ['10ms read', '5ms filterGlitch', '100ms selfTest']);
    assert.equal(partDefinition(ioIn)?.name, 'IoHwAbInput');
    const run = simulate([r.model], 'Door', { untilNs: 200_000_000 });
    // 40 filterGlitch releases plus one call from each of the two selfTest releases; a dropped entry or call changes it.
    assert.deepEqual(run.stores['dcu.ioIn'], { reads: 20, glitches: 42, tests: 2 });
});

test('ADD-S02 the same definition may be repeated; another definition or multiplicity is ADD-D02 with the redefines fix', async () => {
    await valid(door(ADD.replace('component ioIn {', 'component ioIn: IoHwAbInput {')));
    const r = await parse(door(`component ioIn: Special { }`, `
  component def Special specializes IoHwAbInput { }`));
    const d = r.errors.find(e => String(e.message).startsWith('Part ioIn adds to'))!;
    assert.equal(d.code, 'SW2003');
    assert.equal(d.message, 'Part ioIn adds to the inherited part ioIn: IoHwAbInput, so it names no definition or that one; write redefines to replace it.');
    const data = d.data as { suggestedEdits: { range: { start: { line: number; character: number } }; newText: string }[]; inherited: string };
    assert.equal(data.inherited, 'Door::DoorControlUnit.ioIn');
    assert.deepEqual(data.suggestedEdits.map(x => x.newText), ['redefines ']);
    assert.deepEqual(data.suggestedEdits[0].range.start, { line: d.range.start.line, character: d.range.start.character });
    // A family repeated without its multiplicity is another multiplicity.
    const family = `package F { component def T { } component def D { component q: T[2]; } component x: D { component q: T { } } }`;
    assert.ok((await errors(family)).includes('SW2003 Part q adds to the inherited part q: T[2], so it names no definition or that one; write redefines to replace it.'));
    await valid(family.replace('component q: T { }', 'component q: T[2] { }'));
});

test('ADD-S02 a subtype without redefines is ADD-D02; the quick fix (redefines) makes it the 3.1 replacement, which drops the additions', async () => {
    const sub = `
  component def Special specializes IoHwAbInput { }`;
    assert.ok((await errors(door('component ioIn: Special { }', sub))).some(m => m.startsWith('SW2003 Part ioIn adds to')));
    const r = await valid(door('redefines component ioIn: Special { }', sub));
    assert.deepEqual(members(find(r.model, 'dcu.ioIn')).map(m => (m as { name?: string }).name), ['reads', 'read']);
});

// ---------------------------------------------------------------- ADD-S03: the same-name rule (ADD-D01)

test('ADD-D01 an added operation with an inherited name is an error with the redefines fix; with redefines it replaces', async () => {
    const r = await parse(door(`
    component ioIn {
      operation filterGlitch() { }
    }`));
    assert.equal(r.errors.length, 1);
    const d = r.errors[0];
    assert.equal(d.code, 'SW2003');
    assert.equal(d.message, 'Inherited member filterGlitch needs redefines: the part ioIn already has it from Door::DoorControlUnit.ioIn.');
    const data = d.data as { suggestedEdits: { range: { start: unknown; end: unknown }; newText: string }[]; inherited: string };
    assert.equal(data.inherited, 'Door::DoorControlUnit.ioIn.filterGlitch');
    assert.deepEqual(data.suggestedEdits[0].range.start, data.suggestedEdits[0].range.end);
    assert.deepEqual(data.suggestedEdits[0].range.start, d.range.start);
    assert.equal(data.suggestedEdits[0].newText, 'redefines ');
    assert.equal(d.relatedInformation?.length, 1);
    // Applying the fix gives a valid replacement; the 5 ms entry now releases the redefined body (no glitches counted).
    const fixed = await valid(door(`
    component ioIn {
      attribute replaced: uint = 0;
      redefines operation filterGlitch() { replaced = replaced + 1; }
    }`));
    assert.deepEqual(simulate([fixed.model], 'Door', { untilNs: 20_000_000 }).stores['dcu.ioIn'], { reads: 2, glitches: 0, replaced: 4 });
});

test('ADD-D01 attributes, ports, parts and named connects follow the same rule; redefines keeps its 3.1 conditions', async () => {
    const msgs = await errors(door(`
    component ioIn {
      attribute glitches: uint = 1;
      attribute reads: uint = 3;
    }`));
    assert.deepEqual(msgs, ['SW2003 Inherited member glitches needs redefines: the part ioIn already has it from Door::DoorControlUnit.ioIn.', 'SW2003 Inherited member reads needs redefines: the part ioIn already has it from Door::IoHwAbInput.']);
    await valid(door(`
    component ioIn {
      redefines attribute glitches: uint = 1;
    }`));
    // A redefinition must keep category, signature and type, as in 3.1.
    assert.ok((await errors(door(`
    component ioIn {
      redefines attribute glitches: bool = false;
    }`))).includes('SW2003 Redefinition of glitches must preserve category, signature and type.'));
    assert.ok((await errors(door(`
    component ioIn {
      redefines operation missing() { }
    }`))).includes('SW2003 No inherited member missing to redefine.'));
});

test('ADD-D01 a 3.1 specialization or typed usage keeps its 3.1 message for an inherited name', async () => {
    assert.deepEqual(await errors(`package P { component def C { operation f() { } } component Demo: C { operation f() { } } }`), ['SW2003 Inherited member f needs redefines.']);
});

// ---------------------------------------------------------------- ADD-S04, ADD-R02, ADD-R03: schedules

test('ADD-R02 a schedule combines from the definition, the part and the instance, base first, in release order', async () => {
    const r = await valid(`package Combine {
  component def Sensor {
    attribute log: uint = 0;
    operation definitionStep() { log = log * 10 + 1; }
    schedule { on every 10ms definitionStep(); }
  }
  component def Unit {
    component s: Sensor {
      operation partStep() { log = log * 10 + 2; }
      schedule { on every 10ms partStep(); }
    }
  }
  component unit: Unit {
    component s {
      operation instanceStep() { log = log * 10 + 3; }
      schedule { on every 10ms instanceStep(); }
    }
  }
}`);
    const s = find(r.model, 'unit.s');
    assert.deepEqual(scheduleOrigins(s).map(x => [x.entry.operation, x.origin.role, x.origin.identity, x.origin.redefines]), [
        ['definitionStep', 'definition', 'Combine::Sensor', false], ['partStep', 'part', 'Combine::Unit.s', false], ['instanceStep', 'addition', 'Combine::unit.s', false]]);
    const run = simulate([r.model], 'Combine', { untilNs: 10_000_000 });
    // One release of each at 10 ms in the combined order; any other order gives another number.
    assert.equal(run.stores['unit.s'].log, 123);
    const releases = run.trace.filter(t => t.kind === 'release').map(t => t.subject);
    assert.deepEqual(releases, ['unit.s.definitionStep', 'unit.s.partStep', 'unit.s.instanceStep']);
});

test('ADD-R02 a second entry for an operation that already has one adds a release; both apply', async () => {
    const r = await valid(door(`
    component ioIn {
      schedule { on every 2ms filterGlitch(); }
    }`));
    // 5 ms: 4 releases in 20 ms, 2 ms: 10 releases.
    assert.equal(simulate([r.model], 'Door', { untilNs: 20_000_000 }).stores['dcu.ioIn'].glitches, 14);
});

test('ADD-D03 an added entry with the trigger and operation of an inherited one is ignored with a warning; redefines replaces it in place', async () => {
    const r = await parse(door(`
    component ioIn {
      schedule { on every 5ms filterGlitch() deadline 1ms; }
    }`));
    assert.deepEqual(r.errors, []);
    assert.equal(r.warnings.length, 1);
    const d = r.warnings[0];
    assert.equal(d.code, 'SW2023');
    assert.equal(d.message, 'Entry on every 5ms filterGlitch is already inherited from Door::DoorControlUnit.ioIn; this one is ignored, and its different deadline is not used. Write redefines to replace it.');
    const data = d.data as { suggestedEdits: { newText: string; range: { start: unknown; end: unknown } }[]; alternativeEdits: { newText: string; range: { start: unknown; end: unknown } }[]; inherited: string; differences: string[] };
    assert.equal(data.inherited, 'Door::DoorControlUnit.ioIn/schedule/0');
    assert.deepEqual(data.differences, ['deadline']);
    assert.deepEqual(data.suggestedEdits.map(e => e.newText), ['redefines ']);
    assert.deepEqual(data.suggestedEdits[0].range.start, d.range.start);
    assert.deepEqual(data.alternativeEdits.map(e => [e.newText, e.range]), [['', d.range]]);
    // The ignored entry never releases and is not in the effective schedule; scheduleOrigins lists it last, marked.
    const ioIn = find(r.model, 'dcu.ioIn');
    assert.deepEqual(schedule(ioIn).map(e => `${e.operation}${e.deadline ? ' deadline' : ''}`), ['read', 'filterGlitch']);
    const origins = scheduleOrigins(ioIn);
    assert.equal(origins.length, 3);
    assert.equal(origins[2].ignored?.$cstNode?.text, 'on every 5ms filterGlitch();');
    assert.equal(simulate([r.model], 'Door', { untilNs: 20_000_000 }).stores['dcu.ioIn'].glitches, 4);
    const same = await parse(door(`
    component ioIn {
      schedule { on every 5ms filterGlitch(); }
    }`));
    assert.deepEqual(same.warnings.map(w => w.message), ['Entry on every 5ms filterGlitch is already inherited from Door::DoorControlUnit.ioIn; this one is ignored. Write redefines to replace it.']);
    const all = await parse(`package A { component def T { attribute n: uint = 0; operation f(k: uint) { n = n + k; } schedule { on every 5ms f(1) if (n < 100); } } component def D { component t: T; } component d: D { component t { schedule { on every 5ms f(2) deadline 1ms concurrent; } } } }`);
    assert.ok(all.warnings.some(w => w.message === 'Entry on every 5ms f is already inherited from A::T; this one is ignored, and its different arguments, release guard, deadline and concurrent flag are not used. Write redefines to replace it.'), JSON.stringify(all.warnings.map(w => w.message)));
    assert.equal(simulate([all.model], 'A', { untilNs: 10_000_000 }).stores['d.t'].n, 2);
    const fixed = await valid(door(`
    component ioIn {
      operation other() { }
      schedule { on every 1ms other(); redefines on every 5ms filterGlitch() deadline 1ms; }
    }`));
    const fixedIn = find(fixed.model, 'dcu.ioIn');
    // The replaced entry keeps its place (before the added one); its deadline is the redefinition's.
    assert.deepEqual(schedule(fixedIn).map(e => `${e.operation}${e.deadline ? ' deadline' : ''}`), ['read', 'filterGlitch deadline', 'other']);
    assert.equal(scheduleOrigins(fixedIn)[1].origin.redefines, true);
    assert.equal(scheduleOrigins(fixedIn)[1].origin.replaces?.$cstNode?.text, 'on every 5ms filterGlitch();');
});

test('ADD-D04 redefines on an entry needs an inherited entry with the same trigger and operation, everywhere; the fix removes the word', async () => {
    const r = await parse(`package P { component def C { operation f() { } schedule { redefines on every 5ms f(); } } }`);
    assert.deepEqual(r.errors.map(e => `${e.code} ${e.message}`), ['SW2007 No inherited entry on every 5ms f to redefine.']);
    const edit = (r.errors[0].data as { suggestedEdits: { newText: string; range: { start: { character: number }; end: { character: number } } }[] }).suggestedEdits[0];
    assert.equal(edit.newText, '');
    assert.equal(r.doc.textDocument.getText().slice(r.doc.textDocument.offsetAt(edit.range.start as never), r.doc.textDocument.offsetAt(edit.range.end as never)), 'redefines ');
    assert.deepEqual(await errors(`package P { component def C { operation f() { } schedule { on every 5ms f(); } } component Demo: C { schedule { redefines after f f(); } } }`).then(x => x.filter(m => m.includes('to redefine'))), ['SW2007 No inherited entry after f f to redefine.']);
});

test('ADD-S04 a 3.1 specialization still replaces a same-trigger entry implicitly; redefines is allowed there and means the same', async () => {
    const base = `package P { component def C { attribute n: uint = 0; operation f(k: uint) { n = n + k; } schedule { on every 5ms f(1); } }`;
    const implicit = await valid(`${base} component Demo: C { schedule { on every 5ms f(10); } } }`);
    const explicit = await valid(`${base} component Demo: C { schedule { redefines on every 5ms f(10); } } }`);
    for (const r of [implicit, explicit])
        assert.equal(simulate([r.model], 'P', { untilNs: 10_000_000 }).stores['Demo'].n, 20);
});

test('ADD-R03 guards stay with their entries: an added entry keeps the inherited guard; WP7-D04 warns only for a redefines entry that drops it', async () => {
    const guarded = (instance: string) => `package G {
  component def T {
    const attribute enabled: bool = false;
    attribute n: uint = 0;
    operation f() { n = n + 1; }
    schedule { on every 5ms f() if (enabled); }
  }
  component def D { component t: T; }
  component d: D {${instance}}
}`;
    const added = await parse(guarded(`component t { schedule { on every 2ms f(); } }`));
    assert.deepEqual(added.errors, []);
    assert.deepEqual(added.warnings.map(w => w.code), ['SW2020']); // only WP7-D03 on the inherited always-false guard, where it is written
    assert.ok(String(added.warnings[0].message).startsWith('Release guard if ('));
    // The guarded 5 ms entry never runs; the added 2 ms entry runs alone: 5 releases in 10 ms.
    assert.equal(simulate([added.model], 'G', { untilNs: 10_000_000 }).stores['d.t'].n, 5);
    const dropped = await parse(guarded(`component t { schedule { redefines on every 5ms f(); } }`));
    assert.deepEqual(dropped.errors, []);
    assert.ok(dropped.warnings.some(w => w.code === 'SW2020' && w.message === 'Replacing entry on every 5ms f drops the inherited release guard if (enabled) of T, so it runs f whatever the guard says; repeat the guard, or write if (true) to remove it deliberately.'), JSON.stringify(dropped.warnings.map(w => w.message)));
    assert.equal(simulate([dropped.model], 'G', { untilNs: 10_000_000 }).stores['d.t'].n, 2);
});

test('ADD-R03 deadlines stay with their entries: an added entry has its own deadline, the inherited one keeps its own', async () => {
    const r = await valid(door(`
    component ioIn {
      schedule { on every 20ms filterGlitch() deadline 3ms; }
    }`));
    const nodes = projectModel([r.model]).nodes.find(n => n.id === 'Door::dcu.ioIn')!;
    assert.deepEqual(nodes.schedule!.map(e => [e.target, e.periodNs, e.deadlineNs]), [['read', 10_000_000, 10_000_000], ['filterGlitch', 5_000_000, 5_000_000], ['filterGlitch', 20_000_000, 3_000_000]]);
});

test('ADD-S07 an added stateful operation follows the entry rules on the combined schedule; a second entry for a state flow is rejected', async () => {
    const machine = `operation blink() { state dark { after 1ms to lit; } state lit { after 1ms to dark; } }`;
    await valid(door(`
    component ioIn {
      ${machine}
      schedule { on start blink(); }
    }`));
    const twice = await errors(door(`
    component ioIn {
      ${machine}
      schedule { on start blink(); on every 50ms blink(); }
    }`));
    assert.ok(twice.some(m => m.startsWith('SW2008')), JSON.stringify(twice));
    const none = await errors(door(`
    component ioIn {
      ${machine}
    }`));
    assert.ok(none.some(m => m.startsWith('SW2008 blink contains states')), JSON.stringify(none));
});

test('ADD-S07 an added operation may hold a parallel and call inherited operations from its parts', async () => {
    const r = await valid(door(`
    component ioIn {
      attribute both: bool = false;
      operation check() { parallel { filterGlitch(); } { read(); } both = true; }
      schedule { on start check(); }
    }`));
    const run = simulate([r.model], 'Door', { untilNs: 1_000_000 });
    assert.deepEqual(run.stores['dcu.ioIn'], { reads: 1, glitches: 1, both: true });
});

// ---------------------------------------------------------------- ADD-S06: names in an addition

test('ADD-S06 an addition sees its inherited members; an inherited body calls a redefinition in the addition (late binding, as in 3.1)', async () => {
    const r = await valid(`package L {
  component def T {
    attribute n: uint = 0;
    operation step() { n = n + helper(); }
    operation helper() returns uint { return 1; }
    schedule { on every 1ms step(); }
  }
  component def D { component t: T; }
  component d: D {
    component t {
      redefines operation helper() returns uint { return 100; }
    }
  }
}`);
    assert.equal(simulate([r.model], 'L', { untilNs: 2_000_000 }).stores['d.t'].n, 200);
    // Names of the container are not in scope inside the part (no cross-component lookup).
    const outside = await errors(`package L { component def T { } component def D { operation top() { } component t: T; } component d: D { component t { operation x() { top(); } } } }`);
    assert.ok(outside.some(m => m.startsWith('SW2006')), JSON.stringify(outside));
});

test('ADD-S06 the scope of an added operation holds the inherited attributes: a parameter cannot shadow one, a nested operation captures nothing', async () => {
    assert.deepEqual(await errors(door(`
    component ioIn {
      operation shadow(glitches: uint) { }
    }`)), ['SW2001 Parameter glitches shadows a live attribute.']);
    const r = await valid(door(`
    component ioIn {
      attribute seen: uint = 0;
      operation outer() { operation inner(v: uint) returns uint { return v + 1; } seen = inner(glitches); }
      schedule { on start outer(); }
    }`));
    assert.deepEqual(simulate([r.model], 'Door', { untilNs: 1_000_000 }).stores['dcu.ioIn'], { reads: 0, glitches: 0, seen: 1 });
});

// ---------------------------------------------------------------- ADD-S01: deeper parts, specializations and multiplicity

test('ADD-S01 deeper parts are addressed by nesting additions; each level adds to its inherited part', async () => {
    const r = await valid(`package Deep {
  component def Leaf { attribute n: uint = 0; operation tick() { n = n + 1; } schedule { on every 10ms tick(); } }
  component def Middle { component leaf: Leaf; }
  component def Top { component middle: Middle; }
  component top: Top {
    component middle {
      component leaf {
        attribute m: uint = 0;
        operation tock() { tick(); m = m + 1; }
        schedule { on every 20ms tock(); }
      }
    }
  }
}`);
    assert.deepEqual(occurrences(find(r.model, 'top')).map(o => o.path), ['top', 'top.middle', 'top.middle.leaf']);
    assert.equal(partDefinition(find(r.model, 'top.middle'))?.name, 'Middle');
    assert.deepEqual(simulate([r.model], 'Deep', { untilNs: 40_000_000 }).stores['top.middle.leaf'], { n: 6, m: 2 });
    // A new name inside an addition is a new part: up to 3.2 it needed a definition (SW2003); from 0.4 it is an inline
    // part (INL-S01) of the addition, and one written without a body still needs a definition (INL-D03).
    const inline = await valid(`package Deep { component def Leaf { } component def Top { component leaf: Leaf; } component top: Top { component leaf { component extra { attribute k: int = 3; } } } }`);
    assert.deepEqual(occurrences(find(inline.model, 'top')).map(o => o.path), ['top', 'top.leaf', 'top.leaf.extra']);
    assert.ok((await errors(`package Deep { component def Leaf { } component def Top { component leaf: Leaf; } component top: Top { component leaf { component extra; } } }`)).includes('SW2003 Component extra needs a definition or a body: write component extra: Def; or component extra { … } (INL-D03).'));
});

test('ADD-S01 additions in specializations combine with additions in their usages', async () => {
    const r = await valid(`package Spec {
  component def T { attribute log: uint = 0; operation a() { log = log * 10 + 1; } schedule { on every 10ms a(); } }
  component def Base { component t: T; }
  component def Derived specializes Base {
    component t { operation b() { log = log * 10 + 2; } schedule { on every 10ms b(); } }
  }
  component d: Derived {
    component t { operation c() { log = log * 10 + 3; } schedule { on every 10ms c(); } }
  }
}`);
    assert.deepEqual(scheduleOrigins(find(r.model, 'd.t')).map(x => x.origin.identity), ['Spec::T', 'Spec::Derived.t', 'Spec::d.t']);
    assert.equal(simulate([r.model], 'Spec', { untilNs: 10_000_000 }).stores['d.t'].log, 123);
});

test('ADD-S05 an addition on a part family adds to every element, each with its own store', async () => {
    const r = await valid(`package Fam {
  component def Cell { attribute v: uint = 0; operation up() { v = v + 1; } schedule { on every 10ms up(); } }
  component def Pack { component cells: Cell[3]; }
  component pack: Pack {
    component cells {
      attribute w: uint = 0;
      operation down() { w = w + 2; }
      schedule { on every 10ms down(); }
    }
  }
  test 'Every cell' of pack { wait 10ms; assert pack.cells[0].w == 2 and pack.cells[2].v == 1; }
}`);
    assert.equal(partSize(find(r.model, 'pack.cells')), 3);
    const run = simulate([r.model], 'Fam', { untilNs: 10_000_000 });
    for (const i of [0, 1, 2])
        assert.deepEqual(run.stores[`pack.cells[${i}]`], { v: 1, w: 2 });
    assert.equal(runCase([r.model], 'Fam::Every cell', { untilNs: 20_000_000 }).result, 'pass');
    // A written count describes the whole family. It must match, even for an untyped addition.
    const indexed = await parse(`package Fam { component def Cell { } component def Pack { component cells: Cell[3]; } component pack: Pack { component cells[1] { } } }`);
    assert.deepEqual(indexed.doc.parseResult.parserErrors, []);
    assert.ok(indexed.errors.some(error => error.code === 'SW2003' && String(error.message).includes('cells[3]')));
});

// ---------------------------------------------------------------- ADD-R01: order

test('ADD-R01 an addition keeps its part in place: adding an operation does not reorder occurrences or releases', async () => {
    const model = (body: string) => `package O {
  component def T { attribute n: uint = 0; operation f() { n = n + 1; } schedule { on every 1ms f(); } }
  component def D { component first: T; component second: T; component third: T; }
  component d: D {${body}}
}`;
    const plain = await valid(model(''));
    const added = await valid(model(`component first { operation g() { } }`));
    const order = (m: a.Model) => occurrences(find(m, 'd')).map(o => o.path);
    assert.deepEqual(order(added.model), order(plain.model));
    const releases = (m: a.Model) => simulate([m], 'O', { untilNs: 1_000_000 }).trace.filter(t => t.kind === 'release').map(t => t.subject);
    assert.deepEqual(releases(added.model), releases(plain.model));
    assert.deepEqual(releases(plain.model), ['d.first.f', 'd.second.f', 'd.third.f']);
});

// ---------------------------------------------------------------- ADD-S07: ports, connects, placement and cases

test('ADD-S07 an addition may add ports and the instance may connect them; the single-owner rules apply to the combined part', async () => {
    const r = await valid(`package Ports {
  port def Tick { provides event tick(); }
  component def Source { operation emit() { send out.tick(); } schedule { on every 5ms emit(); } port out: Tick; }
  component def Sink { attribute n: uint = 0; }
  component def Box { component src: Source; component sink: Sink; }
  component box: Box {
    component sink {
      reversed port inp: Tick;
      operation take() { n = n + 1; }
      schedule { on receive inp.tick() take(); }
    }
    connect (src.out, sink.inp);
  }
}`);
    assert.equal(simulate([r.model], 'Ports', { untilNs: 20_000_000 }).stores['box.sink'].n, 4);
    const twoOwners = await errors(`package Ports {
  port def Tick { provides event tick(); }
  component def Sink { attribute n: uint = 0; reversed port inp: Tick; operation take() { n = n + 1; } schedule { on receive inp.tick() take(); } }
  component def Box { component sink: Sink; }
  component box: Box { component sink { operation take2() { } schedule { on receive inp.tick() take2(); } } }
}`);
    assert.ok(twoOwners.includes('SW2005 inp.tick needs exactly one input owner.'), JSON.stringify(twoOwners));
});

test('ADD-S07 placement addresses the occurrence and the added operations of an addition', async () => {
    const r = await valid(`package Place {
  component def Ecu specializes Swaml::Os::Core { component t10: Swaml::Os::Task { redefines const attribute priority: uint = 5; } }
  component def Hw specializes Swaml::Platform::Node { component core: Ecu; }
  component def T { operation a() { } schedule { on every 10ms a(); } }
  component def D { component t: T; }
  component d: D { component t { operation b() { } schedule { on every 10ms b(); } } }
  component hw: Hw;
  deployment Dep of d on hw { deploy on core; deploy t.a on core.t10; deploy t.b on core.t10; }
}`);
    const run = simulate([r.model], 'Place', { untilNs: 10_000_000 });
    assert.equal(run.deployments['d.t'], 'Place::hw.core');
    assert.ok(run.trace.some(t => t.kind === 'release' && t.subject === 'd.t.b' && t.task === 'hw.core.t10'), JSON.stringify(run.trace.filter(t => t.kind === 'release')));
    const unknown = await errors(`package Place {
  component def Ecu specializes Swaml::Os::Core { component t10: Swaml::Os::Task; }
  component def Hw specializes Swaml::Platform::Node { component core: Ecu; }
  component def T { operation a() { } }
  component def D { component t: T; }
  component d: D { component t { operation b() { } } }
  component hw: Hw;
  deployment Dep of d on hw { deploy on core; deploy t.b on core.t10; }
}`);
    assert.ok(unknown.some(m => m.includes('which no schedule entry of')), JSON.stringify(unknown));
});

test('ADD-S07 a test of the instance reads and calls added and inherited members of the addition', async () => {
    const r = await valid(door(ADD, `
  test 'Self test' of dcu { dcu.ioIn.selfTest(); assert dcu.ioIn.tests == 1 and dcu.ioIn.glitches == 1; }`));
    assert.equal(runCase([r.model], 'Door::Self test', { untilNs: 1_000_000 }).result, 'pass');
});

// ---------------------------------------------------------------- ADD-M01: provenance

test('ADD-M01 memberOrigins names the declaring definition, part, addition or instance of every effective member', async () => {
    const r = await valid(door(`
    attribute top: uint = 0;
    component ioIn {
      redefines attribute glitches: uint = 5;
      operation selfTest() { }
    }`));
    const origins = memberOrigins(find(r.model, 'dcu.ioIn')).map(x => [(x.member as { name: string }).name, x.origin.role, x.origin.identity, x.origin.redefines]);
    assert.deepEqual(origins, [['reads', 'definition', 'Door::IoHwAbInput', false], ['read', 'definition', 'Door::IoHwAbInput', false], ['filterGlitch', 'part', 'Door::DoorControlUnit.ioIn', false], ['glitches', 'addition', 'Door::dcu.ioIn', true], ['selfTest', 'addition', 'Door::dcu.ioIn', false]]);
    const glitches = memberOrigins(find(r.model, 'dcu.ioIn')).find(x => (x.member as { name: string }).name === 'glitches')!;
    assert.equal(identity(glitches.origin.replaces!), 'Door::DoorControlUnit.ioIn.glitches');
    assert.deepEqual(memberOrigins(find(r.model, 'dcu')).map(x => [(x.member as { name: string }).name, x.origin.role]), [['ioIn', 'instance'], ['top', 'instance']]);
});

test('ADD-M01 the projection and view candidates give an addition the definition of its part', async () => {
    const r = await valid(door(ADD));
    const node = projectModel([r.model]).nodes.find(n => n.id === 'Door::dcu.ioIn')!;
    assert.equal(node.definition, 'Door::IoHwAbInput');
    assert.deepEqual(node.schedule!.map(e => e.target), ['read', 'filterGlitch', 'selfTest']);
});

// ---------------------------------------------------------------- ADD-M02: rename

test('ADD-M02 renaming a part renames its additions, and renaming an addition renames the part', async () => {
    const source = door(ADD);
    for (const at of ['component ioIn: IoHwAbInput', '    component ioIn {']) {
        const s = await workspace([source]);
        const doc = s.docs[0], offset = doc.textDocument.getText().indexOf(at) + at.indexOf('ioIn');
        const edit = await s.Swaml.lsp.RenameProvider!.rename(doc, { textDocument: { uri: doc.uri.toString() }, position: doc.textDocument.positionAt(offset), newName: 'input' });
        const edits = (edit?.documentChanges ?? []).flatMap(c => 'edits' in c ? c.edits : []);
        assert.equal(edits.length, 2, at);
        assert.ok(edits.every(e => 'newText' in e && e.newText === 'input'));
    }
});

test('ADD-M02 rename from any inline replacement or addition includes the entire family', async () => {
    const source = `package Test {
        component def Base { component cells[2] { attribute x: int = 0; } }
        component def Mid specializes Base { redefines component cells[2] { attribute y: int = 1; } }
        component Demo: Mid { component cells { attribute z: int = 2; } }
        component Other { component cells {} }
    }`;
    const offsets = [...source.matchAll(/cells/g)].map(m => m.index!).slice(0, 3);
    for (const offset of offsets) {
        const s = await workspace([source]), doc = s.docs[0];
        const edit = await s.Swaml.lsp.RenameProvider!.rename(doc, { textDocument: { uri: doc.uri.toString() }, position: doc.textDocument.positionAt(offset), newName: 'slots' });
        const edits = (edit?.documentChanges ?? []).flatMap(c => 'edits' in c ? c.edits : []);
        assert.deepEqual(edits.map(e => doc.textDocument.offsetAt(e.range.start)).sort((a,b) => a-b), offsets);
    }
});

// ---------------------------------------------------------------- ADD-G01: grammar, formatter and recovery

test('ADD-G01 redefines before an entry formats canonically and an unfinished addition keeps the rest of the model', async () => {
    const s = await workspace([`package F { component def T { operation a() { } schedule { on every 10ms a(); } }\ncomponent x: T {\nschedule {   redefines   on every 10ms a( )  ; }\n}\n}\n`]);
    const text = formatDocument(s.docs[0]);
    assert.ok(text.includes('      redefines on every 10ms a();'), text);
    const broken = await parse(door(`
    component ioIn {
      operation selfTest( { }
    }`));
    assert.ok(broken.doc.parseResult.parserErrors.length > 0);
    const model = broken.model;
    assert.ok(AstUtils.streamAllContents(model).some(n => a.isComponentDef(n) && n.name === 'DoorControlUnit'));
    assert.ok(URI.parse(broken.doc.uri.toString()));
});

// ---------------------------------------------------------------- ADD-C01: what 3.1 said about these sources

test('ADD-C01 a 3.1 part redefinition keeps its meaning: it replaces the part and drops what it wrote', async () => {
    const r = await valid(door(`
    redefines component ioIn: IoHwAbInput {
      operation selfTest() { }
    }`));
    assert.deepEqual(members(find(r.model, 'dcu.ioIn')).map(m => (m as { name?: string }).name), ['reads', 'read', 'selfTest']);
    assert.deepEqual(schedule(find(r.model, 'dcu.ioIn')).map(e => e.operation), ['read']);
    assert.ok((await errors(door(`
    redefines component ioIn: IoHwAbInput {
      operation selfTest() { filterGlitch(); }
    }`))).some(m => m.startsWith('SW2006')));
});

// ---------------------------------------------------------------- review findings

test('review F1: ADD-D03 and ADD-D04 name an on start entry without failing the validation', async () => {
    const base = `package S { component def P { attribute n: uint = 0; operation f() { n = n + 1; } schedule { on start f(); } } component def A { component p: P; }`;
    const ignored = await parse(`${base} component a: A { component p { schedule { on start f(); } } } }`);
    assert.deepEqual(ignored.errors, []);
    assert.deepEqual(ignored.warnings.map(w => `${w.code} ${w.message}`), ['SW2023 Entry on start f is already inherited from S::P; this one is ignored. Write redefines to replace it.']);
    assert.deepEqual(await errors(`package S { component def C { operation f() { } schedule { redefines on start f(); } } }`), ['SW2007 No inherited entry on start f to redefine.']);
    await valid(`${base} component a: A { component p { schedule { redefines on start f(); } } } }`);
});

test('review F3: a part redefinition may write redefines for an entry of the part it redefines, which WP7-D04 treats as replaced', async () => {
    const r = await parse(`package R {
  component def P { attribute on1: bool = true; operation g() { } }
  component def A { component p: P { schedule { on every 5ms g() if (on1); } } }
  component def B specializes A { redefines component p: P { schedule { redefines on every 5ms g(); } } }
}`);
    assert.deepEqual(r.errors.map(e => e.message), []);
    assert.ok(r.warnings.some(w => String(w.message).startsWith('Replacing entry on every 5ms g drops')));
});

test('review F5: the redefines fix is offered only when the redefinition it writes is valid', async () => {
    const family = await parse(`package F { component def T { } component def D { component q: T[2]; } component x: D { component q: T { } } }`);
    const d = family.errors.find(e => String(e.message).startsWith('Part q adds to'))!;
    assert.equal((d.data as { suggestedEdits?: unknown }).suggestedEdits, undefined);
    const kind = await parse(door(`
    component ioIn {
      operation glitches() { }
    }`));
    const k = kind.errors.find(e => String(e.message).startsWith('Inherited member glitches needs redefines'))!;
    assert.equal((k.data as { suggestedEdits?: unknown }).suggestedEdits, undefined);
});

test('review F6: the ADD-D04 fix removes redefines and its blanks but keeps a comment after it', async () => {
    const r = await parse(`package P { component def C { operation f() { } schedule { redefines  /* keep */ on every 5ms f(); } } }`);
    const edit = (r.errors[0].data as { suggestedEdits: { range: { start: never; end: never } }[] }).suggestedEdits[0];
    const text = r.doc.textDocument.getText();
    assert.equal(text.slice(r.doc.textDocument.offsetAt(edit.range.start), r.doc.textDocument.offsetAt(edit.range.end)), 'redefines  ');
});

test('review F2: additions nested deeply in a long specialization chain validate in linear time', async () => {
    const n = 15, d = 8, nest = (inner: string) => 'component c { '.repeat(d) + inner + ' }'.repeat(d);
    let s = 'package G {\n';
    for (let i = 0; i < d; i++)
        s += `  component def L${i} { attribute a${i}: uint = 0; ${i + 1 < d ? `component c: L${i + 1};` : ''} }\n`;
    s += '  component def S0 { component c: L0; }\n';
    for (let i = 1; i < n; i++)
        s += `  component def S${i} specializes S${i - 1} { ${nest(`attribute y${i}: uint = 0;`)} }\n`;
    s += `  component x: S${n - 1} { ${nest('attribute z: uint = 0;')} }\n}\n`;
    const start = performance.now();
    const r = await valid(s);
    assert.ok(performance.now() - start < 5000, `took ${performance.now() - start} ms`);
    const leaf = occurrences(find(r.model, 'x')).at(-1)!;
    assert.equal(leaf.path, 'x' + '.c'.repeat(d));
    assert.equal(members(leaf.structure).filter(a.isAttribute).length, n + 1);
});

test('re-review NEW-1: an edit of the definition document is seen by an addition in another document before and without revalidation', async () => {
    const { EmptyFileSystemProvider, DocumentState } = await import('langium');
    const { createSwamlServices } = await import('../../src/language/swaml-module.js');
    const defs = URI.parse('file:///defs.swaml'), inst = URI.parse('file:///inst.swaml');
    const text = 'package Lib { component def P { attribute x: uint = 0; } component def Q { attribute y: uint = 0; } component def A { component p: P; } }';
    const files = new Map([[defs.toString(), text], [inst.toString(), 'package App { import Lib; component a: A { component p { attribute z: uint = 0; } } }']]);
    const provider = new EmptyFileSystemProvider();
    Object.assign(provider, { readFile: async (uri: URI) => files.get(uri.toString())! });
    const { shared } = createSwamlServices({ fileSystemProvider: () => provider });
    const docs = await Promise.all([defs, inst].map(u => shared.workspace.LangiumDocuments.getOrCreateDocument(u)));
    await shared.workspace.DocumentBuilder.build(docs, { validation: true });
    const instDoc = shared.workspace.LangiumDocuments.getDocument(inst)!;
    const probe = () => { const p = (instDoc.parseResult.value as a.Model).packages[0].elements.filter(a.isComponentUsage)[0].members[0] as a.ComponentUsage; return [partDefinition(p)?.name, members(p).map(m => (m as { name: string }).name).join(',')]; };
    assert.deepEqual(probe(), ['P', 'x,z']);
    const seen: unknown[] = [];
    shared.workspace.DocumentBuilder.onBuildPhase(DocumentState.IndexedReferences, () => { seen.push(probe()); });
    files.set(defs.toString(), text.replace('component p: P;', 'component p: Q;'));
    await shared.workspace.DocumentBuilder.update([defs], []);
    assert.deepEqual(seen.at(-1), ['Q', 'y,z']);
    assert.deepEqual(probe(), ['Q', 'y,z']);
    shared.workspace.DocumentBuilder.updateBuildOptions = { validation: false };
    files.set(defs.toString(), text);
    await shared.workspace.DocumentBuilder.update([defs], []);
    assert.deepEqual(probe(), ['P', 'x,z']);
});

test('review round 3: an ignored entry is still typed; renamed bindings and equal deadlines are no difference; arguments are plural', async () => {
    const base = `package A { component def P { attribute n: uint = 0; operation f(k: uint) { n = n + k; } schedule { on every 5ms f(1) deadline 1ms; } } component def D { component p: P; }`;
    const bad = await parse(`${base} component d: D { component p { schedule { on every 5ms f(nope); } } } }`);
    assert.ok(bad.errors.some(e => String(e.message).startsWith('Unknown local value nope')), JSON.stringify(bad.errors.map(e => e.message)));
    const late = await parse(`${base} component d: D { component p { schedule { on every 5ms f(1) deadline 10ms; } } } }`);
    assert.ok(late.errors.some(e => e.message === 'Periodic deadline cannot exceed its period.'));
    const same = await parse(`${base} component d: D { component p { schedule { on every 5ms f(1) deadline 1000us; } } } }`);
    assert.deepEqual(same.warnings.map(w => (w.data as { differences: string[] }).differences), [[]]);
    const args = await parse(`${base} component d: D { component p { schedule { on every 5ms f(2) deadline 1ms; } } } }`);
    assert.ok(String(args.warnings[0].message).includes('and its different arguments are not used.'));
    const recv = await parse(`package R { port def Cmd { requires event go(v: uint); } component def P { attribute n: uint = 0; reversed port cmd: Cmd; operation take(v: uint) { n = v; } schedule { on receive cmd.go(v) take(v); } } component def D { component p: P; } component d: D { component p { schedule { on receive cmd.go(w) take(w); } } } }`);
    assert.deepEqual(recv.warnings.filter(w => w.code === 'SW2023').map(w => (w.data as { differences: string[] }).differences), [[]]);
});

test('review round 3: deep additions in long specialization chains stay fast with the build-scoped memo', async () => {
    const n = 30, d = 16, nest = (inner: string) => 'component c { '.repeat(d) + inner + ' }'.repeat(d);
    let s = 'package G {\n';
    for (let i = 0; i < d; i++)
        s += `  component def L${i} { attribute a${i}: uint = 0; ${i + 1 < d ? `component c: L${i + 1};` : ''} }\n`;
    s += '  component def S0 { component c: L0; }\n';
    for (let i = 1; i < n; i++)
        s += `  component def S${i} specializes S${i - 1} { ${nest(`attribute y${i}: uint = 0;`)} }\n`;
    s += `  component x: S${n - 1} { ${nest('attribute z: uint = 0;')} }\n}\n`;
    const start = performance.now();
    await valid(s);
    assert.ok(performance.now() - start < 8000, `took ${performance.now() - start} ms`);
});

test('review round 4: quoted bindings compare by position; the redefines fix is withheld for entries that meet further rules once they replace', async () => {
    const recv = await parse(`package R { port def Cmd { requires event go(v: uint, u: uint); } component def P { attribute n: uint = 0; reversed port cmd: Cmd; operation take(v: uint) { n = v; } schedule { on receive cmd.go(w, u) take(w); } } component def D { component p: P; } component d: D { component p { schedule { on receive cmd.go('my v', u) take('my v'); } } } }`);
    assert.deepEqual(recv.warnings.filter(w => w.code === 'SW2023').map(w => (w.data as { differences: string[] }).differences), [[]]);
    const conc = await parse(`package C { component def P { attribute n: uint = 0; operation f() { n = n + 1; } schedule { on every 5ms f(); } } component def D { component p: P; } component d: D { component p { schedule { on every 5ms f() concurrent; } } } }`);
    const w = conc.warnings.find(x => x.code === 'SW2023')!;
    const data = w.data as { suggestedEdits?: unknown; alternativeEdits: unknown[]; differences: string[] };
    assert.equal(data.suggestedEdits, undefined);
    assert.equal(data.alternativeEdits.length, 1);
    assert.deepEqual(data.differences, ['concurrent flag']);
});
