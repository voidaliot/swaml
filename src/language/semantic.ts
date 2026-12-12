import { AstUtils, CstUtils, type AstNode, type Reference } from 'langium';
import { indexText, indexName, decodeQuotedName, formatName, type MESSAGE_SPELLING } from './names.js';
import * as a from './generated/ast.js';
import { durationResult } from './duration.js';
import { STANDARD_LIBRARY, STANDARD_LIBRARY_3_0 } from './standard-library.js';
/** Shared semantic algorithms have no filesystem or host dependencies. */
export type Node = AstNode & {
    [key: string]: any;
};
export const expressionTypes = new WeakMap<a.Expression,string>();
/**
 * 0.4 (KWR-S02): the data type of a value in braces, { f = v; }, comes from its place: the type its place expects, as
 * the validator types it (value()). The validator records it here, as it records expressionTypes; the simulator and
 * the path services read it. A literal that has no entry is an error the validator reported (KWR-D02).
 */
export const recordTypes = new WeakMap<a.RecordLiteral, a.DataType>();
export const workspaceModels = new WeakMap<a.Model, a.Model[]>();
export type Structure = a.ComponentDef | a.ComponentUsage;
export type Executable = a.Operation | a.OperationUsage;
export const nodes = (n: AstNode): Node[] => [n, ...AstUtils.streamAllContents(n)] as Node[];
export function owner<T extends AstNode>(n: AstNode | undefined, test: (n: AstNode) => n is T): T | undefined {
    for (let p = n?.$container; p; p = p.$container)
        if (test(p))
            return p;
    return undefined;
}
export const container = (n: AstNode) => owner(n, (x): x is Structure => a.isComponentDef(x) || a.isComponentUsage(x));
export function identity(n: AstNode): string {
    const p = owner(n, a.isPackage);
    const parts: string[] = [];
    for (let x: Node | undefined = n as Node; x && x !== p; x = x.$container as Node)
        if (x.name)
            parts.unshift(x.name);
    return p ? `${p.name}::${parts.join('.')}` : parts.join('.');
}
export function resolve(n: AstNode, name: string, models: readonly a.Model[]): a.Element | undefined {
    const pkg = a.isPackage(n) ? n : owner(n, a.isPackage);
    const matches = models.flatMap(m => m.packages.flatMap(p => p.elements.filter(e => name.includes('::') ? `${p.name}::${e.name}` === name : e.name === name && (p === pkg || pkg?.imports.some(i => i.namespace === p.name)))));
    return matches.length === 1 ? matches[0] : undefined;
}
/**
 * The structure c inherits its members and schedule from: the specialized definition of a definition; for a usage, the
 * inherited part it adds to when it is an addition (3.2, ADD-S01), otherwise its definition. Every inheritance walk
 * (members, schedule, the base chain of a rule) goes through here, so an addition inherits exactly as a usage of its part.
 */
export function structureBase(c: Structure): Structure | undefined {
    if (a.isComponentDef(c))
        return c.specializes?.ref;
    return additionTarget(c) ?? c.definition?.ref;
}
/** The bases of c, nearest first (structureBase repeated), stopping before a cycle. */
export function baseChain(c: Structure): Structure[] {
    const out: Structure[] = [], seen = new Set<Structure>([c]);
    for (let b = structureBase(c); b && !seen.has(b); b = structureBase(b)) {
        seen.add(b);
        out.push(b);
    }
    return out;
}
/**
 * The member named name that c inherits: the declaration of its nearest base that declares one (the member that
 * members(base) holds under that name), or undefined.
 */
export function inheritedMember(c: Structure, name: string): a.ComponentMember | undefined {
    for (const b of baseChain(c)) {
        const m = b.members.find(x => !a.isSchedule(x) && (x as Node).name === name);
        if (m)
            return m;
    }
    return undefined;
}
const additionsInProgress = new Set<a.ComponentUsage>();
/**
 * The inherited part an addition adds to (3.2, ADD-S01): a child usage written without redefines, in a definition or
 * usage whose base already has a part of that name, that either names no definition or repeats the inherited part's
 * effective definition and multiplicity exactly (ADD-S02). It is the same occurrence as that part with more members:
 * everything the part has stays, and what the addition writes comes on top. Any other child usage, every usage in
 * 3.1 sources included, is no addition (none of them parse to one without an error, ADD-C01), so they keep their
 * 3.1 meaning.
 */
export function additionTarget(u: a.ComponentUsage): a.ComponentUsage | undefined {
    if (u.redefines || !u.name || additionsInProgress.has(u))
        return undefined;
    // Memoized until the workspace changes (review F2): the document builder calls invalidateSemanticCaches when an update
    // starts and after parsing and linking (swaml-document-builder.ts), and a hit whose target is no longer in its
    // document's current tree is recomputed, so an edit of another document never leaves a stale target (re-review NEW-1).
    if (additionMemo.has(u)) {
        const known = additionMemo.get(u);
        if (!known || AstUtils.getDocument(known).parseResult.value === AstUtils.findRootNode(known))
            return known;
    }
    const target = computeAdditionTarget(u);
    additionMemo.set(u, target);
    return target;
}
let additionMemo = new WeakMap<a.ComponentUsage, a.ComponentUsage | undefined>();
/**
 * Forgets what the semantic algorithms remember about a workspace: the parts additions add to (additionTarget) and the
 * effects of the last validation pass (useEffectCache). Hosts call it whenever documents change; the reference
 * document builder does at the start of every update and after parsing and linking.
 */
export function invalidateSemanticCaches(): void {
    additionMemo = new WeakMap();
    effectCache = undefined;
}
function computeAdditionTarget(u: a.ComponentUsage): a.ComponentUsage | undefined {
    const holder = u.$container;
    if (!a.isComponentDef(holder) && !a.isComponentUsage(holder))
        return undefined;
    additionsInProgress.add(u);
    try {
        const inherited = inheritedMember(holder, u.name);
        if (!a.isComponentUsage(inherited) || inherited === u)
            return undefined;
        if (u.size !== undefined && u.size !== partSize(inherited))
            return undefined;
        if (u.definition && (!u.definition.ref || u.definition.ref !== partDefinition(inherited) || u.size !== partSize(inherited)))
            return undefined;
        return inherited;
    }
    finally {
        additionsInProgress.delete(u);
    }
}
/**
 * Whether a part has a definition: its own, or for an addition, that of the part it adds to. An inline part, and an
 * addition to one, has none.
 */
export function hasDefinition(u: a.ComponentUsage, seen = new Set<a.ComponentUsage>()): boolean {
    if (u.definition)
        return true;
    const target = additionTarget(u);
    return !!target && !seen.has(target) && hasDefinition(target, new Set([...seen, u]));
}
/** An untyped child whose body supplies the complete structure, including an explicit replacement (INL-S05). */
export function isInlinePart(u: a.ComponentUsage): boolean {
    return !a.isPackage(u.$container) && !u.definition && !additionTarget(u) && !!u.$cstNode && !u.$cstNode.text.trimEnd().endsWith(';');
}
/**
 * The edit distance of two names (optimal string alignment: insert, delete, replace, or swap two neighbours), compared
 * without case, plus one when they differ only in case.
 */
