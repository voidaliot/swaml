/**
 * swaml migrate, 0.4 to 0.5 (docs/MIGRATION_0_5.md, ADR 0031, approver ruling on review H4): the Cores where 0.5 can
 * preempt and 0.4 could not. 0.4 ran an activation on a Swaml::Os Task to its wait or end before the next one of its Core;
 * from 0.5 a higher Task runs between two statements of a lower one when the lower Task is preemptive (the library default)
 * or the higher one is an isr (SCH-R02). No text keeps the 0.4 order by itself, so migrate does not rewrite: it notes each
 * such Core, with the Tasks and the line of each lower one, where `redefines const attribute preemptive: bool = false;`
 * keeps the 0.4 order (the preemption by an isr cannot be turned off). It also notes every loop of a parallel part that
 * waits for a sibling part without letting it run on a Task (SCH-D01, spinningLoopNotes). Portable: no host I/O.
 */
import { AstUtils } from 'langium';
import * as a from '../language/generated/ast.js';
import { coreText, deploymentPlan, pathText, type OsTask } from '../language/placement.js';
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

const taskText = (t: OsTask, line?: number) => `${pathText(t.path)} (${t.kind === 'isr' ? 'isr, ' : ''}priority ${t.priority ?? 0n}${line ? `, line ${line}` : ''})`;
/** One note per Core of every deployment of the models whose used Tasks let 0.5 preempt where 0.4 could not. */
export function preemptionNotes(models: readonly a.Model[]): PreemptionNote[] {
    const out: PreemptionNote[] = [], seen = new Set<string>();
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
            // The Tasks that run something, per Core.
            const used = new Map<string, OsTask[]>();
            for (const e of plan.entries)
                if (e.task && e.core && !(used.get(e.core) ?? []).includes(e.task))
                    used.set(e.core, [...used.get(e.core) ?? [], e.task]);
            for (const [core, tasks] of used) {
                const key = `${plan.platform.$cstNode?.offset}|${core}`;
                if (seen.has(key))
                    continue;
                const pairs = tasks.map(low => ({ low, by: tasks.filter(high => (high.priority ?? 0n) > (low.priority ?? 0n) && (low.preemptive !== false || high.kind === 'isr')) }))
                    .filter(x => x.by.length).sort((x, y) => x.low.rank - y.low.rank);
                if (!pairs.length)
                    continue;
                seen.add(key);
                const first = pairs[0].low.occurrence.structure, node = first.$cstNode, at = node?.range.start;
                const lines = pairs.map(({ low, by }) => {
                    const decl = low.occurrence.structure.$cstNode?.range.start;
                    return `${taskText(low, decl && decl.line + 1)} by ${by.map(t => taskText(t)).join(', ')}`;
                });
                const isr = pairs.some(x => x.by.some(t => t.kind === 'isr'));
                out.push({
                    model: AstUtils.getDocument(first).parseResult.value as a.Model, line: (at?.line ?? 0) + 1, column: (at?.character ?? 0) + 1, core,
                    message: `on ${coreText(plan, core)}, swa.ml 0.5 lets a higher Task run between two statements of a lower one (SCH-R02), where 0.4 ran each activation to its wait or end first: ${lines.join('; ')}. To keep the 0.4 order, write ${KEEP_0_4_ORDER} in the lower Task${isr ? '; the preemption by an isr cannot be turned off' : ''}.`,
                });
            }
        }
    return out;
}

/**
 * One note per loop that SCH-D01 flags (approver ruling on the review's S4 finding): 0.4 let the parts of an activation take
 * turns step by step, 0.5 runs them one at a time on a Task, so such a loop does not let the part it waits for run. There
 * is no automatic rewrite; migrate notes every such loop, whatever the placement, also in a file with nothing to rewrite.
 */
export function spinningLoopNotes(models: readonly a.Model[]): SpinningLoopNote[] {
    return models.flatMap(model => spinningLoopsOf(model).map(x => {
        const at = x.loop.$cstNode?.range.start;
        return { model, line: (at?.line ?? 0) + 1, column: (at?.character ?? 0) + 1, message: spinningLoopNote(x) };
    }));
}
