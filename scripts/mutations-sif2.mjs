// States-in-flow mutation check, packages 2a to 5 (docs/proposals/STATES_IN_FLOW_PROPOSAL.md section 11): applies one
// mutation at a time, runs the suites of its package, records killed or survived, and restores the files byte for byte.
//
// Runtime mutations (packages 2a, 3, 4 and 5: ids A, C, D, E) edit the BUILD OUTPUT (out/src/simulation/simulator.js, and
// for D3 out/src/language/semantic.js) in place and run the states unit tests (every out/test/v2/states-*.test.js), then
// example cases and the current behavior baseline. Each anchor must occur
// exactly once. A3 and A4 ("look continuing after a leave", "on exit before the leave's block") are code mutations of
// several edits. Never run it beside other work on the same checkout (tests, probes, a watch build or a second copy of
// this script), which would see the mutated code. Run it in the foreground after `npm run build`, and rebuild if it is
// interrupted. It is not part of `npm run check`.
//
// Usage: node scripts/mutations-sif2.mjs [A1,B3,...] [--all]   (default: every mutation, stopping at the first suite that
// kills it; --all runs every suite; prints a Markdown table)
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIM = 'out/src/simulation/simulator.js', SEM = 'out/src/language/semantic.js';
const TIM = 'out/src/simulation/timing.js', PRJ = 'out/src/language/projection.js', VAL = 'out/src/language/swaml-validator.js';
const ONLY = process.argv.slice(2).find(a => !a.startsWith('--'))?.split(',');
/** [id, the plan's wording, file, anchor (exactly once), replacement] or [id, wording, file, [[anchor, replacement], …]] */
const MUTATIONS = [
    // Package 2a (section 11).
    ['A1', 'walk order reversed within a level', SIM, 'for (const item of stateItems(levels[level].state)) {', 'for (const item of [...stateItems(levels[level].state)].reverse()) {'],
    ['A2', 'a statement skipped at a message look', SIM, 'yield* this.statement(item, f, scope);', 'if (!input)\n                            yield* this.statement(item, f, scope);'],
    ['A3', 'look continuing after a leave (the first leave is remembered, the walk goes on to the last item)', SIM, [
        ['if (a.isExit(s) || a.isJump(s))\n            throw new LeaveSignal(s);', 'if (a.isExit(s) || a.isJump(s)) {\n            f.mutantLeave ??= { node: s, level: f.mutantLevel };\n            return voidValue();\n        }'],
        ['for (level = from; level < levels.length; level++) {\n', 'for (level = from; level < levels.length; level++) {\n                f.mutantLevel = level;\n'],
        ['return left ? { node: left, level } :', 'if (!left && f.mutantLeave) {\n            left = f.mutantLeave.node;\n            level = f.mutantLeave.level;\n        }\n        f.mutantLeave = undefined;\n        return left ? { node: left, level } :'],
    ]],
    ['A4', "on exit before the leave's block (a line whose block leaves runs the state's on exit first)", SIM, [
        ['yield* this.block(item.body, f, lineScope);', 'if (AstUtils.streamAst(item.body).some(n => a.isExit(n) || a.isJump(n)))\n                            for (const x of levels.at(-1).state.statements.filter(a.isStateAction).filter(x => x.kind === \'exit\'))\n                                yield* this.block(x.body, f, local);\n                        yield* this.block(item.body, f, lineScope);'],
    ]],
    ['A5', 'dropping input while busy', SIM, "if (this.findFrame(x => x.c === c && x.op === flowOwner && !x.done) || schedule(c.structure).some(e => e.kind === 'every' && e.operation === flowOwner.name))", 'if (false)'],
    ['A6', 'a timer present twice per arrival', SIM, 'l.presented.add(t);', 'void 0;'],
    ['A7', 'timer and delivery phases swapped (a timeout ends in phase 2)', SIM, 'this.at(this.time + y.timeout, 1,', 'this.at(this.time + y.timeout, 2,'],
    ['A8', 'queued input looked at by a later event of the instant (another activation runs first, review 1 C-1)', SIM, 'const m = this.nextNamed(f, w.flow.named);', 'const m = f.token % 2 ? undefined : this.nextNamed(f, w.flow.named);'],
    ['A9', 'a message present at a look that left before its line is consumed instead of kept queued (review 4 P1)', SIM, 'if (input && !lineRan)\n            this.keepQueued(input);', 'if (input && !lineRan)\n            void 0;'],
    ['A10', 'if test counted as a step', SIM, 'if (a.isIf(s) && this.inLookText(s))', 'if (false)'],
    // A11 (named step that waits) was dropped in 0.4: a state with nothing to look at rests (RST-S01, issue #77), so the
    // pass-through it mutated is gone; test/v2/resting-states.test.ts and states-in-flow.test.ts cover the rest.
    ['A12', 'exit; from a flow-level state not continuing with the next statement', SIM, 'if (yield* this.leave(levels, left.level, left.node, f, local, key)) {', 'if (yield* this.leave(levels, left.level, left.node, f, local, key)) {\n                        throw new ReturnValue(voidValue());'],
    ['A13', 'backward jump not re-running a declaration', SIM, 'yield* this.statement(b.statements[i], f, local);', 'if (!(a.isLocalVariable(b.statements[i]) && local.has(b.statements[i].name)))\n                    yield* this.statement(b.statements[i], f, local);'],
    // Package 3 (section 11): parents.
    ['C1', 'inner first: the levels of a look walked innermost first', SIM, 'for (level = from; level < levels.length; level++) {\n                for (const item', 'for (level = levels.length - 1; level >= from; level--) {\n                for (const item'],
    ['C2', "parent on exit before the inner's", SIM, 'const l = levels.pop();', 'const l = levels.splice(n, 1)[0];'],
    ['C3', 'parent timer restarting at inner changes', SIM, 'yield* this.enter(levels, [innerStates(levels.at(-1).state)[0]], f, local, key, arrivedBy);', 'yield* this.enter(levels, [innerStates(levels.at(-1).state)[0]], f, local, key, arrivedBy);\n            if (levels.length > 1)\n                for (const l of levels.slice(0, -1)) {\n                    l.entered = this.time;\n                    l.presented.clear();\n                }'],
    ['C4', 'a leaf with no items inside a parent with lines not waiting', SIM, 'hasSomething(levels) { return levels.some(', 'hasSomething(levels) { return levels.slice(-1).some('],
    ['C5', 'exit; from the last inner state not leaving the parent', SIM, 'if (i < siblings.length - 1) {', 'if (i < siblings.length - 1 || true) {\n                    if (i === siblings.length - 1)\n                        return false;'],
    // Package 4 (section 11): wakes and own writes (D8 to D10 mutated StateLoop, which is cut).
    ['D1', 'wakes by change instead of write', SIM, 'const c = this.cell(f, local, name); c.value = widen(value, c.type); this.noteWrite(f, local, name);', 'const c = this.cell(f, local, name); const old = JSON.stringify(c.value); c.value = widen(value, c.type); if (old !== JSON.stringify(c.value)) this.noteWrite(f, local, name);'],
    ['D2', 'read set including line blocks', SIM, 'if (!a.isStateAction(item) && !a.isEventLine(item)) {\n                    const r = this.readsOf(item, g.c.structure);', 'if (!a.isStateAction(item)) {\n                    const r = this.readsOf(item, g.c.structure);'],
    ['D3', 'read set ignoring redefinition (called operations resolved where they are written)', SEM, 'const op = localOperation(n, n.target, c), b = op', 'const op = localOperation(n, n.target), b = op'],
    ['D4', 'pending wake dropped', SIM, 'else\n            g.wakePending ??= why;', 'else\n            void why;'],
    ['D5', 're-look also after statement writes', SIM, 'yield* this.statement(item, f, scope);\n                        if (own)\n                            this.readsOf(item, f.c.structure).names.forEach(x => passed.add(x));',
        'f.lookWrites = own ? new Set() : undefined;\n                        yield* this.statement(item, f, scope);\n                        const statementWrites = f.lookWrites;\n                        f.lookWrites = undefined;\n                        if (own)\n                            this.readsOf(item, f.c.structure).names.forEach(x => passed.add(x));\n                        statementWrites?.forEach(x => { if (passed.has(x)) relook.add(x); });'],
    ['D6', 're-look position-free (every statement of the levels counts, also those after the line)', SIM, 'const passed = new Set(), relook = new Set(), own = this.relooks(f);', 'const passed = new Set(), relook = new Set(), own = this.relooks(f);\n        if (own)\n            for (const l of levels)\n                for (const it of stateItems(l.state))\n                    if (!a.isStateAction(it) && !a.isEventLine(it))\n                        this.readsOf(it, f.c.structure).names.forEach(x => passed.add(x));'],
    ['D7', 're-look in periodic machines', SIM, 'const passed = new Set(), relook = new Set(), own = this.relooks(f);', 'const passed = new Set(), relook = new Set(), own = true;'],
    // Package 5 (section 11): periodic machines.
    ['E1', 'on entry rerun at each release', SIM, 'f.reached = new Set([leaf]);', "f.reached = new Set([leaf]);\n            for (const x of leaf.statements.filter(a.isStateAction).filter(x => x.kind === 'entry'))\n                yield* this.block(x.body, f, f.flow.local);"],
    ['E2', 'timer reset by a skipped release', SIM, "            f.skipNote = { activation: f.id, source: this.source(f.entry), release: f.periodic.seq };", "            f.skipNote = { activation: f.id, source: this.source(f.entry), release: f.periodic.seq };\n        if (!holds && f.flow)\n            for (const l of f.flow.levels) {\n                l.entered = this.time;\n                l.presented.clear();\n            }"],
    ['E3', 'two messages taken in one release (the second is consumed by the same release)', SIM, "return { input: this.nextNamed(f, named), timers: true, cause: 'release' };", "const first = this.nextNamed(f, named);\n            if (first)\n                this.nextNamed(f, named);\n            return { input: first, timers: true, cause: 'release' };"],
    ['E4', 'arrival look skipped (every arrival in a periodic machine waits for the next release)', SIM, 'f.held = held;', 'f.held = true;'],
    ['E5', 'bound counting the first arrival (a state is held at its first arrival in a release)', SIM, 'held = f.reached.has(s);', 'held = f.reached.has(s) || f.reached.size === 0;'],
    ['E6', 'periodic end treated as a completion', SIM, "this.log('periodicEnd', this.label(f), { activation: f.id, release: f.periodic.seq });\n            yield* this.nextRelease(f, new Set());", 'return voidValue();'],
    ['E7', 'bound applied in waiting machines', SIM, 'return yield* this.periodicMachine(f);', 'return yield* this.periodicMachine(f);\n        f.reached = new Set();'],
    ['E8', 'skip without activation', SIM, "f.skipNote = { activation: f.id, source: this.source(f.entry), release: f.periodic.seq };", "f.skipNote = { source: this.source(f.entry), release: f.periodic.seq };"],
    // The four adversarial reviews: their surviving mutations that still apply, and mutations of the fixes.
    ['R2-F1', 'a leave written on a parent taken from the current leaf (review 2 F1)', SIM, 'for (let k = level; k >= 0; k--) {', 'for (let k = levels.length - 1; k >= 0; k--) {'],
    ['R2-R3', 'exit; cascade never enters the next sibling of an enclosing parent (review 2 R3)', SIM, 'if (i < siblings.length - 1) {', 'if (i < siblings.length - 1 && at === level) {'],
    ['R2-R5', 'timers that ran out checked at the leaf only when a wait begins (review 2 R5)', SIM, 'timersDue(levels) { return levels.some(', 'timersDue(levels) { return levels.slice(-1).some('],
    ['R2-T1', 'Timing: a re-arrival of the same state does not close its band (review 2 T1)', TIM, "source.startsWith(open.at(-1).source + '/')", 'source.startsWith(open.at(-1).source)'],
    ['R2-F7', 'a parent entered at its first inner state before its own look (review 2 F7)', SIM, 'else if (!parent || this.hasSomething(levels.slice(from))) {', 'else if (!parent) {'],
    ['R2-F2', 'Timing: leave does not close the bands (review 2 F2)', TIM, "['leave', 'complete', 'failure', 'periodicEnd']", "['complete', 'failure', 'periodicEnd']"],
    ['R2-F6', 'projection: a nested state owned by its operation (review 2 F6)', PRJ, 'const parent = a.isPackage(n) ? undefined : enclosing ?? ownerOf(id);', 'const parent = a.isPackage(n) ? undefined : ownerOf(id);'],
    ['R3-F3', 'a sampled member named in a line also wakes the state (review 3 F3)', SIM, '&& !this.namedAt(g.flow.levels).has(endpointName)', ''],
    ['R3-W2', 'a pending wake keeps the last cause (review 3 W2)', SIM, 'g.wakePending ??= why;', 'g.wakePending = why;'],
    ['R3-O2', 're-look also for writes to look and block locals (review 3 O2)', SIM, 'if (f.lookWrites && (cell ? f.flow?.local.get(name) === cell : f.c.store.has(name)))', 'if (f.lookWrites)'],
    ['R3-O4', 'a re-look presents due timers (review 3 O4)', SIM, "present = { timers: false, cause: 'own' };", "present = { timers: true, cause: 'own' };"],
    ['R4-R5', 'periodic end leaves the last state in machines (review 4 R5; equivalent since the leave observation empties machines first)', SIM, "this.machines[this.label(f)] = { state: '', live: true };\n            this.log('periodicEnd'", "this.log('periodicEnd'"],
    ['R4-R8', 'a failed periodic machine restarts at the next release (review 4 R8, P4)', SIM, 'if (machine?.done)\n            return;', 'if (machine?.done)\n            this.periodicMachines.delete(label);'],
    // R4-P5 (named steps not counted for the release bound) was dropped in 0.4: there are no named steps (RST-S01).
    ['R4-P7', 'a periodic skip recorded before the unlock (review 4 P7)', SIM, 'f.skipNote = { activation: f.id, source: this.source(f.entry), release: f.periodic.seq };', "this.log('skip', this.label(f), { activation: f.id, source: this.source(f.entry), release: f.periodic.seq });"],
    ['R4-R12', 'T4: a suspending helper of a periodic machine is basic-safe (review 4 R12)', 'out/src/language/placement.js', 'if (target && isExecutable(target) && suspendSite(target, c, seen))', 'if (target && isExecutable(target) && suspendSite(target, c, seen) && !periodic)'],
    ['R4-R13', 'T4: a request in a periodic machine is not a suspension (review 4 R13)', 'out/src/language/placement.js', "if (n.target.includes('.'))\n                return statementOf(n);", "if (n.target.includes('.') && !periodic)\n                return statementOf(n);"],
    ['R1-P1', 'projection: a leave in an else labelled with the then condition (review 1 P-1)', PRJ, 'if (a.isIf(x) && child === x.then)', 'if (a.isIf(x))'],
    ['R5-N4', 'a failed periodic machine keeps its input (review 5 N4)', SIM, ' && !this.periodicMachines.get(`${c.path}.${flowOwner.name}`)?.done)', ')'],
    ['R5-N5', 'stale read: a parent var not evaluated again in an inner look (review 5 N5)', 'out/src/language/stale-read.js', 'for (const v of parentLocals)', 'for (const v of [])'],
    // Recovery of half-typed states (final package).
    ['RC1', 'recovery: a nameless state read as an expression statement', 'out/src/language/swaml-syntax.js', "if (stateStep >= 0 && this.LA(1).tokenType.name === 'state'", "if (false && this.LA(1).tokenType.name === 'state'"],
    ['RC2', 'recovery: a half-typed to; in a state gets the 2.2 messages', VAL, "else if (a.isExpressionStatement(s) && s.expression.$cstNode?.text === 'to' && owner(s, a.isStateStep))", "else if (false)"],
    ['RC3', 'recovery: a dedented } does not name the unclosed state', 'out/src/language/swaml-syntax.js', 'dedented = o.name;', 'void 0;'],
    ['RC4', 'recovery: after outside a state gets the generic message', 'out/src/language/swaml-syntax.js', 'return AFTER_OUTSIDE_STATE_MESSAGE;', 'void 0;'],
    ['RC5', 'recovery: after outside a state not taken out before parsing (review M1)', 'out/src/language/swaml-syntax.js', "if (type === 'after' && atStart", "if (false && type === 'after' && atStart"],
    ['RC6', 'recovery: an event line joined by or not taken out before parsing (review M1)', 'out/src/language/swaml-syntax.js', "if (type === 'or' && inner === 'state'", "if (false && type === 'or' && inner === 'state'"],
    ['RC7', 'recovery: when (c) in a state not read as if (review M1)', 'out/src/language/swaml-syntax.js', "t.tokenTypeIdx = ifType.tokenTypeIdx;", "void 0;"],
    ['RC8', 'recovery: a state inside on entry not taken out before parsing (review m6)', 'out/src/language/swaml-syntax.js', "if (type === 'state' && atStart && inner === 'action'", "if (false && type === 'state' && atStart && inner === 'action'"],
    ['E9', 'deadline measured once from the dispatch, not per release', SIM, "            // The deadline is per release, from the release (SIF-R15).\n            if (deadline)", "            // The deadline is per release, from the release (SIF-R15).\n            if (false)"],
];
const run = (command, args) => { try { execFileSync(command, args, { cwd: root, stdio: 'pipe', encoding: 'utf8', timeout: 1500000 }); return true; } catch { return false; } };
const node = args => run(process.execPath, args);
const statesTests = readdirSync(join(root, 'out/test/v2')).filter(f => /^states-.*\.test\.js$/.test(f)).map(f => `out/test/v2/${f}`);
const suites = id => id.startsWith('RC')
    ? [['states recovery tests', ['--test', 'out/test/v2/states-recovery.test.js']]]
    : [['states unit tests', ['--test', ...statesTests]], ['example cases', ['scripts/check-simulations.mjs']], ['reference behavior', ['scripts/check-behavior.mjs']]];
