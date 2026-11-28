// swa.ml 3.2: the static rule UNR-S01 (unreachableStatements, SW2022) agrees with the run (SIF-R01, SIF-R09, SIF-R11,
// SIF-R14, SIF-R16, PAR-R02, PAR-R04). Every case is analysed and run: a statement the analysis calls unreachable is never
// reached by the run (no observation from it or from inside it, no arrival at a state inside it), and the markers x = N;
// the run does reach are exactly those the case lists. A state with nothing to look at (only on entry and on exit, or
// empty, at its own level and in every parent around it) is a named step: the flow runs its on entry and its on exit and
// goes on with the next statement, so what follows it is reached.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AstUtils, type AstNode } from 'langium';
import * as a from '../../src/language/generated/ast.js';
import { isNamedStep, statementIdentity, unreachableStatements } from '../../src/language/semantic.js';
import { simulate } from '../../src/simulation/simulator.js';
import { parse } from './helpers.js';

/** A controller c whose run is body, released by entry, and a driver d that runs script; port p has the events k() and n() the body names. */
const model = (body: string, entry: string, script: string) => {
    const events = ['k', 'n'].filter(m => body.includes(`p.${m}(`));
    return `package Agree {
  ${events.length ? `port def P { ${events.map(m => `requires event ${m}();`).join(' ')} }` : ''}
  component def Controller {
    ${events.length ? 'port p: P;' : ''}
    attribute x: uint = 0;
    attribute go: bool = false;
    operation run() { ${body} }
    schedule { ${entry} }
  }
  component def Driver {
    ${events.length ? 'reversed port p: P;' : ''}
    operation emitAll() { ${events.map(m => `publish p.${m}();`).join(' ')} }
    operation script() { ${script} }
    schedule { on start script(); }
  }
  component c: Controller;
  component d: Driver;
  ${events.length ? 'connect (c.p, d.p);' : ''}
}`;
};

type Case = {
    name: string;
    body: string;
    /** The markers x = N; the run reaches. */
    reached: number[];
    /** The markers the analysis calls unreachable (always among those the run does not reach). */
    unreachable: number[];
    periodic?: boolean;
    script?: string;
};
const cases: Case[] = [
    // The defect: a state with only on entry, only on exit, both or nothing falls through at run time (SIF-R01).
    { name: 'empty state', body: 'state A { } x = 1; state Done { }', reached: [1], unreachable: [] },
    { name: 'entry only (the reported example)', body: 'state A { on entry { x = 1; } } x = 2; state Done { }', reached: [1, 2], unreachable: [] },
    { name: 'exit only', body: 'state A { on exit { x = 1; } } x = 2; state B { on exit { x = 3; } } x = 4;', reached: [1, 2, 3, 4], unreachable: [] },
    { name: 'entry and exit', body: 'state A { on entry { x = 1; } on exit { x = 2; } } x = 3;', reached: [1, 2, 3], unreachable: [] },
    { name: 'end states with only on entry before return (vehicle OTA shape)', body: 'state Busy { after 1ms exit; } state Done { on entry { x = 1; } } x = 2; return;', reached: [1, 2], unreachable: [] },
    { name: 'a jump into a named step goes on after it', body: 'state A { after 1ms to B; } x = 1; state B { on entry { x = 2; } } x = 3;', reached: [2, 3], unreachable: [1] },
    // A state whose items are plain statements makes its arrival look, runs them and waits (SIF-R01): never left.
    { name: 'plain statements only', body: 'state A { x = 1; } x = 2;', reached: [1], unreachable: [2] },
    { name: 'plain statements and a var', body: 'state A { var v: uint = 1; x = v; } x = 2;', reached: [1], unreachable: [2] },
    // An exit that may be taken counts as leaving, even when the run never takes it (conservative).
    { name: 'a guarded exit the run never takes', body: 'state A { x = 1; if (go) exit; } x = 2;', reached: [1], unreachable: [] },
    // Event lines wait (SIF-R05).
    { name: 'a timer line without a leave', body: 'state A { after 1ms { x = 1; } } x = 2;', reached: [1], unreachable: [2] },
    { name: 'a receive line without a leave', body: 'state A { on receive p.k() { x = 1; } } x = 2;', reached: [1], unreachable: [2], script: 'wait 1ms; publish p.k();' },
    { name: 'a receive line that leaves', body: 'state A { on receive p.k() exit; } x = 1;', reached: [1], unreachable: [], script: 'wait 1ms; publish p.k();' },
    // Parents (SIF-R11): inner named steps cascade out of a parent with nothing to look at.
    { name: 'parent whose inner states all fall through', body: 'state P { state a { } state b { on entry { x = 1; } } } x = 2;', reached: [1, 2], unreachable: [] },
    { name: 'parent with on entry and on exit, inner states fall through', body: 'state P { on entry { x = 1; } on exit { x = 2; } state a { on exit { x = 3; } } state b { } } x = 4;', reached: [1, 2, 3, 4], unreachable: [] },
    { name: 'nested parents fall through', body: 'state P { state Q { state a { } } state b { on entry { x = 1; } } } x = 2;', reached: [1, 2], unreachable: [] },
    { name: 'an inner named step before a waiting one', body: 'state P { state a { } state b { after 1ms { x = 1; } } } x = 2;', reached: [1], unreachable: [2] },
    { name: 'a waiting inner state before an exiting one', body: 'state P { state a { after 1ms { x = 1; } } state b { after 1ms exit; } } x = 2;', reached: [1], unreachable: [2] },
    { name: 'a parent with items makes an empty inner state wait', body: 'state P { after 5ms { x = 1; } state a { } state b { x = 2; } } x = 3;', reached: [1], unreachable: [2, 3] },
    { name: 'a parent that exits leaves its waiting inner state', body: 'state P { after 1ms exit; state a { } state b { x = 1; } } x = 2;', reached: [2], unreachable: [1] },
    { name: 'a jump into an inner named step cascades out', body: 'state A { after 1ms to b; } x = 1; state P { state a { after 1ms { x = 2; } } state b { on entry { x = 3; } } } x = 4;', reached: [3, 4], unreachable: [1] },
    // Parallel parts (PAR-R01 to PAR-R04): a part's states look at the part's levels only.
    { name: 'named steps in parts of a parallel in the flow', body: 'parallel { state a { } x = 1; } { state b { on entry { x = 2; } } x = 3; } x = 4;', reached: [1, 2, 3, 4], unreachable: [] },
    { name: 'a waiting state in a part', body: 'parallel { state a { after 1ms { x = 1; } } x = 2; } { x = 3; } x = 4;', reached: [1, 3], unreachable: [2] },
    { name: 'a state whose parts end', body: 'state S { parallel { state a { } x = 1; } { x = 2; } } x = 3;', reached: [1, 2, 3], unreachable: [] },
    { name: 'a state with items whose parts hold named steps', body: 'state S { after 50ms { x = 9; } parallel { state a { } x = 1; } { x = 2; } } x = 3;', reached: [1, 2, 3], unreachable: [] },
    // Periodic machines (SIF-R14, SIF-R16): a named step is left in the same release, or held to the next one.
    { name: 'periodic: named steps go on, a waiting state blocks', periodic: true, body: 'state A { on entry { x = 1; } } x = 2; state B { } x = 3; state C { after 3ms { x = 4; } } x = 5;', reached: [1, 2, 3, 4], unreachable: [5] },
    { name: 'periodic: a named step in a loop pulses once per release', periodic: true, body: 'while (true) { state pulse { on entry { x = 1; } } }', reached: [1], unreachable: [] },
    { name: 'periodic: plain statements only', periodic: true, body: 'state A { x = 1; } x = 2;', reached: [1], unreachable: [2] },
];

