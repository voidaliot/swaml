// swa.ml 0.5 case expectations (chapters 3.7 and 6.7, ADR 0033, issue #88): expect names a message between parts of a
// case's subject, checked against what the run offers (EXP-R01), never injected. Each missing piece is SW2030 with data
// an editor creates it from (EXP-D03 to EXP-D06); a from operation that never sends is the warning SW2031 (EXP-D07).
// Every runtime case states the offer an expectation matched, or the failure a wrong rule would not report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDocument } from '../../src/language/formatter.js';
import { semanticIndex } from '../../src/language/path-services.js';
import { expectation } from '../../src/language/semantic.js';
import * as a from '../../src/language/generated/ast.js';
import { runCase } from '../../src/simulation/simulator.js';
import { projectOperationTiming } from '../../src/simulation/timing.js';
import { parse, valid } from './helpers.js';

test('EXP-R01 compares records by value and binds from to the exact operation, including nested calls', async () => {
    const script = async (from: string) => {
        const { model } = await valid(`package P {
            datatype Pair { a: int; b: int; }
            port def Channel { provides event e(value: Pair); }
            component def Producer {
                port output: Channel;
                operation app() { }
                operation shoot() { operation app() { send output.e({ a = 1; b = 2; }); } app(); }
                schedule { on start shoot(); }
            }
            component def Consumer {
                reversed port input: Channel;
                operation take(value: Pair) { }
                schedule { on receive input.e(value) take(value); }
            }
            component system { component sender: Producer; component receiver: Consumer; connect (sender.output, receiver.input); }
            test Script of system { expect system.sender.output.e({ b = 2; a = 1; }) from ${from} to system.receiver; }
        }`);
        return runCase([model], 'P::Script', { untilNs: 10_000_000 }).result;
    };
    assert.equal(await script('shoot'), 'pass');
    assert.equal(await script('app'), 'fail');
});

const shop = (script: string, extra = '') => `package Shop {
  port def Panel { provides event request(n: uint); requires event done(n: uint); }
  port def Cash { provides event pay(amount: uint); }
  port def Beat { provides attribute alive: bool = false; }
  port def Bank { requires operation authorize(amount: uint, out code: int); }
  port def Kick { provides event go(v: uint); }
  component def Customer { port panel: Panel; }
  component def Controller {
    reversed port panel: Panel; port cash: Cash; port wd: Beat; port bank: Bank;
    attribute n: uint = 0;
    operation tick() { n = n + 1; send wd.alive(n % 2 == 0); }
    operation helper(v: uint) { send cash.pay(v); }
    operation withdraw(v: uint) { var c: int = 0; bank.authorize(v, c); helper(v * 2); send panel.done(v); }
    schedule { on every 10ms tick(); on receive panel.request(v) withdraw(v); }
  }
  component def Dispenser { reversed port cash: Cash; attribute total: uint = 0; operation pay(a: uint) { total = total + a; } schedule { on receive cash.pay(a) pay(a); } }
  component def Monitor { reversed port wd: Beat; attribute seen: bool = false; operation look() { seen = wd.alive; } schedule { on every 5ms look(); } }
  component def BankHost { reversed port bank: Bank; operation authorize(amount: uint, out code: int) { code = 1; } schedule { on receive bank.authorize(amount, code) authorize(amount, code); } }
  component def Machine {
    reversed port panel: Panel; port kickOut: Kick; reversed port kickIn: Kick;
    attribute kicked: uint = 0;
    operation kickOff(v: uint) { send kickOut.go(v); }
    operation took(v: uint) { kicked = v; }
    component controller: Controller; component dispenser: Dispenser; component monitor: Monitor; component host: BankHost;
    connect (panel, controller.panel); connect (controller.cash, dispenser.cash); connect (controller.wd, monitor.wd); connect (controller.bank, host.bank);
    connect (kickOut, kickIn);
    schedule { on receive kickIn.go(v) took(v); }
  }
  ${extra}
  component m: Machine; component customer: Customer; connect (customer.panel, m.panel);
  use case Script of m {
    ${script}
  }
  associate customer to Script;
}`;
const diagnostics = async (script: string, extra = '') => {
    const r = await parse(shop(script, extra));
    return (r.doc.diagnostics ?? []).map(d => [d.code, d.message, r.doc.textDocument.getText(d.range), (d.data as { missing?: string } | undefined)?.missing]);
};
const play = async (script: string, untilNs = 100_000_000) => {
    const r = await valid(shop(script));
    const result = runCase([r.model], 'Shop::Script', { untilNs });
    const expects = (result.run?.trace ?? []).filter(t => t.kind === 'expect');
    return { result, expects };
};

test('EXP-G01 expect parses with values, from and within; expect, from and within stay names', async () => {
    const r = await valid(shop('send customer.panel.request(5); expect m.controller.cash.pay(10) from withdraw to m.dispenser within 1ms;'));
    const s = (r.model.packages[0].elements.find(a.isScenario)!).statements[1] as a.Expect;
    assert.ok(a.isExpect(s));
    assert.equal(s.sender, 'm.controller.cash.pay');
    assert.equal(s.operation, 'withdraw');
    assert.equal(s.receiver, 'm.dispenser');
    assert.deepEqual(s.deadline && [s.deadline.value, s.deadline.unit], [1, 'ms']);
    await valid(`package Words {
      component def C {
        attribute expect: int = 0; attribute from: int = 1; attribute within: int = 2;
        operation to(v: int) returns int { return v + from; }
        operation run() { expect = to(within); }
        schedule { on start run(); }
      }
      component def L { operation f(within: int) { var expect: int = within; expect = expect + 1; } schedule { on start f(1); } }
      component c: C; component l: L;
    }`);
});