const rows = [];
for (const [id, what, file, from, to] of MUTATIONS.filter(m => !ONLY || ONLY.includes(m[0]))) {
    const path = join(root, file), original = readFileSync(path, 'utf8');
    let text = original.replace(/\r\n/g, '\n'), problem = '';
    for (const [anchor, replacement] of Array.isArray(from) ? from : [[from, to]]) {
        const count = text.split(anchor).length - 1;
        if (count !== 1) {
            problem = `anchor found ${count} times: ${anchor.split('\n')[0]}`;
            break;
        }
        text = text.replace(anchor, () => replacement);
    }
    if (problem) {
        rows.push([id, what, problem, '']);
        console.error(rows.at(-1).join(' | '));
        continue;
    }
    writeFileSync(path, text);
    try {
        const killers = [];
        for (const [name, args] of suites(id)) {
            if (killers.length && !process.argv.includes('--all'))
                break;
            if (!node(args))
                killers.push(name);
        }
        rows.push([id, what, killers.length ? 'killed' : 'SURVIVED', killers.join(', ')]);
    }
    finally {
        writeFileSync(path, original);
    }
    console.error(rows.at(-1).join(' | '));
}
console.log('| Mutation | Change | Result | Killed by |\n| --- | --- | --- | --- |\n' + rows.map(r => `| ${r.join(' | ')} |`).join('\n'));
