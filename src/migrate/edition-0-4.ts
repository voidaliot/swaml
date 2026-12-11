/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * swaml migrate, 3.2 to 0.4 (docs/MIGRATION_0_4.md): rewrites the forms 0.4 removes (KWR-D01) on the concrete syntax
 * of the kept 3.2 grammar and writes exit; in every state that 3.2 passed through (RST-S01, issue #77). Portable: no
 * host I/O. Every rewrite is a token edit of the source, so comments, layout and every other token are kept:
 *
 * - record T { f = v; } -> { f = v; } (KWR-S02: the type comes from the place; a place without one is reported by the
 *   validation of the migrated text, KWR-D02);
 * - returns void -> nothing; publish -> send; on call -> on receive; while/until (c, n times) -> (c, n); idempotent ->
 *   nothing;
 * - interruptible { B } on receive p.m(x) { H } -> a state whose event line on receive p.m(x) { H exit; } leaves it and
 *   whose timers run the statements between the waits of B, only with explicit acceptance of timer ties. At expiry a 0.4
 *   timer precedes delivery whereas a 3.2 wait can still be interrupted. Also,
 *   a message that arrives at the instant the operation is released, before its activation reaches the region, was
 *   discarded by 3.2 (no region was armed yet) and is kept for the state by 0.4 (SIF-R06), whose arrival takes it;
 * - a state with nothing to look at (a 3.2 named step) gets exit; as its last item, with the edit the SW2024 quick fix makes.
 */
import { AstUtils, GrammarUtils, EmptyFileSystem, type AstNode } from 'langium';
import { createServicesForGrammar } from 'langium/grammar';
import { createSwamlServices } from '../language/swaml-module.js';
import { SwamlValueConverter } from '../language/swaml-syntax.js';
import { exitInsertion, hasNothingToLookAt } from '../language/semantic.js';
import type { RemovedForm } from '../language/swaml-document-builder.js';
import * as a from '../language/generated/ast.js';
import { GRAMMAR_3_2 } from './grammar-3-2.js';

/** A parse result of either grammar. */
export type Parsed = { value: any; lexerErrors: unknown[]; parserErrors: unknown[] };
let kept: Promise<(text: string) => Parsed> | undefined;
/** The parser of the kept 3.2 grammar (test/fixtures/compatibility-3-2/swaml-3.2.langium), built once per process. */
export function parser3_2(): Promise<(text: string) => Parsed> {
    kept ??= (async () => {
        const services = await createServicesForGrammar({ grammar: GRAMMAR_3_2, module: { parser: { ValueConverter: () => new SwamlValueConverter() } } } as any);
        return (text: string) => (services as any).parser.LangiumParser.parse(text) as Parsed;
    })();
    return kept;
}
const current = (() => { let s: ReturnType<typeof createSwamlServices>['Swaml'] | undefined; return () => (s ??= createSwamlServices(EmptyFileSystem).Swaml); })();
/** The parse of text with the current (0.4) grammar. */
export const parse0_4 = (text: string): Parsed => current().parser.LangiumParser.parse(text) as Parsed;

/** The result of one 3.2 source migrated to 0.4. Offsets are offsets of the source given. */
export interface Edition04Migration {
    /** The migrated text, or undefined when a region is refused. */
    text?: string;
    /** Every removed form rewritten, at its removed word. */
    forms: { form: RemovedForm; offset: number }[];
    /** Every state that gets exit; (3.2 passed through it), at its name. */
    exits: { offset: number; state: string; operation: string }[];
    /**
     * Every interruptible region rewritten, at interruptible, with the states written for it (none when it never waited)
     * and the note on the differences from 3.2, when they wait (see the module comment).
     */
    regions: { offset: number; operation: string; states: string[]; note?: string }[];
    /** Why a region cannot be migrated, at interruptible. */
    refused: { offset: number; reason: string }[];
    /**
     * With text: maps an offset of text to the source. A position inside or at the start of rewritten or inserted text
     * maps to the start of what it replaced, and every other position to the same character of the source.
     */
    toSource?: (offset: number) => number;
}
type Edit = { start: number; end: number; text: string };
/** Offsets of the text after edits (sorted, on one text) mapped back to that text, as Edition04Migration.toSource. */
function mapBack(edits: readonly Edit[]): (offset: number) => number {
    return offset => {
        let delta = 0;
        for (const e of edits) {
            const at = e.start + delta;
            if (offset < at)
                break;
            if (offset === at || offset < at + e.text.length)
                return e.start;
            delta += e.text.length - (e.end - e.start);
        }
        return offset - delta;
    };
}
const kw = (n: AstNode, word: string, index?: number) => GrammarUtils.findNodeForKeyword(n.$cstNode, word, index);
const end = (n: AstNode) => n.$cstNode!.end, start = (n: AstNode) => n.$cstNode!.offset;
/** The text of source[from, to) with the edits inside it applied; edits must not cross the bounds. */
function piece(source: string, from: number, to: number, edits: readonly Edit[]): string {
    let out = '', at = from;
    for (const e of edits.filter(x => x.start >= from && x.end <= to).sort((x, y) => x.start - y.start)) {
        out += source.slice(at, e.start) + e.text;
        at = e.end;
    }
    return out + source.slice(at, to);
}
/** Statement text re-indented to indent: blank lines at both ends dropped, the common indentation of the rest replaced. */
function reindent(text: string, indent: string): string[] {
    const lines = text.split('\n').map(l => l.replace(/[ \t]+$/, ''));
    while (lines.length && !lines[0].trim())
        lines.shift();
    while (lines.length && !lines.at(-1)!.trim())
        lines.pop();
    // The first line starts after a boundary such as { or wait …;: its own indentation is not part of the block's.
    const first = lines.length ? lines[0].trimStart() : '';
    const rest = lines.slice(1), common = Math.min(...rest.filter(l => l.trim()).map(l => /^[ \t]*/.exec(l)![0].length), Infinity);
    return lines.length ? [indent + first, ...rest.map(l => l.trim() ? indent + l.slice(Number.isFinite(common) ? common : 0) : '')] : [];
}

/**
 * The sources a callee is looked up in: the file's own model and the other files of the run (a base definition or an
 * operation may be declared in another file). complete is false when another file could not be read by the 3.2 or the 0.4
 * grammar, or when a definition that the region's component specializes is in no file of the run, so a callee may be
 * declared where no lookup sees it.
 */
interface Callees { models: AstNode[]; complete: boolean }

/**
 * Why a statement or expression may suspend, or undefined when it provably does not (review E-3). waits: a wait, receive,
 * state, parallel, region, remote call, or a local call of an operation whose body may suspend; redefinable: a local call
 * of an operation of a component, which a part or a specialization, in any file, may redefine with a body that waits;
 * unknown: a local call of a name that no file of the run declares while a file or a base definition is missing.
 */
type Suspension = { kind: 'waits' | 'redefinable' | 'unknown'; callee?: string } | undefined;

function suspends(n: AstNode, callees: Callees, seen = new Set<AstNode>()): Suspension {
    for (const x of [n, ...AstUtils.streamAllContents(n)]) {
        const t = (x as any).$type as string;
        if (['Wait', 'Receive', 'Interruptible', 'StateStep', 'Parallel'].includes(t))
            return { kind: 'waits' };
        if (t === 'CallExpression') {
            const target = (x as any).target as string;
            if (target.includes('.'))
                return { kind: 'waits' };
            const why = calledSuspends(target.split('::').at(-1)!, callees, seen);
            if (why)
                return why;
        }
    }
    return undefined;
}

/**
 * Why a local call of name may suspend (see suspends). Every declaration of the name counts, in any component or file:
 * conservative, so a region is never rewritten on a wrong guess. An operation or operation usage of a component may be
 * redefined where the component is used or specialized, in a file the run does not see, so a call of it is never proven
 * not to wait. A nested operation or a package operation runs its own body, a body-less usage its definition's. A name
 * that no source declares is a package or library operation, which never suspends (SW2006), when every file of the run
 * was read and every definition the component specializes is among them.
 */
function calledSuspends(name: string, callees: Callees, seen: Set<AstNode>): Suspension {
    let declared = false;
    for (const model of callees.models)
        for (const op of AstUtils.streamAllContents(model).filter(o => ['Operation', 'OperationUsage'].includes((o as any).$type) && (o as any).name === name)) {
            declared = true;
            if (['ComponentDef', 'ComponentUsage'].includes((op as any).$container?.$type))
                return { kind: 'redefinable', callee: name };
            if (seen.has(op))
                continue;
            seen.add(op);
            const body = (op as any).body, definition = (op as any).definition?.$refText as string | undefined;
            const why = body ? suspends(body, callees, seen) : definition ? calledSuspends(definition.split('::').at(-1)!, callees, seen) : undefined;
            if (why)
                return why;
        }
    return declared || callees.complete ? undefined : { kind: 'unknown', callee: name };
}

/** Whether every definition that owner (a component def or usage) specializes or is typed by stands in a file of the run. */
function basesKnown(owner: any, models: AstNode[]): boolean {
    const find = (ref: any) => {
        const name = (ref?.$refText as string | undefined)?.split('::').at(-1);
        return name ? models.flatMap(m => AstUtils.streamAllContents(m).filter((d: any) => d.$type === 'ComponentDef' && d.name === name).toArray())[0] as any : undefined;
    };
    const seen = new Set<any>();
    let d = owner.$type === 'ComponentUsage' ? (owner.definition ? find(owner.definition) : undefined) : owner;
    if (owner.$type === 'ComponentUsage' && owner.definition && !d)
        return false;
    while (d && !seen.has(d)) {
        seen.add(d);
        if (!d.specializes)
            return true;
        d = find(d.specializes);
        if (!d)
            return false;
    }
    return true;
}

/** The reason a region is refused for what its operation, outside the region (where), or the region itself may suspend on. */
function suspensionReason(why: NonNullable<Suspension>, name: string, outside: boolean): string {
    const where = outside ? `${name} calls` : 'the region or its handler calls';
    if (why.kind === 'redefinable')
        return `${where} ${why.callee}${outside ? ' outside the region' : ''}, an operation of a component, which a part or a specialization, in any file, may redefine so that it waits${outside ? ', where 3.2 discarded the region\'s message and 0.4 would keep it for the state' : ''}; rewrite the region by hand (docs/MIGRATION_0_4.md)`;
    if (why.kind === 'unknown')
        return `${where} ${why.callee}${outside ? ' outside the region' : ''}, which no file of the run declares, so migrate cannot tell whether it waits; give migrate every file of the model, or rewrite the region by hand (docs/MIGRATION_0_4.md)`;
    return outside
        ? `${name} waits outside the region, where 3.2 discarded the region's message and 0.4 keeps it for the state; rewrite the region by hand (docs/MIGRATION_0_4.md)`
        : 'the region suspends other than at a wait written directly in it, or its handler suspends; rewrite it by hand (docs/MIGRATION_0_4.md)';
}

/**
 * The 0.4 text of one interruptible region, or why it cannot be written so that it keeps its 3.2 meaning. The region
 * stands in the flow of a parameterless operation without result released by its one on start entry, which does not
 * suspend outside the region; its body suspends only at waits written in it directly and its handler never suspends,
 * which counts every call of an operation of a component as possibly suspending, since a redefinition may make it wait.
 * A delivery exactly at expiry could interrupt the old wait (phase 2). A state timer (phase 1) wins that tie.
 * An arrival before the region can also be retained. Require an explicit decision before accepting this rewrite.
 */
function region(r: any, source: string, edits: readonly Edit[], callees: Callees, index: number): { edit: Edit; states: string[]; operation: string } | { reason: string } {
    const body = r.$container, op = body?.$container;
    if (body?.$type === 'OperationBody' && op?.$type === 'OperationUsage')
        return { reason: `the region stands in the operation usage ${op.name}, which migrate does not rewrite; write the work in an operation of the component, or rewrite the region by hand (docs/MIGRATION_0_4.md)` };
    if (body?.$type !== 'OperationBody' || op?.$type !== 'Operation')
        return { reason: 'the region stands inside another statement; 0.4 states stand in the flow of their operation, so rewrite it by hand (docs/MIGRATION_0_4.md)' };
    const name = op.name as string;
    if (op.parameters.length || op.result)
        return { reason: `${name} has parameters or a result, and an operation with states has neither (SIF-S01); rewrite the region by hand (docs/MIGRATION_0_4.md)` };
    // The entries of the component's own schedule: a part's schedule inside it releases the part's operations. Entries that
    // a specialization or an instance adds are not seen here; the 0.4 validation of the migrated text refuses an operation
    // with states that has more than its one on start entry in an occurrence (SIF-S01).
    const owner = op.$container, entries = (owner.members ?? []).filter((m: any) => m.$type === 'Schedule').flatMap((m: any) => m.entries).filter((e: any) => e.operation === name);
    if (entries.length !== 1 || entries[0].kind !== 'start' || entries[0].concurrent || entries[0].guard)
        return { reason: `${name} is not released by exactly one on start entry of its component, so a message before or after the region would reach its states where 3.2 discarded it; rewrite the region by hand (docs/MIGRATION_0_4.md)` };
    // Review E-3: rewrite only what provably does not suspend apart from the region's own waits, before, in and after it.
    const local: Callees = { ...callees, complete: callees.complete && basesKnown(owner, callees.models) };
    const before = body.statements.filter((s: any) => s !== r).map((s: any) => suspends(s, local)).find((w: Suspension) => w);
    if (before)
        return { reason: suspensionReason(before, name, true) };
    const statements = r.body.statements as any[], waits = statements.filter(s => s.$type === 'Wait');
    // A wait written in the region becomes a timer of the state; its computed duration, if any, must not suspend either.
    const inside = [...statements.map(s => s.$type === 'Wait' ? (s.delay ? suspends(s.delay, local) : undefined) : suspends(s, local)), suspends(r.handler, local)].find(w => w);
    if (inside)
        return { reason: suspensionReason(inside, name, false) };
    if ([r.body, r.handler].some(b => AstUtils.streamAllContents(b).some((x: any) => x.$type === 'Return')))
        return { reason: 'the region returns, and return does not stand in a state (SIF-S04); rewrite it by hand (docs/MIGRATION_0_4.md)' };
    // Layout: the indentation of the region's line and the unit of the body's lines below it.
    const lineStart = source.lastIndexOf('\n', start(r) - 1) + 1, indent = /^[ \t]*/.exec(source.slice(lineStart))![0];
    const inner = statements.length ? /^[ \t]*/.exec(source.slice(source.lastIndexOf('\n', start(statements[0]) - 1) + 1))![0] : '';
    const unit = inner.length > indent.length && inner.startsWith(indent) ? inner.slice(indent.length) : '  ';
    // The statements between the waits: segment i runs after wait i (segment 0 before the first wait).
    const open = kw(r.body, '{')!.end, close = kw(r.body, '}')!.offset;
    const bounds = [open, ...waits.flatMap(w => [start(w), end(w)]), close];
    const segments = Array.from({ length: waits.length + 1 }, (_, i) => piece(source, bounds[2 * i], bounds[2 * i + 1], edits));
    const delay = (w: any) => source.slice(kw(w, 'wait')!.end, kw(w, ';')!.offset).trimStart().replace(/[ \t]+$/, '');
    const prefix = retainedComments(source, start(r), open);
    const boundary = retainedComments(source, close, kw(r, 'on')!.offset);
    const out: string[] = reindent(prefix + segments[0], indent);
    if (!waits.length)
        // A region that never waits is never interrupted: its handler never ran in 3.2.
        return { edit: { start: start(r), end: end(r), text: out.join('\n').slice(indent.length) + retainedComments(source, close, end(r)) }, states: [], operation: name };
    const state = `Region${index}`, states = [state];
    const handler = piece(source, kw(r.handler, '{')!.end, kw(r.handler, '}')!.offset, edits);
    const head = source.slice(kw(r, 'on')!.offset, start(r.handler)).trimStart().replace(/[ \t]+$/, '');
    const line = (pad: string, title: string, text: string) => [`${pad}${title} {`, ...reindent(text, pad + unit), `${pad}${unit}exit;`, `${pad}}`];
    out.push(`${indent}state ${state} {`, ...reindent(boundary, indent + unit), ...line(indent + unit, head, handler));
    if (waits.length === 1)
        out.push(...line(indent + unit, `after ${delay(waits[0])}`, segments[1]));
    else
        waits.forEach((w, i) => {
            states.push(`${state}Step${i + 1}`);
            out.push(`${indent}${unit}state ${state}Step${i + 1} {`, ...line(indent + unit + unit, `after ${delay(w)}`, segments[i + 1]), `${indent}${unit}}`);
        });
    out.push(`${indent}}`);
    return { edit: { start: start(r), end: end(r), text: out.join('\n').slice(indent.length) }, states, operation: name };
}

/** The qualified name of the operation that holds n, for reports. */
function operationName(n: AstNode): string {
    const names: string[] = [];
    for (let x: any = n; x; x = x.$container)
        if (['Operation', 'OperationUsage', 'ComponentDef', 'ComponentUsage', 'Package'].includes(x.$type) && x.name)
            names.unshift(x.name);
    return names.length > 1 ? `${names[0]}::${names.slice(1).join('.')}` : names.join('');
}

export interface MigrationOptions {
    /** Explicit permission to turn ordinary waits into higher-priority state timers. */
    allowTimerTies?: boolean;
    /** Share parsed peer texts only for the lifetime of one project migration. */
    peers?: Map<string, Parsed>;
}

function retainedComments(source: string, from: number, to: number): string {
    // Match quoted identifiers first: a type name can contain comment delimiters.
    const tokens = source.slice(from, to).match(/'(?:[^'\\\n]|\\.)*'|\/\/[^\n]*\n|\/\*[\s\S]*?\*\//g) ?? [];
    return tokens.filter(t => t.startsWith('/')).map(t => ' ' + t + (t.endsWith('\n') ? '' : ' ')).join('');
}

