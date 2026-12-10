// swa.ml 0.4 (issue #80, KWR-G01 to KWR-D02): the words record, void, publish, call, times, idempotent and interruptible
// are no words of 0.4. A value in braces takes its data type from its place, send emits attribute values and events,
// on receive serves or answers a request when its member is an operation, and a limit is written alone. Each removed
// 3.2 form is one error that names it, what 0.4 writes and swaml migrate.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { invalid, parse, run, valid } from './helpers.js';
import { formatName, isBasicName, reservedWords, RETIRED_IN_0_4 } from '../../src/language/names.js';
import { REMOVED_FORM_HINT, removedForms } from '../../src/language/swaml-document-builder.js';
const test = (name: string, fn: () => unknown) => nodeTest(name, async () => { await fn(); });

const old32 = `package K {
  datatype P { x: int; }
  port def Api { provides idempotent operation get(k: int) returns int; provides event tick(v: int); }
  component def Server {
    port api: Api;
    attribute p: P = record P { x = 1; };
    operation get(k: int) returns int { return k; }
    operation reset() returns void { p = record K::P { x = 0; }; }
    operation loop() { var n: int = 0; while (n < 10, 3 times) { n = n + 1; } publish api.tick(n); }
    operation guarded() { interruptible { wait 2ms; } on receive api.tick(v) { } }
    // record P { publish a.b; on call x.y
    operation text() { var s: string = "record P { returns void"; }
    schedule { on call api.get(key) get(key); on start loop(); }
  }
}`;

test('KWR-D01: each removed 3.2 form is one SW2000 error at its word, naming what 0.4 writes and swaml migrate', async () => {
    const r = await parse(old32), text = r.doc.textDocument.getText();
    type Position = { line: number; character: number };
    const word = (d: { range: { start: Position; end: Position } }) => text.slice(r.doc.textDocument.offsetAt(d.range.start), r.doc.textDocument.offsetAt(d.range.end));
    const removed = r.errors.filter(d => (d.data as { removedForm?: string } | undefined)?.removedForm);
    assert.deepEqual(removed.map(d => [d.code, (d.data as { removedForm: string }).removedForm, word(d)]), [
        ['SW2000', 'idempotent', 'idempotent'], ['SW2000', 'record', 'record'], ['SW2000', 'void', 'void'], ['SW2000', 'record', 'record'],
        ['SW2000', 'times', 'times'], ['SW2000', 'publish', 'publish'], ['SW2000', 'interruptible', 'interruptible'], ['SW2000', 'call', 'call']]);
    assert.ok(removed.every(d => String(d.message).endsWith(REMOVED_FORM_HINT)), JSON.stringify(removed.map(d => d.message)));
    assert.deepEqual(removed.map(d => String(d.message).split(':')[0]), ['idempotent is 3.2 syntax', 'record T { … } is 3.2 syntax', 'returns void is 3.2 syntax',
        'record T { … } is 3.2 syntax', 'A limit with times is 3.2 syntax', 'publish is 3.2 syntax', 'interruptible is 3.2 syntax', 'on call is 3.2 syntax']);
    // The removed-form errors replace the parser's own errors, so the reader sees what to write instead.
    assert.deepEqual(r.errors.filter(d => d.code === 'SW2000' && !(d.data as { removedForm?: string } | undefined)?.removedForm).map(d => String(d.message)), []);
});

test('KWR-D01: removed forms in comments and strings are not reported, and returns void alone replaces only its linking error', async () => {
    assert.deepEqual(removedForms('// record P { x = 1; }\n/* publish a.b; on call x.y */ var s: string = "returns void interruptible {";'), []);
    const r = await parse('package V { component def C { attribute n: int = 0; operation reset() returns void { n = 0; } } }');
    assert.deepEqual(r.errors.map(d => [d.code, (d.data as { removedForm?: string }).removedForm]), [['SW2000', 'void']]);
});

test('KWR-G01: the removed words are basic names in 0.4 and quoted names in 3.2 and 2.2 workspaces', async () => {
    for (const word of RETIRED_IN_0_4) {
        assert.ok(isBasicName(word) && !reservedWords().has(word), word);
        assert.equal(formatName(word, '3.2'), `'${word}'`);
        assert.equal(formatName(word, '2.2'), `'${word}'`);
    }
    assert.ok(isBasicName('times') && isBasicName('times', '3.2'));
    const r = await run(`package Test {
  datatype record { void: int; }
  port def publish { provides event call(times: int); }
  component def idempotent {
    port interruptible: publish;
    attribute times: int = 3;
    attribute call: int = 0;
    attribute value: record = { void = 2; };
    operation go() { while (call < 10, times) { call = call + 1; } send interruptible.call(value.void); }
    schedule { on start go(); }
  }
  component def Sink {
    reversed port input: publish;
    attribute got: int = 0;
    operation take(times: int) { got = times; }
    schedule { on receive input.call(times) take(times); }
  }
  component Demo { component source: idempotent; component sink: Sink; connect (source.interruptible, sink.input); }
}`);
    // The limit is the attribute times, 3 rounds, and send emits the event call.
    assert.equal(r.stores['Demo.source'].call, 3);
    assert.equal(r.stores['Demo.sink'].got, 2);
    assert.ok(r.trace.some(x => x.kind === 'publish'));
});

