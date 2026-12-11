/**
 * SCH-D01 (swa.ml 0.5, ADR 0031, approver ruling on the review's S4 finding): a loop in a part of a parallel that waits
 * for a sibling part without letting it run. On a Swaml::Os Task the parts of an activation run one at a time until they
 * wait or end (SCH-R04), so a loop whose condition reads an attribute that only another part of the same parallel writes,
 * and whose body has no wait, receive or call that can suspend, does not let that part run before the loop ends: the loop
 * never sees the write, and without a limit it does not end at all. Unplaced, the parts take turns step by step
 * (PAR-R03) and the same loop sees the write after one round, as every part did in 0.4.
 *
 * The check is independent of placement (a deployment can change later) and narrow on purpose: a loop is flagged only when
 * its own condition reads, by name, an attribute that a sibling part assigns, so an ordinary bounded loop is not. An
 * attribute the loop assigns itself is left out (the loop moves on by its own write), and so is a write of an earlier part
 * that stands in its block before anything that may wait (on a Task that part runs first, so the write comes before the
 * loop). Parts share only the component's attributes (PAR-S05); a read or write through a call is not followed. A loop
 * with an empty body is a case of its own: a round of a loop is no step (SCH-R01), so it holds its flow on a Task or not,
 * as it did in 0.4. Portable: no host I/O.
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
    /** The body is empty: no round ends a step (SCH-R01), so no other flow runs while it loops, placed or not. */
    empty: boolean;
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
    const assigned = (n: AstNode, i: number) => new Set(nodes(n).filter(a.isAssign).filter(x => owner(x, isExecutable) === owner(n, isExecutable)).map(x => placeRoot(x.target)).filter(x => attributes.has(x) && !hidden[i].has(x)));
    const writes = p.blocks.map((b, i) => assigned(b, i));
    // What an earlier part has surely written before it can wait: statements of its block, in order, up to the first that
    // may wait; only a plain assignment there counts (one inside an if or a loop may not run).
    const early = p.blocks.map((b, i) => {
        const out = new Set<string>();
        for (const x of b.statements) {
            if (mayWait(x, c))
                break;
            if (a.isAssign(x) && attributes.has(placeRoot(x.target)) && !hidden[i].has(placeRoot(x.target)))
                out.add(placeRoot(x.target));
        }
        return out;
    });
    const out: SpinningLoop[] = [];
    p.blocks.forEach((b, i) => {
        for (const loop of own(b).filter(isLoop)) {
            const self = new Set([...assigned(loop.body, i), ...a.isFor(loop) ? [placeRoot(loop.update.target)] : []]);
            const read = [...new Set(nodes(loop.condition).filter(a.isReferenceExpression).map(x => x.path.split('.')[0]))].filter(x => attributes.has(x) && !hidden[i].has(x) && !self.has(x));
            // A writer counts unless it is an earlier part that writes the attribute before it can wait.
            const writer = (j: number, x: string) => j !== i && writes[j].has(x) && !(j < i && early[j].has(x));
            const shared = read.filter(x => p.blocks.some((_, j) => writer(j, x)));
            if (!shared.length || mayWait(loop.body, c) || mayWait(loop.condition, c) || a.isFor(loop) && mayWait(loop.update, c))
                continue;
            out.push({ loop, parallel: p, part: i + 1, writers: p.blocks.flatMap((_, j) => shared.some(x => writer(j, x)) ? [j + 1] : []), attributes: shared, empty: !loop.body.statements.length });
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
    if (x.empty)
        return `This loop of part ${x.part} reads ${reads}, and its body is empty: a round of a loop is no step (SCH-R01), so ${parts} cannot run before the loop ends, on a Swaml::Os Task or not, and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'}. Restructure the parts (SCH-D01).`;
    return `This loop of part ${x.part} reads ${reads}, and nothing in it waits: on a Swaml::Os Task the parts of an activation run one at a time until they wait or end (SCH-R04), so ${parts} cannot run before the loop ends and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'}. Restructure the parts, or let the loop wait a positive time on an extended Task (SCH-D01).`;
}
/**
 * The note swaml migrate prints for the same loop in a 0.4 source (docs/MIGRATION_0_5.md). A loop with an empty body held
 * its flow in 0.4 too, so it gets the warning but no note.
 */
export function spinningLoopNote(x: SpinningLoop): string {
    const { reads, parts } = spinningWhat(x);
    return `this loop of part ${x.part} reads ${reads}, and nothing in it waits: swa.ml 0.5 runs the parts of an activation on a Swaml::Os Task one at a time until they wait or end (SCH-R04), where 0.4 let them take turns step by step, so on a Task ${parts} cannot run before the loop ends and the loop never sees ${x.writers.length === 1 ? 'its write' : 'their writes'} (SW2026). There is no automatic rewrite: restructure the parts, or let the loop wait a positive time on an extended Task.`;
}
/** Every loop SCH-D01 flags in a model, in source order. */
export function spinningLoopsOf(model: a.Model): SpinningLoop[] {
    return nodes(model).filter(a.isParallel).flatMap(p => owner(p, isExecutable) ? spinningLoops(p) : []);
}