test('EXP-S01 EXP-D01 expect stands only in a use case or test script', async () => {
    const r = await parse('package P { port def B { provides event x(); } component def C { port b: B; operation f() { expect c.b.x() to c; send b.x(); } schedule { on start f(); } } component def E { reversed port b: B; operation g() { } schedule { on receive b.x() g(); } } component def S { component c: C; component e: E; connect (c.b, e.b); } component s: S; }');
    assert.deepEqual(r.errors.map(e => [e.code, e.message]), [['SW2030', 'expect states a message between parts of a case\'s subject: it is a statement of a use case or test script (EXP-D01).']]);
});

test('EXP-S02 EXP-D02 EXP-D03 EXP-D09 the ends are the subject or occurrences inside it; each missing part, port or member is SW2030 with its data', async () => {
    assert.deepEqual(await diagnostics('expect customer.panel.request(1) to m;'), [['SW2010', 'customer.panel.request is not m or an occurrence inside it: an expectation names a message between parts of the case\'s subject (EXP-D02).', 'customer.panel.request', undefined]]);
    assert.deepEqual(await diagnostics('expect m.ctrl.cash.pay(1) to m.dispenser;'), [['SW2030', 'm has no part ctrl (EXP-D03).', 'm.ctrl.cash.pay', 'part']]);
    assert.deepEqual(await diagnostics('expect m.controller.coin.pay(1) to m.dispenser;'), [['SW2030', 'm.controller has no port coin (EXP-D03).', 'm.controller.coin.pay', 'port']]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.refund(1) to m.dispenser;'), [['SW2030', 'Port cash of m.controller has no member refund: add it to port def Cash (EXP-D03).', 'm.controller.cash.refund', 'member']]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) to m.vault;'), [['SW2030', 'm has no part or port vault (EXP-D03).', 'm.vault', 'part']]);
    assert.deepEqual(await diagnostics('expect m.controller to m.dispenser;'), [['SW2030', 'm.controller names no message: write the sender, its port and the member, as occurrence.port.member (EXP-D09).', 'm.controller', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) to m.dispenser.cash.pay;'), [['SW2030', 'm.dispenser.cash.pay names no occurrence or port of it (EXP-D09).', 'm.dispenser.cash.pay', undefined]]);
    const r = await parse(shop('expect m.controller.cash.refund(1) to m.dispenser;'));
    assert.deepEqual(r.doc.diagnostics![0].data, { declaration: 'Shop::Script', occurrencePaths: [], missing: 'member', at: 'm.controller.cash', name: 'refund', structure: 'Shop::Machine.controller', port: 'cash', portDefinition: 'Shop::Cash' });
});

test('EXP-S03 EXP-D04 EXP-D05 EXP-D06 the member is one the sender sends, a route reaches the receiver and the operation exists', async () => {
    assert.deepEqual(await diagnostics('expect m.dispenser.cash.pay(1) to m.controller;'), [['SW2030', 'm.dispenser.cash.pay is a requires event: a part sends its provided events and attributes and the requests of its required operations (EXP-D04).', 'm.dispenser.cash.pay', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) to m.monitor;'), [['SW2030', 'No route takes pay from m.controller.cash to m.monitor; it reaches m.dispenser.cash: connect them (EXP-D05).', 'm.monitor', 'route']]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) from refund to m.dispenser;'), [['SW2030', 'm.controller has no operation refund (EXP-D06).', 'refund', 'operation']]);
    // The receiver may be one of its ports.
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) to m.dispenser.cash;'), []);
});

test('EXP-D07 a from operation that never sends the member, directly or through what it calls, is the warning SW2031', async () => {
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) from tick to m.dispenser;'), [['SW2031', 'tick of m.controller neither sends cash.pay nor calls an operation that does: the expectation is met only once it does (EXP-D07).', 'tick', 'send']]);
    // withdraw sends pay through helper.
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1) from withdraw to m.dispenser;'), []);
});

test('EXP-D08 values are typed as the payload: an attribute, the event parameters or a request\'s in parameters', async () => {
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(1, 2) to m.dispenser;'), [['SW2002', 'pay carries 1 value; the expectation names 2 (EXP-D08).', 'm.controller.cash.pay', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.bank.authorize(5, 1) to m.host;'), [['SW2002', 'authorize carries 1 value in its request; the expectation names 2 (EXP-D08).', 'm.controller.bank.authorize', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay(true) to m.dispenser;'), [['SW2002', 'Expected uint, received bool.', 'true', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.wd.alive(true) to m.monitor;'), []);
    // Empty parentheses state no values (review S5): pay() names none of the one pay carries; pay alone takes any.
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay() to m.dispenser;'), [['SW2002', 'pay carries 1 value; the expectation names 0 (EXP-D08).', 'm.controller.cash.pay', undefined]]);
    assert.deepEqual(await diagnostics('expect m.controller.cash.pay to m.dispenser;'), []);
});

test('EXP-M01 expectation() resolves the sender, the member, the receiver\'s reached ports and the from operation for tools', async () => {
    const r = await valid(shop('expect m.controller.cash.pay(10) from withdraw to m.dispenser within 1ms;'));
    const s = r.model.packages[0].elements.find(a.isScenario)!.statements[0] as a.Expect, x = expectation(s).expectation!;
    assert.deepEqual([x.sender.occurrence, x.sender.portPath, x.sender.member.name, x.kind, x.receiver.occurrence, x.targets, x.operation?.name, x.valueTypes], ['m.controller', 'm.controller.cash', 'pay', 'event', 'm.dispenser', ['m.dispenser.cash'], 'withdraw', ['uint']]);
});

