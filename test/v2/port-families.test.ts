// swa.ml 0.5 port families (chapter 2.3, ADR 0032, issue #84): a port with a count is a family of separate ports
// (PRT-S01, PRT-S02); a connection end without the index of a family stands for every element (PRT-S04); behaviour
// names an element by a literal or a name (PRT-S06, PRT-S07). Every runtime case states the stores and identities a
// wrong rule would change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDocument } from '../../src/language/formatter.js';
import { formatPath, parsePathInput } from '../../src/language/names.js';
import { semanticIndex } from '../../src/language/path-services.js';
import { checkBinding } from '../../src/language/binding.js';
import { projectModel } from '../../src/language/projection.js';
import { connectionPairs, connectionResolver, connectionRoutes, endpoint, portSize } from '../../src/language/semantic.js';
import * as a from '../../src/language/generated/ast.js';
import { runCase, simulate } from '../../src/simulation/simulator.js';
import { parse, valid } from './helpers.js';

const LINK = 'port def Link { provides event frame(n: int); requires event ack(n: int); provides attribute level: int = 0; }';
const CHAN = `component def Chan {
    port up: Link;
    attribute id: int = 0; attribute acks: int = 0;
    operation go() { id = id + 1; send up.frame(id); send up.level(id * 10); }
    operation got(n: int) { acks = acks + n; }
    schedule { on every 1ms go(); on receive up.ack(n) got(n); }
  }`;
const HUB = `component def Hub {
    reversed port lower: Link[2];
    attribute last: int[2] = [0, 0]; attribute seen: int = 0;
    operation take(k: uint, f: int) { last[k] = f; seen = lower[k].level; send lower[k].ack(f * 100); }
    schedule { on receive lower[k].frame(f) take(k, f); }
  }`;
const model = (hub = HUB, demo = 'component chans: Chan[2]; component hub: Hub; connect link (chans.up, hub.lower);', extra = '') => `package Test {
  ${LINK}
  ${CHAN}
  ${hub}
  ${extra}
  component def D { ${demo} }
  component Demo: D;
}`;
const errors = async (source: string) => (await parse(source)).errors.map(e => [e.code, e.message]);

test('PRT-S01 PRT-G01 a port takes a count after its definition, also reversed, optional and redefined; a port with a body takes none', async () => {
    const r = await valid(model());
    const hub = r.model.packages[0].elements.find((x): x is a.ComponentDef => a.isComponentDef(x) && x.name === 'Hub')!;
    const lower = hub.members.find(a.isPortUsage)!;
    assert.equal(portSize(lower), 2);
    assert.equal((await parse(model(HUB.replace('reversed port lower: Link[2];', 'reversed port lower { requires event frame(n: int); provides event ack(n: int); }[2];')))).errors[0]?.code, 'SW2000');
    assert.deepEqual((await errors(model(HUB.replace('Link[2]', 'Link[0]')))).slice(0, 1), [['SW2004', 'The count of port lower must be a positive safe integer (PRT-S01).']]);
    await valid(model(HUB.replace('reversed port lower', 'optional reversed port lower'), 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[0]); connect (chans[1].up, hub.lower[1]);'));
});

test('PRT-S02 each element is a port: closure and the peer rule hold per element; optional exempts every element', async () => {
    assert.deepEqual(await errors(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[0]);')), [
        ['SW2004', 'Unconnected required port Demo.chans[1].up in package Test.'],
        ['SW2004', 'Unconnected required port Demo.hub.lower[1] in package Test.']
    ]);
    // An optional family needs no connection for any element; its partner still does.
    assert.deepEqual(await errors(model(HUB.replace('reversed port lower', 'optional reversed port lower'), 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[0]);')), [
        ['SW2004', 'Unconnected required port Demo.chans[1].up in package Test.']
    ]);
    // A required attribute needs one peer per element: a single port that every element reaches has several.
    const sampler = `component def Sampler { reversed port input: Link; attribute v: int = 0; operation read() { v = input.level; } operation take(f: int) { v = f; send input.ack(f); } schedule { on every 1ms read(); on receive input.frame(f) take(f); } }`;
    assert.deepEqual((await errors(model(HUB, 'component chans: Chan[2]; component s: Sampler; connect (chans.up, s.input);', sampler))).map(x => x[1]), [
        's.input requires attributes or operations and needs one peer.',
        'Port Demo.s.input requires exactly one peer after forwarding.'
    ]);
});