const values = (body: string, extra = '') => `package Test {
  datatype P { x: real; n: int; }
  datatype Q { p: P; tag: string; }
  port def Out { provides event moved(to: P); }
  ${extra}
  component def C {
    port out: Out;
    attribute p: P = { x = 1; n = 2; };
    attribute q: Q = { p = { x = 3; n = 4; }; tag = "q"; };
    attribute half: real = 0.0;
    attribute same: bool = false;
    attribute list: P[2] = [{ x = 5; n = 1; }, { x = 6; n = 2; }];
    operation make(c: bool) returns P { return if (c) { x = 7; n = 1; } else { x = 8; n = 2; }; }
    operation take(v: P) returns real { return v.x; }
    operation go() {
      ${body}
    }
    schedule { on start go(); }
  }
  component def Sink { reversed port input: Out; attribute got: real = 0.0; operation take(v: P) { got = v.x; } schedule { on receive input.moved(v) take(v); } }
  component Demo { component c: C; component sink: Sink; connect (c.out, sink.input); }
}`;

test('KWR-S02: a value in braces is typed by its place: attribute, field, array element, both conditional branches, argument, result and send', async () => {
    const r = await run(values(`half = p.x / 2;
      var y: real = q.p.x / 2;
      var e: real = list[1].x / 4;
      var m: P = make(false);
      var t: real = take({ x = 9; n = 0; });
      send out.moved({ x = 1; n = 1; });
      same = m == { x = 8; n = 2; } and { x = 8; n = 2; } == m and y == 1.5 and e == 1.5 and t == 9.0;`));
    // An int written into a real field is a real: p.x / 2 is 0.5, not the integral 0.
    assert.equal(r.stores['Demo.c'].half, 0.5);
    assert.equal(r.stores['Demo.c'].same, true);
    assert.ok(r.trace.some(x => x.kind === 'publish'));
    assert.equal(r.stores['Demo.sink'].got, 1);
});

test('KWR-S02, KWR-D02: a field the data type lacks or misses is an error, and braces without a typed place need one', async () => {
    const unknown = await invalid(values('p = { x = 1; m = 2; };'), 'SW2002');
    assert.deepEqual(unknown.errors.map(e => String(e.message)).filter(m => m.includes('field')), ['Missing field n.', 'Unknown field m.']);
    const placeless = 'A value in braces needs a data type from its place: write it where a data type is expected, such as the value of a typed variable, attribute, field, parameter or result, or compare it with a typed value (KWR-D02).';
    // Two values in braces compared, and a value in braces in arithmetic, have no typed place.
    for (const body of ['same = { x = 1; n = 1; } == { x = 1; n = 1; };', 'half = { x = 1; n = 1; } + 1.0;']) {
        const r = await invalid(values(body), 'SW2002');
        assert.ok(r.errors.some(e => String(e.message) === placeless), `${body}: ${JSON.stringify(r.errors.map(e => e.message))}`);
    }
    // A field renamed in the data type is reported at every value in braces that still names it.
    const renamed = await invalid(values('').replace('datatype P { x: real; n: int; }', 'datatype P { x: real; count: int; }'), 'SW2002');
    assert.ok(renamed.errors.filter(e => String(e.message) === 'Unknown field n.').length >= 4, JSON.stringify(renamed.errors.map(e => e.message)));
});

const rpc = (server: string, schedule: string, client = 'n = api.get(4);') => `package Test { port def Api { provides operation get(k: int) returns int; requires event poke(v: int); } component def Server { port api: Api; attribute seen: int = 0; ${server} schedule { ${schedule} } } component def Client { reversed port api: Api; attribute n: int = 0; operation go() { ${client} } schedule { on start go(); } } component Demo { component server: Server; component client: Client; connect (server.api, client.api); } }`;

test('KWR-S01: on receive of a provided operation serves it and replies; of an event it takes the message', async () => {
    const r = await run(rpc('operation get(k: int) returns int { return k + 1; } operation take(v: int) { seen = v; }', 'on receive api.get(key) get(key); on receive api.poke(v) take(v);', 'n = api.get(4); send api.poke(5);'));
    assert.equal(r.stores['Demo.client'].n, 5);
    assert.equal(r.stores['Demo.server'].seen, 5);
    assert.equal(r.trace.filter(x => x.kind === 'reply').length, 1);
});

