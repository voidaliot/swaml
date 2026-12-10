// swa.ml 3.2: a state that is never left makes what follows it unreachable (UNR-S01, UNR-D01, SW2022 warning), and the
// unreachable statements are exposed for tools (unreachableStatements).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as a from '../../src/language/generated/ast.js';
import { unreachableStatements, stateFallsThrough } from '../../src/language/semantic.js';
import { AstUtils } from 'langium';
import { parse } from './helpers.js';

const model = (run: string, entry = 'on start run();', extra = '') => `package U {
  component def C {
    attribute temp: uint = 0;
    operation stop() { }
    operation operate() { }
    operation run() { ${run} }
    schedule { ${entry} }${extra}
  }
  component c: C;
}`;
const check = async (run: string, entry?: string) => {
    const r = await parse(model(run, entry));
    assert.deepEqual(r.errors.map(e => e.message), []);
    const op = AstUtils.streamAllContents(r.model).find((n): n is a.Operation => a.isOperation(n) && n.name === 'run')!;
    return { warnings: r.warnings.filter(w => w.code === 'SW2022'), runs: unreachableStatements(op), text: (n: { $cstNode?: { text: string } }) => n.$cstNode!.text.split('\n')[0] };
};

test('UNR-D01 the owner example: one warning at the first unreachable statement, and both statements are unreachable', async () => {
    const r = await check('state Heating { after 10s { stop(); } } if (temp > 90) { operate(); } state idle { }');
    assert.deepEqual(r.warnings.map(w => w.message), ['Nothing after state Heating is reached: Heating is never left.']);
    assert.equal(r.warnings[0].range.start.character, model('state Heating { after 10s { stop(); } } if').split(String.fromCharCode(10))[5].lastIndexOf('if'));
    assert.deepEqual(r.runs.map(x => [x.state.name, x.statements.map(r.text)]), [['Heating', ['if (temp > 90) { operate(); }', 'state idle { }']]]);
});

test('UNR-S01 a final state with nothing after it, and a state that exits, get no warning', async () => {
    assert.deepEqual((await check('operate(); state idle { }')).warnings, []);
    assert.deepEqual((await check('state waiting { after 1ms exit; } operate(); state idle { }')).warnings, []);
    assert.deepEqual((await check('state waiting { if (temp > 1) exit; } operate(); state idle { }')).warnings, []);
});

test('UNR-S01 a to reaching a later state rescues it; the statements before it stay unreachable', async () => {
    const r = await check('state Heating { after 10s to idle; } operate(); state idle { }');
    assert.deepEqual(r.runs.map(x => x.statements.map(r.text)), [['operate();']]);
    assert.equal(r.warnings.length, 1);
    assert.deepEqual((await check('state Heating { after 10s to idle; } state idle { }')).warnings, []);
});

test('UNR-S01 a to written in the unreachable part itself does not make it reachable; a to into an inner state reaches its parent', async () => {
    const self = await check('state Heating { after 1ms { stop(); } } state idle { after 1ms to idle; } state other { after 1ms to idle; }');
    assert.deepEqual(self.runs.map(x => x.statements.length), [2]);
    const inner = await check('state Heating { after 1ms to b; } state parent { state a { } state b { } }');
    // b is reached by the jump, and parent with it; a is reached as parent's first inner state and nothing after it is unreached.
    assert.deepEqual(inner.runs, []);
    const stillStuck = await check('state Heating { after 1ms to b; } operate(); state parent { state a { } state b { } }');
    assert.deepEqual(stillStuck.runs.map(x => [x.state.name, x.statements.map(stillStuck.text)]), [['Heating', ['operate();']]]);
});

test('UNR-S01 nested states: an exit of the last inner state leaves the parent; one that only moves to the next inner state does not', async () => {
    assert.deepEqual((await check('state parent { state a { after 1ms exit; } state b { after 1ms exit; } } operate();')).warnings, []);
    const stuck = await check('state parent { state a { after 1ms exit; } state b { after 1ms { stop(); } } } operate();');
    assert.deepEqual(stuck.runs.map(x => [x.state.name, x.statements.map(stuck.text)]), [['parent', ['operate();']]]);
    const innerStuck = await check('state parent { state a { after 1ms { stop(); } } state b { after 1ms exit; } } operate();');
    assert.deepEqual(innerStuck.runs.map(x => [x.state.name, x.statements.map(innerStuck.text)]), [['parent', ['operate();']], ['a', ['state b { after 1ms exit; }']]]);
    assert.equal(innerStuck.warnings.length, 2);
});

