// swa.ml 0.4 inline parts (chapter 1.2, ADR 0029, issue #80): a part written with a body and no definition inside a
// component is a new part whose structure is its body (INL-S01), unless an inherited part has its name, when it is an
// addition (3.2, ADD-S01). INL-D01 to INL-D03. Every runtime case states the stores a wrong rule would change.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as a from '../../src/language/generated/ast.js';
import { isInlinePart, misspelledPart, misspellingLimit, nameDistance, occurrences, partDefinition, type Structure } from '../../src/language/semantic.js';
import { formatDocument } from '../../src/language/formatter.js';
import { simulate } from '../../src/simulation/simulator.js';
import { parse, valid } from './helpers.js';

const PAIR = `package Test {
  import Swaml::Qos;
  port def Link { provides event tick(n: int); }
  component def Pair {
    attribute step: int = 1;
    component left {
      port out: Link;
      attribute sent: int = 0;
      operation go() { sent = sent + 1; send out.tick(sent); }
      schedule { on every 5ms go(); }
    }
    component right {
      reversed port input: Link;
      attribute got: int = 0;
      operation take(n: int) { got = n * 10; }
      schedule { on receive input.tick(n) take(n); }
    }
    connect l: Reliable (left.out, right.input);
  }
  component Demo {
    component a: Pair;
    component b: Pair { component left { attribute extra: int = 7; } }
    component probe { attribute seen: int = 2; operation bump() { seen = seen + 1; } schedule { on every 10ms bump(); } }
  }
}`;
const root = (model: a.Model, name: string) => model.packages[0].elements.find((e): e is a.ComponentUsage => a.isComponentUsage(e) && e.name === name)!;
const diagnostics = async (source: string) => (await parse(source)).doc.diagnostics!.map(d => ({ code: String(d.code), severity: d.severity, message: d.message, text: source.split('\n')[d.range.start.line].slice(d.range.start.character, d.range.end.line === d.range.start.line ? d.range.end.character : undefined), fix: (d.data?.suggestedEdits as { newText: string }[] | undefined)?.map(e => e.newText) }));

test('INL-S01 an inline part in a definition is a new part of every occurrence, with its own store, ports, connects and entries', async () => {
    const r = await valid(PAIR);
    const left = (root(r.model, 'Demo').members.find(a.isComponentUsage)!.definition!.ref!).members.find((m): m is a.ComponentUsage => a.isComponentUsage(m) && m.name === 'left')!;
    assert.equal(isInlinePart(left), true);
    assert.equal(partDefinition(left), undefined);
    assert.deepEqual(occurrences(root(r.model, 'Demo')).map(o => o.path), ['Demo', 'Demo.a', 'Demo.a.left', 'Demo.a.right', 'Demo.b', 'Demo.b.left', 'Demo.b.right', 'Demo.probe']);
    const run = simulate([r.model], 'Test::Demo', { untilNs: 20_000_000 });
    // Releases at 0, 5, 10 and 15 ms: each pair's left sends four ticks and its right keeps the last one, each in its own store.
    assert.deepEqual(run.stores['Demo.a.left'], { sent: 4 });
    assert.deepEqual(run.stores['Demo.a.right'], { got: 40 });
    // An addition to an inline part of the definition keeps the part and adds to it (ADD-S01).
    assert.deepEqual(run.stores['Demo.b.left'], { sent: 4, extra: 7 });
    assert.deepEqual(run.stores['Demo.b.right'], { got: 40 });
    // An inline part directly in an inline occurrence: releases at 0 and 10 ms.
    assert.deepEqual(run.stores['Demo.probe'], { seen: 4 });
});