test('KWR-S01: the rules for serving entries apply to on receive of a provided operation (review P8)', async () => {
    const serve = 'operation get(k: int) returns int { return k; }';
    const messages = async (server: string, schedule: string) => (await parse(rpc(server, schedule))).errors.map(e => String(e.message));
    assert.ok((await messages(serve, 'on receive api.get(key) get(key) if (key > 0);')).includes('A release guard is allowed only on every, after and on receive entries that take a message, not on entries that serve an operation.'));
    assert.ok((await messages('operation get(k: int) returns bool { return k > 0; }', 'on receive api.get(key) get(key);')).includes('Serving signature/result must match the provided operation.'));
    assert.ok((await messages(`${serve} operation other(v: int) returns int { return v; }`, 'on receive api.get(key) get(key); on receive api.poke(v) other(v);')).includes('Only entries that serve a provided operation may bind results/out parameters.'));
    assert.ok((await messages('operation get(k: int) returns int { state S { exit; } return k; }', 'on receive api.get(key) get(key);')).some(m => m.includes('An operation with states cannot answer calls')));
    // A receive statement in a component's operation never answers a request.
    assert.ok((await messages(`${serve} operation wait4() { on receive api.get(k) { seen = k; } or after 1ms { } }`, 'on receive api.get(key) get(key); on start wait4();')).some(m => m.startsWith('on receive api.get(…) answers a request; a receive that answers requests belongs to a case script')));
});

test('KWR-S03: send emits an attribute value or an event; an operation member is called or served, never sent', async () => {
    const r = await parse(rpc('operation get(k: int) returns int { return k; } operation bad() { send api.get(1); }', 'on receive api.get(key) get(key); on start bad();'));
    assert.deepEqual(r.errors.filter(e => e.code === 'SW2004').map(e => String(e.message)), ['send emits an attribute value or an event, and api.get is an operation: call a required operation as port.member(…), and serve a provided one with a schedule entry on receive (KWR-S03).']);
});

test('KWR-S04: atLeastOnce delivery serves a request at least once with no idempotent declaration', async () => {
    await valid(`package Test { import Swaml::Qos; qos def Twice: Policy { delivery = Delivery.atLeastOnce; ordering = Ordering.fifo; capacity = 4; overflow = Overflow.reject; requestTimeout = 5ms; }
  port def Api { provides operation store(v: int); }
  component def Server { port api: Api; attribute last: int = 0; operation store(v: int) { last = v; } schedule { on receive api.store(v) store(v); } }
  component def Client { reversed port api: Api; operation go() { api.store(3); } schedule { on start go(); } }
  component Demo { component server: Server; component client: Client; connect : Twice (server.api, client.api); } }`);
});

test('KWR-D01: a syntax error that is not a removed form is still reported at its place (review C-2)', async () => {
    const source = `package Test {
  port def L { provides event e(n: int); provides operation g(); }
  component Demo {
    port p: L;
    attribute n: int = 0;
    operation g() { }
    operation f() { publish p.e(1); n = n + ; }
    schedule { on call p.g() g(); on every 5ms f() deadline; }
  }
}`;
    const found = (await parse(source)).errors.map(e => [e.code, e.range.start.line, e.range.start.character, e.data?.removedForm ?? 'syntax']);
    // publish and on call are reported as removed forms; n + ; and deadline without its duration as the syntax errors they are.
    assert.deepEqual(found, [['SW2000', 6, 20, 'publish'], ['SW2000', 6, 44, 'syntax'], ['SW2000', 7, 18, 'call'], ['SW2000', 7, 59, 'syntax']]);
});

test('KWR-D02: braces alone are one error that says a block needs its statement; a place of another type is named (review C-3)', async () => {
    const alone = (await parse(`package Test { datatype P { a: int; } component Demo { operation f() { { a = 2; }; } } }`)).errors.map(e => `${e.code} ${e.message}`);
    assert.deepEqual(alone, ['SW2006 Expression statements must call an operation or try: braces alone are no block, as a block belongs to if, while, for, a state or an event line, and a value in braces stands where its place gives a data type (KWR-S02).']);
    const typed = (await parse(`package Test { datatype P { a: int; } enum C { r, g } component Demo { attribute x: C = { a = 2; }; attribute y: int[1] = [{ a = 1; }]; attribute z: P[1] = { a = 2; }; } }`)).errors.map(e => String(e.message).replace(/: write it .*/u, ''));
    assert.deepEqual(typed, ['A value in braces needs a data type from its place, and its place has the type Test::C', 'A value in braces needs a data type from its place, and its place has the type int', 'A value in braces needs a data type from its place, and its place has the type Test::P[1]']);
});