test('UNR-S01 parallel parts: a state that holds a parallel may be left when its parts end; a never-left state inside a part blocks the rest of the part', async () => {
    assert.deepEqual((await check('state both { parallel { operate(); } { stop(); } } operate();')).warnings, []);
    const part = await check('parallel { state a { after 1ms { stop(); } } operate(); } { stop(); } operate();');
    assert.deepEqual(part.runs.map(x => [x.state.name, x.statements.map(part.text)]), [['a', ['operate();']]]);
    assert.ok(stateFallsThrough(AstUtils.streamAllContents((await parse(model('state both { parallel { operate(); } { stop(); } }'))).model).find(a.isStateStep)!));
});

test('UNR-S01 periodic machines: a state that is never left blocks the states after it', async () => {
    const r = await check('state counting { operate(); } state done { }', 'on every 10ms run();');
    assert.deepEqual(r.runs.map(x => [x.state.name, x.statements.map(r.text)]), [['counting', ['state done { }']]]);
    assert.equal(r.warnings.length, 1);
    assert.deepEqual((await check('state counting { if (temp > 3) to done; } state done { }', 'on every 10ms run();')).warnings, []);
});

test('UNR-S01 a state inside an if branch blocks only what follows it in that branch; nested operations are analysed on their own', async () => {
    const r = await check('if (temp > 1) { state a { after 1ms { stop(); } } operate(); } stop(); state idle { }');
    assert.deepEqual(r.runs.map(x => x.statements.map(r.text)), [['operate();']]);
    assert.deepEqual((await check('operation helper() { operate(); } helper(); state idle { }')).warnings, []);
});

test('review round 3: a state left only by to says so; many states in a row are analysed in one pass per jump', async () => {
    const r = await check('state Heating { after 10s to idle; } operate(); state idle { }');
    assert.deepEqual(r.warnings.map(w => w.message), ['Nothing after state Heating is reached: Heating is left only by to, never by exit.']);
    assert.equal(r.runs[0].leftBy, 'to');
    const many = Array.from({ length: 800 }, (_, i) => `state s${i} { after 1ms exit; }`).join(' ');
    const start = performance.now();
    assert.deepEqual((await check(many + ' state last { after 1ms { stop(); } } operate();')).runs.map(x => x.state.name), ['last']);
    assert.ok(performance.now() - start < 3000, `took ${performance.now() - start} ms`);
});

test('a state with nothing to look at rests (0.4, SIF-R01, issue #77): only on entry, only on exit, both, or empty; what follows gets SW2022', async () => {
    for (const run of ['state A { on entry { operate(); } } stop(); state Done { }', 'state A { on exit { operate(); } } stop();', 'state A { on entry { operate(); } on exit { stop(); } } stop();', 'state A { } stop();']) {
        const r = await check(run);
        assert.deepEqual(r.warnings.map(w => w.message), ['Nothing after state A is reached: A is never left.'], run);
        assert.deepEqual(r.runs.map(x => [x.state.name, x.statements.map(r.text)]), [['A', run.slice(run.indexOf('} stop();') + 2).split(/(?<=;) (?=state)/u).map(t => t.trim())]], run);
    }
    // A parent with nothing to look at rests in its first inner state when that one has nothing to look at either.
    const parent = await check('state parent { state a { } state b { on entry { stop(); } } } operate();');
    assert.deepEqual(parent.runs.map(x => [x.state.name, x.statements.map(parent.text)]), [['parent', ['operate();']], ['a', ['state b { on entry { stop(); } }']]]);
    assert.ok(!stateFallsThrough(AstUtils.streamAllContents((await parse(model('state A { on entry { operate(); } }'))).model).find(a.isStateStep)!));
    // Written with exit;, as swaml migrate writes a 3.2 named step, the state goes on as in 3.2: no warning.
    for (const run of ['state A { on entry { operate(); } exit; } stop(); state Done { exit; }', 'state A { on exit { operate(); } exit; } stop();', 'state A { exit; } stop();', 'state parent { state a { exit; } state b { on entry { stop(); } exit; } } operate();']) {
        const r = await check(run);
        assert.deepEqual([r.warnings.map(w => w.message), r.runs.length], [[], 0], run);
    }
    // A parent with something to look at makes its inner states wait (SIF-R11): an empty inner state then blocks the next one.
    const waits = await check('state parent { after 1ms exit; state a { } state b { stop(); } } operate();');
    assert.deepEqual(waits.runs.map(x => [x.state.name, x.statements.map(waits.text)]), [['a', ['state b { stop(); }']]]);
});