test('INL-S01 inline parts nest, stand in specializations and additions, and a count needs a definition', async () => {
    const r = await valid(`package Test {
  component def Base { component core { attribute k: int = 1; } }
  component def Sub specializes Base { component extra { component inner { attribute depth: int = 2; } } }
  component Demo { component s: Sub; component t: Sub { component core { component added { attribute z: int = 3; } } } }
}`);
    assert.deepEqual(occurrences(root(r.model, 'Demo')).map(o => o.path), ['Demo', 'Demo.s', 'Demo.s.core', 'Demo.s.extra', 'Demo.s.extra.inner', 'Demo.t', 'Demo.t.core', 'Demo.t.core.added', 'Demo.t.extra', 'Demo.t.extra.inner']);
    const stores = simulate([r.model], 'Test::Demo', { untilNs: 1_000_000 }).stores;
    assert.deepEqual([stores['Demo.s.extra.inner'], stores['Demo.t.core'], stores['Demo.t.core.added']], [{ depth: 2 }, { k: 1 }, { z: 3 }]);
    // A count after a part without a definition is one syntax error at the count, which says what to write (INL-D02).
    const counted = await diagnostics(`package Test { component def Unit { component cells[2] { attribute n: int = 0; } } component demo: Unit; }`);
    assert.deepEqual(counted, [{ code: 'SW2000', severity: 1, message: 'A part written without a definition has no count: write a component def with its members, then component cells: Def[2]; (INL-D02).', text: '[2]', fix: undefined }]);
    // With a definition, the count is the 3.2 multiplicity.
    await valid(`package Test { component def Cell { attribute n: int = 0; } component def Unit { component cells: Cell[2]; } component demo: Unit; }`);
});

test('INL-D03 a part with neither a definition nor a body is still an error, at package level too', async () => {
    const found = await diagnostics(`package Test {\n  component Demo { component x; }\n  component z;\n}`);
    assert.deepEqual(found.map(d => [d.code, d.message]), [
        ['SW2003', 'Component x needs a definition or a body: write component x: Def; or component x { … } (INL-D03).'],
        ['SW2003', 'Component z needs a definition or a body: write component z: Def; or component z { … } (INL-D03).']
    ]);
});

test('INL-D01 an inline part named almost like an inherited part warns, with the inherited name as quick fix', async () => {
    const base = `component def Base { component ioIn { } component motor { } component sensorArray { } component Door { } component x { } component led { } component abc { } component ioXy { } }`;
    const found = await diagnostics(`package Test {\n  ${base}\n  component d: Base {\n    component ioIm { attribute v: int = 0; }\n    component motro { }\n    component sensorAray2 { }\n    component door { }\n    component y { }\n    component lid { }\n    component abd { }\n    component ioAb { }\n  }\n}`);
    assert.deepEqual(found.map(d => [d.code, d.severity, d.text, d.fix]), [
        ['SW2025', 2, 'ioIm', ['ioIn']],
        ['SW2025', 2, 'motro', ['motor']],
        ['SW2025', 2, 'sensorAray2', ['sensorArray']],
        ['SW2025', 2, 'door', ['Door']]
    ]);
    assert.equal(found[0].message, 'Part ioIm is a new inline part, and ioIn is an inherited part: to add to ioIn, write component ioIn { … } (INL-D01).');
    // Applying the fix makes the part an addition: no warning, and the inherited part gains the attribute.
    const fixed = await valid(`package Test { ${base} component d: Base { component ioIn { attribute v: int = 0; } } }`);
    assert.deepEqual(simulate([fixed.model], 'Test::d', { untilNs: 1_000_000 }).stores['d.ioIn'], { v: 0 });
    assert.deepEqual((await parse(`package Test { ${base} component d: Base { component ioIn { attribute v: int = 0; } } }`)).warnings, []);
    // No warning when the owner already adds to the near part, for a typed new part (valid in 3.2), or in a definition
    // without a base.
    const quiet = await parse(`package Test { component def Leaf { } ${base} component d: Base { component ioIn { } component ioIm { } component motro: Leaf; } component def Free { component ioIm { } } }`);
    assert.deepEqual(quiet.warnings.map(w => w.message), []);
    // In a specialization the base's parts count.
    const spec = await diagnostics(`package Test { ${base} component def Sub specializes Base { component ioim { } } }`);
    assert.deepEqual(spec.map(d => [d.code, d.text, d.fix]), [['SW2025', 'ioim', ['ioIn']]]);
});

test('INL-D01 the misspelling limit scales with the name length (review P10)', () => {
    assert.deepEqual(['x', 'ab', 'led', 'abc'].map(n => misspellingLimit(n, n + 'q')), [0, 0, 0, 0]);
    assert.deepEqual([['ioIn', 'ioIm'], ['motor', 'motro'], ['sensorAr', 'sensorAx'], ['sensorArray', 'sensorAray2']].map(([x, y]) => misspellingLimit(x, y)), [1, 1, 2, 2]);
    // A difference in case alone counts from two letters.
    assert.deepEqual([misspellingLimit('Io', 'io'), misspellingLimit('X', 'x')], [1, 0]);
    assert.deepEqual([nameDistance('motor', 'motro'), nameDistance('Door', 'door'), nameDistance('door', 'door'), nameDistance('sensorArray', 'sensorAray2'), nameDistance('', 'ab')], [1, 1, 0, 2, 2]);
});

