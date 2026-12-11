/**
 * SCH-D01 (swa.ml 0.5, ADR 0031, approver ruling on the review's S4 finding): a loop in a part of a parallel that waits
 * for a sibling part without letting it run. On a Swaml::Os Task the parts of an activation run one at a time until they
 * wait or end (SCH-R04), so a loop whose condition reads an attribute that another part of the same parallel writes, and
 * whose body has no wait, receive or call that can suspend, does not let that part run before the loop ends: the loop never
 * sees the write, and without a limit it does not end at all. Unplaced, the parts take turns step by step (PAR-R03) and
 * the same loop sees the write after one round, as every part did in 0.4, unless its body is empty: a round of a loop is
 * no step (SCH-R01), so such a loop holds its flow unplaced too, as it did in 0.4.
 *
 * The check is independent of placement (a deployment can change later) and narrow on purpose: a loop is flagged only when
 * its own condition reads, by name, an attribute that a sibling part assigns where that write may come after the loop
 * starts, so an ordinary bounded loop is not. An attribute the loop assigns itself is left out when that assignment
 * depends (by its value, an if around it, or the locals they read) on nothing a sibling part writes, other than what the
 * loop assigns the same way. A write that surely comes first is left out: on a Task, a plain assignment of an earlier part
 * before anything in it that may wait; unplaced, before a loop with an empty body, a plain assignment within the steps
 * the turn order gives that part first; and, when the loop's own part waits a written duration before the loop, a plain
 * assignment of any part before anything in it that may wait. Parts share only the component's attributes (PAR-S05); a
 * read or write through a call is not followed. Portable: no host I/O.
 */
import { AstUtils, type AstNode } from 'langium';
import * as a from './generated/ast.js';
import { formatName, MESSAGE_SPELLING } from './names.js';
import { container, isExecutable, localOperation, members, nodes, owner, placeRoot, resolve, workspaceModels, type Structure } from './semantic.js';
import { suspendSite } from './placement.js';

export type Loop = a.While | a.Until | a.For;
export interface SpinningLoop {
    loop: Loop;
    parallel: a.Parallel;
    /** The 1-based number of the part the loop stands in, and of each sibling part that writes what its condition reads. */
    part: number;
    writers: number[];
    /** The attributes the condition reads and a sibling part writes, in the order the condition reads them. */
    attributes: string[];
    /** The body is empty: no round ends a step (SCH-R01). */
    empty: boolean;
    /** The loop can hold its flow on a Task (SCH-R04): a 0.5 change, noted by swaml migrate. */
    task: boolean;
    /** The loop can hold its flow unplaced, which only an empty body does: so did 0.4. */
    unplaced: boolean;
}
const isLoop = (n: AstNode): n is Loop => a.isWhile(n) || a.isUntil(n) || a.isFor(n);
/** The nodes of a part's own flow: nested operations are left out (they are not this activation's statements). */
const own = (part: a.Block): AstNode[] => nodes(part).filter(n => owner(n, isExecutable) === owner(part, isExecutable));
/**
 * Where something in n may suspend, or undefined when nothing does: a wait, a receive, a state, a parallel (its owner waits
 * for its parts), a request (a dotted call) or a call of an operation that may suspend (placement.ts suspendSite).
 */