/**
 * Migrates one 3.2 (or 3.0, 3.1) source, LF line ends, that the kept 3.2 grammar parses without errors. The text is
 * undefined when a region is refused; nothing else is refused here: the migrated text is validated by the caller, so a
 * value in braces whose place gives no type (KWR-D02) is reported with the validation.
 */
export async function migrateTo0_4(source: string, workspace: readonly string[] = [], options: MigrationOptions = {}): Promise<Edition04Migration> {
    const parse3_2 = await parser3_2(), model = parse3_2(source).value as AstNode;
    const edits: Edit[] = [], forms: Edition04Migration['forms'] = [], regions: any[] = [];
    const add = (form: RemovedForm, word: AstNode['$cstNode'], edit: Edit) => {
        forms.push({ form, offset: word!.offset });
        edits.push(edit);
    };
    for (const n of AstUtils.streamAllContents(model) as Iterable<any>) {
        if (n.$type === 'RecordLiteral') {
            const word = kw(n, 'record')!;
            const stop = kw(n, '{')!.offset;
            add('record', word, { start: word.offset, end: stop, text: retainedComments(source, word.offset, stop) });
        }
        else if (n.$type === 'TypeRef' && n.primitive === 'void' && n.$containerProperty === 'result') {
            const word = kw(n, 'void')!, returns = kw(n.$container, 'returns')!;
            const from = returns.offset - /[ \t]*$/.exec(source.slice(0, returns.offset))![0].length;
            add('void', word, { start: from, end: word.end, text: retainedComments(source, from, word.end) });
        }
        else if (n.$type === 'Send' && n.kind === 'publish') {
            const word = kw(n, 'publish')!;
            add('publish', word, { start: word.offset, end: word.end, text: 'send' });
        }
        else if ((n.$type === 'ScheduleEntry' || n.$type === 'ReceiveBranch') && n.kind === 'call') {
            const word = kw(n, 'call')!;
            add('call', word, { start: word.offset, end: word.end, text: 'receive' });
        }
        else if ((n.$type === 'While' || n.$type === 'Until') && n.limit) {
            const word = kw(n, 'times')!;
            add('times', word, { start: word.offset - /[ \t]*$/.exec(source.slice(0, word.offset))![0].length, end: word.end, text: '' });
        }
        else if (n.$type === 'PortMember' && n.idempotent) {
            const word = kw(n, 'idempotent')!;
            add('idempotent', word, { start: word.offset, end: word.end + /^\s*/.exec(source.slice(word.end))![0].length, text: '' });
        }
        else if (n.$type === 'Interruptible')
            regions.push(n);
    }
    const result: Edition04Migration = { forms: forms.sort((x, y) => x.offset - y.offset), exits: [], regions: [], refused: [] };
    // Only interruptible regions need nonlocal call analysis. Never reparse peers for ordinary token edits.
    const callees: Callees = { models: [model], complete: true };
    if (regions.length) for (const text of workspace) {
        const other = text.replace(/\r\n/g, '\n');
        let read = options.peers?.get(other);
        if (!read) {
            const old = parse3_2(other), now = old.lexerErrors.length || old.parserErrors.length ? parse0_4(other) : undefined;
            read = now && !now.lexerErrors.length && !now.parserErrors.length ? now : old;
            options.peers?.set(other, read);
        }
        callees.models.push(read.value as AstNode);
        if (read.lexerErrors.length || read.parserErrors.length) callees.complete = false;
    }
    // Regions, outermost only: a region inside another region is refused with it.
    const perOperation = new Map<AstNode, number>();
    for (const r of regions) {
        if (AstUtils.getContainerOfType(r.$container, (x: any): x is AstNode => x.$type === 'Interruptible'))
            continue;
        if (AstUtils.streamAllContents(r).some((x: any) => x.$type === 'Interruptible')) {
            result.refused.push({ offset: start(r), reason: 'the region holds another interruptible region; rewrite them by hand (docs/MIGRATION_0_4.md)' });
            continue;
        }
        const op = AstUtils.getContainerOfType(r, (x: any): x is AstNode => x.$type === 'Operation' || x.$type === 'OperationUsage') ?? r;
        const index = (perOperation.get(op) ?? 0) + 1;
        perOperation.set(op, index);
        const done = region(r, source, edits, callees, index);
        if ('reason' in done) {
            result.refused.push({ offset: kw(r, 'interruptible')!.offset, reason: `${operationName(r)}: ${done.reason}` });
            continue;
        }
        if (done.states.length && !options.allowTimerTies) {
            result.refused.push({ offset: start(r), reason: `${operationName(r)}: a message arriving exactly when a wait expires can interrupt it in 3.2. The state timer wins that tie in 0.4. Review the timing before using --allow-timer-ties or rewrite the region by hand.` });
            continue;
        }
        // The region's own edits are applied in its text; the region replaces them.
        for (let i = edits.length - 1; i >= 0; i--)
            if (edits[i].start >= done.edit.start && edits[i].end <= done.edit.end)
                edits.splice(i, 1);
        edits.push(done.edit);
        const member = r.endpoint as string;
        result.regions.push({ offset: kw(r, 'interruptible')!.offset, operation: operationName(r), states: done.states,
            ...(done.states.length ? { note: `a message on ${member} that arrives at the instant ${done.operation} is released, before it reaches the region, was discarded by 3.2 and now reaches state ${done.states[0]} (SIF-R06). At exact wait expiry the timer now wins over delivery, which could interrupt the 3.2 wait.` } : {}) });
        forms.push({ form: 'interruptible', offset: kw(r, 'interruptible')!.offset });
    }
    result.forms.sort((x, y) => x.offset - y.offset);
    if (result.refused.length)
        return result;
    edits.sort((x, y) => x.start - y.start);
    const text = piece(source, 0, source.length, edits), back = mapBack(edits);
    // 3.2 passed through a state with nothing to look at; 0.4 rests there. exit; keeps the 3.2 meaning (RST-S01).
    const parsed = parse0_4(text), insertions: Edit[] = [];
    for (const s of AstUtils.streamAllContents(parsed.value as AstNode).filter(a.isStateStep))
        if (hasNothingToLookAt(s)) {
            const at = exitInsertion(text, start(s), end(s)), name = GrammarUtils.findNodeForProperty(s.$cstNode, 'name')!;
            insertions.push({ start: at.offset, end: at.offset, text: at.text });
            result.exits.push({ offset: back(name.offset), state: s.name, operation: operationName(s) });
        }
    result.text = piece(text, 0, text.length, insertions);
    const inserted = mapBack(insertions);
    result.toSource = offset => back(inserted(offset));
    return result;
}