test('INL-S01 the misspelled part is the nearest, and the formatter keeps inline parts', async () => {
    const r = await valid(`package Test { component def Base { component motors { } component motor { } } component d: Base { component motorz { } } }`);
    const d = root(r.model, 'd'), inline = d.members.find(a.isComponentUsage)!;
    // motorz is one edit from both; the first in member order wins.
    assert.equal(misspelledPart(inline)?.name, 'motors');
    const text = formatDocument(r.doc);
    assert.match(text, /component d: Base \{\n {4}component motorz \{\n {4}\}\n {2}\}/u);
    assert.equal((occurrences(d as Structure)).length, 4);
});

test('INL-D04 an inline part is never redefined, and a part redefinition names a definition (review D-1)', async () => {
    const base = `component def Fan { attribute rpm: int = 0; }\n  component def Board {\n    component cpu { attribute n: int = 1; component fan: Fan; operation pulse() { n = n + 1; } schedule { on every 1ms pulse(); } }\n    component io: Fan;\n  }`;
    const inline = 'Part cpu redefines an inline part, which 0.4 refuses: to add to it, write component cpu { … } without redefines; to replace it, give the inherited part a component def with its members and redefine it with that definition or a specialization (INL-D04).';
    // Without a type, with a type, and in a specialising definition: each is one error at the redefinition.
    const found = await diagnostics(`package Test {\n  ${base}\n  component b: Board {\n    redefines component cpu { attribute extra: int = 7; }\n  }\n  component c: Board { redefines component cpu: Fan; }\n  component def Sub specializes Board { redefines component cpu { } }\n}`);
    assert.deepEqual(found.map(d => [d.code, d.severity, d.message, d.fix]), [
        ['SW2003', 1, inline, ['']],
        ['SW2003', 1, inline, undefined],
        ['SW2003', 1, inline, ['']]
    ]);
    // An addition to the inline part counts as the inline part: redefining it further down is refused too.
    const added = await diagnostics(`package Test {\n  ${base}\n  component def Mid specializes Board { component cpu { attribute k: int = 2; } }\n  component m: Mid { redefines component cpu { } }\n}`);
    assert.deepEqual(added.map(d => d.message), [inline]);
    // A redefinition of a typed part that names no definition says what to write; 3.2 refused it as a child usage
    // without a definition. The fix (deleting redefines) makes it an addition, which keeps the inherited members.
    const untyped = await diagnostics(`package Test {\n  ${base}\n  component b: Board { redefines component io { attribute extra: int = 7; } }\n  component c: Board { redefines component io; }\n}`);
    assert.deepEqual(untyped.map(d => [d.code, d.message, d.fix]), [
        ['SW2003', 'Part io redefines the inherited part io: Fan and names no definition: name that definition or a specialization, or write component io { … } without redefines to add to the part (INL-D04).', ['']],
        ['SW2003', 'Part io redefines the inherited part io: Fan and names no definition: name that definition or a specialization, or write component io { … } without redefines to add to the part (INL-D04).', undefined]
    ]);
    const fixed = await valid(`package Test {\n  ${base}\n  component b: Board { component cpu { attribute extra: int = 7; } component io { attribute extra: int = 7; } }\n}`);
    // The inherited schedule still runs: pulse is released at 1 and 2 ms.
    const stores = simulate([fixed.model], 'Test::b', { untilNs: 2_500_000 }).stores;
    assert.deepEqual([stores['b.cpu'], stores['b.cpu.fan'], stores['b.io']], [{ n: 3, extra: 7 }, { rpm: 0 }, { rpm: 0, extra: 7 }]);
    // A typed part is still redefined with its definition or a specialization (3.2, unchanged).
    await valid(`package Test {\n  ${base}\n  component def Fast specializes Fan { attribute boost: int = 1; }\n  component b: Board { redefines component io: Fast; }\n}`);
});