test('EXP-R01 EXP-T01 an expectation is met by the offer of the message, with its values, sent while the from operation runs, also in what it calls', async () => {
    const { result, expects } = await play('send customer.panel.request(5); expect m.controller.bank.authorize(5) from withdraw to m.host within 1ms; expect m.controller.cash.pay(10) from withdraw to m.dispenser.cash within 1ms;');
    assert.equal(result.result, 'pass', result.message);
    assert.deepEqual(expects.map(t => [t.result, t.sourcePort, t.targetPort, t.member, t.offeredNs]), [
        ['met', 'm.controller.bank', 'm.host.bank', 'authorize', 0],
        ['met', 'm.controller.cash', 'm.dispenser.cash', 'pay', 0]
    ]);
    const offers = result.run!.trace.filter(t => t.kind === 'offer');
    assert.deepEqual(expects.map(t => offers.find(o => o.message === t.message)?.member), ['authorize', 'pay'], 'the expect observation names the matched offer');
    // The expectation sends nothing: the dispenser received exactly one pay.
    assert.equal(result.run!.stores['m.dispenser'].total, 10);
    assert.equal(result.run!.trace.filter(t => t.kind === 'offer' && t.member === 'pay').length, 1);
});

test('EXP-R04 a missed expectation fails the case with reason Expectation, naming the nearest message sent instead', async () => {
    const value = await play('send customer.panel.request(5); expect m.controller.cash.pay(11) from withdraw to m.dispenser within 1ms;');
    assert.deepEqual([value.result.result, value.result.reason, value.result.message, value.result.timeNs], ['fail', 'Expectation', 'Expectation not met: expect m.controller.cash.pay(11) from withdraw to m.dispenser within 1ms: the nearest was m.controller.cash.pay(10) to m.dispenser.cash, sent at 0ns with other values', 1_000_000]);
    assert.deepEqual(value.expects.map(t => [t.result, t.nearest !== undefined]), [['missed', true]]);
    const operation = await play('send customer.panel.request(5); expect m.controller.cash.pay(10) from tick to m.dispenser within 1ms;');
    assert.equal(operation.result.message, 'Expectation not met: expect m.controller.cash.pay(10) from tick to m.dispenser within 1ms: the nearest was m.controller.cash.pay(10) to m.dispenser.cash, sent at 0ns from withdraw, helper');
    const none = await play('expect m.controller.cash.pay(10) to m.dispenser within 1ms;');
    assert.equal(none.result.message, 'Expectation not met: expect m.controller.cash.pay(10) to m.dispenser within 1ms: no such message was sent in time');
    assert.equal(none.result.source, 'Shop::Script/0');
});

test('EXP-R03 a plain expect settles at the end of its instant; within D at the end of the instant start + D, inclusive', async () => {
    // withdraw sends pay(10) in the same instant as the script's send: met whatever the order of that instant's work.
    const plain = await play('send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser;');
    assert.deepEqual([plain.result.result, plain.expects[0].result, plain.expects[0].offeredNs], ['pass', 'met', 0]);
    // tick sends alive(false) at 10 ms: one instant later than the statement, so a plain expect at 9 ms misses it.
    const later = await play('wait 9ms; expect m.controller.wd.alive(false) to m.monitor;');
    assert.deepEqual([later.result.result, later.result.timeNs], ['fail', 9_000_000]);
    assert.equal(later.result.message, 'Expectation not met: expect m.controller.wd.alive(false) to m.monitor: no such message was sent by the end of its instant (within waits longer)');
    // A message at exactly start + D meets within D; within 9ms fails at the end of 9 ms.
    const exact = await play('expect m.controller.wd.alive(false) to m.monitor within 10ms;');
    assert.deepEqual([exact.result.result, exact.expects[0].result, exact.expects[0].offeredNs], ['pass', 'met', 10_000_000]);
    const short = await play('expect m.controller.wd.alive(false) to m.monitor within 9ms;');
    assert.deepEqual([short.result.result, short.result.timeNs, short.expects[0].result], ['fail', 9_000_000, 'missed']);
    const before = await play('expect m.controller.wd.alive(false) to m.monitor within 11ms;');
    assert.deepEqual([before.result.result, before.expects[0].offeredNs], ['pass', 10_000_000]);
    // A computed deadline is evaluated when the statement starts and recorded on its wait.
    const computed = await play('var d: uint = 11; expect m.controller.wd.alive(false) to m.monitor within (d * 1ms);');
    assert.equal(computed.result.result, 'pass');
    assert.deepEqual(computed.result.run!.trace.filter(t => t.kind === 'expectWait').map(t => t.durationNs), [11_000_000]);
    // The timing view shows the script suspended while it waits, from the expectWait to the offer that met it.
    const script = projectOperationTiming(before.result.run!).intervals.filter(x => x.subject === before.result.case);
    assert.deepEqual(script.map(x => [x.phase, x.startNs, x.endNs]).filter(([phase]) => phase === 'expectWait'), [['expectWait', 0, 10_000_000]]);
});

test('EXP-R03 a plain expect right after the script\'s send has the same verdict unplaced and on a Task of priority 10, preemptive or not', async () => {
    const script = 'send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser;';
    const placed = shop(script, `component def Ecu specializes Node { component t1: Task { redefines const attribute kind: TaskKind = TaskKind.extended; redefines const attribute priority: uint = 10; } }
  component ecu: Ecu;
  deployment D of m on ecu { deploy on t1; }`).replace('package Shop {', 'package Shop {\n  import Swaml::Platform;\n  import Swaml::Os;');
    const unplaced = await play(script);
    for (const source of [placed, placed.replace('redefines const attribute priority: uint = 10;', 'redefines const attribute priority: uint = 10; redefines const attribute preemptive: bool = false;')]) {
        const r = await valid(source);
        const onTask = runCase([r.model], 'Shop::Script', { untilNs: 100_000_000 });
        assert.ok(onTask.run!.trace.some(t => t.kind === 'release' && typeof t.task === 'string'), 'the controller runs on t1');
        assert.deepEqual([onTask.result, unplaced.result.result], ['pass', 'pass']);
    }

});