export function mayWait(n: AstNode, c: Structure | undefined): AstNode | undefined {
    for (const x of nodes(n)) {
        if (a.isWait(x) || a.isReceive(x) || a.isStateStep(x) || a.isParallel(x) && x !== n)
            return x;
        if (a.isCallExpression(x)) {
            if (x.target.includes('.'))
                return x;
            const model = AstUtils.getDocument(x).parseResult.value as a.Model;
            const target = localOperation(x, x.target, c) ?? resolve(x, x.target, workspaceModels.get(model) ?? [model]);
            if (target && isExecutable(target) && suspendSite(target, c))
                return x;
        }
    }
    return undefined;
}
/** The loops of one parallel that SCH-D01 flags, in source order. c is the component whose operation holds it. */
export function spinningLoops(p: a.Parallel, c: Structure | undefined = container(p)): SpinningLoop[] {
    if (!c || p.blocks.length < 2)
        return [];
    const attributes = new Set(members(c).filter(a.isAttribute).map(x => x.name));
    // A local of a part with an attribute's name hides the attribute in that part.
    const hidden = p.blocks.map(b => new Set(own(b).filter(a.isLocalVariable).map(x => x.name)));
    const attribute = (x: a.Assign, i: number) => attributes.has(placeRoot(x.target)) && !hidden[i].has(placeRoot(x.target));
    // The assignments of attributes in a part's own flow (a for loop's update included).
    const assigns = p.blocks.map((b, i) => own(b).filter(a.isAssign).filter(x => attribute(x, i)));
    const writes = assigns.map(xs => new Set(xs.map(x => placeRoot(x.target))));
    // On a Task a part runs until it can wait: the plain assignments among its statements before the first that may wait
    // (one inside an if or a loop may not run) surely come before a part it lets run.
    const early = p.blocks.map((b, i) => {
        const out = new Set<a.Assign>();
        for (const x of b.statements) {
            if (mayWait(x, c))
                break;
            if (a.isAssign(x) && attribute(x, i))
                out.add(x);
        }
        return out;
    });
    // Unplaced a part takes one step per turn: within its first turns statements, the plain assignments before anything
    // that is no single step (a statement with a call or inner statements takes more).
    const single = (x: a.Statement) => (a.isAssign(x) || a.isLocalVariable(x)) && !nodes(x).some(a.isCallExpression);
    const turns = (j: number, n: number) => {
        const out = new Set<a.Assign>();
        for (const x of p.blocks[j].statements.slice(0, n)) {
            if (!single(x))
                break;
            if (a.isAssign(x) && attribute(x, j))
                out.add(x);
        }
        return out;
    };
    const reads = (n: AstNode) => nodes(n).filter(a.isReferenceExpression).map(r => r.path.split('.')[0]);
    const out: SpinningLoop[] = [];
    p.blocks.forEach((b, i) => {
        // The attributes an assignment of this part depends on: its value and every if around it up to the loop or the
        // part, following the part's locals through their declarations and their assignments in the loop.
        const dependsOn = (x: a.Assign | a.LocalVariable, loop: Loop, seen = new Set<AstNode>()): string[] => {
            if (seen.has(x))
                return [];
            seen.add(x);
            const names = reads(x.value);
            for (let n: AstNode | undefined = x.$container; n && n !== loop && n !== b; n = n.$container)
                if (a.isIf(n))
                    names.push(...reads(n.condition));
            return names.flatMap(n => attributes.has(n) && !hidden[i].has(n) ? [n] : [
                ...own(b).filter(a.isLocalVariable).filter(v => v.name === n),
                ...nodes(loop.body).filter(a.isAssign).filter(w => placeRoot(w.target) === n)].flatMap(d => dependsOn(d, loop, seen)));
        };
        for (const loop of own(b).filter(isLoop)) {
            if (mayWait(loop.body, c) || mayWait(loop.condition, c) || a.isFor(loop) && mayWait(loop.update, c))
                continue;
            const empty = !loop.body.statements.length;
            // The statements of the part before the one that holds the loop: each ends at least one step.
            const at = b.statements.findIndex(x => AstUtils.streamAst(x).some(n => n === loop)), k = Math.max(0, at);
            // A wait of a written duration before the loop lets every other part run until it can wait, on a Task or not.
            const waited = b.statements.slice(0, k).some(x => a.isWait(x) && x.duration !== undefined);
            const firstOnTask = (j: number) => waited ? early[j] : j < i ? early[j] : new Set<a.Assign>();
            const firstUnplaced = (j: number) => waited ? early[j] : turns(j, j < i ? k + 1 : k);
            // The loop moves on by its own writes of the attributes it assigns independently of the other parts.
            const sibling = new Set(p.blocks.flatMap((_, j) => j === i ? [] : [...writes[j]]));
            const selfAssigns = [...nodes(loop.body).filter(a.isAssign), ...a.isFor(loop) ? [loop.update] : []].filter(x => owner(x, isExecutable) === owner(loop, isExecutable) && attribute(x, i));
            const self = new Set(selfAssigns.map(x => placeRoot(x.target)));
            for (let changed = true; changed;) {
                changed = false;
                for (const x of [...self])
                    if (!selfAssigns.some(w => placeRoot(w.target) === x && dependsOn(w, loop).every(d => !sibling.has(d) || self.has(d)))) {
                        self.delete(x);
                        changed = true;
                    }
            }
            const read = [...new Set(reads(loop.condition))].filter(x => attributes.has(x) && !hidden[i].has(x) && !self.has(x));
            const writer = (first: (j: number) => Set<a.Assign>) => (j: number, x: string) => j !== i && assigns[j].some(w => placeRoot(w.target) === x && !first(j).has(w));
            const onTask = writer(firstOnTask), unplacedWriter = writer(firstUnplaced);
            const taskShared = read.filter(x => p.blocks.some((_, j) => onTask(j, x)));
            const unplacedShared = empty ? read.filter(x => p.blocks.some((_, j) => unplacedWriter(j, x))) : [];
            if (!taskShared.length && !unplacedShared.length)
                continue;
            const shared = read.filter(x => taskShared.includes(x) || unplacedShared.includes(x));
            const writers = p.blocks.flatMap((_, j) => shared.some(x => taskShared.includes(x) && onTask(j, x) || unplacedShared.includes(x) && unplacedWriter(j, x)) ? [j + 1] : []);
            out.push({ loop, parallel: p, part: i + 1, writers, attributes: shared, empty, task: taskShared.length > 0, unplaced: unplacedShared.length > 0 });
        }
    });
    return out;
}
const list = (xs: string[]) => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
/** What the loop waits for, as the diagnostic and the migrate note say it. */
function spinningWhat(x: SpinningLoop): { reads: string; parts: string } {
    const names = x.attributes.map(n => formatName(n, MESSAGE_SPELLING));
    const parts = x.writers.length === 1 ? `part ${x.writers[0]}` : `parts ${list(x.writers.map(String))}`;
    return { reads: `${list(names)}, which ${parts} of the parallel ${x.writers.length === 1 ? 'writes' : 'write'}`, parts };
}
/** The SW2026 warning (SCH-D01). */
export function spinningLoopMessage(x: SpinningLoop): string {
    const { reads, parts } = spinningWhat(x);
    if (x.unplaced)
        return `This loop of part ${x.part} reads ${reads}, and its body is empty: a round of a loop is no step (SCH-R01), so ${parts} cannot run before the loop ends, ${x.task ? 'on a Swaml::Os Task or not' : 'where the parts take turns step by step (unplaced)'}, and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'}. Restructure the parts (SCH-D01).`;
    return `This loop of part ${x.part} reads ${reads}, and nothing in it waits: on a Swaml::Os Task the parts of an activation run one at a time until they wait or end (SCH-R04), so ${parts} cannot run before the loop ends and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'}. Restructure the parts, or let the loop wait a positive time on an extended Task (SCH-D01).`;
}
/**
 * The note swaml migrate prints for the same loop in a 0.4 source (docs/MIGRATION_0_5.md), when it can hold its flow on a
 * Task and not unplaced. A loop that holds its flow unplaced (an empty body) did so in 0.4 too: it gets the warning only.
 */
export function spinningLoopNote(x: SpinningLoop): string {
    const { reads, parts } = spinningWhat(x);
    return `this loop of part ${x.part} reads ${reads}, and nothing in it waits: swa.ml 0.5 runs the parts of an activation on a Swaml::Os Task one at a time until they wait or end (SCH-R04), where 0.4 let them take turns step by step, so on a Task ${parts} cannot run before the loop ends and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'} (SW2026). There is no automatic rewrite: restructure the parts, or let the loop wait a positive time on an extended Task.`;
}
/** Every loop SCH-D01 flags in a model, in source order. */
export function spinningLoopsOf(model: a.Model): SpinningLoop[] {
    return nodes(model).filter(a.isParallel).flatMap(p => owner(p, isExecutable) ? spinningLoops(p) : []);
}