const markers = (n: AstNode): Map<number, AstNode> => new Map(AstUtils.streamAst(n).filter(a.isAssign).toArray()
    .map(s => [Number(s.value.$cstNode?.text), s] as const).filter(([v]) => Number.isInteger(v)));

for (const c of cases)
    test(`UNR-S01 agrees with the run: ${c.name}`, async () => {
        const r = await parse(model(c.body, c.periodic ? 'on every 1ms run();' : 'on start run();', c.script ?? ''));
        assert.deepEqual(r.errors.map(e => e.message), [], 'model is valid');
        const op = AstUtils.streamAllContents(r.model).find((n): n is a.Operation => a.isOperation(n) && n.name === 'run')!;
        const runs = unreachableStatements(op), dead = runs.flatMap(x => x.statements);
        const result = simulate([r.model], 'Agree', { untilNs: 20_000_000, maxSteps: 200000 });
        assert.ok(!result.trace.some(e => e.kind === 'failure' || e.kind === 'violation'), JSON.stringify(result.trace.filter(e => e.kind === 'failure' || e.kind === 'violation')));
        const trace = result.trace as { kind: string; subject: string; source?: string; state?: string; value?: unknown }[];
        // Soundness: nothing the analysis calls unreachable is reached by the run.
        for (const u of dead) {
            const id = statementIdentity(u)!, states = new Set(AstUtils.streamAst(u).filter(a.isStateStep).map(s => s.name).toArray());
            const hit = trace.find(e => e.subject.startsWith('c.') && (e.source === id || e.source?.startsWith(id + '/') || e.kind === 'state' && states.has(e.state!)));
            assert.equal(hit, undefined, `${u.$cstNode?.text} is called unreachable but the run reached it: ${JSON.stringify(hit)}`);
        }
        const written = new Set(trace.filter(e => e.kind === 'write' && e.subject === 'c.x').map(e => e.value as number));
        assert.deepEqual([...written].sort(), [...c.reached].sort(), 'markers the run reaches');
        const all = markers(op), unreached = [...all.keys()].filter(v => dead.some(u => AstUtils.streamAst(u).some(n => n === all.get(v))));
        assert.deepEqual(unreached.sort(), [...c.unreachable].sort(), 'markers the analysis calls unreachable');
        for (const v of unreached)
            assert.ok(!written.has(v));
        // The validator's warning is the same analysis: one SW2022 per run.
        assert.equal(r.warnings.filter(w => w.code === 'SW2022').length, runs.length);
    });

test('isNamedStep: nothing to look at at any level, no inner state, no parallel', async () => {
    const r = await parse(model('state A { on entry { x = 1; } on exit { x = 2; } } state B { x = 3; } state P { after 1ms exit; state c { } } state Q { state d { } } state S { parallel { x = 4; } { x = 5; } }', 'on start run();', ''));
    assert.deepEqual(r.errors.map(e => e.message), []);
    const named = AstUtils.streamAllContents(r.model).filter(a.isStateStep).map(s => [s.name, isNamedStep(s)] as const).toArray();
    assert.deepEqual(named, [['A', true], ['B', false], ['P', false], ['c', false], ['Q', false], ['d', true], ['S', false]]);
});
