/**
 * swaml migrate, 0.4 to 0.5 (docs/MIGRATION_0_5.md, ADR 0031, approver ruling on review H4): the Cores where 0.5 can
 * preempt and 0.4 could not. 0.4 ran an activation on a Swaml::Os Task to its wait or end before the next one of its Core;
 * from 0.5 a higher Task runs between two statements of a lower one when the lower Task is preemptive (the library default)
 * or the higher one is an isr (SCH-R02). No text keeps the 0.4 order by itself, so migrate does not rewrite: it notes each
 * such Core, with the Tasks and the line of each lower one, where `redefines const attribute preemptive: bool = false;`
 * keeps the 0.4 order (the preemption by an isr cannot be turned off). It also notes every loop of a parallel part that
 * waits for a sibling part without letting it run on a Task (SCH-D01, spinningLoopNotes). Portable: no host I/O.
 */
import { AstUtils, type AstNode } from 'langium';
import * as a from '../language/generated/ast.js';
import { coreText, deploymentPlan, pathText, type DeploymentPlan, type OsTask } from '../language/placement.js';
import { spinningLoopNote, spinningLoopsOf } from '../language/scheduling.js';

export interface PreemptionNote {
    /** The model that declares the first lower Task of the Core, and the 1-based position of that declaration. */
    model: a.Model;
    line: number;
    column: number;
    core: string;
    message: string;
}
/** A loop of a parallel part that waits for a sibling part without letting it run on a Task (SCH-D01, SW2026). */
export interface SpinningLoopNote {
    /** The model of the loop and the 1-based position of its first word. */
    model: a.Model;
    line: number;
    column: number;
    message: string;
}
/** The keeping line: a lower Task with it runs to its wait or end before a higher Task that is not an isr starts. */
export const KEEP_0_4_ORDER = 'redefines const attribute preemptive: bool = false;';

/**
 * How a note names where a node stands, seen from the model the note is printed for: by default its line in the text given.
 * A host that maps migrated positions back into the files passes its own (src/migrate/tools.ts schedulingNotesOf).
 */
export type NotePlace = (node: AstNode, from: a.Model) => string | undefined;
const linePlace: NotePlace = node => node.$cstNode ? `line ${node.$cstNode.range.start.line + 1}` : undefined;
const taskText = (t: OsTask, at?: string) => `${pathText(t.path)} (${t.kind === 'isr' ? 'isr, ' : ''}priority ${t.priority ?? 0n}${at ? `, ${at}` : ''})`;
/**
 * One note per Core where the used Tasks let 0.5 preempt where 0.4 could not. The Tasks of a Core are gathered over every
 * deployment of the models given (review H4: two deployments can place work on one platform's Core), per platform
 * occurrence and Core.
 */
export function preemptionNotes(models: readonly a.Model[], place: NotePlace = linePlace): PreemptionNote[] {
    const platforms = new Map<a.ComponentUsage, Map<string, { plan: DeploymentPlan; tasks: OsTask[] }>>();
    for (const model of models)
        for (const d of model.packages.flatMap(p => p.elements.filter(a.isDeployment))) {
            let plan;
            try {
                plan = deploymentPlan(d);
            }
            catch {
                continue;
            }
            if (!plan?.taskRules)
                continue;
            // The Tasks that run something, per Core of this platform occurrence.
            const cores = platforms.get(plan.platform) ?? platforms.set(plan.platform, new Map()).get(plan.platform)!;
            for (const e of plan.entries)
                if (e.task && e.core) {
                    const at = cores.get(e.core) ?? cores.set(e.core, { plan, tasks: [] }).get(e.core)!;
                    if (!at.tasks.some(t => t.path === e.task!.path))
                        at.tasks.push(e.task);
                }
        }
    const out: PreemptionNote[] = [];
    for (const cores of platforms.values())
        for (const [core, { plan, tasks }] of cores) {
            const pairs = tasks.map(low => ({ low, by: tasks.filter(high => (high.priority ?? 0n) > (low.priority ?? 0n) && (low.preemptive !== false || high.kind === 'isr')).sort((x, y) => x.rank - y.rank) }))
                .filter(x => x.by.length).sort((x, y) => x.low.rank - y.low.rank);
            if (!pairs.length)
                continue;
            const first = pairs[0].low.occurrence.structure, at = first.$cstNode?.range.start;
            const model = AstUtils.getDocument(first).parseResult.value as a.Model;
            const lines = pairs.map(({ low, by }) => `${taskText(low, place(low.occurrence.structure, model))} by ${by.map(t => taskText(t)).join(', ')}`);
            const isr = pairs.some(x => x.by.some(t => t.kind === 'isr'));
            out.push({
                model, line: (at?.line ?? 0) + 1, column: (at?.character ?? 0) + 1, core,
                message: `on ${coreText(plan, core)}, swa.ml 0.5 lets a higher Task run between two statements of a lower one (SCH-R02), where 0.4 ran each activation to its wait or end first: ${lines.join('; ')}. To keep the 0.4 order, write ${KEEP_0_4_ORDER} in the lower Task${isr ? '; the preemption by an isr cannot be turned off' : ''}.`,
            });
        }
    return out;
}

/**
 * One note per loop that SCH-D01 flags (approver ruling on the review's S4 finding): 0.4 let the parts of an activation take
 * turns step by step, 0.5 runs them one at a time on a Task, so such a loop does not let the part it waits for run. There
 * is no automatic rewrite; migrate notes every such loop, whatever the placement, also in a file with nothing to rewrite.
 */
export function spinningLoopNotes(models: readonly a.Model[]): SpinningLoopNote[] {
    // A loop that holds its flow unplaced (an empty body: a round of a loop is no step) did so in 0.4 on a Task too, since
    // 0.4 let parts take turns there as unplaced: SW2026 warns, nothing changed.
    return models.flatMap(model => spinningLoopsOf(model).filter(x => x.task && !x.unplaced).map(x => {
        const at = x.loop.$cstNode?.range.start;
        return { model, line: (at?.line ?? 0) + 1, column: (at?.character ?? 0) + 1, message: spinningLoopNote(x) };
    }));
}