export function nameDistance(x: string, y: string): number {
    const p = x.toLowerCase(), q = y.toLowerCase();
    if (p === q)
        return x === y ? 0 : 1;
    const d: number[][] = Array.from({ length: p.length + 1 }, (_, i) => Array.from({ length: q.length + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
    for (let i = 1; i <= p.length; i++)
        for (let j = 1; j <= q.length; j++) {
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (p[i - 1] === q[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && p[i - 1] === q[j - 2] && p[i - 2] === q[j - 1])
                d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
        }
    return d[p.length][q.length];
}
/**
 * The edits within which a name counts as a misspelling of another (INL-D01, review P10): none below four letters, where
 * almost every pair of names is one or two edits apart; one from four letters; two from eight. A difference only in case
 * counts at any length from two letters.
 */
export function misspellingLimit(x: string, y: string): number {
    const shorter = Math.min(x.length, y.length);
    if (x !== y && x.toLowerCase() === y.toLowerCase() && shorter >= 2)
        return 1;
    return shorter >= 8 ? 2 : shorter >= 4 ? 1 : 0;
}
/**
 * The inherited part an inline part's name most likely misspells (INL-D01): a part of its owner's base, which the owner
 * does not add to, whose name is within misspellingLimit of the inline part's name; the nearest, then the first in member
 * order. A misspelled addition would otherwise silently make a new part.
 */
export function misspelledPart(u: a.ComponentUsage): a.ComponentUsage | undefined {
    const holder = u.$container;
    if ((!a.isComponentDef(holder) && !a.isComponentUsage(holder)) || u.redefines || !isInlinePart(u))
        return undefined;
    const base = structureBase(holder);
    if (!base)
        return undefined;
    const written = new Set(holder.members.filter(a.isComponentUsage).map(m => m.name));
    let best: a.ComponentUsage | undefined, distance = Infinity;
    for (const part of members(base).filter(a.isComponentUsage)) {
        if (written.has(part.name))
            continue;
        const d = nameDistance(u.name, part.name);
        if (d > 0 && d <= misspellingLimit(u.name, part.name) && d < distance) {
            best = part;
            distance = d;
        }
    }
    return best;
}
/** ADD-M02. An explicit replacement and any subsequent additions share the original part's name. */
export function originalPart(part: a.ComponentUsage): a.ComponentUsage {
    const seen = new Set<a.ComponentUsage>();
    while (!seen.has(part)) {
        seen.add(part);
        const owner = part.$container;
        if (!a.isComponentUsage(owner) && !a.isComponentDef(owner)) break;
        const previous = part.redefines ? inheritedMember(owner, part.name) : additionTarget(part);
        if (!a.isComponentUsage(previous)) break;
        part = previous;
    }
    return part;
}
/** The effective definition of a part: the one it names, or for an addition that names none, its inherited part's (ADD-S02). */
export function partDefinition(u: a.ComponentUsage): a.ComponentDef | undefined {
    if (u.definition)
        return u.definition.ref;
    const target = additionTarget(u);
    return target ? partDefinition(target) : undefined;
}
/** The effective multiplicity of a part: the one it writes, or for an addition that names no definition, its inherited part's (ADD-S05). */
export function partSize(u: a.ComponentUsage): number | undefined {
    if (u.definition)
        return u.size;
    const target = additionTarget(u);
    return target ? partSize(target) : u.size;
}
export function members(c: Structure, seen = new Set<Structure>()): a.ComponentMember[] {
    if (seen.has(c))
        return [];
    seen.add(c);
    const base = structureBase(c);
    const inherited = base ? members(base, seen) : [];
    const own = c.members.filter(x => !a.isSchedule(x));
    const names = new Set(own.filter(x => 'name' in x && x.name).map(x => (x as Node).name));
    // An addition stands where the part it adds to stands (ADD-R01), so adding to a part never reorders occurrences,
    // initialization or releases; a redefinition, as in 3.1, comes after the inherited members.
    const additions = new Map<string, a.ComponentUsage>();
    if (inherited.length)
        for (const x of own)
            if (a.isComponentUsage(x) && !x.redefines && x.name && !additions.has(x.name) && inherited.some(y => a.isComponentUsage(y) && y.name === x.name) && additionTarget(x))
                additions.set(x.name, x);
    if (!additions.size)
        return [...inherited.filter(x => !('name' in x) || !names.has(x.name)), ...own];
    return [...inherited.flatMap(x => !('name' in x) || !names.has(x.name) ? [x] : additions.has((x as Node).name) ? [additions.get((x as Node).name)!] : []), ...own.filter(x => !a.isComponentUsage(x) || additions.get(x.name) !== x)];
}
/** The (trigger, operation) identity of a schedule entry, for inheritance replacement and duplicates (WP4-S07, WP4-M04). */
export function entryKey(e: a.ScheduleEntry): string { return `${e.kind}:${triggerIdentity(e)}:${e.operation}`; }
/**
 * The effective schedule of c: the effective schedule of its base, then the entries c writes, in source order. An entry
 * with the trigger identity of an inherited one replaces it in its place (a redefines entry, or in a specialization or
 * a usage of a definition the 3.1 implicit replacement, WP4-S07), except in an addition, where an entry with an
 * inherited entry's identity written without redefines is ignored and the inherited entry stays (ADD-S04, ignoredEntries);
 * any other entry is added after the inherited ones (ADD-R02). Entries of a definition, of a part and of an instance
 * therefore combine in the instance, base first.
 */
export function schedule(c: Structure, seen = new Set<Structure>()): a.ScheduleEntry[] {
    if (seen.has(c))
        return [];
    seen.add(c);
    const base = structureBase(c);
    const out = new Map((base ? schedule(base, seen) : []).map(e => [entryKey(e), e]));
    const inherited = new Map(out), adds = a.isComponentUsage(c) && !!additionTarget(c);
    for (const e of c.members.filter(a.isSchedule).flatMap(s => s.entries))
        if (!(adds && !e.redefines && inherited.has(entryKey(e))))
            out.set(entryKey(e), e);
    return [...out.values()];
}
/**
 * The entries an addition writes that are ignored (ADD-S04): written without redefines with the trigger identity
 * (WP4-S07: kind, member or period, and operation) of an entry the part already has, each with that inherited entry,
 * which stays in the effective schedule and keeps its arguments, guard, deadline and concurrent flag.
 */
export function ignoredEntries(c: Structure): { entry: a.ScheduleEntry; inherited: a.ScheduleEntry }[] {
    if (!a.isComponentUsage(c) || !additionTarget(c))
        return [];
    const base = structureBase(c), inherited = new Map((base ? schedule(base) : []).map(e => [entryKey(e), e]));
    return c.members.filter(a.isSchedule).flatMap(s => s.entries).flatMap(e => !e.redefines && inherited.has(entryKey(e)) ? [{ entry: e, inherited: inherited.get(entryKey(e))! }] : []);
}
/** What kind of structure declares a member (ADD-M01): a definition, an instance (a top-level occurrence), a part, or an addition to an inherited part. */
export type OriginRole = 'definition' | 'instance' | 'part' | 'addition';
/**
 * Where an effective member or schedule entry comes from (3.2, ADD-M01): the structure that declares it, its identity
 * (Package::Definition, Package::instance or Package::Owner.part, the spelling of identity()), its role, and whether
 * it is written with redefines (or, for an entry of a specialization or typed usage, replaces an inherited entry
 * implicitly as in 3.1), with the inherited member or entry it replaces in the structure it is read for.
 */
export type MemberOrigin = { structure: Structure; identity: string; role: OriginRole; redefines: boolean; replaces?: a.ComponentMember | a.ScheduleEntry };
/** The role of a structure as a declarer of members (ADD-M01). */
export function originRole(s: Structure): OriginRole {
    if (a.isComponentDef(s))
        return 'definition';
    if (a.isPackage(s.$container))
        return 'instance';
    return additionTarget(s) ? 'addition' : 'part';
}
function origin(declared: Structure, redefines: boolean, replaces: a.ComponentMember | a.ScheduleEntry | undefined): MemberOrigin {
    return { structure: declared, identity: identity(declared), role: originRole(declared), redefines, ...(replaces ? { replaces } : {}) };
}
/**
 * The effective members of c with their provenance (ADD-M01), in the order of members(c): for each member the structure
 * that writes it (c or one of its bases, baseChain). Tools use it to show where each member of a combined part comes from.
 */
export function memberOrigins(c: Structure): { member: a.ComponentMember; origin: MemberOrigin }[] {
    return members(c).map(m => {
        const declared = container(m) ?? c, name = (m as Node).name as string | undefined, redefines = !!(m as Node).redefines;
        return { member: m, origin: origin(declared, redefines, redefines && name ? inheritedMember(declared, name) : undefined) };
    });
}
/** The effective schedule of c with the provenance of every entry (ADD-M01), in the order of schedule(c). */
export function scheduleOrigins(c: Structure): { entry: a.ScheduleEntry; origin: MemberOrigin; ignored?: a.ScheduleEntry }[] {
    const effective: { entry: a.ScheduleEntry; origin: MemberOrigin; ignored?: a.ScheduleEntry }[] = schedule(c).map(e => {
        const declared = container(e) ?? c, base = structureBase(declared), key = entryKey(e);
        const replaces = base ? schedule(base).find(x => entryKey(x) === key) : undefined;
        return { entry: e, origin: origin(declared, !!replaces, replaces) };
    });
    // Ignored entries of c and of the additions it inherits from come last, marked with the inherited entry that stays.
    const ignored = [c, ...baseChain(c)].flatMap(s => ignoredEntries(s)).map(x => ({ entry: x.entry, origin: origin(container(x.entry) ?? c, false, undefined), ignored: x.inherited }));
    return [...effective, ...ignored];
}
export function signature(op: Executable): a.Operation | undefined { return a.isOperation(op) ? op : op.definition.ref; }
export function body(op: Executable): a.OperationBody | undefined { return op.body ?? signature(op)?.body; }
/** The nodes of root in its own flow: every descendant except those inside a nested operation. */
function ownFlowNodes(root: AstNode): AstNode[] {
    const out: AstNode[] = [];
    const visit = (n: AstNode) => {
        for (const x of AstUtils.streamContents(n)) {
            if (isExecutable(x))
                continue;
            out.push(x);
            visit(x);
        }
    };
    visit(root);
    return out;
}
/** Whether n is an item of a statement list: of an operation body, a block (an if branch, a loop, an event line, a part) or a state's braces. */
const isListItem = (n: AstNode): boolean => n.$containerProperty === 'statements' && !!n.$container && (a.isOperationBody(n.$container) || a.isBlock(n.$container) || a.isElseIf(n.$container) || a.isStateStep(n.$container));
/**
 * Whether s has nothing to look at (0.4, RST-R01, RST-D01): a state with no inner state and no parallel whose levels (s
 * and the parents it stands in, up to the list of the flow or of a part) hold nothing but `on entry` and `on exit`. Up to
 * 3.2 such a state was a named step, left at once as by `exit;` written in it; from 0.4 it waits like every state, and
 * since nothing in it or around it can leave it, the flow rests there (SW2024). These are exactly the 3.2 named steps,
 * which `swaml migrate` gives an `exit;` so that they keep their 3.2 meaning.
 */
export function hasNothingToLookAt(s: a.StateStep): boolean {
    if (innerStates(s).length || stateParallel(s))
        return false;
    for (let x: AstNode | undefined = s; x && a.isStateStep(x); x = x.$container)
        if (stateItems(x).some(i => !a.isStateAction(i)))
            return false;
    return true;
}
/**
 * Where an `exit;` goes to make state s go on as a 3.2 named step did (SIF-R01): as the last item of its braces, before the
 * closing brace. text is the whole source text and [start, end) the state's range in it (its CST node); the insertion
 * keeps a one-line state on one line (`state Done { }` becomes `state Done { exit; }`) and puts `exit;` on its own line,
 * indented like the items or one level (two spaces) inside the state, when the closing brace starts a line. The
 * SW2024 quick fix and `swaml migrate` both use it, so they write the same text.
 */
export function exitInsertion(text: string, start: number, end: number): { offset: number; text: string } {
    // The source's own line ending, so that a CRLF source keeps CRLF (review B-1).
    const close = end - 1, lineStart = text.lastIndexOf('\n', close - 1) + 1, eol = text.includes('\r\n') ? '\r\n' : '\n';
    if (/^[ \t]*$/.test(text.slice(lineStart, close))) {
        const stateLine = text.lastIndexOf('\n', start - 1) + 1, stateIndent = /^[ \t]*/.exec(text.slice(stateLine))![0];
        // The indentation of the last non-empty line inside the braces, when deeper than the state's own line.
        const inner = text.slice(text.indexOf('{', start) + 1, lineStart).split(/\r?\n/).filter(l => l.trim()).at(-1);
        const itemIndent = inner !== undefined ? /^[ \t]*/.exec(inner)![0] : '';
        const indent = itemIndent.length > stateIndent.length ? itemIndent : stateIndent + '  ';
        return { offset: lineStart, text: `${indent}exit;${eol}` };
    }
    // One line: `{ }` or `{ on entry { … } }`; exit; goes before the brace with one space on each side.
    const before = text.slice(0, close), gap = /[ \t]*$/.exec(before)![0].length;
    return { offset: close - gap, text: gap ? ' exit;' : ' exit; ' };
}
/**
 * Whether the flow can go on after state s (UNR-S01), given the reachable list items: a reachable `exit;` in its braces
 * that leaves s itself, written at the level of s or in an inner state from which exits cascade to s (the last inner
 * state of each parent on the way), or a reachable parallel in its braces, whose parts may end (conservatively, every
 * parallel counts). A state with nothing to look at is not left (0.4, SIF-R01). A `to S;` leaves s for S, which counts
 * as a reached target instead; `return` and a failure end the operation. Without a reachability predicate every
 * statement in s counts as reachable.
 */
export function stateFallsThrough(s: a.StateStep, reachable: (n: AstNode) => boolean = () => true): boolean {
    for (const n of ownFlowNodes(s)) {
        if (!(a.isParallel(n) || a.isExit(n)) || !reachable(n))
            continue;
        if (a.isParallel(n))
            return true;
        let x = owner(n, a.isStateStep);
        while (x && x !== s) {
            const parent = x.$container;
            if (!a.isStateStep(parent))
                return true;
            const list = parent.statements;
            if (list[list.indexOf(x) + 1])
                break;
            x = parent;
        }
        if (x === s)
            return true;
    }
    return false;
}
/** What UNR-S01 reports: a reachable state that is never left and the statements after it in its list that no flow reaches. */
export type UnreachableRun = { state: a.StateStep; statements: AstNode[]; /** 'to' when a reached jump leaves the state, which then never falls through; 'none' when nothing leaves it. */ leftBy: 'none' | 'to' };
/**
 * The statements of an operation's own flow that are never reached because a state before them in the same list is
 * never left (3.2, UNR-S01). Reachability is computed forwards to a fixpoint over the statement lists of the operation
 * (its body, blocks, state braces and parts of a parallel): the first item of a list is reached when its owner is; the
 * next item when the previous one is reached and is not a state that is never left (every other statement counts as
 * going on, conservatively); a state named by a `to` written in reached code is reached, with every state around it
 * (a jump enters the parents on the way). A state is never left when no reached `exit;` or parallel lets it fall
 * through (stateFallsThrough). For each reached state that is never left, the run is the statements after it in its
 * list up to the first reached one. Tools may grey the statements out; the validator reports one warning per run, at
 * its first statement (UNR-D01).
 */
export function unreachableStatements(op: Executable): UnreachableRun[] {
    const b = body(op);
    if (!b)
        return [];
    const flow = ownFlowNodes(b), states = flow.filter(a.isStateStep);
    if (!states.length)
        return [];
    const jumps = flow.filter(a.isJump), byName = new Map(states.map(s => [s.name, s] as const));
    const reached = new Set<AstNode>();
    const reachable = (n: AstNode): boolean => { for (let p: AstNode | undefined = n; p && p !== b; p = p.$container) if (isListItem(p) && !reached.has(p)) return false; return true; };
    const never = new Map<a.StateStep, boolean>();
    const neverLeft = (s: a.StateStep) => never.get(s) ?? never.set(s, !stateFallsThrough(s, reachable)).get(s)!;
    const isList = (n: AstNode): n is a.OperationBody | a.Block | a.ElseIf | a.StateStep => a.isOperationBody(n) || a.isBlock(n) || a.isElseIf(n) || a.isStateStep(n);
    for (let changed = true; changed;) {
        changed = false;
        never.clear();
        const add = (n: AstNode) => { if (!reached.has(n)) { reached.add(n); changed = true; } };
        // Depth first in text order, so a state's braces are visited before the item after it asks whether it is left
        // (one pass per jump instead of one pass per state, review round 3).
        const visit = (n: AstNode): void => {
            if (isList(n)) {
                const items = n.statements as AstNode[];
                for (let k = 0; k < items.length; k++) {
                    if (k === 0 || reached.has(items[k - 1]) && !(a.isStateStep(items[k - 1]) && neverLeft(items[k - 1] as a.StateStep)))
                        add(items[k]);
                    if (reached.has(items[k]))
                        visit(items[k]);
                }
                return;
            }
            for (const x of AstUtils.streamContents(n))
                if (!isExecutable(x))
                    visit(x);
        };
        visit(b);
        for (const j of jumps) {
            const target = j.target !== undefined ? byName.get(j.target) : undefined;
            if (target && reachable(j))
                for (let p: AstNode | undefined = target; p && p !== b; p = p.$container)
                    if (isListItem(p))
                        add(p);
        }
    }
    never.clear();
    const runs: UnreachableRun[] = [];
    for (const s of states) {
        if (!reachable(s) || !neverLeft(s))
            continue;
        const list = (s.$container as { statements: AstNode[] }).statements, after: AstNode[] = [];
        for (const n of list.slice(list.indexOf(s) + 1)) {
            if (reached.has(n))
                break;
            after.push(n);
        }
        if (after.length)
            runs.push({ state: s, statements: after, leftBy: ownFlowNodes(s).some(j => a.isJump(j) && reachable(j) && !ownFlowNodes(s).some(x => a.isStateStep(x) && x.name === j.target) && j.target !== s.name) ? 'to' : 'none' });
    }
    return runs;
}
/** The states of an operation's own body (not of nested operations), parents before their inner states, in source order (SIF-G01). */
export function flowStates(op: Executable): a.StateStep[] {
    const b = body(op);
    if (!b)
        return [];
    const out: a.StateStep[] = [];
    const visit = (n: AstNode) => {
        for (const x of AstUtils.streamContents(n)) {
            if (isExecutable(x))
                continue;
            if (a.isStateStep(x))
                out.push(x);
            visit(x);
        }
    };
    visit(b);
    return out;
}
/** An operation with states (SIF-S01): an operation whose body contains a state statement. */
export function isStateful(op: Executable): boolean { return flowStates(op).length > 0; }
/** What a statement standing in a state reads (SIF-R07, SIF-R08): see statementReads. */
export type StatementReads = { attributes: Set<string>; cells: Set<string>; names: Set<string> };
/**
 * What a statement standing in a state reads, directly or through the operations it calls, resolved in the effective
 * structure c (a specialization's or a usage's redefinition replaces the base operation, SIF-R07):
 * - attributes: the attributes of c it reads that no visible local, parameter or binding hides;
 * - cells: the sample cells, as port.member, of its sampled reads (a binding or parameter named like the port hides it);
 * - names: every name it reads, the locals of the flow included, for the own-write re-look (SIF-R08); inside a called
 *   operation only its attribute reads count, since its own locals and parameters are not the machine's.
 * A remote call (a request through a port) reads nothing of c.
 */
export function statementReads(item: AstNode, c: Structure): StatementReads {
    const out: StatementReads = { attributes: new Set(), cells: new Set(), names: new Set() };
    const attributes = new Set(members(c).filter(a.isAttribute).map(x => x.name)), visited = new Set<AstNode>();
    const visit = (root: AstNode, own: boolean) => {
        for (const n of AstUtils.streamAst(root)) {
            if (a.isReferenceExpression(n)) {
                const head = (n.path ?? '').split('.')[0];
                if (!head)
                    continue;
                if (own)
                    out.names.add(head);
                if (localVisible(n, head))
                    continue;
                if (attributes.has(head)) {
                    out.attributes.add(head);
                    out.names.add(head);
                    continue;
                }
                const sampled = sampledReadForm(n, c);
                // An element of a port family read by a literal is its own cell; read by a name, any element's (PRT-S06).
                const literal = sampled?.element && a.isLiteral(sampled.element) ? sampled.element.number : undefined;
                if (sampled)
                    for (const element of literal !== undefined ? [`${sampled.port.name}[${literal}]`] : portElements(sampled.port))
                        out.cells.add(`${element}.${sampled.member.name}`);
            }
            else if (a.isCallExpression(n) && n.target && !n.target.includes('.')) {
                const op = localOperation(n, n.target, c), b = op && isExecutable(op) ? body(op) : undefined;
                if (b && !visited.has(b)) {
                    visited.add(b);
                    visit(b, false);
                }
            }
        }
    };
    visit(item, true);
    return out;
}
/** A state's inner states: the states standing in its braces (SIF-S03). */
export const innerStates = (s: a.StateStep): a.StateStep[] => s.statements.filter(a.isStateStep);
/**
 * A state's items: everything in its braces before (and, in an invalid text, between) its inner states (SIF-S03). A
 * parallel standing in the braces is the state's inner content like inner states (PAR-S03), never an item of a look.
 */
export const stateItems = (s: a.StateStep): Exclude<a.StateMember, a.StateStep | a.Parallel>[] => s.statements.filter((x): x is Exclude<a.StateMember, a.StateStep | a.Parallel> => !a.isStateStep(x) && !a.isParallel(x));
/** The parallel standing directly in a state's braces, its inner content (3.1, PAR-S03), if any. */
export const stateParallel = (s: a.StateStep): a.Parallel | undefined => s.statements.find(a.isParallel);
/** The part (block) of a parallel that contains n, and that parallel, innermost first; empty outside every part (PAR-S06, PAR-S07). */
export function enclosingParts(n: AstNode): { parallel: a.Parallel; part: a.Block }[] {
    const out: { parallel: a.Parallel; part: a.Block }[] = [];
    for (let child: AstNode = n, p = n.$container; p && !isExecutable(p); child = p, p = p.$container)
        if (a.isParallel(p) && a.isBlock(child))
            out.push({ parallel: p, part: child });
    return out;
}
/** A body written without braces (SIF-S08): only the concrete syntax tells it apart from { exit; } or { to S; }. */
export const isShortBody = (b: a.Block): boolean => !!b.$cstNode && !b.$cstNode.text.startsWith('{');
export const isExecutable = (n: AstNode): n is Executable => a.isOperation(n) || a.isOperationUsage(n);
/**
 * The host intrinsics of the 3.0 library packages (WP3-L01, WP3-L02, WP3-L03, WP3-M01): operation defs of the
 * built-in document swaml-3.0.swaml whose bodies are documentation only. A host evaluates them (chapter 6).
 * Swaml::Math keeps its 2.2 intrinsics and their handling unchanged (WP3-L04).
 */
export const LIBRARY_INTRINSICS: Readonly<Record<string, 'sqrt' | 'intText' | 'realText' | 'now'>> = { 'Swaml::Numeric::sqrt': 'sqrt', 'Swaml::Text::intText': 'intText', 'Swaml::Text::realText': 'realText', 'Swaml::Time::now': 'now' };
export type LibraryIntrinsic = 'sqrt' | 'intText' | 'realText' | 'now';
/** The URI of the built-in document of the 3.0 library packages (WP3-M01). */
export const LIBRARY_3_0_URI = 'builtin:/swaml-3.0.swaml';
const libraryText = (text: string) => text.replace(/^﻿/u, '').replaceAll('\r\n', '\n').replace(/\s+$/u, '');
const LIBRARY_TEXTS = [libraryText(STANDARD_LIBRARY), libraryText(STANDARD_LIBRARY_3_0)];
const LIBRARY_COPY_MIN = Math.min(...LIBRARY_TEXTS.map(t => t.length)), LIBRARY_COPY_MAX = 2 * Math.max(...LIBRARY_TEXTS.map(t => t.length)) + 4096;
/**
 * Whether text is a copy of a built-in library document, 2.2 or 3.0. Only a leading byte order mark, line ends and
 * whitespace at the end of the file may differ; any other change makes it user source. A text whose length rules
 * out a copy is never normalized.
 */
export const isLibraryCopy = (text: string): boolean => {
    if (text.length < LIBRARY_COPY_MIN || text.length > LIBRARY_COPY_MAX)
        return false;
    const t = libraryText(text);
    return t === LIBRARY_TEXTS[0] || t === LIBRARY_TEXTS[1];
};
/** Copy detection per text document, recomputed only when its version or text changes (WP3 review R4). */
const copies = new WeakMap<object, { version: number; text: string; copy: boolean }>();
export function isLibraryCopyDocument(document: { uri: { scheme: string }; textDocument: { version: number; getText(): string } }): boolean {
    if (document.uri.scheme === 'builtin')
        return false;
    const text = document.textDocument.getText(), known = copies.get(document.textDocument);
    if (known && known.version === document.textDocument.version && known.text === text)
        return known.copy;
    const copy = isLibraryCopy(text);
    copies.set(document.textDocument, { version: document.textDocument.version, text, copy });
    return copy;
}
/**
 * A declared intrinsic of the 3.0 library, in the built-in document or a byte-equal copy of it: its body is
 * documentation only, so the return-path and package-definition checks exempt it by identity, as they exempt
 * Swaml::Math (WP3-M01). Only the built-in declaration is evaluated (libraryIntrinsic).
 */
export function declaredIntrinsic(op: AstNode | undefined): boolean {
    if (op && a.isOperationUsage(op))
        return !op.body && declaredIntrinsic(op.definition?.ref);
    if (!op ||!a.isOperation(op) || !op.definition || !a.isPackage(op.$container) || !Object.hasOwn(LIBRARY_INTRINSICS, identity(op)))
        return false;
    const document = AstUtils.getDocument(op);
    return document.uri.scheme === 'builtin' || isLibraryCopyDocument(document);
}
/** The 3.0 host intrinsic op is, if any: only the built-in library's declaration counts, never a same-named user operation. */
export function libraryIntrinsic(op: AstNode | undefined): LibraryIntrinsic | undefined {
    // A usage of an intrinsic definition without its own body is that intrinsic; a usage body replaces it.
    if (op && a.isOperationUsage(op))
        return op.body ? undefined : libraryIntrinsic(op.definition?.ref);
    if (!op || !a.isOperation(op) || !op.definition || !a.isPackage(op.$container) || !Object.hasOwn(LIBRARY_INTRINSICS, identity(op)))
        return undefined;
    return AstUtils.getDocument(op).uri.scheme === 'builtin' ? LIBRARY_INTRINSICS[identity(op)] : undefined;
}
/**
 * Swaml::Time::now, the logical clock (WP3-L03). Its effect class is reads state (WP3-S01): it is rejected in
 * attribute and member initializers (SW2006, WP3-D01) and never reported as a stale read (WP3-S02).
 * Hook for WP4-S05 (the constant sublanguage) and WP5-S03 (completion guards): both reject a call for which
 * this is true.
 */
export const isClockRead = (op: AstNode | undefined): boolean => libraryIntrinsic(op) === 'now';
export function localOperation(n: AstNode, name: string, c?: Structure): Executable | undefined {
    const op = isExecutable(n) ? n : owner(n, isExecutable);
    // The enclosing operation's siblings are deliberately absent: no closure capture.
    const nested = op && body(op)?.operations.find(x => x.name === name);
    if (nested)
        return nested;
    if (op?.name === name)
        return op;
    return (c ?? container(n)) && members((c ?? container(n))!).filter(isExecutable).find(x => x.name === name);
}
export function typeKey(t?: a.TypeRef): string {
    if (!t)
        return 'void';
    // A 3.2 returns void, an error in 0.4 (KWR-D01), types as no result, so that it is the only error reported for it.
    const base = t.primitive ?? (t.type?.ref ? identity(t.type.ref) : t.type?.$refText === 'void' && t.size === undefined ? 'void' : '?');
    return t.size !== undefined ? `${base}[${t.size}]` : base;
}
export const numeric = (t: string) => ['byte', 'uint', 'int', 'real'].includes(t);
export const integral = (t: string) => ['byte', 'uint', 'int'].includes(t);
export function assignable(from: string, to: string, literal?: number): boolean {
    if (from === '?' || to === '?')
        return true;
    if (from === to)
        return true;
    if (numeric(from) && numeric(to)) {
        if (['byte', 'uint', 'int', 'real'].indexOf(from) <= ['byte', 'uint', 'int', 'real'].indexOf(to))
            return true;
        return integral(from) && literal !== undefined && integral(to) && Number.isSafeInteger(literal) && (to === 'int' || literal >= 0 && (to !== 'byte' || literal <= 255));
    }
    return false;
}
/**
 * The type of a conditional expression (WP2-S02): the common type of its branches under scalar widening
 * byte, uint, int, real; any other types (bool, string, records, enums, arrays) must be identical. Undefined
 * when the branches have no common type. An unknown branch type ('?') yields the other branch's type.
 */
export function conditionalType(then: string, otherwise: string): string | undefined {
    if (then === '?' || then === otherwise)
        return otherwise;
    if (otherwise === '?')
        return then;
    const order = ['byte', 'uint', 'int', 'real'];
    return numeric(then) && numeric(otherwise) ? order[Math.max(order.indexOf(then), order.indexOf(otherwise))] : undefined;
}
/**
 * The value of an integer literal, optionally negated, as the 2.2 type and index rules fold it. A duration literal
 * folds to its nanoseconds (WP4-S01); no 2.2 source has one in an expression. This is not the constant sublanguage
 * of periods and deadlines, which constantValue evaluates (WP4-M02): this fold stays literal-only so that the 2.2
 * rules that use it keep their diagnostics.
 */
export function constantNumber(e?: a.Expression): number | undefined {
    if (a.isLiteral(e))
        return e.duration ? nanos(e.duration) : e.number;
    if (a.isUnaryExpression(e) && e.operator === '-') {
        const n = constantNumber(e.operand);
        return n === undefined ? undefined : -n;
    }
    return undefined;
}
export function nanos(d: a.Duration): number { return d.value * ({ ns: 1, us: 1000, ms: 1000000, s: 1000000000 }[d.unit]); }
/**
 * The duration literal of a policy setting written in its 2.2 form, such as requestTimeout = 1s; (WP4-M01). Since
 * 3.0 a setting has the single form name = Expression; (WP4-G01), so a 2.2 duration setting is Literal{duration}.
 */
export function settingDuration(s: a.PolicySetting): a.Duration | undefined { return a.isLiteral(s.value) ? s.value.duration : undefined; }
/** The keywords that the grammar also accepts as names (rule Name). */
const NAME_WORDS = new Set(['reversed', 'to', 'times', 'name', 'kind', 'path', 'use', 'case', 'test', 'associate', 'by', 'ns', 'us', 'ms', 's', 'view', 'state', 'in', 'out']);
/**
 * The canonical display text of an expression (WP4-S07): its tokens without comments or layout, integers in decimal
 * and names in canonical spelling, one space between tokens except none after ( [ . :: and none before ) ] , . ::,
 * none before the index [ of a value and the argument list ( of a call or try, and none inside a duration literal
 * (1ms). A parenthesized subexpression and an array literal are spaced like any operand: a * (b + c), [1, 2].
 * Messages and projections show this text; it keeps the unit of a literal (deadline (3ms) shows 3ms). Diagnostic text may quote additional names.
 */
export function displayText(e: a.Expression, style?: typeof MESSAGE_SPELLING): string {
    const leaves = e.$cstNode ? CstUtils.flattenCst(e.$cstNode).filter(n => !n.hidden).toArray() : [];
    let text = '';
    leaves.forEach((leaf, i) => {
        const type = leaf.tokenType.name, word = style !== undefined && !a.isDuration(leaf.astNode) && (type === 'ID' || type === leaf.text && NAME_WORDS.has(leaf.text));
        const image = type === 'UNRESTRICTED_NAME' ? formatName(decodeQuotedName(leaf.text), style) : word ? formatName(leaf.text, style) : type === 'INT' ? String(Number(leaf.text)) : leaf.text;
        const previous = leaves[i - 1];
        const glued = !previous || ['(', '[', '.', '::'].includes(previous.text) || [')', ']', ',', '.', '::'].includes(leaf.text)
            || a.isDuration(leaf.astNode) && previous.astNode === leaf.astNode
            || leaf.text === '(' && (a.isCallExpression(leaf.astNode) || a.isTryExpression(leaf.astNode))
            || leaf.text === '[' && !a.isArrayLiteral(leaf.astNode);
        text += (glued ? '' : ' ') + image;
    });
    return text;
}
/**
 * The trigger identity text of an expression (WP4-S07): a single integer or duration literal, parenthesized or not,
 * is its value in nanoseconds, so every (20ms) and every 20ms (and every 20000us) have the same identity; any other
 * expression is its display text, so every (2 * 10ms) is another trigger. Tokens stay separated by a space, so an
 * operator sequence such as a or b can never equal a name.
 */
export function expressionText(e: a.Expression): string {
    if (a.isLiteral(e) && e.duration)
        return String(nanos(e.duration));
    if (a.isLiteral(e) && e.number !== undefined && !e.$cstNode?.text.includes('.'))
        return String(e.number);
    return displayText(e);
}
/** Why an expression is not a constant duration, or why its value cannot be computed (WP4-S05, WP4-D03, WP4-D07). */
export type ConstantProblem =
    /** A call (try included); clock is true for Swaml::Time::now() (WP3-S01). */
    | { kind: 'call'; node: a.CallExpression | a.TryExpression; clock: boolean }
    /** A name that is not a const attribute of the occurrence: mutable attributes, locals, parameters, receive bindings. */
    | { kind: 'state'; node: a.ReferenceExpression }
    /** A value other than an integer, duration or boolean: array and record literals, enum literals, fields of const attributes. */
    | { kind: 'value'; node: a.Expression }
    /** A const attribute whose effective initializer refers back to itself. */
    | { kind: 'cycle'; node: a.ReferenceExpression; attribute: a.Attribute }
    /** A / whose quotient is not an exact integer, or a / or % whose divisor is zero, in this occurrence. */
    | { kind: 'division'; node: a.BinaryExpression; left: bigint; right: bigint }
    /** A duration operation left its domain before the final period or deadline was calculated. */
    | { kind: 'durationRange'; node: a.Expression; value: bigint }
    /** Operands of the wrong type, which the type rules report (SW2002). */
    | { kind: 'type'; node: a.Expression };
export type ConstantResult = { value: bigint | boolean; problem?: undefined } | { value?: undefined; problem: ConstantProblem };
/**
 * The constant sublanguage evaluator (WP4-S05, WP4-M02): the value of a period or deadline expression in one
 * expanded occurrence. Allowed are integer, duration and boolean literals; const attributes of the occurrence with
 * their effective value after redefinition (the members of the occurrence's structure), whose effective
 * initializers are themselves in the sublanguage and acyclic; unary - and not; + - * / %; comparisons; and, or; the
 * conditional; parentheses. In this sublanguage / on integers is exact integral division: a non-exact quotient or
 * a zero divisor is a problem of the occurrence. Arithmetic is exact (bigint); whether the result is a positive
 * representable duration is the caller's check (representableDuration, entryPeriod, entryDeadline). Membership
 * problems of the whole expression (both branches of a conditional and every const attribute it reaches) come
 * before value problems; within each, the first in evaluation order. The occurrence is the component usage of an
 * expanded occurrence, or a definition, whose own const attribute values a definition-level check uses.
 */
export function constantValue(e: a.Expression, occurrence: Structure, expected?: 'duration' | 'count'): ConstantResult {
    const problem = constantMembership(e, occurrence, new Set());
    if (problem) return { problem };
    const result = evaluateConstant(e, occurrence);
    if (result.problem) return result;
    if (expected && (typeof result.value !== 'bigint' || !!result.duration !== (expected === 'duration')))
        return { problem: { kind: 'type', node: e } };
    return { value: result.value };
}
/** The const attribute a single-name reference names in the occurrence, if any. */
function constantAttribute(e: a.ReferenceExpression, occurrence: Structure): a.Attribute | undefined {
    if (e.path.includes('.') || e.index || e.selectors?.length)
        return undefined;
    const found = members(occurrence).filter(a.isAttribute).find(x => x.name === e.path);
    return found?.constant ? found : undefined;
}
function constantMembership(e: a.Expression, occurrence: Structure, visiting: Set<a.Attribute>): ConstantProblem | undefined {
    // Literals of other types (real, string) are left to the type rules (SW2002), which report them once.
    if (a.isLiteral(e))
        return undefined;
    if (a.isReferenceExpression(e)) {
        const attribute = constantAttribute(e, occurrence);
        if (!attribute) {
            const head = members(occurrence).filter(a.isAttribute).find(x => x.name === e.path.split('.')[0]);
            // A field or element of a const attribute, or an enum literal, is a value outside the sublanguage.
            return head ? head.constant ? { kind: 'value', node: e } : { kind: 'state', node: e } : e.path.includes('.') ? { kind: 'value', node: e } : { kind: 'state', node: e };
        }
        if (visiting.has(attribute))
            return { kind: 'cycle', node: e, attribute };
        visiting.add(attribute);
        const inner = constantMembership(attribute.value, occurrence, visiting);
        visiting.delete(attribute);
        return inner;
    }
    if (a.isCallExpression(e) || a.isTryExpression(e)) {
        const target = a.isCallExpression(e) ? resolveCall(e) : undefined;
        return { kind: 'call', node: e, clock: !!target && isExecutable(target) && isClockRead(target) };
    }
    if (a.isUnaryExpression(e))
        return constantMembership(e.operand, occurrence, visiting);
    if (a.isBinaryExpression(e))
        return constantMembership(e.left, occurrence, visiting) ?? constantMembership(e.right, occurrence, visiting);
    if (a.isConditionalExpression(e))
        return constantMembership(e.condition, occurrence, visiting) ?? constantMembership(e.then, occurrence, visiting) ?? constantMembership(e.otherwise, occurrence, visiting);
    return { kind: 'value', node: e };
}
/** The operation a call names, resolved as the effect analysis resolves it. */
function resolveCall(n: a.CallExpression): AstNode | undefined {
    if (n.target.includes('.'))
        return undefined;
    const model = AstUtils.getDocument(n).parseResult.value as a.Model;
    return localOperation(n, n.target, container(n)) ?? resolve(n, n.target, workspaceModels.get(model) ?? [model]);
}
// Preserve units across references and intermediate operations. Integer counts
// retain their exact bigint arithmetic until they produce a duration.
type ConstantTerm = ConstantResult & { duration?: boolean };
function timeConstant(node: a.Expression, value: bigint): ConstantTerm {
    return value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)
        ? { problem: { kind: 'durationRange', node, value } }
        : { value, duration: true };
}
function evaluateConstant(e: a.Expression, occurrence: Structure, typesOnly = false): ConstantTerm {
    const type = (): ConstantResult => ({ problem: { kind: 'type', node: e } });
    if (a.isLiteral(e) && e.duration) {
        const value = nanos(e.duration);
        // An incomplete or excessively large editor token already has SW2013.
        return Number.isSafeInteger(value) ? timeConstant(e, BigInt(value)) : type();
    }
    if (a.isLiteral(e))
        return e.boolean !== undefined ? { value: e.boolean === 'true' } : e.number !== undefined && !e.$cstNode?.text.includes('.') && Number.isSafeInteger(e.number) ? { value: BigInt(e.number) } : type();
    if (a.isReferenceExpression(e)) {
        const attribute = constantAttribute(e, occurrence)!;
        const value = evaluateConstant(attribute.value, occurrence, typesOnly);
        if (value.problem) return value;
        const primitive = attribute.type?.primitive ?? '';
        if (attribute.type?.size !== undefined || (value.duration ? primitive !== 'duration'
            : typeof value.value === 'boolean' ? primitive !== 'bool' : !['byte', 'uint', 'int'].includes(primitive))) return type();
        return value;
    }
    if (a.isUnaryExpression(e)) {
        const v = evaluateConstant(e.operand, occurrence, typesOnly);
        if (v.problem)
            return v;
        if (v.duration) return type();
        return e.operator === 'not' ? typeof v.value === 'boolean' ? { value: !v.value } : type() : typeof v.value === 'bigint' ? { value: -v.value } : type();
    }
    if (a.isConditionalExpression(e)) {
        const c = evaluateConstant(e.condition, occurrence, typesOnly);
        if (c.problem) return c;
        if (typeof c.value !== 'boolean') return type();
        // Both arms need the same kind even while editing an invalid model.
        // Leave arithmetic in the unselected arm unevaluated (WP4-S05).
        const selected = evaluateConstant(c.value ? e.then : e.otherwise, occurrence, typesOnly);
        if (selected.problem) return selected;
        const other = evaluateConstant(c.value ? e.otherwise : e.then, occurrence, true);
        if (other.problem) return other;
        return !!selected.duration !== !!other.duration || typeof selected.value !== typeof other.value ? type() : selected;
    }
    if (!a.isBinaryExpression(e))
        return type();
    const l = evaluateConstant(e.left, occurrence, typesOnly);
    if (l.problem)
        return l;
    // Membership has already visited both sides. A skipped boolean operand
    // must still type-check, but its arithmetic never runs (WP4-S05).
    const skipped = e.operator === 'and' && l.value === false || e.operator === 'or' && l.value === true;
    const r = evaluateConstant(e.right, occurrence, typesOnly || skipped);
    if (r.problem)
        return r;
    const x = l.value, y = r.value, op = e.operator;
    if (l.duration || r.duration) {
        const operand = (term: ConstantTerm) => term.duration ? 'duration' : typeof term.value === 'boolean' ? 'bool' : 'int';
        if (!durationResult(op, operand(l), operand(r))) return type();
    }
    if (op === 'and' || op === 'or')
        return typeof x === 'boolean' && typeof y === 'boolean' ? { value: op === 'and' ? x && y : x || y } : type();
    if (op === '==' || op === '!=')
        return typeof x === typeof y ? { value: (x === y) === (op === '==') } : type();
    if (typeof x !== 'bigint' || typeof y !== 'bigint')
        return type();
    if (['<', '<=', '>', '>='].includes(op))
        return { value: op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y };
    if (typesOnly) return { value: 0n, duration: l.duration || r.duration };
    if ((op === '/' || op === '%') && (y === 0n || op === '/' && x % y !== 0n))
        return { problem: { kind: 'division', node: e, left: x, right: y } };
    const value = op === '+' ? x + y : op === '-' ? x - y : op === '*' ? x * y : op === '/' ? x / y : x % y;
    return l.duration || r.duration ? timeConstant(e, value) : { value };
}
/** Whether a constant value is a duration: a positive integer number of nanoseconds that is a safe integer (WP4-S06). */
export const representableDuration = (v: bigint | boolean | undefined): v is bigint => typeof v === 'bigint' && v > 0n && v <= BigInt(Number.MAX_SAFE_INTEGER);
/**
 * The effective period of an every entry in an expanded occurrence, in nanoseconds (WP4-S04, WP4-S06, WP4-M02,
 * WP4-M03): the literal of every 20ms, or the constant value of every (e) in that occurrence. Undefined for other
 * entries and when the value is not a positive representable duration (a validation error). Consumers read
 * periods through this function rather than entry.period, which a computed period leaves undefined.
 */
export function entryPeriod(e: a.ScheduleEntry, occurrence?: Structure): number | undefined {
    if (e.period) {
        const value = nanos(e.period);
        return Number.isSafeInteger(value) && value > 0 ? value : undefined;
    }
    if (!e.periodValue || !occurrence)
        return undefined;
    const v = constantValue(e.periodValue, occurrence, 'duration').value;
    return representableDuration(v) ? Number(v) : undefined;
}
/**
 * The effective deadline of an entry in an expanded occurrence, in nanoseconds (WP4-S04, WP4-M02, WP4-M03): an
 * explicit deadline wins, literal (deadline 10ms) or computed (deadline (e)); without one, the period of an every
 * entry, literal or computed; otherwise undefined. The simulator, the validator and the projection all read it
 * here, so they cannot disagree. Without an occurrence (a definition), computed parts are undefined.
 */
export function entryDeadline(e: a.ScheduleEntry, occurrence?: Structure): number | undefined {
    if (e.deadline) {
        const value = nanos(e.deadline);
        return Number.isSafeInteger(value) && value > 0 ? value : undefined;
    }
    if (e.deadlineValue) {
        if (!occurrence)
            return undefined;
        const v = constantValue(e.deadlineValue, occurrence, 'duration').value;
        return representableDuration(v) ? Number(v) : undefined;
    }
    return entryPeriod(e, occurrence);
}
/**
 * The trigger identity of a schedule entry (WP4-S07, WP4-M04): its receive or call member, its after predecessor, or
 * the period of an every entry, a literal or single parenthesized literal as nanoseconds, any other expression as
 * its canonical text (expressionText). A release guard (WP7) is not part of it.
 */
export function triggerIdentity(e: a.ScheduleEntry): string {
    // A bound index takes every element whatever its name (PRT-S07), so lower[k].frame and lower[j].frame are one trigger.
    const bound = indexBinding(e.endpoint);
    return (bound !== undefined ? e.endpoint!.replace(`[${indexText(bound)}]`, '[]') : e.endpoint) ?? e.predecessor ?? (e.period ? String(nanos(e.period)) : e.periodValue ? expressionText(e.periodValue) : '');
}
export function portMembers(p: a.PortUsage): a.PortMember[] { return p.definition?.ref?.members ?? p.members; }
export function direction(p: a.PortUsage, m: a.PortMember): 'provides' | 'requires' { return p.reversed ? m.direction === 'provides' ? 'requires' : 'provides' : m.direction; }
/** One segment of a source path: its name and the text of its index, a literal or a name, if it has one (PRT-S03, PRT-S06). */
export function segment(text: string): { name: string; index?: string } {
    const m = /^(.*?)\[([^\]]*)\]$/.exec(text);
    return m ? { name: m[1], index: m[2] } : { name: text };
}
/** Whether an index text is a literal (PRT-S03); any other index text is a name (PRT-S06, PRT-S07). */
export const isLiteralIndex = (index: string): boolean => /^\d+$/.test(index);
/** The count of a port family (0.5, PRT-S01), or undefined for a single port. */
export function portSize(p: a.PortUsage): number | undefined { return p.size === undefined ? undefined : validPortCount(p.size) ? p.size : 1; }
/**
 * The reference validation limit of the count of one port family (PRT-S01, SW2013), as for expanded occurrences. A count
 * that is not a positive safe integer up to it is an error, and tools read such a family as one element, so nothing
 * expands it (review S2).
 */
export const PORT_COUNT_LIMIT = 10000;
export const validPortCount = (n: number): boolean => Number.isSafeInteger(n) && n >= 1 && n <= PORT_COUNT_LIMIT;
/** The ports of one port usage in an occurrence (PRT-S02): its name for a single port, name[0] to name[n-1] for a family. */
export function portElements(p: a.PortUsage): string[] {
    const size = portSize(p);
    return size === undefined ? [p.name] : Array.from({ length: size }, (_, i) => `${p.name}[${i}]`);
}
/**
 * PRT-S03 to PRT-S05. A traversal resolves both ends during family expansion and again for each
 * concrete pair. Index the effective members of each structure once in that traversal. Keep the
 * first declaration of each kind, just as find() does during recovery from duplicate names.
 * The index must not outlive this synchronous pass: a rebuild can relink an unchanged usage.
 */
export function connectionResolver(owner: Structure) {
    const index = new Map<Structure, { parts: Map<string, a.ComponentUsage>; ports: Map<string, a.PortUsage> }>();
    const lookup = (structure: Structure) => {
        let found = index.get(structure);
        if (!found) {
            found = { parts: new Map(), ports: new Map() };
            for (const member of members(structure)) {
                if (a.isComponentUsage(member) && !found.parts.has(member.name))
                    found.parts.set(member.name, member);
                if (a.isPortUsage(member) && !found.ports.has(member.name))
                    found.ports.set(member.name, member);
            }
            index.set(structure, found);
        }
        return found;
    };
    return {
        endpoint: (path: string) => resolveEndpoint(owner, path, lookup),
        pairs: (link: a.Connect) => pairEnds(resolveEnd(owner, link.source, lookup), resolveEnd(owner, link.target, lookup))
    };
}
type EndLookup = (structure: Structure) => { parts: ReadonlyMap<string, a.ComponentUsage>; ports: ReadonlyMap<string, a.PortUsage> };
/**
 * The connection end at path in c, one port: an owned port or a port of an immediate child, with the literal index a
 * part family member needs and the literal index a port family element needs (PRT-S03), such as channels[0].lower,
 * lower[1] or hub.lower[0]. A family named without its index is no single end: connectionPairs expands it (PRT-S04).
 */
export function endpoint(c: Structure, path: string) {
    return resolveEndpoint(c, path);
}
function resolveEndpoint(c: Structure, path: string, lookup?: EndLookup): {
    port: a.PortUsage;
    structure: Structure;
    child: boolean;
    path: string;
    /** The element of a port family (PRT-S02), absent for a single port. */
    index?: number;
} | undefined {
    const parts = path.split('.');
    let structure = c;
    if (parts.length === 2) {
        const match = /^(.+?)(?:\[(\d+)\])?$/.exec(parts[0]);
        const child = match && (lookup ? lookup(c).parts.get(match[1]) : members(c).filter(a.isComponentUsage).find(x => x.name === match[1]));
        const size = child ? partSize(child) : undefined;
        if (!child || (size !== undefined ? match![2] === undefined || Number(match![2]) >= size : match![2] !== undefined))
            return undefined;
        structure = child;
    }
    else if (parts.length !== 1)
        return undefined;
    const { name, index } = segment(parts.at(-1)!);
    const port = lookup ? lookup(structure).ports.get(name) : members(structure).filter(a.isPortUsage).find(x => x.name === name);
    if (!port)
        return undefined;
    const size = portSize(port);
    if (index === undefined ? size !== undefined : size === undefined || !isLiteralIndex(index) || Number(index) >= size)
        return undefined;
    return { port, structure, child: parts.length === 2, path, ...(index !== undefined ? { index: Number(index) } : {}) };
}
/**
 * Why a connection end names no port (PRT-D01 to PRT-D03): unknown (no owned port or port of an immediate child, or a
 * part index problem, which keeps the 0.4 message), an index on a single port, an index outside a port family's count or
 * not a literal, or two families without an index in one end.
 */
export type EndProblem = { kind: 'unknown' } | { kind: 'single'; port: a.PortUsage; index: string } | { kind: 'range'; port: a.PortUsage; index: string; size: number } | { kind: 'twoFamilies'; part: string; port: string };
/** A connection end expanded to its ports (PRT-S04): one element path, or every element of the one family it names without an index. */
export type ExpandedEnd = { ends: string[]; port: a.PortUsage; child: boolean; family?: { name: string; size: number; kind: 'part' | 'port' } } | { problem: EndProblem };
function expandFrom(heads: { name: string; structure: Structure; prefix: string[]; family?: { name: string; size: number } } | undefined, child: boolean, portSegment: string, lookup?: EndLookup): ExpandedEnd {
    if (!heads)
        return { problem: { kind: 'unknown' } };
    const { name, index } = segment(portSegment);
    const port = lookup ? lookup(heads.structure).ports.get(name) : members(heads.structure).filter(a.isPortUsage).find(x => x.name === name);
    if (!port)
        return { problem: { kind: 'unknown' } };
    const size = portSize(port);
    let tails: string[];
    if (index !== undefined) {
        if (size === undefined)
            return { problem: { kind: 'single', port, index } };
        if (!isLiteralIndex(index) || Number(index) >= size)
            return { problem: { kind: 'range', port, index, size } };
        tails = [`${name}[${index}]`];
    }
    else
        tails = portElements(port);
    if (heads.family && size !== undefined && index === undefined)
        return { problem: { kind: 'twoFamilies', part: heads.family.name, port: name } };
    const ends = heads.prefix.flatMap(h => tails.map(t => h ? `${h}.${t}` : t));
    const family = heads.family ? { ...heads.family, kind: 'part' as const } : size !== undefined && index === undefined ? { name, size, kind: 'port' as const } : undefined;
    return { ends, port, child, ...(family ? { family } : {}) };
}
/** Expands one end of a connection of c (PRT-S03, PRT-S04). */
export function expandEnd(c: Structure, path: string): ExpandedEnd {
    return resolveEnd(c, path);
}
function resolveEnd(c: Structure, path: string, lookup?: EndLookup): ExpandedEnd {
    const parts = path.split('.');
    if (parts.length === 1)
        return expandFrom({ name: '', structure: c, prefix: [''] }, false, parts[0], lookup);
    if (parts.length !== 2)
        return { problem: { kind: 'unknown' } };
    const match = /^(.+?)(?:\[(\d+)\])?$/.exec(parts[0]);
    const child = match && (lookup ? lookup(c).parts.get(match[1]) : members(c).filter(a.isComponentUsage).find(x => x.name === match[1]));
    const size = child ? partSize(child) : undefined;
    // A part index keeps the 0.4 rule and message: a family member needs a literal in range, a single part none.
    if (!child || (match![2] !== undefined && (size === undefined || Number(match![2]) >= size)))
        return { problem: { kind: 'unknown' } };
    const family = size !== undefined && match![2] === undefined ? { name: child.name, size } : undefined;
    const prefix = family ? Array.from({ length: size! }, (_, i) => `${match![1]}[${i}]`) : [parts[0]];
    return expandFrom({ name: child.name, structure: child, prefix, ...(family ? { family } : {}) }, true, parts[1], lookup);
}
/** Expands one end of a package connection, occurrence.port, occurrence.port[i] or a whole port family (PRT-S03, PRT-S04). */
export function expandPackageEnd(p: a.Package, path: string): ExpandedEnd {
    const parts = path.split('.');
    const structure = parts.length === 2 ? packageOccurrences(p).find(x => x.name === parts[0]) : undefined;
    return expandFrom(structure && { name: structure.name, structure, prefix: [parts[0]] }, true, parts[1] ?? '');
}
/** One port to port connection of a connect statement (PRT-S04), with the element index of its family end, if any (PRT-S05). */
export type ConnectionPair = { source: string; target: string; index?: number };
/** Why the ends of a connection cannot be joined: an end names no port, or two families have different counts (PRT-D04). */
export type PairProblem = { kind: 'end'; end: 'source' | 'target'; problem: EndProblem } | { kind: 'counts'; source: number; target: number };
/**
 * The connections a connect statement makes (PRT-S04): one pair for two single ends, element i to element i for two
 * whole family ends of the same count, every element to the single port for a whole end and a single port. Ends of
 * different counts make none and are a problem; there is no every-to-every.
 */
export function pairEnds(source: ExpandedEnd, target: ExpandedEnd): { pairs: ConnectionPair[]; problem?: PairProblem } {
    if ('problem' in source)
        return { pairs: [], problem: { kind: 'end', end: 'source', problem: source.problem } };
    if ('problem' in target)
        return { pairs: [], problem: { kind: 'end', end: 'target', problem: target.problem } };
    if (!source.family && !target.family)
        return { pairs: [{ source: source.ends[0], target: target.ends[0] }] };
    if (source.family && target.family) {
        if (source.ends.length !== target.ends.length)
            return { pairs: [], problem: { kind: 'counts', source: source.ends.length, target: target.ends.length } };
        return { pairs: source.ends.map((s, i) => ({ source: s, target: target.ends[i], index: i })) };
    }
    return { pairs: source.family ? source.ends.map((s, i) => ({ source: s, target: target.ends[0], index: i })) : target.ends.map((t, i) => ({ source: source.ends[0], target: t, index: i })) };
}
/** The connections of a connect member of c (PRT-S04). */
export function connectionPairs(c: Structure, link: a.Connect): { pairs: ConnectionPair[]; problem?: PairProblem } {
    return pairEnds(expandEnd(c, link.source), expandEnd(c, link.target));
}
/** The connections of a package connection (PRT-S04). */
export function packageConnectionPairs(p: a.Package, link: a.Connect): { pairs: ConnectionPair[]; problem?: PairProblem } {
    return pairEnds(expandPackageEnd(p, link.source), expandPackageEnd(p, link.target));
}
/** The route identity of one pair of a connection: the connection's own, followed by [i] for a pair of a family end (PRT-S05). */
export const pairIdentity = (base: string, pair: ConnectionPair): string => pair.index === undefined ? base : `${base}[${pair.index}]`;
/**
 * The port, the index text and the member of a member path, port.member or port[i].member (PRT-S06): the index is a
 * literal, or a name that an input binds (PRT-S07) or an output reads.
 */
export function memberPath(path: string): { port: string; index?: string; member: string } | undefined {
    const parts = path.split('.');
    if (parts.length !== 2)
        return undefined;
    const { name, index } = segment(parts[0]);
    return { port: name, ...(index !== undefined ? { index } : {}), member: parts[1] };
}
/** The name an input endpoint binds to the index of the element its message came through (PRT-S07), if it binds one. */
export function indexBinding(path: string | undefined): string | undefined {
    if (!path)
        return undefined;
    const port = path.split('.').at(-2);
    const index = port === undefined ? undefined : segment(port).index;
    return index !== undefined && !isLiteralIndex(index) ? indexName(index) : undefined;
}
/**
 * Whether the source endpoint pattern names the concrete endpoint concrete (PRT-S07): the same port and member, and for a
 * port family the same literal index, or any index when the pattern binds a name. Concrete endpoints carry literal
 * indexes only (lower[1].frame, or for a script customer.keys[0].press).
 */
export function endpointMatches(pattern: string, concrete: string): boolean {
    if (pattern === concrete)
        return true;
    const p = pattern.split('.'), q = concrete.split('.');
    if (p.length !== q.length)
        return false;
    return p.every((x, i) => {
        if (x === q[i])
            return true;
        const s = segment(x), t = segment(q[i]);
        return s.name === t.name && s.index !== undefined && !isLiteralIndex(s.index) && t.index !== undefined && isLiteralIndex(t.index);
    });
}
/** The element index of a concrete endpoint's port (PRT-S07), such as 1 for lower[1].frame. */
export function concreteIndex(concrete: string): number | undefined {
    const index = segment(concrete.split('.').at(-2) ?? '').index;
    return index !== undefined && isLiteralIndex(index) ? Number(index) : undefined;
}
export function memberEndpoint(c: Structure, path: string): {
    port: a.PortUsage;
    member: a.PortMember;
    /** The index text written after the port (PRT-S06): a literal or a name. */
    index?: string;
} | undefined {
    const [p, m, extra] = path.split('.');
    if (extra || m === undefined)
        return undefined;
    const { name, index } = segment(p);
    const port = members(c).filter(a.isPortUsage).find(x => x.name === name);
    const member = port && portMembers(port).find(x => x.name === m);
    return port && member ? { port, member, ...(index !== undefined ? { index } : {}) } : undefined;
}
/**
 * The concrete element keys of a member path of c (PRT-S08): port.member for a single port; for a family, the element a
 * literal names, or every element when a name stands for the index. A family without an index, or an index problem,
 * gives every element too, so that a reported endpoint error does not also report its owner and emission rules.
 */
export function elementKeys(c: Structure, path: string): string[] {
    const ep = memberEndpoint(c, path);
    if (!ep)
        return [path];
    const size = portSize(ep.port);
    if (size === undefined)
        return [`${ep.port.name}.${ep.member.name}`];
    if (ep.index !== undefined && isLiteralIndex(ep.index) && Number(ep.index) < size)
        return [`${ep.port.name}[${ep.index}].${ep.member.name}`];
    return portElements(ep.port).map(x => `${x}.${ep.member.name}`);
}
/**
 * 0.4 (KWR-S01): on receive p.m(…) answers a request when m is an operation and takes a message otherwise; 3.2 spelled
 * the first on call. The member is found where the trigger stands: a receive branch of a case script through the case
 * (occurrence.port.member), any other trigger in structure c, by default the structure it is written in. A trigger whose
 * member is unknown takes a message, so it keeps the diagnostics of an unknown input.
 */
export function servesRequest(n: a.ScheduleEntry | a.ReceiveBranch, c?: Structure): boolean {
    if (n.kind !== 'receive' || !n.endpoint)
        return false;
    const script = a.isReceiveBranch(n) ? owner(n, a.isScenario) : undefined;
    if (script) {
        const t = caseTarget(script, n.endpoint);
        return t?.kind === 'port' && t.member.kind === 'operation';
    }
    const s = c ?? container(n);
    return !!s && memberEndpoint(s, n.endpoint)?.member.kind === 'operation';
}
export function compatibility(left: a.PortUsage, right: a.PortUsage, forwarding = false): string[] {
    const errors: string[] = [];
    const check = (requiredPort: a.PortUsage, providedPort: a.PortUsage) => {
        for (const r of portMembers(requiredPort)) {
            if (direction(requiredPort, r) !== 'requires')
                continue;
            const p = portMembers(providedPort).find(x => x.name === r.name);
            const expected = forwarding ? 'requires' : 'provides';
            if (!p || direction(providedPort, p) !== expected || p.kind !== r.kind) {
                errors.push(`${providedPort.name}.${r.name}: missing ${expected} ${r.kind}`);
                continue;
            }
            if (r.kind === 'attribute' && !assignable(typeKey(p.type), typeKey(r.type)))
                errors.push(`${r.name}: attribute payload is incompatible`);
            if (r.kind !== 'attribute') {
                if (r.parameters.length !== p.parameters.length)
                    errors.push(`${r.name}: parameter count differs`);
                else
                    r.parameters.forEach((v, i) => { const q = p.parameters[i]; if ((v.direction ?? 'in') !== (q.direction ?? 'in') || !(r.kind === 'operation' && v.direction !== 'out' ? assignable(typeKey(v.type), typeKey(q.type)) : assignable(typeKey(q.type), typeKey(v.type))))
                        errors.push(`${r.name}: parameter ${i + 1} is incompatible`); });
                if (r.kind === 'operation' && !assignable(typeKey(p.result), typeKey(r.result)))
                    errors.push(`${r.name}: result is incompatible`);
            }
        }
    };
    if (!forwarding) {
        check(left, right);
        check(right, left);
    }
    else {
        for (const m of portMembers(left)) {
            const n = portMembers(right).find(x => x.name === m.name);
            if (!n || n.kind !== m.kind || direction(left, m) !== direction(right, n))
                errors.push(`${m.name}: forwarding needs the same member direction and kind`);
            else {
                const provided = direction(left, m) === 'provides';
                if (m.kind === 'attribute' && !assignable(typeKey(provided ? n.type : m.type), typeKey(provided ? m.type : n.type)))
                    errors.push(`${m.name}: incompatible forwarded attribute`);
                if(m.kind!=='attribute'){if(m.parameters.length!==n.parameters.length)errors.push(m.name+': incompatible forwarded parameter count');else m.parameters.forEach((p,i)=>{const q=n.parameters[i],out=p.direction==='out',from=m.kind==='operation'?(provided!==out?p:q):(provided?q:p),to=from===p?q:p;if((p.direction??'in')!==(q.direction??'in')||!assignable(typeKey(from.type),typeKey(to.type)))errors.push(m.name+': incompatible forwarded parameter '+(i+1));});if(m.kind==='operation'&&!assignable(typeKey(provided?n.result:m.result),typeKey(provided?m.result:n.result)))errors.push(m.name+': incompatible forwarded result');}
            }
        }
        for (const n of portMembers(right))
            if (direction(right, n) === 'requires' && !portMembers(left).some(m => m.name === n.name))
                errors.push(`${n.name}: child requirement is absent from boundary`);
    }
    return errors;
}
export type Policy = {
    delivery: string;
    ordering: string;
    capacity: number;
    overflow: string;
    requestTimeout: number;
    maxLatency?: number;
    maxAge?: number;
};
export const defaultPolicy: Policy = { delivery: 'atMostOnce', ordering: 'fifo', capacity: 16, overflow: 'reject', requestTimeout: 1000000000 };
export function effectiveQos(c?: a.Connect | a.QosPolicy): Policy {
    const q = a.isConnect(c) ? c.policy?.ref : c;
    if (!q)
        return { ...defaultPolicy };
    const result: any = {};
    for (const s of q.settings)
        result[s.name] = settingDuration(s) ? nanos(settingDuration(s)!) : a.isReferenceExpression(s.value) ? s.value.path.split('.').at(-1) : a.isLiteral(s.value) ? s.value.number ?? s.value.text : undefined;
    return result;
}
/** The member policy of a connection for one member, if any (WP6-S05). */
export function memberPolicy(c: a.Connect, member: string): a.MemberPolicy | undefined { return c.memberPolicies.find(p => p.member !== undefined && p.member === member); }
/**
 * The effective policy of one member route (WP6-S07, WP6-R05): its member policy, else the connection policy, else
 * Swaml::Qos::Default. A connection without member policies gives every member its effectiveQos, as in 2.2.
 */
export function memberQos(c: a.Connect, member: string): Policy {
    // An unfinished member policy, such as { e: ; } while typing, has no policy reference (review F4).
    const policy = memberPolicy(c, member)?.policy?.ref;
    return policy ? effectiveQos(policy) : effectiveQos(c);
}
/**
 * An attribute member that declares an initial value (3.0 syntax) opts in to sampled reads (WP6-S01, WP6-S02; owner
 * decision A of WP6): p.m of it is the 3.0 form, with the 3.0 diagnostics. p.m of any other member, also on a port
 * where a sibling member opts in, keeps its 2.2 meaning and diagnostics, so no 2.2 source changes.
 */
export const optsIn = (m: a.PortMember | undefined): boolean => !!m && m.kind === 'attribute' && m.initial !== undefined;
/** A member that can be sampled through a port: a required attribute after reversal (WP6-S01). */
export const isSampledMember = (p: a.PortUsage, m: a.PortMember | undefined): m is a.PortMember => !!m && m.kind === 'attribute' && direction(p, m) === 'requires';
/** The effective ports of c by name, cached for one validation pass (see useEffectCache) or computed per call. */
function ownedPorts(c: Structure): Map<string, a.PortUsage> {
    const cache = effectCache?.ports, known = cache?.get(c);
    if (known)
        return known;
    const ports = new Map(members(c).filter(a.isPortUsage).map(p => [p.name, p] as const));
    cache?.set(c, ports);
    return ports;
}
/**
 * The sampled-read form p.m of a value reference in component c (WP6-S01): p is an effective port of c whose member
 * named m, in the definition that port has in c, opts in to sampling; steps are the fields, index and selectors after
 * the member. A visible local, parameter, loop variable or binding named p shadows the port (localVisible); an
 * attribute cannot share the port's name.
 */
export function sampledReadForm(e: a.ReferenceExpression, c: Structure): { port: a.PortUsage; member: a.PortMember; steps: Step[]; element?: a.Expression } | undefined {
    const parts = e.path.split('.');
    if (parts[0].includes('::'))
        return undefined;
    // 0.5 (PRT-S06): an element of a port family is read as p[i].m, which parses as the path p, the index i and the field m.
    if (parts.length === 1 && e.index && e.selectors[0]?.field !== undefined) {
        const port = ownedPorts(c).get(parts[0]), member = port && portMembers(port).find(m => m.name === e.selectors[0].field);
        // A single port read with an index is still this form, so the validator says it takes none (PRT-D01, review S8).
        if (!port || !member || !optsIn(member) || localVisible(e, parts[0]))
            return undefined;
        return { port, member, steps: valueSteps(e).slice(2), element: e.index };
    }
    if (parts.length < 2)
        return undefined;
    const port = ownedPorts(c).get(parts[0]), member = port && portMembers(port).find(m => m.name === parts[1]);
    if (!port || !member || !optsIn(member) || localVisible(e, parts[0]))
        return undefined;
    return { port, member, steps: valueSteps(e).slice(1) };
}
/** Owned ports of c that are forwarded boundaries (chapter 2.3); they are never sampled (WP6-S08). */
export function forwardedPorts(c: Structure): Set<string> {
    // Each element of a boundary family is forwarded on its own (PRT-S04), so the set holds element paths such as lower[0].
    const result = new Set<string>();
    const resolver = connectionResolver(c);
    for (const link of members(c).filter(a.isConnect))
        for (const pair of resolver.pairs(link).pairs) {
            const l = resolver.endpoint(pair.source), r = resolver.endpoint(pair.target);
            if (l && r && l.child !== r.child)
                result.add(l.child ? pair.target : pair.source);
        }
    return result;
}
/**
 * The members c samples, as port.member (WP6-S01, WP6-S04, WP6-M04): every sampled read of a required attribute, with
 * an initial value, of an owned port, in the executables of c and in the arguments and release guards of its schedule
 * entries.
 */
export function sampledMembers(c: Structure): Set<string> {
    return new Set(sampledReads(c).map(r => r.port.name + '.' + r.member.name));
}
export type SampledRead = { node: a.ReferenceExpression; port: a.PortUsage; member: a.PortMember; element?: a.Expression };
/**
 * The ports a sampled read may read (PRT-S02, PRT-S06): the port itself, the element a literal index names, or every
 * element of the family for an index name, which the read evaluates when it runs.
 */
export function sampledElements(read: { port: a.PortUsage; element?: a.Expression }): string[] {
    const e = read.element;
    if (e && a.isLiteral(e) && e.number !== undefined && !e.$cstNode?.text.includes('.') && portSize(read.port) !== undefined)
        return [`${read.port.name}[${e.number}]`];
    return portElements(read.port);
}
/**
 * The sampled reads of required attributes in c (see sampledMembers), each with its port and member, in source order:
 * the bodies of its executables (nested operations included) and the arguments and release guards of its schedule
 * entries, which are evaluated at dispatch in the activation's first segment (WP6-R03, WP7-R01). Cached for one
 * validation pass.
 */
export function sampledReads(c: Structure): SampledRead[] {
    const cache = effectCache?.reads, known = cache?.get(c);
    if (known)
        return known;
    const result: SampledRead[] = [];
    const roots: AstNode[] = [...members(c).filter(isExecutable).flatMap(op => body(op) ? [body(op)!] : []), ...schedule(c).flatMap(e => e.guard ? [...e.args, e.guard] : e.args)];
    for (const root of roots)
        for (const n of nodes(root))
            if (a.isReferenceExpression(n)) {
                const form = sampledReadForm(n, c);
                if (form && isSampledMember(form.port, form.member))
                    result.push({ node: n, port: form.port, member: form.member, ...(form.element ? { element: form.element } : {}) });
            }
    cache?.set(c, result);
    return result;
}
/**
 * Whether a local, parameter, loop variable or input binding named name is visible at node n (chapter 1.3, WP6-S01),
 * by the scope rules the validator types with: parameters of the nearest executable (a nested operation captures no
 * enclosing local), locals declared earlier in an enclosing block, a for local in its condition, update and body, a
 * for-in element in its body, the bindings of a receive or call schedule entry in its arguments and release guard, of a receive branch
 * in its body, and of a receive transition in its guard and effect.
 */
export function localVisible(n: AstNode, name: string): boolean {
    let child = n, inAction = false;
    for (let p = n.$container; p; child = p, p = p.$container) {
        if (isExecutable(p))
            return (signature(p)?.parameters ?? []).some(x => x.name === name);
        if (a.isScheduleEntry(p))
            return p.bindings.includes(name) || indexBinding(p.endpoint) === name;
        // A local declared in a state's braces is a local of the look (SIF-R10): seen by its later items and by the items of its
        // inner states, not by on entry or on exit, which run outside the look.
        // The parts of a parallel standing in a state's braces see the flow's scope, not the locals of the look (PAR-S06).
        if (a.isStateAction(child) || a.isParallel(child))
            inAction = true;
        if (a.isBlock(p) || a.isOperationBody(p) || a.isScenario(p) || a.isStateStep(p) && !inAction) {
            const index = child.$containerProperty === 'statements' ? child.$containerIndex ?? 0 : 0;
            if (p.statements.slice(0, index).some(s => a.isLocalVariable(s) && s.name === name))
                return true;
        }
        else if (a.isFor(p) ? child !== p.initializer && p.initializer.name === name : a.isForEach(p) && child === p.body && p.variable.name === name)
            return true;
        else if ((a.isReceiveBranch(p) && child === p.body || a.isEventLine(p) && child === p.body) && ((p.bindings ?? []).includes(name) || indexBinding(p.endpoint) === name))
            return true;
    }
    return false;
}
/** The endpoints c consumes input from: receive entries (messages and requests), receive branches and event lines. */
export function inputEndpoints(c: Structure): Set<string> {
    const result = new Set<string>(schedule(c).flatMap(e => e.endpoint ? [e.endpoint] : []));
    for (const op of members(c).filter(isExecutable))
        for (const n of body(op) ? nodes(body(op)!) : []) {
            if ((a.isReceiveBranch(n) || a.isEventLine(n)) && n.endpoint)
                result.add(n.endpoint);
        }
    return result;
}
export type Effect = {
    reads: boolean;
    writes: boolean;
    communicates: boolean;
    suspends: boolean;
};
/** Effects computed during one validation pass of one workspace snapshot (see useEffectCache). */
let effectCache: { models: a.Model[], byStructure: Map<Structure | undefined, Map<Executable, Effect>>, attributeNames: Map<Structure, Set<string>>, ports: Map<Structure, Map<string, a.PortUsage>>, reads: Map<Structure, SampledRead[]> } | undefined;
/** Caches effects for the models of one validation pass; a later pass or another workspace snapshot replaces it. */
export function useEffectCache(models: a.Model[]): void {
    effectCache = { models, byStructure: new Map(), attributeNames: new Map(), ports: new Map(), reads: new Map() };
}
export function effects(op: Executable, c?: Structure, seen = new Set<Executable>(), memo?: Map<Executable, Effect>, attributeNames?: Map<Structure, Set<string>>): Effect {
    // Package definitions have no caller-owned state, including when a parameter
    // happens to share an attribute's name at a call site.
    if (!container(body(op) ?? op))
        c = undefined;
    if (!memo) {
        const model = AstUtils.getDocument(op).parseResult.value as a.Model;
        if (effectCache && workspaceModels.get(model) === effectCache.models) {
            memo = effectCache.byStructure.get(c) ?? effectCache.byStructure.set(c, new Map()).get(c)!;
            attributeNames = effectCache.attributeNames;
        }
        else
            memo = new Map();
    }
    attributeNames ??= new Map();
    const result: Effect = { reads: false, writes: false, communicates: false, suspends: false };
    // seen is the current call path (a cycle is an error reported elsewhere); memo holds each operation's
    // effect once computed, so a call graph with shared callees is walked once rather than once per path.
    const known = memo.get(op);
    if (known)
        return known;
    if (seen.has(op))
        return result;
    seen.add(op);
    try {
        const attributes = !c ? new Set<string>() : attributeNames.get(c) ?? attributeNames.set(c, new Set(members(c).filter(a.isAttribute).map(x => x.name))).get(c)!;
        effectsOf(op, c, seen, memo, result, attributes, attributeNames);
    }
    finally {
        seen.delete(op);
    }
    memo.set(op, result);
    return result;
}
function effectsOf(op: Executable, c: Structure | undefined, seen: Set<Executable>, memo: Map<Executable, Effect>, result: Effect, attributes: Set<string>, attributeNames: Map<Structure, Set<string>>): void {
    // The clock has no source body to infer from: reading it reads state (WP3-S01).
    if (isClockRead(op)) {
        result.reads = true;
        return;
    }
    const b = body(op);
    if (!b)
        return;
    const contents = nodes(b).filter(n => owner(n, isExecutable) === (op.body ? op : signature(op)));
    for (const n of contents) {
        if (a.isReferenceExpression(n) && attributes.has(n.path.split('.')[0]))
            result.reads = true;
        // A sampled read reads state (WP6-S01).
        else if (a.isReferenceExpression(n) && c && (n.path.includes('.') || !!n.index) && sampledReadForm(n, c))
            result.reads = true;
        // A place assignment writes its root (WP1-S05); a place write also reads the root it updates.
        if (a.isAssign(n) && attributes.has(placeRoot(n.target))) {
            result.writes = true;
            if (isPlace(n))
                result.reads = true;
        }
        if (a.isSend(n))
            result.communicates = true;
        if (a.isWait(n) || a.isReceive(n) || a.isStateStep(n))
            result.suspends = true;
        if (a.isCallExpression(n)) {
            if (n.target.includes('.')) {
                result.communicates = true;
                result.suspends = true;
                const ep = c && memberEndpoint(c, n.target);
                if (ep?.member.parameters.some((p, i) => p.direction === 'out' && a.isReferenceExpression(n.args[i]) && attributes.has((n.args[i] as a.ReferenceExpression).path)))
                    result.writes = true;
            }
            else {
                const model = AstUtils.getDocument(n).parseResult.value as a.Model;
                const target = localOperation(n, n.target, c) ?? resolve(n, n.target, workspaceModels.get(model) ?? [model]);
                const called = target && isExecutable(target) ? target : undefined;
                if (called && signature(called)?.parameters.some((p, i) => p.direction === 'out' && a.isReferenceExpression(n.args[i]) && attributes.has((n.args[i] as a.ReferenceExpression).path)))
                    result.writes = true;
                if (called) {
                    const e = effects(called, c, seen, memo, attributeNames);
                    for (const k of Object.keys(result) as (keyof Effect)[])
                        result[k] ||= e[k];
                }
            }
        }
    }
}
export const OCCURRENCE_LIMIT = 10000;
/**
 * 0.5 (PRT-S01, SW2013): the reference validation limit of the port family elements of one expanded root, the counts of
 * its families times the occurrences that have them. Above it the root is not expanded, as above OCCURRENCE_LIMIT, so
 * no check runs once per element of an unbounded product of part and port counts (review SF1).
 */
export const PORT_ELEMENT_LIMIT = 100000;
/** The component occurrences and the port family elements of an expansion, each capped one above its limit. */
function expansion(c: Structure, seen: Set<Structure>): { occurrences: number; elements: number } {
    const def = a.isComponentUsage(c) ? partDefinition(c) ?? c : c;
    if (seen.has(def))
        return { occurrences: 0, elements: 0 };
    let occurrences = 1, elements = 0;
    for (const port of members(c).filter(a.isPortUsage))
        elements += portSize(port) ?? 0;
    for (const child of members(c).filter(a.isComponentUsage)) {
        const n = partSize(child) ?? 1, e = expansion(child, new Set([...seen, def]));
        occurrences += n * e.occurrences;
        elements += n * e.elements;
        if (occurrences > OCCURRENCE_LIMIT || !Number.isSafeInteger(occurrences))
            return { occurrences: OCCURRENCE_LIMIT + 1, elements: Math.min(elements, PORT_ELEMENT_LIMIT + 1) };
        if (elements > PORT_ELEMENT_LIMIT || !Number.isSafeInteger(elements))
            elements = PORT_ELEMENT_LIMIT + 1;
    }
    return { occurrences, elements: Math.min(elements, PORT_ELEMENT_LIMIT + 1) };
}
/**
 * The component occurrences of an expanded root, or OCCURRENCE_LIMIT + 1 when it is too large to expand: above that many
 * occurrences, or above PORT_ELEMENT_LIMIT port family elements (0.5), so every tool that checks it skips the root.
 */
export function occurrenceCount(c: Structure, seen = new Set<Structure>()): number {
    const e = expansion(c, seen);
    return e.elements > PORT_ELEMENT_LIMIT ? OCCURRENCE_LIMIT + 1 : e.occurrences;
}
/** The port family elements of an expanded root (0.5), capped at PORT_ELEMENT_LIMIT + 1. */
export function portElementCount(c: Structure): number { return expansion(c, new Set()).elements; }
export type Occurrence = {
    path: string;
    structure: Structure;
    definition: Structure;
    parent?: string;
};
export function occurrences(root: Structure, prefix = root.name, seen = new Set<Structure>()): Occurrence[] {
    if (!seen.size && occurrenceCount(root) > OCCURRENCE_LIMIT)
        throw new Error('Reference occurrence limit exceeded');
    const def = a.isComponentUsage(root) ? partDefinition(root) ?? root : root;
    if (seen.has(def))
        return [];
    const out: Occurrence[] = [{ path: prefix, structure: root, definition: def }];
    const next = new Set([...seen, def]);
    for (const ch of members(root).filter(a.isComponentUsage)) {
        const size = partSize(ch);
        for (let i = 0; i < (size ?? 1); i++) {
            const path = `${prefix}.${ch.name}${size !== undefined ? `[${i}]` : ''}`;
            const children = occurrences(ch, path, next);
            if (children[0])
                children[0].parent = prefix;
            out.push(...children);
        }
    }
    return out;
}
export function isNode(c: Structure, seen = new Set<Structure>()): boolean {
    if (seen.has(c))
        return false;
    seen.add(c);
    if (identity(c) === 'Swaml::Platform::Node')
        return true;
    const base = structureBase(c);
    return !!base && isNode(base, seen);
}

/** Top-level component occurrences of a package: the roots its connections, cases and runs use. */
export function packageOccurrences(p: a.Package): a.ComponentUsage[] { return p.elements.filter(a.isComponentUsage); }
/** A package connection end: a port of a top-level component occurrence declared in the same package. */
export function packageEndpoint(p: a.Package, path: string): {
    port: a.PortUsage;
    structure: a.ComponentUsage;
    path: string;
} | undefined {
    const parts = path.split('.');
    if (parts.length !== 2)
        return undefined;
    // A port family element is named by a literal index in range (PRT-S03); a family without one is no single end.
    const { name, index } = segment(parts[1]);
    const structure = packageOccurrences(p).find(x => x.name === parts[0]), port = structure && members(structure).filter(a.isPortUsage).find(x => x.name === name);
    const size = port && portSize(port);
    if (!structure || !port || (index === undefined ? size !== undefined : size === undefined || !isLiteralIndex(index) || Number(index) >= size))
        return undefined;
    return { port, structure, path };
}
/**
 * Effective occurrence routes of one root, or of a whole package: every top-level occurrence
 * with its internal connections plus the package connections between top-level ports.
 * Forwarding aliases resolve each end to its leaf port.
 */
export function connectionRoutes(scope: Structure | a.Package) {
    const roots = a.isPackage(scope) ? packageOccurrences(scope).filter(r => occurrenceCount(r) <= OCCURRENCE_LIMIT) : [scope];
    const occ = roots.flatMap(r => occurrences(r)), aliases = new Map<string, string>(), links: {
        node: a.Connect;
        id: string;
        /** The occurrence path that owns the connection; undefined for a package connection. */
        owner?: string;
        ends: string[];
    }[] = [];
    for (const o of occ) {
        const resolver = connectionResolver(o.structure);
        for (const link of members(o.structure).filter(a.isConnect)) {
            // A connection of whole family ends makes one route per pair (PRT-S04, PRT-S05).
            const base = o.path + '.' + (link.name ?? '@' + links.length);
            for (const pair of resolver.pairs(link).pairs) {
                const l = resolver.endpoint(pair.source), r = resolver.endpoint(pair.target);
                if (!l || !r)
                    continue;
                const paths = [o.path + '.' + pair.source, o.path + '.' + pair.target];
                if (l.child !== r.child)
                    aliases.set(paths[l.child ? 1 : 0], paths[l.child ? 0 : 1]);
                else
                    links.push({ node: link, id: pairIdentity(base, pair), owner: o.path, ends: paths });
            }
        }
    }
    if (a.isPackage(scope))
        scope.connections.forEach((link, i) => {
            for (const pair of packageConnectionPairs(scope, link).pairs)
                if (packageEndpoint(scope, pair.source) && packageEndpoint(scope, pair.target))
                    links.push({ node: link, id: pairIdentity(link.name ?? '@package' + i, pair), ends: [pair.source, pair.target] });
        });
    const leaf = (path: string) => { const seen = new Set<string>(); while (aliases.has(path) && !seen.has(path)) {
        seen.add(path);
        path = aliases.get(path)!;
    } return path; };
    for (const link of links)
        link.ends = link.ends.map(leaf);
    return { occurrences: occ, links, leaf };
}
/**
 * A component is interface-only when its effective members include ports but no operations,
 * schedule entries or parts. It needs no implementation; only a case acts through its ports.
 */
export function interfaceOnly(c: Structure): boolean {
    const effective = members(c);
    return effective.some(a.isPortUsage) && !effective.some(m => isExecutable(m) || a.isComponentUsage(m)) && !schedule(c).length;
}
/** A case's subject is the top-level occurrence named after of; a case without of has none. */
export function caseSubject(s: a.Scenario): a.ComponentUsage | undefined { return s.subject?.ref; }
/**
 * The component a satisfy claim names: a component definition or top-level occurrence declared
 * in the package, optionally followed by nested parts such as Workbench.editor or cells[1].
 */
export function designComponent(p: a.Package, path: string): Structure | undefined {
    const [head, ...tail] = path.split('.');
    let current: Structure | undefined = p.elements.find((e): e is Structure => (a.isComponentDef(e) || a.isComponentUsage(e)) && e.name === head);
    for (const part of tail) {
        const match = /^(.+?)(?:\[(\d+)\])?$/.exec(part)!, child: a.ComponentUsage | undefined = current && members(current).filter(a.isComponentUsage).find(x => x.name === match[1]);
        const size = child ? partSize(child) : undefined;
        if (!child || match[2] !== undefined && (size === undefined || Number(match[2]) >= size))
            return undefined;
        current = child;
    }
    return current;
}
/** A run target: a whole package context, or one top-level component alone with its ports open. */
export type RunTarget = {
    kind: 'package' | 'component';
    /** The package name, or the component occurrence identity such as Banking::atm. */
    identity: string;
    package: a.Package;
    /** The executed top-level occurrences in declaration order. */
    roots: a.ComponentUsage[];
};
/**
 * The software roots of a package run: its top-level component occurrences except platform roots,
 * which only describe deployment targets.
 */
export function softwareRoots(p: a.Package): a.ComponentUsage[] { return packageOccurrences(p).filter(r => !isNode(r)); }
/** Every run target of a workspace: each package with software roots, then each software root alone. */
export function runTargets(models: readonly a.Model[]): RunTarget[] {
    const packages = models.flatMap(m => m.packages).filter(p => AstUtils.getDocument(p).uri.scheme !== 'builtin');
    return [
        ...packages.filter(p => softwareRoots(p).length).map(p => ({ kind: 'package' as const, identity: p.name, package: p, roots: softwareRoots(p) })),
        ...packages.flatMap(p => softwareRoots(p).map(r => ({ kind: 'component' as const, identity: identity(r), package: p, roots: [r] })))
    ];
}
/**
 * Resolves Package or Package::component. A package name wins only when no component has the
 * same identity; a name that selects both is ambiguous.
 */
export function runTarget(models: readonly a.Model[], name: string): RunTarget {
    const matches = runTargets(models).filter(t => t.identity === name);
    if (matches.length > 1)
        throw new Error(`Ambiguous run target ${name}: it names both a package and a component.`);
    if (!matches[0])
        throw new Error(`Unknown run target ${name}; select a package or Package::component, a top-level software component occurrence.`);
    return matches[0];
}
const statementSlot = (n: AstNode) => n.$containerProperty === 'statements' || a.isFor(n.$container) && (n.$containerProperty === 'initializer' || n.$containerProperty === 'update');
const statementOwner = (n: AstNode) => isExecutable(n) || a.isScenario(n);
/**
 * Stable source identity of the statement or schedule entry that contains a node.
 *
 * A statement is written <executable identity>/<statement path>, for example
 * Hello::Sender.emit/0 or Shop::Desk.serve/2/then/0. The executable identity is the declaring
 * operation, or a case, with decoded names. The path walks the abstract syntax from that
 * executable's body: a statement contributes its index in the enclosing statement list, and every
 * other step contributes its slot name, followed by an index for list slots (then, otherwise, body,
 * branches/N, timeoutBody, handler, initializer, update).
 * The If of an else if (SIF-G01) is the one statement of its ElseIf and has the identity it has in the 2.2 form
 * else { if … }, for example Shop::Desk.serve/2/otherwise/0/then/0 in both spellings, so rewriting one spelling as the
 * other keeps every identity.
 * A state is a statement (3.0): Pkg::C.op/1 is a state, Pkg::C.op/1/0 its first item and Pkg::C.op/1/2/body/0 the first
 * statement of the block of its third item, an event line; 2.2 identities (…/states/N/transitions/M) map through the
 * migration's identity map. A schedule entry is written <component identity>/schedule/N with N counting the entries the
 * component declares. Identities follow source structure, so an edit that reorders statements
 * changes them; resolveStatement maps an identity back to its node.
 */
export function statementIdentity(n: AstNode): string | undefined {
    const entry = a.isScheduleEntry(n) ? n : owner(n, a.isScheduleEntry);
    if (entry) {
        const c = container(entry);
        return c && `${identity(c)}/schedule/${c.members.filter(a.isSchedule).flatMap(s => s.entries).indexOf(entry)}`;
    }
    let s: AstNode | undefined = n;
    while (s && !statementSlot(s)) {
        if (statementOwner(s))
            return undefined;
        s = s.$container;
    }
    if (!s)
        return undefined;
    const path: string[] = [];
    let x: AstNode = s;
    for (; x.$container && !statementOwner(x); x = x.$container) {
        if (a.isOperationBody(x) && isExecutable(x.$container))
            continue;
        if (x.$containerProperty === 'statements')
            path.unshift(String(x.$containerIndex));
        else
            path.unshift(...(x.$containerIndex === undefined ? [x.$containerProperty!] : [x.$containerProperty!, String(x.$containerIndex)]));
    }
    return statementOwner(x) ? `${identity(x)}/${path.join('/')}` : undefined;
}
/** The statement or schedule entry a statement identity names, or undefined when none does. */
export function resolveStatement(models: readonly a.Model[], source: string): AstNode | undefined {
    // A quoted name may itself contain '/', so try every declared owner whose identity prefixes the source, longest first.
    const owners = models.flatMap(m => nodes(m)).filter(n => statementOwner(n) || a.isComponentDef(n) || a.isComponentUsage(n)).map(n => ({ n, id: identity(n) })).filter(o => source.startsWith(o.id + '/')).sort((x, y) => y.id.length - x.id.length);
    for (const { n, id } of owners) {
        const segments = source.slice(id.length + 1).split('/');
        if (!statementOwner(n)) {
            const entries = (n as Structure).members.filter(a.isSchedule).flatMap(s => s.entries);
            if (segments.length === 2 && segments[0] === 'schedule' && /^\d+$/.test(segments[1]) && entries[Number(segments[1])])
                return entries[Number(segments[1])];
            continue;
        }
        let x: Node | undefined = (isExecutable(n) ? n.body : n) as Node | undefined;
        for (let i = 0; x && i < segments.length; i++) {
            const segment = segments[i];
            const value = /^\d+$/.test(segment) ? x.statements?.[Number(segment)] : x[segment];
            x = Array.isArray(value) ? /^\d+$/.test(segments[i + 1] ?? '') ? value[Number(segments[++i])] : undefined : value;
            if (x !== undefined && (typeof x !== 'object' || !('$type' in x)))
                x = undefined;
        }
        if (x && statementIdentity(x) === source)
            return x;
    }
    return undefined;
}
/** One occurrence–case pair of an associate statement with the positions of both references in their lists (WP2-M04). */
export interface AssociationPair {
    statement: a.Association;
    occurrence: Reference<a.ComponentUsage>;
    target: Reference<a.Scenario>;
    occurrenceIndex: number;
    targetIndex: number;
}
/** The listed occurrences of an associate statement in source order (associate a, b to …). */
export const associationOccurrences = (x: a.Association): Reference<a.ComponentUsage>[] => [x.occurrence, ...(x.moreOccurrences ?? [])];
/** The listed cases of an associate statement in source order (… to 'X', 'Y';). */
export const associationTargets = (x: a.Association): Reference<a.Scenario>[] => [x.target, ...(x.moreTargets ?? [])];
/** Whether an associate statement uses the 3.0 list form (WP2-G03) rather than the single 2.2 pair. */
export const isAssociationList = (x: a.Association): boolean => (x.moreOccurrences ?? []).length > 0 || (x.moreTargets ?? []).length > 0;
/**
 * Every occurrence–case pair of an associate statement (WP2-S06): each listed occurrence with each listed case,
 * occurrences in list order, and for each of them the cases in list order. A single 2.2 statement has one pair.
 * A statement recovered from a parse error can lack a listed reference (`associate a to ;`): a pair without either
 * side is left out, and the other pairs keep their list positions.
 */
export function associationPairs(x: a.Association): AssociationPair[] {
    const targets = associationTargets(x);
    return associationOccurrences(x).flatMap((occurrence, occurrenceIndex) => occurrence ? targets.flatMap((target, targetIndex) => target ? [{ statement: x, occurrence, target, occurrenceIndex, targetIndex }] : []) : []);
}
/** The top-level occurrences associated with a case by associate links of its package. */
export function associatedOccurrences(s: a.Scenario): a.ComponentUsage[] {
    const p = owner(s, a.isPackage);
    return p ? [...new Set(p.associations.flatMap(associationPairs).filter(x => x.target.ref === s).flatMap(x => x.occurrence.ref ? [x.occurrence.ref] : []))] : [];
}
/** Existing software occurrence roots a test may inspect or call directly.
 * Association is a reference, never containment or an execution-root selection.
 * Multiplicity families have no unindexed runtime store and platform roots do not execute. */
export function testAccessRoots(s: a.Scenario): a.ComponentUsage[] {
    const p = owner(s, a.isPackage);
    if (s.kind !== 'test' || !p || !s.subject?.ref)
        return [];
    const executed = new Set(softwareRoots(p).filter(root => root.size === undefined));
    return [...new Set([s.subject.ref, ...associatedOccurrences(s)])].filter(root => executed.has(root));
}
/** Whether a decoded occurrence-owner path names an exact permitted root or single part.
 * The path has no package prefix, member suffix or source quoting, like caseTarget().path. */
export function testCanAccess(s: a.Scenario, path: string): boolean {
    const [head, ...parts] = path.split('.');
    let current: Structure | undefined = testAccessRoots(s).find(root => root.name === head);
    for (const part of parts) {
        // A part of a multiplicity family is named with its literal index, as in twins[0] (WP1-S06).
        const [, name, index] = /^(.*?)(?:\[(\d+)\])?$/.exec(part)!;
        current = current && members(current).filter(a.isComponentUsage).find(child => child.name === name && (index === undefined ? partSize(child) === undefined : partSize(child) !== undefined && Number(index) < partSize(child)!));
        if (!current)
            return false;
    }
    return !!current;
}
/** Roots that supply direct calls to a case. Only the exact primary subject is
 * a normal call target; tests retain additional private helper roots. */
export function caseCallRoots(s: a.Scenario): a.ComponentUsage[] {
    const p = owner(s, a.isPackage), subject = caseSubject(s);
    if (!p || !subject || subject.size !== undefined || !softwareRoots(p).includes(subject))
        return [];
    return s.kind === 'test' ? testAccessRoots(s) : [subject];
}
export type CaseCallAccess = 'subject' | 'testHelper';
/** Decoded occurrence-owner path, without a member suffix or source quoting. */
export function caseCallAccess(s: a.Scenario, path: string): CaseCallAccess | undefined {
    const roots = caseCallRoots(s);
    if (!roots.length)
        return undefined;
    if (path === s.subject!.ref!.name)
        return 'subject';
    return testCanAccess(s, path) ? 'testHelper' : undefined;
}
/** The language-level call limit, shared with authoring hosts. Source call shape
 * and the ordinary placement of suspending calls remain separate checks. */
export function caseCallRestriction(s: a.Scenario, path: string, operation: Executable, structure: Structure): 'scope' | 'stateful' | 'effects' | undefined {
    const access = caseCallAccess(s, path);
    if (!access)
        return 'scope';
    if (isStateful(operation))
        return 'stateful';
    const effect = effects(operation, structure);
    return access === 'testHelper' && (effect.communicates || effect.suspends) ? 'effects' : undefined;
}
/** Normal suspension belongs to a whole statement value, optionally wrapped in
 * try. For initializers/updates are not these statement slots. */
export function allowsSuspendingCall(node: AstNode): boolean {
    let value = node;
    while (a.isTryExpression(value.$container))
        value = value.$container;
    const parent = value.$container;
    return a.isExpressionStatement(parent) && parent.expression === value
        || parent?.$containerProperty === 'statements' && (a.isLocalVariable(parent) || a.isAssign(parent)) && parent.value === value;
}
/** A case with statements is executable; a case without statements records intent only. */
export const executableCase = (s: a.Scenario): boolean => s.statements.length > 0;
/**
 * What a dotted path in a case script names. occurrence.port.member is a port member of a
 * top-level occurrence of the case's package, which a script uses as that occurrence. Any other
 * path walks single parts from a top-level occurrence and ends at an operation, or at an attribute
 * followed by record fields, which a test may call or read (white-box access).
 */
export type CaseTarget = {
    kind: 'port';
    occurrence: a.ComponentUsage;
    port: a.PortUsage;
    member: a.PortMember;
    /** The index text written after the port (PRT-S10): a literal or a name. */
    index?: string;
} | {
    kind: 'operation';
    /** The occurrence path of the owner, such as atm or atm.dispenser. */
    path: string;
    structure: Structure;
    operation: Executable;
} | {
    kind: 'attribute';
    path: string;
    structure: Structure;
    attribute: a.Attribute;
    fields: string[];
};
export function caseTarget(s: a.Scenario, path: string): CaseTarget | undefined {
    const p = owner(s, a.isPackage), [head, ...rest] = path.split('.');
    const occurrence = p && packageOccurrences(p).find(o => o.name === head);
    if (!occurrence || !rest.length)
        return undefined;
    // An actor's port family names its element by a literal or a name (PRT-S10), as in customer.keys[0].press.
    const { name: portName, index } = segment(rest[0]);
    const port = members(occurrence).filter(a.isPortUsage).find(x => x.name === portName);
    if (port) {
        const member = rest.length === 2 ? portMembers(port).find(m => m.name === rest[1]) : undefined;
        return member && { kind: 'port', occurrence, port, member, ...(index !== undefined ? { index } : {}) };
    }
    // A call path of a test may index a part family with a literal, as in backend.twins[0].currentView (WP1-S06).
    const walked = walkParts(occurrence, head, pathSteps(rest));
    if (walked.problem)
        return undefined;
    const { structure, path: at, next } = walked, steps = pathSteps(rest), step = steps[next];
    if (!step || step.field === undefined)
        return undefined;
    const name = step.field;
    const operation = members(structure).filter(isExecutable).find(x => x.name === name);
    if (operation)
        return next === steps.length - 1 ? { kind: 'operation', path: at, structure, operation } : undefined;
    const attribute = members(structure).filter(a.isAttribute).find(x => x.name === name);
    const fields = steps.slice(next + 1);
    return attribute && fields.every(x => x.field !== undefined) ? { kind: 'attribute', path: at, structure, attribute, fields: fields.map(x => x.field!) } : undefined;
}
/**
 * One step of a value path or place after its first name (WP1-S02): a record field or part name, or an
 * index. A literal index of a call path is a number; an index of a read or place is its expression.
 */
export type Step = { field: string; index?: undefined; node?: AstNode } | { field?: undefined; index: number | a.Expression; node?: AstNode };
/** The steps of a source path string such as twins[0].link (literal indexes only). */
export function pathSteps(parts: readonly string[]): Step[] {
    return parts.flatMap((part): Step[] => { const [, name, index] = /^(.*?)(?:\[(\d+)\])?$/.exec(part)!; return index === undefined ? [{ field: name }] : [{ field: name }, { index: Number(index) }]; });
}
/** The steps after the first name of a value reference or assignment target: dotted names, the first index and the selectors. */
export function valueSteps(n: a.ReferenceExpression | a.Assign): Step[] {
    const names = (a.isAssign(n) ? n.target : n.path).split('.').slice(1);
    return [...names.map(field => ({ field, node: n })), ...(n.index ? [{ index: n.index, node: n.index }] : []), ...(n.selectors ?? []).map(s => s.field !== undefined ? { field: s.field, node: s as AstNode } : { index: s.index!, node: s.index! as AstNode })];
}
/** The root name of an assignment target or value path: its first segment. */
export const placeRoot = (target: string): string => target.split('.')[0];
/** An assignment whose target is a place other than a bare name: dotted, qualified or indexed (WP1-S05). */
export const isPlace = (s: a.Assign): boolean => s.target.includes('.') || s.target.includes('::') || !!s.index;
/** The literal value of an index, or undefined when it is not an integral literal. */
export function literalIndex(index: number | a.Expression): number | undefined {
    if (typeof index === 'number')
        return index;
    return a.isLiteral(index) && index.number !== undefined && !index.$cstNode?.text.includes('.') ? index.number : undefined;
}
/** Why a component index of a test path is invalid (WP1-S06): not a literal, outside the multiplicity, or a single part indexed. */
export type PartProblem = { problem: 'literal' | 'range' | 'single'; child: a.ComponentUsage; index: number | a.Expression; path: string };
/**
 * Walks part names from an occurrence: a single part takes no index, and a part family takes one literal
 * index inside its multiplicity. Stops at the first step that is not a part name.
 */
export function walkParts(start: Structure, path: string, steps: readonly Step[]): { structure: Structure; path: string; next: number; problem?: PartProblem } {
    let structure = start, at = path, i = 0;
    while (i < steps.length) {
        const step = steps[i];
        if (step.field === undefined)
            break;
        const child = members(structure).filter(a.isComponentUsage).find(x => x.name === step.field);
        if (!child)
            break;
        const next = steps[i + 1];
        const size = partSize(child);
        if (size === undefined) {
            if (next && next.index !== undefined)
                return { structure, path: at, next: i, problem: { problem: 'single', child, index: next.index, path: at + '.' + child.name } };
            at += '.' + child.name;
            i++;
        }
        else {
            if (!next || next.index === undefined)
                break;
            const n = literalIndex(next.index);
            if (n === undefined)
                return { structure, path: at, next: i, problem: { problem: 'literal', child, index: next.index, path: at + '.' + child.name } };
            if (!Number.isSafeInteger(n) || n < 0 || n >= size)
                return { structure, path: at, next: i, problem: { problem: 'range', child, index: next.index, path: at + '.' + child.name } };
            at += `.${child.name}[${n}]`;
            i += 2;
        }
        structure = child;
    }
    return { structure, path: at, next: i };
}
/** What a value reference of a case script reads: an attribute of an accessible part, followed by value steps. */
export type CaseRead = { kind: 'attribute'; path: string; structure: Structure; attribute: a.Attribute; steps: Step[] } | { kind: 'problem'; problem: PartProblem };
/**
 * Resolves a value read of a case script that starts at a top-level occurrence of its package, such as
 * atm.dispenser.count or, in a test, backend.twins[0].link (WP1-S06). Part families take literal indexes;
 * the steps after the attribute select record fields and array elements of its value.
 */
export function caseRead(s: a.Scenario, e: a.ReferenceExpression): CaseRead | undefined {
    const p = owner(s, a.isPackage), head = e.path.split('.')[0];
    const occurrence = p && packageOccurrences(p).find(o => o.name === head);
    if (!occurrence)
        return undefined;
    const steps = valueSteps(e), walked = walkParts(occurrence, head, steps);
    if (walked.problem)
        return { kind: 'problem', problem: walked.problem };
    const step = steps[walked.next];
    if (!step || step.field === undefined || members(walked.structure).some(x => a.isPortUsage(x) && x.name === step.field))
        return undefined;
    const attribute = members(walked.structure).filter(a.isAttribute).find(x => x.name === step.field);
    return attribute && { kind: 'attribute', path: walked.path, structure: walked.structure, attribute, steps: steps.slice(walked.next + 1) };
}
// ---------------------------------------------------------------- read sets
/**
 * Component attributes that a group of nodes reads and writes, through the bodies of its transitive local callees
 * (the read sets of SIF-R07): an attribute reference reads, an assignment to a place or root writes, and an attribute passed as an
 * out argument of a local or port call is written. clock is true when the group or a callee calls
 * Swaml::Time::now.
 */
export type AttributeAccess = { reads: Set<string>; writes: Set<string>; clock: boolean; cells: Set<string> };
export function attributeAccess(roots: readonly AstNode[], c: Structure | undefined): AttributeAccess {
    const result: AttributeAccess = { reads: new Set(), writes: new Set(), clock: false, cells: new Set() }, seen = new Set<Executable>();
    const attributes = new Set(c ? members(c).filter(a.isAttribute).map(x => x.name) : []);
    // Only the nodes whose nearest executable is home count; nested operations are walked only when called.
    const walk = (root: AstNode, home: AstNode | undefined) => {
        for (const n of nodes(root)) {
            if (isExecutable(n) || owner(n, isExecutable) !== home)
                continue;
            if (a.isReferenceExpression(n) && attributes.has(n.path.split('.')[0]))
                result.reads.add(n.path.split('.')[0]);
            // A sampled read p.m reads the sample cell of an owned port (WP6-S01).
            else if (a.isReferenceExpression(n) && c) {
                const sampled = sampledReadForm(n, c);
                if (sampled && isSampledMember(sampled.port, sampled.member))
                    result.cells.add(sampled.port.name + '.' + sampled.member.name);
            }
            if (a.isAssign(n) && attributes.has(placeRoot(n.target)))
                result.writes.add(placeRoot(n.target));
            if (!a.isCallExpression(n))
                continue;
            const outs = (parameters: readonly a.Argument[] | undefined) => parameters?.forEach((p, i) => { const arg = n.args[i]; if (p.direction === 'out' && a.isReferenceExpression(arg) && attributes.has(arg.path))
                result.writes.add(arg.path); });
            if (n.target.includes('.')) {
                outs(c && memberEndpoint(c, n.target)?.member.parameters);
                continue;
            }
            const model = AstUtils.getDocument(n).parseResult.value as a.Model;
            const target = localOperation(n, n.target, c) ?? resolve(n, n.target, workspaceModels.get(model) ?? [model]);
            if (!target || !isExecutable(target))
                continue;
            outs(signature(target)?.parameters);
            if (isClockRead(target))
                result.clock = true;
            else if (!seen.has(target)) {
                seen.add(target);
                const b = body(target);
                if (b)
                    walk(b, target.body ? target : signature(target));
            }
        }
    };
    for (const root of roots)
        walk(root, owner(root, isExecutable));
    return result;
}
// ---------------------------------------------------------------- expectations (0.5, ADR 0033)
/** The message an expectation names (EXP-S02): kind 'request' for a required operation, whose request is the message. */
export type ExpectedKind = 'event' | 'attribute' | 'request';
/**
 * Why an expect statement names no message of its subject (EXP-D01 to EXP-D07). end is the path the problem stands at.
 * missing: a part, port, member, route or operation that does not exist (SW2030, which an editor offers to create);
 * outside: an end that is not the subject or an occurrence inside it (SW2010); part: an index problem of a part
 * (WP1-D05, WP1-D06); portIndex: an index problem of a port (PRT-D01, PRT-D02); direction: a member the sender's port
 * does not send (SW2030); shape: a path that names no port member or occurrence at all.
 */
export type ExpectationProblem =
    | { kind: 'outside'; end: 'sender' | 'receiver'; path: string; subject: string }
    | { kind: 'part'; end: 'sender' | 'receiver'; problem: PartProblem }
    | { kind: 'portIndex'; end: 'sender' | 'receiver'; port: a.PortUsage; index: string; size?: number; at: string }
    | { kind: 'missing'; end: 'sender' | 'receiver'; what: 'part' | 'port' | 'partOrPort' | 'member'; at: string; structure: Structure; name: string; port?: a.PortUsage }
    | { kind: 'direction'; port: a.PortUsage; member: a.PortMember; at: string }
    | { kind: 'forwarded'; member: a.PortMember; at: string; leaf: string }
    | { kind: 'partFamily'; end: 'sender' | 'receiver'; path: string; size: number }
    | { kind: 'shape'; end: 'sender' | 'receiver'; path: string }
    | { kind: 'route'; from: string; to: string; member: a.PortMember; port: a.PortUsage; reached: string[] }
    | { kind: 'operation'; at: string; structure: Structure; name: string };
/** An expect statement resolved against its subject (EXP-S02 to EXP-S05). Paths are occurrence paths of the run. */
export type Expectation = {
    statement: a.Expect;
    scenario: a.Scenario;
    subject: a.ComponentUsage;
    sender: { occurrence: string; structure: Structure; port: a.PortUsage; index?: number; portPath: string; member: a.PortMember };
    kind: ExpectedKind;
    /** The receiver as written: an occurrence, or one of its ports. */
    receiver: { occurrence: string; structure: Structure; port?: a.PortUsage; portPath?: string };
    /** The ports of the receiver that a route of the member from the sender's port reaches, after forwarding (EXP-S03). */
    targets: string[];
    operation?: Executable;
    /** The types of the expected values, in order: the attribute's type, the event's parameters or the request's in parameters. */
    valueTypes: string[];
};
function expectedEnd(s: a.Scenario, subject: a.ComponentUsage, path: string, end: 'sender' | 'receiver'): { occurrence: string; structure: Structure; rest: Step[] } | { problem: ExpectationProblem } {
    const [head, ...parts] = path.split('.');
    if (head !== subject.name)
        return { problem: { kind: 'outside', end, path, subject: subject.name } };
    const steps = pathSteps(parts), walked = walkParts(subject, head, steps);
    if (walked.problem)
        return { problem: { kind: 'part', end, problem: walked.problem } };
    return { occurrence: walked.path, structure: walked.structure, rest: steps.slice(walked.next) };
}
/** The port a step list names in structure, with its literal index (PRT-S03), or a problem. */
function expectedPort(structure: Structure, at: string, rest: Step[], end: 'sender' | 'receiver'): { port: a.PortUsage; index?: number; portPath: string; next: number } | { problem: ExpectationProblem } {
    const step = rest[0];
    if (!step || step.field === undefined)
        return { problem: { kind: 'shape', end, path: at } };
    const port = members(structure).filter(a.isPortUsage).find(x => x.name === step.field);
    // A part family named without its index is no occurrence (WP1-S06, review S4): it is not missing either.
    const family = !port ? members(structure).filter(a.isComponentUsage).find(x => x.name === step.field && partSize(x) !== undefined) : undefined;
    if (family)
        return { problem: { kind: 'partFamily', end, path: `${at}.${family.name}`, size: partSize(family)! } };
    if (!port) {
        // A sender path ends with port.member, so a name followed by two more is a part; a receiver's last name may be either.
        const what = rest.length > (end === 'sender' ? 2 : 1) && rest[1]?.field !== undefined ? 'part' : end === 'receiver' && rest.length === 1 ? 'partOrPort' : 'port';
        return { problem: { kind: 'missing', end, what, at, structure, name: step.field } };
    }
    const size = portSize(port), indexed = rest[1]?.index !== undefined ? rest[1].index as number : undefined;
    if (indexed !== undefined ? size === undefined || indexed >= size : size !== undefined)
        return { problem: { kind: 'portIndex', end, port, index: indexed === undefined ? '' : String(indexed), size, at: `${at}.${port.name}` } };
    const portPath = `${at}.${port.name}${indexed !== undefined ? `[${indexed}]` : ''}`;
    return { port, ...(indexed !== undefined ? { index: indexed } : {}), portPath, next: indexed !== undefined ? 2 : 1 };
}
/**
 * Resolves an expect statement (EXP-S02 to EXP-S05): its sender occurrence, port and member, its receiver and the ports
 * of the receiver its routes reach, and its from operation. Problems are listed in source order of the statement; the
 * validator reports them (EXP-D01 to EXP-D07). Routes are those of a run of the case's package (connectionRoutes).
 */
export function expectation(n: a.Expect): { expectation?: Expectation; problems: ExpectationProblem[] } {
    const scenario = owner(n, a.isScenario), subject = scenario?.subject?.ref, problems: ExpectationProblem[] = [];
    if (!scenario || !subject || !n.sender || !n.receiver)
        return { problems };
    // A subject beyond the reference limits is SW2013 and is not expanded, so nothing of it can be missing (review round 3).
    if (occurrenceCount(subject) > OCCURRENCE_LIMIT)
        return { problems };
    const from = expectedEnd(scenario, subject, n.sender, 'sender');
    if ('problem' in from)
        return { problems: [from.problem] };
    const port = expectedPort(from.structure, from.occurrence, from.rest, 'sender');
    if ('problem' in port)
        return { problems: [port.problem] };
    const memberStep = from.rest[port.next];
    if (!memberStep || memberStep.field === undefined || from.rest.length > port.next + 1)
        return { problems: [{ kind: 'shape', end: 'sender', path: n.sender }] };
    const member = portMembers(port.port).find(m => m.name === memberStep.field);
    if (!member)
        return { problems: [{ kind: 'missing', end: 'sender', what: 'member', at: port.portPath, structure: from.structure, name: memberStep.field, port: port.port }] };
    const sends = member.kind === 'operation' ? direction(port.port, member) === 'requires' : direction(port.port, member) === 'provides';
    if (!sends)
        return { problems: [{ kind: 'direction', port: port.port, member, at: port.portPath }] };
    const kind: ExpectedKind = member.kind === 'operation' ? 'request' : member.kind === 'event' ? 'event' : 'attribute';
    const valueTypes = member.kind === 'attribute' ? [typeKey(member.type)] : member.parameters.filter(p => kind !== 'request' || p.direction !== 'out').map(p => typeKey(p.type));
    const operation = n.operation !== undefined ? members(from.structure).filter(isExecutable).find(x => x.name === n.operation) : undefined;
    if (n.operation !== undefined && !operation)
        problems.push({ kind: 'operation', at: from.occurrence, structure: from.structure, name: n.operation });
    const to = expectedEnd(scenario, subject, n.receiver, 'receiver');
    if ('problem' in to)
        return { problems: [...problems, to.problem] };
    let receiverPort: { port: a.PortUsage; index?: number; portPath: string; next: number } | undefined;
    if (to.rest.length) {
        const r = expectedPort(to.structure, to.occurrence, to.rest, 'receiver');
        if ('problem' in r)
            return { problems: [...problems, r.problem] };
        if (to.rest.length > r.next)
            return { problems: [...problems, { kind: 'shape', end: 'receiver', path: n.receiver }] };
        receiverPort = r;
    }
    // The routes of the member from the sender's port, as a run of the package makes them (chapter 2.3, PRT-S04).
    const p = owner(scenario, a.isPackage)!;
    const { links, leaf } = connectionRoutes(p), source = leaf(port.portPath);
    // A forwarded boundary sends nothing itself: the run offers the message at the port it forwards (EXP-S02, review S1).
    if (source !== port.portPath)
        return { problems: [...problems, { kind: 'forwarded', member, at: port.portPath, leaf: source }] };
    // The subject's occurrences by path, made once: a family end reaches as many ports as it has elements (review round 3).
    const byPath = new Map(occurrences(subject).map(o => [o.path, o]));
    const reached = links.filter(l => l.ends.includes(source)).map(l => l.ends.find(e => e !== source) ?? source).filter(target => {
        const element = target.split('.').at(-1)!, occurrence = target.slice(0, target.length - element.length - 1);
        const o = byPath.get(occurrence), tp = o && members(o.structure).filter(a.isPortUsage).find(x => x.name === segment(element).name);
        const m = tp && portMembers(tp).find(x => x.name === member.name && x.kind === member.kind);
        return !!m && direction(tp!, m) === (member.kind === 'operation' ? 'provides' : 'requires');
    });
    // A receiver takes the message at one of its ports, or at a port inside it that one of its boundary ports forwards
    // to (EXP-S03, review S7): the run offers it to the leaf port.
    const ownerOf = (target: string) => target.slice(0, target.lastIndexOf('.'));
    const boundary = new Set(members(to.structure).filter(a.isPortUsage).flatMap(q => portElements(q).map(e => leaf(`${to.occurrence}.${e}`))));
    const targets = reached.filter(t => receiverPort ? t === receiverPort.portPath || leaf(receiverPort.portPath) === t : ownerOf(t) === to.occurrence || boundary.has(t));
    if (!targets.length)
        problems.push({ kind: 'route', from: port.portPath, to: receiverPort?.portPath ?? to.occurrence, member, port: port.port, reached });
    return {
        expectation: { statement: n, scenario, subject, sender: { occurrence: from.occurrence, structure: from.structure, port: port.port, ...(port.index !== undefined ? { index: port.index } : {}), portPath: port.portPath, member }, kind, receiver: { occurrence: to.occurrence, structure: to.structure, ...(receiverPort ? { port: receiverPort.port, portPath: receiverPort.portPath } : {}) }, targets, ...(operation ? { operation } : {}), valueTypes },
        problems
    };
}
/**
 * Whether op, or an operation it calls locally, sends member through the sender's port element (EXP-D07): a send of the
 * event or attribute, or a request of the operation, at port, port[i] with the sender's index, or port[k] with a name.
 */
export function sendsExpected(op: Executable, structure: Structure, port: a.PortUsage, index: number | undefined, member: a.PortMember, seen = new Set<Executable>()): boolean {
    if (seen.has(op))
        return false;
    seen.add(op);
    const b = body(op);
    if (!b)
        return false;
    const names = (path: string): boolean => {
        const mp = memberPath(path);
        return !!mp && mp.port === port.name && mp.member === member.name && (mp.index === undefined ? index === undefined : !isLiteralIndex(mp.index) || Number(mp.index) === index);
    };
    const enclosing = owner(b, isExecutable);
    for (const x of nodes(b)) {
        if (owner(x, isExecutable) !== enclosing)
            continue;
        if (member.kind !== 'operation' && a.isSend(x) && names(x.endpoint))
            return true;
        if (a.isCallExpression(x) && x.target.includes('.') && member.kind === 'operation' && names(x.target))
            return true;
        if (a.isCallExpression(x) && !x.target.includes('.')) {
            const called = localOperation(x, x.target, structure);
            if (called && sendsExpected(called, structure, port, index, member, seen))
                return true;
        }
    }
    return false;
}