test('PRT-S03 PRT-D01 PRT-D02 a connection end names an element by a literal inside the count; a single port takes no index', async () => {
    await valid(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[1]); connect (chans[1].up, hub.lower[0]);'));
    assert.deepEqual((await errors(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up[0], hub.lower[0]); connect (chans[1].up, hub.lower[1]);')))[0], ['SW2002', 'up is a single port and takes no index (PRT-D01).']);
    assert.deepEqual((await errors(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[0]); connect (chans[1].up, hub.lower[5]);')))[0], ['SW2002', 'Index 5 is outside the count 2 of port lower (PRT-D02).']);
});

test('PRT-S04 PRT-D03 PRT-D04 whole ends join element to element, or every element to one single port; different counts and two families in one end are errors', async () => {
    const r = await valid(model());
    const d = r.model.packages[0].elements.find((x): x is a.ComponentDef => a.isComponentDef(x) && x.name === 'D')!, link = d.members.find(a.isConnect)!;
    assert.deepEqual(connectionPairs(d, link), { pairs: [{ source: 'chans[0].up', target: 'hub.lower[0]', index: 0 }, { source: 'chans[1].up', target: 'hub.lower[1]', index: 1 }] });
    assert.deepEqual((await errors(model(HUB.replace('Link[2]', 'Link[3]'))))[0], ['SW2004', 'link joins 2 ports to 3: whole family ends join element to element and need the same count; name the elements to connect (PRT-D04).']);
    // Every element of a whole end to one single port that carries only events (several peers are allowed for events).
    const fan = `package Test {
      port def Tick { provides event tick(n: int); }
      component def Src { port out: Tick; attribute n: int = 0; operation go() { n = n + 1; send out.tick(n); } schedule { on every 1ms go(); } }
      component def Sink { reversed port input: Tick; attribute total: int = 0; operation take(n: int) { total = total + n; } schedule { on receive input.tick(n) take(n); } }
      component def D { component srcs: Src[3]; component sink: Sink; connect fan (srcs.out, sink.input); }
      component Demo: D;
    }`;
    const run = simulate([(await valid(fan)).model], 'Test::Demo', { untilNs: 1_000_000 });
    assert.deepEqual(run.stores['Demo.sink'], { total: 3 });
    assert.deepEqual([...new Set(run.trace.filter(t => t.kind === 'offer').map(t => t.subject))].sort(), ['Demo.fan[0]', 'Demo.fan[1]', 'Demo.fan[2]']);
    // A part family whose port is a family is two families in one end without an index.
    const twice = model(HUB, 'component chans: Many2[2]; component hub: Hub; connect (chans.outs, hub.lower);', 'component def Many2 { port outs: Link[2]; operation go() { send outs[0].frame(1); send outs[1].frame(2); send outs[0].level(1); send outs[1].level(1); } operation got(k: uint, n: int) { } schedule { on every 1ms go(); on receive outs[k].ack(n) got(k, n); } }');
    assert.deepEqual((await errors(twice))[0], ['SW2004', 'chans.outs names two families without an index: write the index of chans or of outs (PRT-D03).']);
});

test('PRT-S05 PRT-T01 PRT-R01 a connection of whole ends has one route per pair, named name[i]; ports and samples are named port[i]', async () => {
    const r = await valid(model());
    const run = simulate([r.model], 'Test::Demo', { untilNs: 2_500_000 });
    assert.deepEqual(run.stores['Demo.chans[0]'].acks, 300);
    assert.deepEqual(run.stores['Demo.chans[1]'].acks, 300);
    assert.deepEqual(run.stores['Demo.hub'], { last: [2, 2], seen: 20 });
    assert.deepEqual([...new Set(run.trace.filter(t => t.kind === 'offer').map(t => `${t.subject} ${t.sourcePort} ${t.targetPort}`))].sort(), [
        'Demo.link[0] Demo.chans[0].up Demo.hub.lower[0]',
        'Demo.link[0] Demo.hub.lower[0] Demo.chans[0].up',
        'Demo.link[1] Demo.chans[1].up Demo.hub.lower[1]',
        'Demo.link[1] Demo.hub.lower[1] Demo.chans[1].up'
    ]);
    assert.ok(run.trace.some(t => t.kind === 'sample' && t.subject === 'Demo.hub.lower[1].level'));
    assert.equal(run.outcome, 'no-failure-observed');
    // An unnamed connection is @connectN[i], N its place among the connects of the structure.
    const unnamed = simulate([(await valid(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans.up, hub.lower);'))).model], 'Test::Demo', { untilNs: 1_000_000 });
    assert.deepEqual([...new Set(unnamed.trace.filter(t => t.kind === 'offer').map(t => t.subject))].sort(), ['Demo.@connect0[0]', 'Demo.@connect0[1]']);
});

test('PRT-S06 PRT-D06 PRT-D07 an output names an element by a literal or a visible integral name; the family alone is an error', async () => {
    assert.deepEqual(await errors(model(HUB.replace('send lower[k].ack', 'send lower.ack'))), [['SW2004', 'lower is a port family of 2: name its element, as lower[0] or by a name such as lower[i] (PRT-D06).']]);
    assert.deepEqual(await errors(model(HUB.replace('send lower[k].ack', 'send lower[j].ack'))), [['SW2002', 'Index j of port lower must name a visible integral local, parameter or binding (PRT-D07).']]);
    assert.deepEqual(await errors(model(HUB.replace('send lower[k].ack(f * 100)', 'var r: real = 1.0; send lower[r].ack(f * 100)'))), [['SW2002', 'Index r of port lower must name a visible integral local, parameter or binding (PRT-D07).']]);
    assert.deepEqual(await errors(model(HUB.replace('send lower[k].ack', 'send lower[2].ack'))), [['SW2002', 'Index 2 is outside the count 2 of port lower (PRT-D02).']]);
    assert.equal((await parse(model(HUB.replace('send lower[k].ack', 'send lower[k + 1].ack')))).errors[0]?.code, 'SW2000');
    // A sampled read names its element as well.
    assert.deepEqual(await errors(model(HUB.replace('seen = lower[k].level', 'seen = lower.level'))), [['SW2006', 'lower is a port family of 2: name its element, as lower[0] or by a name such as lower[i] (PRT-D06).']]);
    await valid(model(HUB.replace('seen = lower[k].level', 'seen = lower[1].level')));
});

test('PRT-S07 PRT-D08 an input index is a literal or a new read-only uint name; a name already visible is an error, never a filter', async () => {
    assert.deepEqual(await errors(model(HUB.replace('on receive lower[k].frame(f) take(k, f)', 'on receive lower.frame(f) take(0, f)'))), [['SW2005', 'lower is a port family of 2: name its element, as lower[0] or by a name such as lower[i] (PRT-D06).']]);
    // An attribute of the same spelling: no shadowing and no filter by its value (approver ruling P8).
    assert.deepEqual(await errors(model(HUB.replace('on receive lower[k].frame(f) take(k, f)', 'on receive lower[seen].frame(f) take(0, f)'))), [['SW2001', 'seen in lower[seen] binds the index of the element a message comes through, and seen is already visible here: name the index differently (PRT-D08).']]);
    const branch = (head: string, body = 'seen = f; send lower[k].ack(f);') => model(`component def Hub {
        reversed port lower: Link[2];
        attribute seen: int = 0; const attribute c: uint = 0;
        operation loop(p: uint) { var v: uint = 0; ${head} { ${body} } }
        operation read() { seen = lower[0].level + lower[1].level; }
        schedule { on start loop(0); on every 1ms read(); }
      }`);
    for (const [name, kind] of [['p', 'parameter'], ['v', 'local'], ['c', 'const attribute']])
        assert.deepEqual(await errors(branch(`on receive lower[${name}].frame(f)`, `seen = f; send lower[${name}].ack(f);`)), [['SW2001', `${name} in lower[${name}] binds the index of the element a message comes through, and ${name} is already visible here: name the index differently (PRT-D08).`]], kind);
    assert.deepEqual(await errors(model(HUB.replace('on receive lower[k].frame(f) take(k, f)', 'on receive lower[f].frame(f) take(0, f)'))), [['SW2002', 'f names both the index and a value of the message (PRT-D08).']]);
    assert.deepEqual(await errors(branch('on receive lower[k].frame(f)', 'k = 1; send lower[k].ack(f);')), [['SW2006', 'Cannot assign k; inputs and const attributes are immutable.']]);
    await valid(branch('on receive lower[k].frame(f)'));
});

test('PRT-S08 owners and emissions count per element: a bound index owns every element, a literal one', async () => {
    const two = HUB.replace('schedule { on receive lower[k].frame(f) take(k, f); }', 'operation first(f: int) { seen = f; } schedule { on receive lower[k].frame(f) take(k, f); on receive lower[0].frame(f) first(f); }');
    assert.deepEqual(await errors(model(two)), [['SW2005', 'lower[0].frame needs exactly one input owner.']]);
    const split = HUB.replace('schedule { on receive lower[k].frame(f) take(k, f); }', 'operation first(f: int) { seen = f; send lower[0].ack(f); } schedule { on receive lower[1].frame(f) take(1, f); on receive lower[0].frame(f) first(f); }');
    await valid(model(split));
    assert.deepEqual(await errors(model(HUB.replace('send lower[k].ack', 'send lower[0].ack'))), [['SW2005', 'lower[1].ack needs an emitting operation.']]);
});

test('PRT-S09 a port redefinition keeps the count', async () => {
    assert.deepEqual((await errors(model(HUB, 'component chans: Chan[2]; component hub: Hub2; connect (chans.up, hub.lower);', 'component def Hub2 specializes Hub { redefines reversed port lower: Link[3]; }'))).slice(0, 1), [
        ['SW2003', 'Redefinition of lower must preserve category, signature and type.']
    ]);
});

test('PRT-R02 PRT-R03 a bound index is the element the message came through; a name outside the count at run time is Bounds', async () => {
    const r = await valid(model(HUB.replace('send lower[k].ack(f * 100)', 'var j: uint = k + 5; send lower[j].ack(f * 100)')));
    const run = simulate([r.model], 'Test::Demo', { untilNs: 1_000_000 });
    const failure = run.trace.find(t => t.kind === 'failure');
    assert.equal(failure?.reason, 'Bounds');
    assert.equal(failure?.subject, 'Demo.hub.take');
    assert.deepEqual(run.stores['Demo.hub'].last, [1, 1], 'the bound index wrote each element before the failing send');
});

test('PRT-S04 forwarding of a boundary family is element to element; to a single port it forwards one port twice', async () => {
    const outer = `component def Box { reversed port lower: Link[2]; component hub: Hub; connect (lower, hub.lower); }`;
    const r = await valid(model(HUB, 'component chans: Chan[2]; component box: Box; connect link (chans.up, box.lower);', outer));
    const run = simulate([r.model], 'Test::Demo', { untilNs: 2_500_000 });
    assert.deepEqual(run.stores['Demo.box.hub'], { last: [2, 2], seen: 20 });
    assert.deepEqual([...new Set(run.trace.filter(t => t.kind === 'offer' && t.sourcePort === 'Demo.chans[1].up').map(t => `${t.subject} ${t.targetPort}`))], ['Demo.link[1] Demo.box.hub.lower[1]']);
    const single = `component def Box { reversed port lower: Link[2]; component s: Sink1; connect (lower, s.input); } component def Sink1 { reversed port input: Link; attribute v: int = 0; operation take(f: int) { v = f; send input.ack(f); } schedule { on receive input.frame(f) take(f); } }`;
    assert.ok((await errors(model(HUB, 'component chans: Chan[2]; component box: Box; connect link (chans.up, box.lower);', single))).some(([code, message]) => code === 'SW2004' && /forward/i.test(String(message))));
});

test('PRT-S04 PRT-S05 a package connection of whole family ends has one route per pair, @packageN[i]', async () => {
    const source = `package Test {
      ${LINK}
      component def Bank { port ups: Link[2]; attribute acks: int = 0; operation go() { send ups[0].frame(1); send ups[1].frame(2); send ups[0].level(1); send ups[1].level(2); } operation got(k: uint, n: int) { acks = acks + n; } schedule { on every 1ms go(); on receive ups[k].ack(n) got(k, n); } }
      ${HUB}
      component bank: Bank; component hub: Hub;
      connect (bank.ups, hub.lower);
    }`;
    const r = await valid(source);
    const run = simulate([r.model], 'Test', { untilNs: 1_500_000 });
    assert.deepEqual([...new Set(run.trace.filter(t => t.kind === 'offer').map(t => t.subject))].sort(), ['@package0[0]', '@package0[1]']);
    assert.deepEqual(run.stores.hub.last, [1, 2]);
    assert.equal(run.stores.bank.acks, 300);
});

test('PRT-S10 a case script sends and receives at an actor port family by a literal or a bound name', async () => {
    const source = `package Test {
      port def Keys { provides event press(n: int); requires event lamp(lit: bool); }
      component def Panel { port keys: Keys[2]; }
      component def Box { reversed port keys: Keys[2]; attribute total: int = 0; operation take(k: uint, n: int) { total = total + n; send keys[k].lamp(true); } schedule { on receive keys[k].press(n) take(k, n); } }
      component box: Box; component panel: Panel;
      connect (panel.keys, box.keys);
      use case Press of box {
        send panel.keys[1].press(5);
        on receive panel.keys[k].lamp(lit) { assert k == 1 and lit; } or after 1ms { fail "no lamp"; }
      }
      associate panel to Press;
    }`;
    const r = await valid(source);
    const result = runCase([r.model], 'Test::Press', { untilNs: 10_000_000 });
    assert.equal(result.result, 'pass', result.message);
    assert.equal(result.run?.stores.box.total, 5);
});

test('PRT-M01 the projection gives a family its size and a connection of whole ends its pairs; single ports keep their 0.4 shape', async () => {
    const r = await valid(model());
    const p = projectModel([r.model]);
    const hub = p.nodes.find(n => n.id === 'Test::Hub')!;
    assert.deepEqual(hub.ports?.map(x => [x.name, x.size]), [['lower', 2]]);
    const chan = p.nodes.find(n => n.id === 'Test::Chan')!;
    assert.ok(!('size' in chan.ports![0]));
    const edge = p.edges.find(e => e.kind === 'connection' && e.label === 'link')!;
    assert.deepEqual(edge.pairs, [{ source: 'Test::D.chans[0].up', target: 'Test::D.hub.lower[0]', index: 0 }, { source: 'Test::D.chans[1].up', target: 'Test::D.hub.lower[1]', index: 1 }]);
    const single = projectModel([(await valid(model(HUB, 'component chans: Chan[2]; component hub: Hub; connect (chans[0].up, hub.lower[0]); connect (chans[1].up, hub.lower[1]);'))).model]);
    assert.ok(single.edges.filter(e => e.kind === 'connection').every(e => !('pairs' in e)));
});

test('PRT-G01 the formatter writes a count and an element index without spaces', async () => {
    const r = await valid(model().replace('reversed port lower: Link[2];', 'reversed port lower : Link [ 2 ] ;').replace('send lower[k].ack', 'send lower [ k ] . ack'));
    const text = formatDocument(r.doc);
    assert.match(text, /reversed port lower: Link\[2\];/);
    assert.match(text, /send lower\[k\]\.ack\(f \* 100\);/);
    assert.match(text, /on receive lower\[k\]\.frame\(f\) take\(k, f\);/);
});

test('PRT-T01 (approver ruling P9) a binding names element routes as name[i] under swaml-binding/1; single-port identities are unchanged', async () => {
    const source = `package Test {
      import Swaml::Platform;
      ${LINK}
      ${CHAN}
      ${HUB}
      component def One { reversed port input: Link; attribute v: int = 0; operation take(f: int) { v = input.level + f; send input.ack(f); } schedule { on receive input.frame(f) take(f); } }
      component def D { component chans: Chan[2]; component hub: Hub; connect link (chans.up, hub.lower); component c: Chan; component one: One; connect (c.up, one.input); }
      component Demo: D;
      component def Ecu specializes Node { }
      component Car: Platform { component ecu: Ecu; }
      deployment Plan of Demo on Car { deploy on ecu; }
    }`;
    const r = await valid(source);
    const result = checkBinding({ schema: 'swaml-binding/1', deployment: 'Test::Plan', crossCoreLatencyNs: [{ connection: 'Demo.link[1]', maxNs: 1 }, { connection: 'Demo.@connect1', maxNs: 1 }, { connection: 'Demo.link', maxNs: 1 }] }, [r.model]);
    assert.deepEqual(result.resolved.connections, ['Demo.link[0]', 'Demo.link[1]', 'Demo.@connect1']);
    assert.deepEqual(result.findings.filter(x => x.severity === 'error').map(x => `${x.identity}: ${x.reason}`), ['Demo.link: no connection route of Test::Plan has this identity']);
});

test('PRT-S06 PRT-S07 a quoted numeric name reads or binds an index, never a literal', async () => {
    const source = model(HUB.replace(/\bk\b/gu, "'1'"));
    const r = await valid(source);
    const run = simulate([r.model], 'Test::Demo', { untilNs: 2_500_000 });
    assert.deepEqual(run.stores['Demo.hub'], { last: [2, 2], seen: 20 });
    assert.equal(run.stores['Demo.chans[0]'].acks, 300);
    assert.equal(run.stores['Demo.chans[1]'].acks, 300);
    const refs = semanticIndex([r.model]).filter(x => x.symbol.name === '1' && !x.declaration);
    assert.deepEqual(refs.map(x => r.doc.textDocument.getText(x.range)), Array(4).fill("'1'"));
    for (const path of ["p['1'].e", "p['my index'].e", "p['operation'].e", "p[1].e", "p['\\'1\\''].e"])
        assert.equal(formatPath(parsePathInput(path)), path);
});

test('PRT-S06 PRT-S07 references and rename follow a port family through element paths, a read index and a bound index', async () => {
    const source = model(HUB.replace('operation take(k: uint, f: int) { last[k] = f; seen = lower[k].level; send lower[k].ack(f * 100); }', 'operation take(k: uint, f: int) { last[k] = f; seen = lower[k].level; var j: uint = k; send lower[j].ack(f * 100); }'));
    const r = await valid(source);
    const refs = semanticIndex([r.model]);
    const text = (x: { range: { start: { line: number; character: number }; end: { line: number; character: number } } }) => source.slice(r.doc.textDocument.offsetAt(x.range.start), r.doc.textDocument.offsetAt(x.range.end));
    const of = (name: string, declaration: boolean) => refs.filter(x => x.symbol.name === name && x.declaration === declaration);
    // The port family: its declaration, the read, the send, the trigger and the connection end.
    assert.deepEqual(of('lower', false).map(text), ['lower', 'lower', 'lower', 'lower']);
    // j, read by the send's index; k, the index the trigger binds and passes on.
    assert.deepEqual(of('j', false).map(text), ['j']);
    const bound = refs.filter(x => x.symbol.property === 'endpointIndex');
    assert.deepEqual(bound.map(x => [text(x), x.declaration]), [['k', true], ['k', false]]);
    const services = r.Swaml.lsp.RenameProvider!, offset = source.indexOf('lower[k].frame') + 'lower['.length;
    const edit = await services.rename(r.doc, { textDocument: { uri: r.doc.uri.toString() }, position: r.doc.textDocument.positionAt(offset), newName: 'which' });
    const changes = Object.values(edit?.changes ?? {}).flat().concat((edit?.documentChanges ?? []).flatMap(c => 'edits' in c ? c.edits as never[] : []));
    assert.equal(changes.length, 2);
});

test('review S2 a port count beyond the reference limit is SW2013 and nothing expands it; a count that is not a safe integer is SW2004', async () => {
    const at = (count: string) => `package T { port def Tick { provides event tick(n: int); } component def C { optional port p: Tick[${count}]; } component Demo: C; }`;
    const started = Date.now();
    assert.deepEqual(await errors(at('10000000')), [['SW2013', 'The count of port p exceeds the reference validation limit of 10000 ports (PRT-S01).']]);
    assert.deepEqual(await errors(at('4294967296')), [['SW2013', 'The count of port p exceeds the reference validation limit of 10000 ports (PRT-S01).']]);
    assert.deepEqual(await errors(at('99999999999999999999')), [['SW2004', 'The count of port p must be a positive safe integer (PRT-S01).']]);
    assert.ok(Date.now() - started < 10_000, 'no count is expanded element by element');
    assert.deepEqual(await errors(at('10000')), []);
});

test('review S3 sampling an element that is not forwarded is valid when another element of the family is forwarded', async () => {
    const P = `port def Link { provides event frame(n: int); provides attribute level: int = 0; }
  component def Chan { port up: Link; attribute id: int = 0; operation go() { id = id + 1; send up.frame(id); send up.level(id); } schedule { on every 1ms go(); } }
  component def Sink { reversed port inp: Link; attribute v: int = 0; operation take(n: int) { v = n + inp.level; } schedule { on receive inp.frame(n) take(n); } }`;
    const box = (read: string) => `package T { ${P}
    component def Box { reversed port inp: Link[2]; component f: Sink; attribute v: int = 0; connect (inp[1], f.inp);
      operation take(n: int) { var z: uint = 0; v = n + ${read}; } schedule { on receive inp[0].frame(n) take(n); } }
    component def D { component c: Chan[2]; component b: Box; connect (c.up, b.inp); }
    component Demo: D; }`;
    const r = await valid(box('inp[0].level'));
    const run = simulate([r.model], 'T::Demo', { untilNs: 2_000_000 });
    assert.equal((run.stores['Demo.b'] as { v: number }).v, 4);
    assert.deepEqual((await errors(box('inp[1].level')))[0], ['SW2005', 'inp.level cannot be sampled: inp[1] is a forwarded boundary.']);
    // A name may read the forwarded element when it runs, so it is refused too.
    assert.deepEqual((await errors(box('inp[z].level')))[0], ['SW2005', 'inp.level cannot be sampled: inp[1] is a forwarded boundary.']);
});

test('review S8 N2 an index on a single port is PRT-D01 in a sampled read and in an input, without further errors', async () => {
    const single = (body: string, entry: string) => model(`component def Hub {
    reversed port lower: Link;
    attribute seen: int = 0;
    operation take(k: uint, f: int) { ${body} send lower.ack(f); }
    schedule { ${entry} }
  }`, 'component chan: Chan; component hub: Hub; connect (chan.up, hub.lower);');
    assert.deepEqual(await errors(single('seen = lower[0].level;', 'on receive lower.frame(f) take(0, f);')), [['SW2002', 'lower is a single port and takes no index (PRT-D01).']]);
    assert.deepEqual(await errors(single('seen = f + lower.level;', 'on receive lower[k].frame(f) take(k, f);')), [['SW2002', 'lower is a single port and takes no index (PRT-D01).']]);
});

test('review N3 N4 an addition entry that differs only in the name of its bound index is the inherited entry; messages keep index names unquoted', async () => {
    const source = `package A {
  port def T { provides event tick(n: int); }
  component def H { reversed port inp: T[2]; attribute got: int = 0; operation take(k: uint, n: int) { got = got + n; } schedule { on receive inp[k].tick(n) take(k, n); } }
  component def S { component h: H; }
  component def X specializes S { component h { schedule { on receive inp[j].tick(n) take(j, n); } } }
}`;
    const r = await parse(source);
    const quoted = await parse(source.replace(/\bj\b/gu, "'1'"));
    assert.equal((quoted.doc.diagnostics ?? []).filter(d => d.code === 'SW2023').length, 1);
    const warnings = (r.doc.diagnostics ?? []).filter(d => d.code === 'SW2023').map(d => d.message);
    assert.deepEqual(warnings, ['Entry on receive inp[j].tick take is already inherited from A::H; this one is ignored. Write redefines to replace it.']);
});

test('review SF1 a root whose part counts times port counts exceed 100000 port family elements is SW2013 and not expanded', async () => {
    const flood = `package T {
  port def L { provides event e(x: int); }
  component def A { port p: L[10000]; attribute v: int = 0; operation go() { var i: uint = 0; send p[i].e(1); } schedule { on every 1ms go(); } }
  component def D { component a: A[20]; }
  component Demo: D;
}`;
    const started = Date.now();
    assert.deepEqual(await errors(flood), [['SW2013', 'Expanded root exceeds the reference validation limit of 100000 port family elements (PRT-S01).']]);
    assert.ok(Date.now() - started < 10_000);
    assert.deepEqual(await errors(flood.replace('A[20]', 'A[10]').replace('port p: L[10000];', 'optional port p: L[10000];')), []);
});

test('PRT-S03 to PRT-S05: resolving a wide structure does not re-enumerate its owner for every end', async () => {
    const parts = Array.from({ length: 32 }, (_, i) =>
        `component c${i}: Chan[2]; component h${i}: Hub; connect k${i} (c${i}.up, h${i}.lower);`);
    const { model: root } = await valid(model(HUB, parts.join(' ')));
    const def = root.packages[0].elements.find((x): x is a.ComponentDef => a.isComponentDef(x) && x.name === 'D')!;
    // Count work, independent of CPU speed. Each pass must build a fresh index for this owner.
    let reads = 0;
    const owner = new Proxy(def, { get(target, key, receiver) {
        if (key === 'members') reads++;
        return Reflect.get(target, key, receiver);
    } });
    const routes = connectionRoutes(owner);
    assert.deepEqual(routes.links.map(x => x.id), parts.flatMap((_, i) => [`D.k${i}[0]`, `D.k${i}[1]`]));
    assert.deepEqual(routes.links.at(-1)?.ends, ['D.c31[1].up', 'D.h31.lower[1]']);
    assert.ok(reads < 10, `read the owner's members ${reads} times`);
});

test('PRT-S03: bulk lookup agrees with single lookup on inherited families and recovering duplicates', async () => {
    const { model: root } = await parse(model(HUB, 'component chans: Chan[2]; component chans: Hub; component hub: Hub; connect link (chans.up, hub.lower);'));
    const demo = root.packages[0].elements.find(a.isComponentUsage)!;
    const link = root.packages[0].elements.filter(a.isComponentDef).find(x => x.name === 'D')!.members.find(a.isConnect)!;
    const resolver = connectionResolver(demo);
    assert.deepEqual(resolver.pairs(link), connectionPairs(demo, link));
    const first = resolver.endpoint('chans[1].up')!;
    assert.equal(first.port.name, 'up');
    for (const path of ['chans[1].up', 'chans.up', 'hub.lower[0]', 'hub.lower[2]', 'unknown.up', 'chans[0].missing']) {
        const expected = endpoint(demo, path), actual = resolver.endpoint(path);
        assert.equal(actual?.structure, expected?.structure);
        assert.equal(actual?.port, expected?.port);
        assert.equal(actual?.index, expected?.index);
    }
});