test('EXP-R02 an expectation is met in the instant of the previous match or later; one message never meets two', async () => {
    // alive: false at 10 ms, true at 20 ms, false at 30 ms. The second expectation is met at 30 ms, not by the earlier 10 ms.
    const order = await play('expect m.controller.wd.alive(true) to m.monitor within 25ms; expect m.controller.wd.alive(false) to m.monitor within 15ms;');
    assert.deepEqual([order.result.result, ...order.expects.map(t => t.offeredNs)], ['pass', 20_000_000, 30_000_000]);
    const twice = await play('send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser within 1ms; expect m.controller.cash.pay(10) to m.dispenser within 1ms;');
    assert.deepEqual([twice.result.result, ...twice.expects.map(t => t.result)], ['fail', 'met', 'missed']);
    assert.match(twice.result.message ?? '', /sent at 0ns and met an earlier expectation$/);
    // Within one instant the written order is not checked (approver ruling): withdraw requests authorize before it sends
    // pay, and expectations written in the other order both pass.
    const swapped = await play('send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser within 1ms; expect m.controller.bank.authorize(5) to m.host;');
    assert.deepEqual([swapped.result.result, ...swapped.expects.map(t => t.offeredNs)], ['pass', 0, 0]);
    // A message of an earlier instant than the previous match is out of the window.
    const earlier = await play('expect m.controller.wd.alive(true) to m.monitor within 25ms; expect m.controller.wd.alive(false) to m.monitor;');
    assert.match(earlier.result.message ?? '', /sent at 10000000ns in an instant before the message the previous expectation matched$/);
});

test('EXP-T01 a run whose script has no expect statement records no expect observation and keeps no offers', async () => {
    const { result } = await play('send customer.panel.request(5); wait 1ms;');
    assert.equal(result.result, 'pass');
    assert.ok(!result.run!.trace.some(t => t.kind === 'expect' || t.kind === 'expectWait'));
});

test('EXP-G01 the formatter writes expect on one line, with within spaced before a computed deadline', async () => {
    const r = await valid(shop('var d: duration = 1ms;\n    expect   m.controller.wd.alive( true )from tick to m.monitor within(d * 2);'));
    assert.match(formatDocument(r.doc), /\n {4}expect m\.controller\.wd\.alive\(true\) from tick to m\.monitor within \(d \* 2\);\n/);
    // A name within keeps its call spelling, as in 0.4 (review S6): only the word of an expectation is spaced.
    const named = await valid('package P { component def C { attribute v: int = 0; operation within(x: int) returns int { return x; } operation go() { v = within(3); } schedule { on start go(); } } }');
    const formatted = formatDocument(named.doc);
    assert.match(formatted, /operation within\(x: int\) returns int/);
    assert.match(formatted, /v = within\(3\);/);
});

test('EXP-G01 malformed expectations recover without exceptions', async () => {
    for (const text of ['expect m.;', 'expect m.controller.cash.pay(1) to;', 'expect m.controller.cash.pay(1) within 1ms;', 'expect m.controller.cash.pay( to m.dispenser;', 'expect m.controller.cash.pay(1) from to m.dispenser;', 'expect to m;']) {
        const r = await parse(shop(text));
        assert.ok(r.errors.some(e => e.code === 'SW2000'), text);
        assert.ok(!r.errors.some(e => /exception|cannot read|undefined/i.test(String(e.message))), text + ': ' + JSON.stringify(r.errors));
    }
});

