import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateFile, migrateTo0_4 } from '../../src/migrate/index.js';
import { inlineCounts, removedForms } from '../../src/language/swaml-document-builder.js';
import { valid, run } from './helpers.js';

test('VEW-M01 removes the retired import even in a file without view declarations', async () => {
    const migration = await migrateFile('package P { import Swaml::Views; component C {} }');
    assert.equal(migration.removedViews?.[0].kind, 'import');
    await valid(migration.text!);
});

test('KWR-S02 migration retains comments and infers array members on either side of equality', async () => {
    const source = `package Test {
      datatype T { x: int; }
      component Demo {
        attribute r: T[1] = [record /* retained */ T { x = 1; }];
        operation go() returns // result
          void { assert r == [record T { x = 1; }]; assert [record T { x = 2; }] != r; }
        schedule { on start go(); }
      }
    }`;
    const loop = await migrateTo0_4('package Test { component Demo { operation go() { while (false, 5 // limit\n times) { } } } }');
    assert.ok(loop.text?.includes('5 // limit\n)'));
    await valid(loop.text!);
    const peers = new Map();
    const m = await migrateTo0_4(source, ['package Other {}'], { peers });
    assert.equal(peers.size, 0);
    assert.ok(m.text?.includes('/* retained */') && m.text.includes('// result\n'));
    await valid(m.text!);
    assert.equal((await run(m.text!)).status, 'quiescent');
    const [count] = inlineCounts("component 'Wheel control'[2] { }");
    assert.equal(count.name, "'Wheel control'");
    assert.ok(count.message.includes("component 'Wheel control': Def[2]"));
    assert.deepEqual(removedForms("attribute 'record T { value': int = 0;"), []);
    assert.deepEqual(removedForms("record 'my T' { x = 1; }").map(f => f.form), ['record']);
});

test('SIF-R05 an exact expiry tie needs an explicit decision before migration', async () => {
    const source = `package Test {
      port def Line { provides event stop(value: int); }
      component def Sender { port output: Line; operation go() { wait 8ms; publish output.stop(7); } schedule { on start go(); } }
      component def Receiver { reversed port input: Line; attribute x: int = 0;
        operation work() { interruptible /* start */ { wait 8ms; x = 99; } /* end */ on receive input.stop(value) { x = value; } }
        schedule { on start work(); } }
      component Demo { component sender: Sender; component receiver: Receiver; connect (sender.output, receiver.input); }
    }`;
    const blocked = await migrateTo0_4(source);
    assert.equal(blocked.text, undefined);
    assert.match(blocked.refused[0].reason, /exactly when a wait expires/);
    const accepted = await migrateTo0_4(source, [], { allowTimerTies: true });
    assert.ok(accepted.text?.includes('/* start */') && accepted.text.includes('/* end */'));
    assert.match(accepted.regions[0].note!, /timer now wins/);
    const result = await run(accepted.text!);
    assert.equal(result.stores['Demo.receiver'].x, 99);
    assert.ok(result.trace.some(e => e.kind === 'write' && e.timeNs === 8000000));
});