// Approver ruling on EXP-R02 (11 December 2026): a message counts only after the start of the script's most recent send,
// call, wait or receive as well, so a message the subject sent before the script acted does not pass a case.
test('EXP-R02 a stale periodic message sent before the script\'s last action is not matched', async () => {
    // alive(false) at 10 ms is before the send at 12 ms; the next alive(false) is at 30 ms.
    const stale = await play('wait 12ms; send customer.panel.request(5); expect m.controller.wd.alive(false) to m.monitor within 15ms;');
    assert.deepEqual([stale.result.result, stale.result.reason, stale.expects[0].result], ['fail', 'Expectation', 'missed']);
    assert.match(stale.result.message ?? '', /the nearest was m\.controller\.wd\.alive\(false\) to m\.monitor\.wd, sent at 10000000ns in an instant before the script's last send, call, wait or receive started$/);
    const later = await play('wait 12ms; send customer.panel.request(5); expect m.controller.wd.alive(false) to m.monitor within 20ms;');
    assert.deepEqual([later.result.result, later.expects[0].offeredNs], ['pass', 30_000_000]);
    // A wait is an action too: what is sent during the wait counts, what was sent before it does not.
    const during = await play('wait 5ms; wait 12ms; expect m.controller.wd.alive(false) to m.monitor;');
    assert.deepEqual([during.result.result, during.expects[0].offeredNs], ['pass', 10_000_000]);
    const before = await play('wait 12ms; wait 1ms; expect m.controller.wd.alive(false) to m.monitor;');
    assert.equal(before.result.result, 'fail');
    // Expectations in a row share the starting point: the second is met by a message after the first one's match.
    const row = await play('wait 12ms; send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser within 1ms; expect m.controller.wd.alive(true) to m.monitor within 10ms;');
    assert.deepEqual([row.result.result, ...row.expects.map(t => t.offeredNs)], ['pass', 12_000_000, 20_000_000]);
});

test('EXP-R02 a message sent in the same instant after the script\'s send is matched', async () => {
    const { result, expects } = await play('wait 12ms; send customer.panel.request(5); expect m.controller.cash.pay(10) to m.dispenser within 1ms;');
    assert.equal(result.result, 'pass', result.message);
    const send = result.run!.trace.find(t => t.kind === 'publish' && String(t.subject).startsWith('customer.panel'))!;
    assert.deepEqual([send.timeNs, expects[0].offeredNs], [12_000_000, 12_000_000]);
});

test('EXP-R02 a call followed by expect ... from the called operation is met by what the call sent', async () => {
    // The subject's own operation sends go through its own route; the message is sent during the call, after it started.
    const { result, expects } = await play('m.kickOff(5); expect m.kickOut.go(5) from kickOff to m;');
    assert.equal(result.result, 'pass', result.message);
    assert.deepEqual(expects.map(t => [t.result, t.sourcePort, t.targetPort, t.member]), [['met', 'm.kickOut', 'm.kickIn', 'go']]);
    // A second call in the same instant keeps the first call's message in the window (compared by instant); a call in a
    // later instant does not.
    const second = await play('m.kickOff(5); m.kickOff(6); expect m.kickOut.go(5) from kickOff to m;');
    assert.equal(second.result.result, 'pass', second.result.message);
    const later = await play('m.kickOff(5); wait 1ms; m.kickOff(6); expect m.kickOut.go(5) from kickOff to m;');
    assert.equal(later.result.message, 'Expectation not met: expect m.kickOut.go(5) from kickOff to m: the nearest was m.kickOut.go(5) to m.kickIn, sent at 0ns in an instant before the script\'s last send, call, wait or receive started');
});

test('EXP-S01 references follow the sender, the receiver and the from operation of an expectation', async () => {
    const source = shop('send customer.panel.request(5); expect m.controller.cash.pay(10) from withdraw to m.dispenser.cash within 1ms;');
    const r = await valid(source);
    const refs = semanticIndex([r.model]).filter(x => !x.declaration);
    const at = (name: string) => refs.filter(x => x.symbol.name === name).map(x => r.doc.textDocument.offsetAt(x.range.start)).filter(o => o > source.indexOf('expect m.'));
    for (const name of ['controller', 'cash', 'pay', 'withdraw', 'dispenser'])
        assert.ok(at(name).length >= 1, name);
});

const composite = (defs: string, script: string) => `package P {
  port def Tick { provides event tick(n: int); }
  port def Go { provides event go(); }
  component def Src { port out: Tick; attribute n: int = 0; operation fire() { n = n + 1; send out.tick(n); } schedule { on every 1ms fire(); } }
  component def Sink { reversed port inp: Tick; attribute got: int = 0; operation take(n: int) { got = got + n; } schedule { on receive inp.tick(n) take(n); } }
  ${defs}
  component def Act { port go: Go; }
  component s: Sys; component act: Act;
  use case C of s { ${script} }
  connect (act.go, s.go);
  associate act to C;
}`;
const SYS = 'component def Sys { reversed port go: Go; operation g() {} schedule { on receive go.go() g(); }';

test('review S1 a forwarded boundary port is no sender: SW2030 names the port that sends; that port meets the expectation', async () => {
    const defs = `component def Inner { port out: Tick; component src: Src; connect (src.out, out); }
  ${SYS} component inner: Inner; component sink: Sink; connect (inner.out, sink.inp); }`;
    const bad = await parse(composite(defs, 'expect s.inner.out.tick(1) to s.sink within 2ms;'));
    assert.deepEqual(bad.errors.map(e => [e.code, e.message]), [['SW2030', "s.inner.'out' forwards tick from s.inner.src.'out', which sends it: name that port, as s.inner.src.'out'.tick (EXP-D04)."]]);
    const r = await valid(composite(defs, 'expect s.inner.src.out.tick(1) from fire to s.sink within 2ms;'));
    const result = runCase([r.model], 'P::C', { untilNs: 10_000_000 });
    assert.equal(result.result, 'pass');
});

test('review S7 a composite receiver, or its boundary port, takes the message its boundary forwards inside', async () => {
    const defs = `component def Inner { reversed port inp: Tick; component sink: Sink; connect (inp, sink.inp); }
  ${SYS} component src: Src; component inner: Inner; connect (src.out, inner.inp); }`;
    for (const receiver of ['s.inner', 's.inner.inp', 's.inner.sink']) {
        const r = await valid(composite(defs, `expect s.src.out.tick(1) to ${receiver} within 2ms;`));
        const result = runCase([r.model], 'P::C', { untilNs: 10_000_000 });
        assert.equal(result.result, 'pass', receiver);
        assert.deepEqual(result.run!.trace.filter(t => t.kind === 'expect').map(t => t.targetPort), ['s.inner.sink.inp']);
    }
});

test('review S4 a part family named without its index in an expectation says it takes a literal index; nothing is missing', async () => {
    const defs = `${SYS} component src: Src[2]; component a: Sink; connect (src.out, a.inp); }`;
    const sender = await parse(composite(defs, 'expect s.src.out.tick(1) to s.a;'));
    assert.deepEqual(sender.errors.map(e => [e.code, e.message, (e.data as { missing?: string } | undefined)?.missing]), [['SW2002', 's.src is a part family of 2 and takes a literal index, as s.src[0] (EXP-D02).', undefined]]);
    const receiver = await parse(composite(`${SYS} component src: Src[2]; component a: Sink; connect (src.out, a.inp); }`, 'expect s.a.inp.tick(1) to s.src;'));
    assert.ok(receiver.errors.every(e => !(e.data as { missing?: string } | undefined)?.missing));
});

test('EXP-R02 (approver ruling X3) the window starts by instant: the reviewer\'s Sensor case has one verdict unplaced, with one more step and on a Task', async () => {
    const sensor = (tick: string, placed: boolean) => `package X {${placed ? '\n  import Swaml::Platform;\n  import Swaml::Os;' : ''}
  port def V { provides event v(n: int); }
  port def Cmd { provides event go(); }
  component def Sensor { port out: V; attribute n: int = 0; operation tick() { ${tick} } schedule { on every 10ms tick(); } }
  component def K { reversed port inp: V; attribute got: int = 0; operation take(n: int) { got = n; } schedule { on receive inp.v(n) take(n); } }
  component def Sys { reversed port cmd: Cmd; attribute gone: bool = false; operation went() { gone = true; } schedule { on receive cmd.go() went(); }
    component s: Sensor; component k: K; connect (s.out, k.inp); }
  component def Tester { port cmd: Cmd; }
  component sys: Sys; component tester: Tester;
  connect (tester.cmd, sys.cmd);
  ${placed ? 'component def Ecu specializes Node { component t1: Task { redefines const attribute kind: TaskKind = TaskKind.extended; redefines const attribute priority: uint = 10; } }\n  component ecu: Ecu;\n  deployment D of sys on ecu { deploy on t1; }' : ''}
  use case Probe of sys { wait 10ms; send tester.cmd.go(); expect sys.s.out.v(1) to sys.k; }
  associate tester to Probe;
}`;
    const verdicts: string[] = [];
    for (const [tick, placed] of [['n = n + 1; send out.v(n);', false], ['n = n + 1; n = n + 0; send out.v(n);', false], ['n = n + 1; send out.v(n);', true]] as const) {
        const r = await valid(sensor(tick, placed));
        const result = runCase([r.model], 'X::Probe', { untilNs: 50_000_000 });
        verdicts.push(`${result.result} ${result.message ?? ''}`.trim());
    }
    assert.deepEqual(verdicts, ['pass', 'pass', 'pass']);
});

test('EXP-R02 (approver ruling) inside a receive handler of the script the window starts no earlier than the handler', async () => {
    const bell = (script: string) => `package H {
  port def Tick { provides event tick(n: int); }
  port def Note { provides event note(); }
  component def Src { port out: Tick; port bell: Note; attribute n: int = 0;
    operation fire() { n = n + 1; send out.tick(n); if (n == 3) { send bell.note(); } }
    schedule { on every 1ms fire(); } }
  component def Sink { reversed port inp: Tick; attribute got: int = 0; operation take(n: int) { got = n; } schedule { on receive inp.tick(n) take(n); } }
  component def Sys { port bell: Note; component src: Src; component sink: Sink; connect (src.out, sink.inp); connect (src.bell, bell); }
  component def Act { reversed port bell: Note; }
  component s: Sys; component act: Act;
  connect (s.bell, act.bell);
  use case C of s { ${script} }
  associate act to C;
}`;
    const run = async (script: string) => { const r = await valid(bell(script)); return runCase([r.model], 'H::C', { untilNs: 20_000_000 }); };
    // note is sent at 3 ms: tick(2) at 2 ms is stale inside the handler, tick(3) of its instant counts.
    const inside = await run('on receive act.bell.note() { expect s.src.out.tick(2) to s.sink; }');
    assert.equal(inside.message, 'Expectation not met: expect s.src.out.tick(2) to s.sink: the nearest was s.src.out.tick(2) to s.sink.inp, sent at 2000000ns in an instant before the receive handler started');
    assert.equal((await run('on receive act.bell.note() { expect s.src.out.tick(3) to s.sink; }')).result, 'pass');
    // After the handler the window starts at the receive statement, so what was sent while it waited counts.
    assert.equal((await run('on receive act.bell.note() { } expect s.src.out.tick(2) to s.sink;')).result, 'pass');
});

// Approver ruling X4 (review round 3 F1): the messages of one instant are assigned to the expectations met in it, not
// taken in offer order. op1 sends o.a(1) and op2 sends o.a(2), both at 10 ms, released by t1 and t2.
const pair = (script: string, decl = 'component t1: Trig; component t2: Trig;', hi?: string[]) => `package P {${hi ? '\n  import Swaml::Platform;\n  import Swaml::Os;' : ''}
  port def A { provides event a(n: int); }
  port def K { provides event go(); }
  component def Trig { port out: K; operation t() { send out.go(); } schedule { on every 10ms t(); } }
  component def X { port o: A; reversed port k1: K; reversed port k2: K;
    operation op1() { send o.a(1); } operation op2() { send o.a(2); }
    schedule { on receive k1.go() op1(); on receive k2.go() op2(); } }
  component def Sink { reversed port i: A; attribute n: uint = 0; operation t() { n = n + 1; } schedule { on receive i.a(v) t(); } }
  component def S { ${decl} component x: X; component sink: Sink;
    connect (t1.out, x.k1); connect (t2.out, x.k2); connect (x.o, sink.i); }
  component s: S;
  ${hi ? `component def Ecu specializes Node {
    component hi: Task { redefines const attribute kind: TaskKind = TaskKind.extended; redefines const attribute priority: uint = 10; }
    component lo: Task { redefines const attribute kind: TaskKind = TaskKind.extended; redefines const attribute priority: uint = 1; } }
  component ecu: Ecu;
  deployment D of s on ecu { ${['t1', 't2', 'x.op1', 'x.op2'].map(x => `deploy ${x} on ${hi.includes(x) ? 'hi' : 'lo'};`).join(' ')} deploy sink on lo; }` : ''}
  use case C of s { ${script} }
}`;
/** The verdict and the expect observations, each named message replaced by its content: sending statement and target. */
const assigned = async (source: string) => {
    const r = await valid(source);
    const result = runCase([r.model], 'P::C', { untilNs: 30_000_000 });
    const trace = result.run?.trace ?? [];
    const content = (id: unknown) => { const o = trace.find(t => t.kind === 'offer' && t.message === id); return o ? `${String(o.source)} ${String(o.targetPort)}` : String(id); };
    return [`${result.result} ${result.message ?? ''}`.trim(), ...trace.filter(t => t.kind === 'expect').map(t => `${String(t.result)} ${content(t.message)} ${String(t.offeredNs)}`)];
};
const orders = (script: string) => [pair(script), pair(script, 'component t2: Trig; component t1: Trig;'), pair(script, undefined, ['t1', 'x.op1']), pair(script, undefined, ['t2', 'x.op2'])];

test('EXP-R02 EXP-T01 (approver ruling X4) one verdict and the same expect observations, by content, in both declaration orders and both placements', async () => {
    for (const script of ['wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a(2) to s.sink;', 'wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a from op2 to s.sink;', 'expect s.x.o.a to s.sink within 10ms; expect s.x.o.a from op2 to s.sink;', 'wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a to s.sink;']) {
        const all = await Promise.all(orders(script).map(assigned));
        for (const each of all.slice(1))
            assert.deepEqual(each, all[0], script);
        assert.equal(all[0][0], 'pass', script);
    }
    // The canonical assignment: in the order they were met, each takes the first message by target, values, operations
    // and sending statement that leaves one for the rest.
    assert.deepEqual(await assigned(pair('wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a to s.sink;', 'component t2: Trig; component t1: Trig;')), ['pass', 'met P::X.op1/0 s.sink.i 10000000', 'met P::X.op2/0 s.sink.i 10000000']);
    assert.deepEqual(await assigned(pair('wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a(1) to s.sink;')), ['pass', 'met P::X.op2/0 s.sink.i 10000000', 'met P::X.op1/0 s.sink.i 10000000']);
});
test('EXP-R02 (approver ruling X4) expect a; expect a(1); passes with a(1) and a(2) in one instant; a met expectation stays met', async () => {
    for (const source of orders('wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a(1) to s.sink;'))
        assert.equal((await assigned(source))[0], 'pass');
    // The first is met once a message exists for it; a third that finds no message left fails by itself.
    for (const source of orders('wait 10ms; expect s.x.o.a to s.sink; expect s.x.o.a(1) to s.sink; expect s.x.o.a to s.sink;')) {
        const [verdict, first, second, third] = await assigned(source);
        // The nearest message of one instant is the first in key order, never the last offered (review round 4).
        assert.equal(verdict, 'fail Expectation not met: expect s.x.o.a to s.sink: the nearest was s.x.o.a(1) to s.sink.i, sent at 10000000ns and met an earlier expectation');
        assert.deepEqual([first, second, third.split(' ')[0]], ['met P::X.op2/0 s.sink.i 10000000', 'met P::X.op1/0 s.sink.i 10000000', 'missed']);
    }
});
test('EXP-R02 (approver ruling X4) two expectations and one matching message in the instant: the second fails, or waits with within', async () => {
    const fails = await assigned(pair('wait 10ms; expect s.x.o.a(1) to s.sink; expect s.x.o.a(1) to s.sink;'));
    assert.equal(fails[0], 'fail Expectation not met: expect s.x.o.a(1) to s.sink: the nearest was s.x.o.a(1) to s.sink.i, sent at 10000000ns and met an earlier expectation');
    assert.deepEqual(await assigned(pair('wait 10ms; expect s.x.o.a(1) to s.sink; expect s.x.o.a(1) to s.sink within 10ms;')), ['pass', 'met P::X.op1/0 s.sink.i 10000000', 'met P::X.op1/0 s.sink.i 20000000']);
});
test('EXP-R02 (approver ruling X4) the assignment stays fast with thousands of messages in one instant', async () => {
    const source = `package Q {
  port def A { provides attribute a: int = 0; }
  component def X { port o: A; operation burst() { for (var i: int = 0; i < 2000; i = i + 1) { send o.a(i); } } schedule { on every 10ms burst(); } }
  component def Sink { reversed port i: A; attribute last: int = 0; operation look() { last = i.a; } schedule { on every 10ms look(); } }
  component def S { component x: X; component sink: Sink; connect (x.o, sink.i); }
  component s: S;
  use case C of s {
    wait 10ms;
    for (var i: int = 0; i < 300; i = i + 1) { expect s.x.o.a to s.sink; }
    for (var i: int = 0; i < 300; i = i + 1) { expect s.x.o.a(i) to s.sink; }
    for (var i: int = 0; i < 300; i = i + 1) { expect s.x.o.a(1999 - i) to s.sink; }
  }
}`;
    const r = await valid(source);
    const started = performance.now();
    const result = runCase([r.model], 'Q::C', { untilNs: 15_000_000, maxSteps: 10_000_000 });
    const ms = performance.now() - started;
    assert.equal(result.result, 'pass', result.message);
    assert.equal((result.run?.trace ?? []).filter(t => t.kind === 'expect' && t.result === 'met').length, 900);
    assert.ok(ms < 20_000, `${Math.round(ms)} ms`);
});

test('EXP-R01 (review round 3) a send in a part of a parallel of a called operation is sent while that operation and its caller run', async () => {
    const source = (from: string) => `package P {
  port def A { provides event a(n: int); }
  component def X { port o: A; attribute k: int = 0;
    operation helper() { parallel { send o.a(1); } { k = 1; } }
    operation go() { helper(); }
    schedule { on every 10ms go(); } }
  component def Sink { reversed port i: A; attribute n: int = 0; operation t(v: int) { n = v; } schedule { on receive i.a(v) t(v); } }
  component def S { component x: X; component sink: Sink; connect (x.o, sink.i); }
  component s: S;
  use case C of s { expect s.x.o.a(1) from ${from} to s.sink within 10ms; }
}`;
    const nested = source('go').replace('operation go() { helper(); }', 'operation go() { operation inner() { send o.a(1); } }');
    assert.ok((await valid(nested)).warnings.some(d => d.code === 'SW2031'));
    assert.ok(!(await valid(nested.replace('send o.a(1); } }', 'send o.a(1); } inner(); }'))).warnings.some(d => d.code === 'SW2031'));
    // EXP-R05: the script can finish before another activation fails in the same instant.
    const late = await valid(source('go').replace('operation go() { helper(); }',
        'operation go() { send o.a(1); var n: int = 0; while (n < 500) { n = n + 1; } fail "late"; }'));
    const limited = runCase([late.model], 'P::C', { untilNs: 30_000_000, maxSteps: 80 });
    assert.deepEqual([limited.result, limited.reason, limited.message], ['inconclusive', 'limit', 'The step limit came before the final instant completed.']);
    assert.equal(runCase([late.model], 'P::C', { untilNs: 30_000_000, maxSteps: 10000 }).reason, 'run-failure');
    for (const from of ['helper', 'go']) {
        const r = await valid(source(from));
        assert.equal(runCase([r.model], 'P::C', { untilNs: 30_000_000 }).result, 'pass', from);
    }
});
test('EXP-D05 (review round 3) a subject beyond the reference limits is SW2013 only, and resolving an expectation stays linear in a port family', async () => {
    // Each element is owned by the read with a name index (PRT-S08), so the only problem is the size.
    const families = (n: number) => `${Array.from({ length: n }, (_, i) => `optional reversed port p${i}: B[10000];`).join(' ')} attribute seen: int = 0; operation look() { var k: int = 0; seen = ${Array.from({ length: n }, (_, i) => `p${i}[k].v`).join(' + ')}; } schedule { on every 10ms look(); }`;
    const source = (extra: string) => `package P {
  port def A { provides event a(); } port def B { provides attribute v: int = 0; }
  component def X { port o: A; operation go() { send o.a(); } schedule { on every 10ms go(); } }
  component def Sink { reversed port i: A; attribute n: int = 0; operation t() { n = n + 1; } schedule { on receive i.a() t(); } }
  component def S { component x: X; component sink: Sink; connect (x.o, sink.i); ${extra} }
  component s: S;
  use case C of s { expect s.x.o.a() from go to s.sink within 10ms; }
}`;
    await valid(source(families(10)));
    const over = await parse(source(families(11)));
    assert.deepEqual((over.doc.diagnostics ?? []).filter(d => d.severity === 1).map(d => d.code), ['SW2013']);
    // One sender reaching every element of a family of 2000, in a subject of 2000 more occurrences.
    const wide = `package W {
  port def A { provides event a(); }
  component def X { port o: A; operation go() { send o.a(); } schedule { on every 10ms go(); } }
  component def Sink { optional reversed port inp: A[2000]; attribute n: int = 0; operation t() { n = n + 1; } schedule { on receive inp[k].a() t(); } }
  component def F { attribute z: int = 0; }
  component def S { component x: X; component sink: Sink; component filler: F[2000]; connect (x.o, sink.inp); }
  component s: S;
  use case C of s { expect s.x.o.a() to s.sink within 10ms; }
}`;
    const r = await valid(wide);
    const n = r.model.packages[0].elements.find(a.isScenario)!.statements[0] as a.Expect;
    const started = performance.now();
    assert.equal(expectation(n).expectation?.targets.length, 2000);
    assert.ok(performance.now() - started < 2000, `${Math.round(performance.now() - started)} ms`);
});
test('EXP-R05 EXP-T01 (approver ruling X5) a case with expect ends the instant its script completes in; a case without expect stops at once, as in 0.4', async () => {
    // The script ends at 10 ms; op1's a(1) and op2's a(2) both belong to that instant, so the content is a(1) in every order.
    for (const source of orders('wait 10ms; expect s.x.o.a to s.sink;'))
        assert.deepEqual(await assigned(source), ['pass', 'met P::X.op1/0 s.sink.i 10000000']);
    // A failure later in the final instant fails the case in both orders.
    const failing = (script: string, decl?: string) => pair(script, decl).replace('operation op2() { send o.a(2); }', 'operation op2() { send o.a(2); fail "boom"; }');
    for (const decl of ['component t1: Trig; component t2: Trig;', 'component t2: Trig; component t1: Trig;'])
        assert.equal((await assigned(failing('wait 10ms; expect s.x.o.a(1) to s.sink;', decl)))[0], 'fail s.x.op2 failed: Failure (boom).', decl);
    // Without expect the run stops when the script completes: the case's completion is the last observation.
    for (const decl of ['component t1: Trig; component t2: Trig;', 'component t2: Trig; component t1: Trig;']) {
        const r = await valid(failing('wait 10ms;', decl));
        const result = runCase([r.model], 'P::C', { untilNs: 30_000_000 });
        assert.equal(result.result, 'pass');
        assert.deepEqual([result.run!.trace.at(-1)!.kind, result.run!.trace.at(-1)!.subject], ['complete', 'P::C']);
    }
});
