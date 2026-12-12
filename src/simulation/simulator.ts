import { AstUtils, DocumentState, type AstNode } from 'langium';
import * as a from '../language/generated/ast.js';
import { SWAML_REFERENCE_PROFILE } from '../language/edition.js';
import { deploymentPlan } from '../language/placement.js';
import { indexName } from '../language/names.js';
import { connectionResolver, packageConnectionPairs, pairIdentity, portElements, portSize, endpointMatches, concreteIndex, indexBinding, segment, isLiteralIndex, expectation, type Expectation } from '../language/semantic.js';
import { spinningLoops, type SpinningLoop } from '../language/scheduling.js';
import { OrderTracker, type OrderCause, type OrderDependence, type OrderFlow, type OrderLimit, type OrderPlaceKind } from './order.js';
import { flowStates, recordTypes, servesRequest, innerStates, stateItems, stateParallel, statementReads, type StatementReads, inputEndpoints, memberQos, sampledMembers, sampledReadForm, LIBRARY_3_0_URI, libraryIntrinsic, type LibraryIntrinsic, caseRead, caseTarget, isPlace, placeRoot, valueSteps, executableCase, softwareRoots, expressionTypes, workspaceModels, body, container, direction, effectiveQos, identity, isExecutable, localOperation, memberEndpoint, members, nanos, nodes, occurrences, owner, packageEndpoint, portMembers, resolve, runTarget, schedule, signature, statementIdentity, typeKey, entryPeriod, entryDeadline, type Executable, type Policy, type RunTarget, type Structure } from '../language/semantic.js';
import { binary, bind, checked, ContractViolation, copy, intText, plain, realText, RuntimeFault, scalar, squareRoot, voidValue, widen, type Environment, type Value } from './values.js';
export { projectOperationTiming } from './timing.js';
export interface SimulationOptions {
    untilNs: number;
    maxSteps?: number;
    maxPending?: number;
    maxConcurrent?: number;
    latencyNs?: number;
    faults?: {
        offer: number;
        kind: 'drop' | 'duplicate' | 'transport';
        delayNs?: number;
    }[];
}
const OPTION_KEYS = ['untilNs', 'maxSteps', 'maxPending', 'maxConcurrent', 'latencyNs', 'faults'];
const FAULT_KEYS = ['offer', 'kind', 'delayNs'];
/**
 * Why options are not valid simulation options, or undefined when they are. With partial, untilNs may be
 * omitted (options that are completed by defaults elsewhere, such as an example's own options).
 */
export function simulationOptionsProblem(options: unknown, partial = false): string | undefined {
    if (!options || typeof options !== 'object' || Array.isArray(options))
        return 'Simulation options must be an object';
    const o = options as Record<string, unknown>;
    for (const k of Object.keys(o))
        if (!OPTION_KEYS.includes(k))
            return `Unknown simulation option ${k}`;
    for (const k of ['untilNs', 'maxSteps', 'maxPending', 'maxConcurrent', 'latencyNs']) {
        const v = o[k];
        if (v === undefined && (k !== 'untilNs' || partial))
            continue;
        if (!Number.isSafeInteger(v) || (v as number) < (k === 'untilNs' || k === 'latencyNs' ? 0 : 1))
            return `Invalid ${k}`;
    }
    if (o.faults === undefined)
        return undefined;
    if (!Array.isArray(o.faults))
        return 'Invalid fault';
    const seen = new Set<number>();
    for (const f of o.faults as Record<string, unknown>[]) {
        if (!f || typeof f !== 'object' || Object.keys(f).some(k => !FAULT_KEYS.includes(k)) || !Number.isSafeInteger(f.offer) || (f.offer as number) < 1 || seen.has(f.offer as number) || !['drop', 'duplicate', 'transport'].includes(f.kind as string) || f.delayNs !== undefined && (!Number.isSafeInteger(f.delayNs) || (f.delayNs as number) < 0))
            return 'Invalid fault';
        seen.add(f.offer as number);
    }
    return undefined;
}
export interface TraceEvent {
    timeNs: number;
    ordinal: number;
    kind: string;
    subject: string;
    /** The statementIdentity of the statement or schedule entry that caused this observation, when one did. */
    source?: string;
    [key: string]: unknown;
}
/** The execution profile this reference interpreter implements; recorded by every run and test report. */
export const REFERENCE_PROFILE = SWAML_REFERENCE_PROFILE;
export interface SimulationResult {
    profile: typeof REFERENCE_PROFILE;
    /** What ran: a whole package context, or one top-level component alone with its ports open. */
    target: {
        kind: 'package' | 'component';
        identity: string;
    };
    options: SimulationOptions;
    outcome: 'failure-observed' | 'no-failure-observed';
    /** stopped: a case run ended when its script completed or failed. */
    status: 'quiescent' | 'horizon' | 'violation' | 'limit' | 'stopped';
    timeNs: number;
    steps: number;
    sources: {
        uri: string;
        text: string;
    }[];
    trace: TraceEvent[];
    stores: Record<string, Record<string, unknown>>;
    machines: Record<string, {
        state: string;
        live: boolean;
        /** 3.1: while parts of a parallel run, the state of each part by its activation, '' outside its states (PAR-T04). */
        parts?: Record<string, string>;
    }>;
    deployments: Record<string, string | null>;
    /**
     * SCH-R03 (0.5, ADR 0031): pairs of accesses at one instant to one place whose order no happens-before relation fixes
     * (src/simulation/order.ts), at most ORDER_DEPENDENCE_BOUND; absent when there is none. A result, never a verdict:
     * it changes no outcome, status or exit code, and its absence proves nothing.
     */
    orderDependences?: OrderDependence[];
    /** The order dependences found beyond the bound. */
    orderDependencesOmitted?: number;
    /**
     * Where the analysis of order dependences stopped at its work bound (src/simulation/order.ts WORK_PER_INSTANT): the
     * first instant cut, the number of instants cut and whether it stopped for the rest of the run. The run itself goes on.
     */
    orderDependencesLimit?: OrderLimit;
}
type Reply = {
    value?: Value;
    out?: Value[];
    failure?: string;
    input?: Message;
    branch?: a.ReceiveBranch;
    /** A waiting state is woken by a value (SIF-R07): a look with no message; pending: a wake that came while it was busy. */
    wake?: boolean;
    pending?: boolean;
    /** A periodic machine is released (SIF-R14): one look at its current state. */
    release?: boolean;
    /** 0.5: the offer that met the expectation a script waits at (EXP-R03). */
    sent?: Sent;
};
/** 0.5: a message the run offered, kept while a case script has expectations (EXP-R01). */
type Sent = {
    /** The instant of its offer: the window of an expectation is compared by instant (EXP-R02). */
    time: number;
    id: string;
    /** The sending statement, part of the canonical order of messages of one instant (EXP-T01, approver ruling X4). */
    origin?: string;
    /** SCH-R03: the sender's happens-before context; a met expectation happens after the messages it was assigned. */
    cause?: OrderCause;
    source: string;
    target: string;
    member: string;
    kind: Message['kind'];
    args: Value[];
    /** The operations that were running in the sending activation: its own and those it was calling. */
    senders: Executable[];
};
/**
 * 0.5 (EXP-R02, approver ruling X4): the expectations met by messages of one instant, in the order they were met, each
 * with the messages of that instant it matches, and an assignment of a different message to each. The assignment grows
 * by one augmenting path per expectation, so an expectation is met when one exists with it, whatever the order of the
 * offers; more offers never take one away, so a met expectation stays met. When the instant ends, the observations name
 * the canonical assignment (finishGroup).
 */
type ExpectGroup = {
    time: number;
    members: { matches: (x: Sent) => boolean; candidates: Sent[]; observation?: TraceEvent }[];
    assigned: Sent[];
    /** The member each assigned message is assigned to, by message id. */
    owner: Map<string, number>;
};
type Yield = {
    kind: 'step';
} | {
    /** 3.1: the owner of a parallel in the flow waits until its parts have ended (PAR-R01). */
    kind: 'join';
} | {
    kind: 'wait';
    duration: number;
    /** The evaluated value of a computed wait, recorded on its wait observation (WP4-T01). */
    durationNs?: number;
} | {
    kind: 'request';
    endpoint: string;
    site?: a.CallExpression;
    args: Value[];
} | {
    kind: 'receive';
    branches: a.ReceiveBranch[];
    timeout?: number;
    /** A state of an operation with states waits (SIF-R05); named: the members its levels name. */
    flow?: { named: Set<string> };
    /** A periodic machine waits for its next release (SIF-R14); nothing else ends this wait. */
    periodic?: boolean;
    /** The evaluated value of a computed receive timeout, recorded on its receiveWait observation (WP4-T01). */
    durationNs?: number;
} | {
    /** 0.5: an expect waits for a matching offer until the end of the instant start + D, D 0 without within (EXP-R03). */
    kind: 'expect';
    timeout: number;
    /** Whether a new offer lets the expectation be met (EXP-R02, approver ruling X4); a true answer has joined it to its instant. */
    meet: (sent: Sent) => Sent | undefined;
    durationNs?: number;
};
/**
 * WP4-R01: a computed duration is checked as an integer before any widening to uint. A value that is not positive
 * or not a safe integer number of nanoseconds is the runtime failure DurationRange, never Bounds.
 */
function durationValue(v: Value): number {
    if (v.type !== 'duration') throw new RuntimeFault('Type', 'Expected a duration with a time unit');
    if (typeof v.data !== 'number' || !Number.isSafeInteger(v.data) || v.data <= 0)
        throw new RuntimeFault('DurationRange', `Duration ${String(v.data)} ns is not a positive representable duration`);
    return v.data;
}
/**
 * Whether an expression belongs to the computed duration of a wait, receive timeout or state timer, through
 * operators and call arguments but not into a called body: integer overflow there is DurationRange (WP4-R01).
 */
function inDuration(e: a.Expression): boolean {
    let root: AstNode = e;
    while (root.$container && a.isExpression(root.$container))
        root = root.$container;
    const p = root.$containerProperty;
    return a.isWait(root.$container) && p === 'delay' || a.isReceive(root.$container) && p === 'timeoutValue' || a.isEventLine(root.$container) && p === 'delayValue';
}
type Iterator = Generator<Yield, Value, Reply | undefined>;
/**
 * An out value that was never assigned (an unanswered on call out binding, copied back to its caller) is a
 * placeholder without fields or elements; selecting into it is the runtime failure Type, not a host error.
 */
function unassigned(v: Value | undefined, path: string): asserts v is Value {
    if (!v || v.data === null || typeof v.data !== 'object')
        throw new RuntimeFault('Type', `${path} has no assigned value to select from`);
}
type Component = {
    path: string;
    structure: Structure;
    store: Environment;
    lock?: Frame;
};
/** Why a waiting state looks without a message (SIF-R07, SIF-R08, SIF-T03). */
type WakeCause = { cause: 'write'; writer: string; attributes: string[] } | { cause: 'sample'; cell: string } | { cause: 'own'; names: string[] };
type Frame = {
    id: string;
    c: Component;
    op: Executable;
    entry: a.ScheduleEntry;
    released: number;
    iterator: Iterator;
    snapshot: Environment;
    done: boolean;
    suspended: boolean;
    started: boolean;
    reply?: Reply;
    correlation?: Correlation;
    waiting?: Yield;
    token: number;
    interrupted?: GroupEnd;
    request?: Correlation;
    /** The node being executed, for statement identities of observations; any node inside a statement. */
    at?: AstNode;
    /** The case whose script this activation runs, acting at the ports of its associated actors. */
    script?: a.Scenario;
    /** Why the activation failed: the runtime code and its message. */
    failure?: { code: string; message: string };
    /** Current operation's parameter values, retained only for successful out copy-back. */
    out?: Value[];
    /**
     * Sample-cell values this activation has read since it last started or resumed (WP6-R03): activations of other
     * occurrences interleave by step, so a delivery between two reads of one segment must not change what it sees.
     */
    sampled?: Map<string, Value>;
    /**
     * Set when the release guard was false (WP7-R02): the activation ends as a skip, not a completion, and still counts
     * as a successful whole completion for after successors (WP7-R03). A receive entry's consumed input is kept here to
     * be discarded with reason releaseGuard (WP7-R04).
     */
    skipped?: { input?: Message };
    /** WP8-R01: the ordering key of an activation on a Swaml::Os Task; absent for unplaced and case-script activations. */
    key?: RunKey;
    /** A jump into a state inside the state about to be reached (direct entry, SIF-R09), and the leave that led there. */
    flowTarget?: string;
    flowTrigger?: AstNode;
    /** Statements run so far by the event line block that runs now (SIF-R06, SIF-T02); a false if test is no work. */
    lineWork?: number;
    /** The state levels of the machine's current state and the locals of the list holding its outermost state (SIF-R07). */
    flow?: { levels: FlowLevel[]; local: Environment; scope?: Environment };
    /** Attribute names this segment wrote, per occurrence written (a case call writes its subject), until its unlock (SIF-R07). */
    dirty?: Map<Component, Set<string>>;
    /** A wake that came while the machine was busy (SIF-R07): the next look serves it and every later one. */
    wakePending?: WakeCause;
    /** Attribute and local names written by the event line block that runs now (SIF-R08). */
    lookWrites?: Set<string>;
    /**
     * The persistent activation of a periodic machine (SIF-R14): releases issued (seq) and releases whose work has ended (done).
     */
    periodic?: { seq: number; done: number };
    /** The states reached in the current release of a periodic machine, the state current at the release included (SIF-R16). */
    reached?: Set<a.StateStep>;
    /** The arrival just recorded was a second arrival of its state in this release (SIF-R16): no arrival look. */
    held?: boolean;
    /** The outermost state the flow left last into plain flow: a completed machine reports it (SIF-R13). */
    lastState?: string;
    /** A false release guard of a periodic machine, recorded as skip after the unlock of its wait (WP7-T01). */
    skipNote?: Record<string, unknown>;
    /** 3.1: the part of a parallel this frame runs (PAR-R01); the activation is the one of the frame that forked it. */
    part?: { group: Group; index: number };
    /**
     * 3.1: the groups of parts this frame forked that have not been closed: the parts of the state it waits in (PAR-R02) and
     * those of a parallel in its flow, also one in an operation it calls from a look (PAR-R01).
     */
    groups?: Group[];
    /** 3.1: the return or the jump that ended this part's flow; it ends every part of its parallel (PAR-R04, PAR-R05). */
    escape?: ReturnValue | JumpSignal;
    /** 3.1: the parts this frame forked so far, so that every part of the activation has its own id (PAR-T01). */
    forked?: number;
    /** 0.5: the operations this frame is calling, innermost last, for expect ... from (EXP-R01). */
    stack?: Executable[];
    /** SCH-R03: what the flow was last made ready after: its release, resumption or fork (empty: ready by time). */
    readiness?: Map<string, number>;
    /** SCH-R03: the readiness of the flow with which an activation took its Core last. */
    segmentReadiness?: Map<string, number>;
    /** SCH-R03: the flow whose step made this one ready itself (its message, its write or its fork), with the Core take's. */
    readyBy?: string;
    segmentReadyBy?: string;
    /** SCH-R03: the flow whose write woke this waiting flow, until it is resumed. */
    wakeBy?: string;
    /** SCH-R04: the loops the flow runs now, innermost last, also in operations it calls (for the step-limit message). */
    loops?: AstNode[];
    /** SCH-R03: the readiness of the activation's release, for the scan order of releases of one instant. */
    releaseReadiness?: Map<string, number>;
    /** SCH-R03: the clock of the activation's flows when it took its Core last, and its lock last, and its readiness then. */
    coreStart?: Map<string, number>;
    lockStart?: Map<string, number>;
    lockReadiness?: Map<string, number>;
    /** SCH-R03: the release order of activations (parts take their owner's), for the scan order of WP8-R01. */
    seq?: number;
};
/**
 * 3.1: the parts of one parallel (PAR-R01 to PAR-R08). The parts are frames of the owner's activation; they share its
 * lock, deadline and Task, and they interleave with each other and with other activations step by step (PAR-R03).
 */
type Group = {
    node: a.Parallel;
    /** The frame that forked the parts: it waits at the parallel in the flow, or as the state that holds it (PAR-R02). */
    owner: Frame;
    parts: Frame[];
    live: Set<Frame>;
    /** The level of the state that holds the parallel (PAR-R02); absent for a parallel in the flow. */
    level?: FlowLevel;
    done: boolean;
    /** The part whose leave, return or failure ended every part (PAR-R05, PAR-R06). */
    escape?: { part: Frame; reason: 'leave' | 'return' | 'failure'; signal?: ReturnValue | JumpSignal; failure?: { code: string; message: string }; at?: AstNode };
    /** The on exit actions of the states the ended parts were in, in the order they run (PAR-R05). */
    exits: { frame: Frame; action: a.StateAction; local: Environment }[];
    /** A leave of a part that waits until every flow a presented message was given to has looked (PAR-R07). */
    deferred?: boolean;
    /** The state that holds the parts left first while a presented message was looked at: a later leave of a part is dropped. */
    closing?: boolean;
};
/** Thrown into an owner when its parts have ended: all of them (a join), or by a leave, return or failure (an escape). */
class GroupEnd {
    constructor(public group: Group) { }
}
/** 3.1: one message presented at once to several flows of one activation (PAR-R07): taken once, settled when all looked. */
type SharedInput = { input: Message; waiting: Set<Frame>; ran: boolean; worked: boolean; key: string; leaf: a.StateStep; deferred?: Group[]; holders?: Frame[]; receivers: Set<Frame> };
/** The state levels of an operation with states: each entered state, outermost first (SIF-R01, SIF-R11). */
type FlowLevel = {
    state: a.StateStep;
    /** The arrival time, from which its timers count (SIF-R01 step 2). */
    entered: number;
    /** 3.1: the parts of the parallel this state holds, forked once per arrival (PAR-R02). */
    group?: Group;
    /** Computed timer durations, evaluated once at arrival (SIF-R01 step 4). */
    delays: Map<a.EventLine, number>;
    /** Timers already present at a look of this arrival (SIF-R03): each is present at exactly one look per arrival. */
    presented: Set<a.EventLine>;
};
/** What is present at a look (SIF-R03) and what caused it. */
type Present = { input?: Message; timers: boolean; cause: 'arrival' | 'message' | 'timer' | 'wake' | 'pending' | 'own' | 'release' };
/** exit; or to S; run by a look (SIF-R09). */
class LeaveSignal {
    constructor(public node: a.Exit | a.Jump) { }
}
/** A jump out of every state of the machine, unwinding to the statement list that contains its target (SIF-R09, SIF-R10). */
class JumpSignal {
    constructor(public target: string, public node: a.Jump) { }
}
class ReturnValue {
    constructor(public value: Value) { }
}
type Route = {
    id: string;
    endpoints: [
        string,
        string
    ];
    policy: Policy;
    /** The effective policy of each member that has a member policy (WP6-R05); other members use policy. */
    members?: Map<string, Policy>;
};
/**
 * A sample cell of one port occurrence and sampled member (WP6-R01): the latest delivered value, and offer the offer
 * number of the message that carried it (0 for the initial value). A delivery of an older offer leaves it unchanged
 * (WP6-R02, owner decision B of WP6).
 */
type SampleCell = { value: Value; type: string; consumed: boolean; offer: number };
/** Whether one of the source endpoints names the concrete endpoint, a literal element or every element of a family (PRT-S07). */
function anyMatches(patterns: ReadonlySet<string>, concrete: string): boolean {
    if (patterns.has(concrete))
        return true;
    for (const p of patterns)
        if (endpointMatches(p, concrete))
            return true;
    return false;
}
/** The member policies of a connection as effective policies per member (WP6-R05); none for a 2.2 connection. */
function routeMembers(l: a.Connect): { members?: Map<string, Policy> } {
    const complete = l.memberPolicies.filter(mp => mp.member !== undefined && mp.policy?.ref);
    return complete.length ? { members: new Map(complete.map(mp => [mp.member, memberQos(l, mp.member)] as const)) } : {};
}
type Message = {
    id: string;
    route: Route;
    source: string;
    target: string;
    /** Statement identity of the emitting send or publish, or of the call a request or reply belongs to. */
    origin?: string;
    member: string;
    args: Value[];
    emitted: number;
    correlation?: Correlation;
    kind: 'event' | 'attribute' | 'request' | 'reply';
    response?: Reply;
    /** 0.5: the operations running in the sending activation, for expect ... from (EXP-R01). */
    senders?: Executable[];

    /** The delivery ordinal: messages delivered earlier have smaller ones (SIF-R03 delivery order). */
    delivered?: number;
    /** SCH-R03: the sender's happens-before context at the send. */
    cause?: OrderCause;
};
type Correlation = {
    id: string;
    frame: Frame;
    route: Route;
    state: 'pending' | 'succeeded' | 'failed' | 'interrupted';
    expiry: number;
    /** Statement identity of the requesting call. */
    origin?: string;
};
/**
 * 0.5 (EXP-R03): the phase of an expectation's settling event. Every other event of an instant has a lower phase
 * (deadlines 0, timers 1, releases, deliveries and waits 2, continuations 4), so it runs when no work is left at its time.
 */
const END_OF_INSTANT = 9;
type Event = {
    time: number;
    phase: number;
    order: number;
    run: () => void;
    live: () => boolean;
    /** WP8-R01: the key of the activation the event releases, dispatches or resumes, when it is on a Task. */
    key?: RunKey;
};
/**
 * The ordering key of an activation on a Swaml::Os Task (WP8-R01): its Task's priority, the Task's declaration
 * rank on the platform and the entry's in-task position (WP8-M01). preemptive and isr are the Task's preemptive and
 * kind == isr, which decide preemption on its Core (SCH-R02, 0.5).
 */
export type RunKey = { priority: number; rank: number; position: number; task: string; core: string; preemptive: boolean; isr: boolean };
/**
 * WP8-R01: at equal time and phase, descending Task priority (unplaced at priority 0), then activations on a Task
 * before unplaced ones of equal priority, then, on the same Task, in-task position; then the insertion ordinal. Two
 * Tasks of equal priority (on different Cores) are ordered by their declaration rank, so that the order is total
 * (owner decision WP8-B). Without Tasks every key is absent and the 2.2 order is unchanged.
 */
export const compareKeys = (x: RunKey | undefined, y: RunKey | undefined): number => {
    if (x === y)
        return 0;
    const px = x?.priority ?? 0, py = y?.priority ?? 0;
    if (px !== py)
        return py - px;
    if (!x || !y)
        return x ? -1 : y ? 1 : 0;
    return x.rank - y.rank || x.position - y.position;
};
const before = (x: Event, y: Event): boolean => x.time !== y.time ? x.time < y.time : x.phase !== y.phase ? x.phase < y.phase : (x.key || y.key ? compareKeys(x.key, y.key) || x.order - y.order : x.order - y.order) < 0;
/**
 * Pending events, ordered by time, then phase, then scheduling order; order is unique, so the order is
 * total and ties keep the order in which they were scheduled. A binary heap makes each step logarithmic
 * in the pending events. Dead events (live() false) are skipped when they reach the front and compacted
 * once they outnumber the live ones: live() never becomes true again once it is false.
 */
class EventQueue {
    private heap: Event[] = [];
    private compactAt = 1024;
    get size(): number { return this.heap.length; }
    push(e: Event): void {
        const h = this.heap;
        h.push(e);
        this.up(h.length - 1);
        if (h.length > this.compactAt) {
            this.heap = h.filter(x => x.live());
            for (let i = (this.heap.length >> 1) - 1; i >= 0; i--)
                this.down(i);
            this.compactAt = Math.max(1024, 2 * this.heap.length);
        }
    }
    /** The earliest live event, after discarding dead events before it. */
    peek(): Event | undefined {
        while (this.heap.length && !this.heap[0].live())
            this.pop();
        return this.heap[0];
    }
    pop(): Event | undefined {
        const h = this.heap, top = h[0], last = h.pop();
        if (h.length && last) {
            h[0] = last;
            this.down(0);
        }
        return top;
    }
    some(test: (e: Event) => boolean): boolean { return this.heap.some(test); }
    private up(i: number): void {
        const h = this.heap, e = h[i];
        while (i > 0) {
            const p = (i - 1) >> 1;
            if (!before(e, h[p]))
                break;
            h[i] = h[p];
            i = p;
        }
        h[i] = e;
    }
    private down(i: number): void {
        const h = this.heap, e = h[i], n = h.length;
        while (true) {
            let c = 2 * i + 1;
            if (c >= n)
                break;
            if (c + 1 < n && before(h[c + 1], h[c]))
                c++;
            if (!before(h[c], e))
                break;
            h[i] = h[c];
            i = c;
        }
        h[i] = e;
    }
}
/**
 * Runs a validated workspace. target names a package, which runs all its top-level software
 * occurrences with their package connections and deployments, or Package::component, which runs
 * that top-level occurrence alone: its package connections are absent and its ports stay open.
 */
export function simulate(models: a.Model[], target: string, options: SimulationOptions): SimulationResult {
    const selected = runTarget(models, target);
    return new Interpreter(workspace(models), selected, options).run();
}
/** Checks that a run receives a linked, validated and complete workspace; returns it with the built-in libraries. */
function workspace(models: a.Model[]): a.Model[] {
    for (const model of models) {
        const d = AstUtils.getDocument(model);
        if (d.parseResult.value!==model || d.state < DocumentState.Validated || d.diagnostics?.some(x => x.severity === 1))
            throw new Error('Simulation requires a linked, validated workspace without errors.');
    }
    const builtin = (workspaceModels.get(models[0]) ?? []).filter(m => AstUtils.getDocument(m).uri.scheme === 'builtin');
    const supplied = new Set(models);
    // The 3.0 library document (WP3-M01) joins a run, and so its result's sources, only when a supplied model
    // imports one of its packages or references one of its declarations; a run that does not use it, every
    // 2.2 run among them, keeps exactly the 2.2 workspace and sources.
    const used = new Set<a.Model>();
    const library23 = new Set(builtin.filter(m => AstUtils.getDocument(m).uri.toString() === LIBRARY_3_0_URI));
    const use = (doc: { parseResult: { value: unknown } }) => { if (library23.has(doc.parseResult.value as a.Model)) used.add(doc.parseResult.value as a.Model); };
    for (const model of models) {
        const workspace = workspaceModels.get(model) ?? models;
        for (const pkg of model.packages)
            for (const i of pkg.imports) {
                if (!i.namespace.startsWith('Swaml::') && !models.some(m => m.packages.some(p => p.name === i.namespace)))
                    throw new Error('Supply every imported application source.');
                for (const library of library23)
                    if (library.packages.some(p => p.name === i.namespace))
                        used.add(library);
            }
        for (const n of nodes(model)) {
            for (const ref of AstUtils.streamReferences(n)) {
                const target = 'ref' in ref.reference ? ref.reference.ref : undefined;
                if (target) {
                    const doc = AstUtils.getDocument(target);
                    use(doc);
                    if (doc.uri.scheme !== 'builtin' && !supplied.has(doc.parseResult.value as a.Model))
                        throw new Error('Supply every referenced application source.');
                }
            }
            if (a.isCallExpression(n) || a.isReferenceExpression(n)) {
                const path = a.isCallExpression(n) ? n.target : n.path;
                const target = path.includes('::') && resolve(n, path.split('.')[0], workspace);
                if (target) {
                    const doc = AstUtils.getDocument(target);
                    use(doc);
                    if (doc.uri.scheme !== 'builtin' && !supplied.has(doc.parseResult.value as a.Model))
                        throw new Error('Supply every qualified application source.');
                }
            }
        }
    }
    const libraries = builtin.filter(m => !library23.has(m) || used.has(m));
    return [...new Set([...models, ...libraries])];
}
/** The result of one use case or test: pass, fail, inconclusive or no checks. */
export interface CaseResult {
    /** The case identity, such as Banking::Withdraw. */
    case: string;
    kind: 'useCase' | 'test';
    /** The subject occurrence identity, such as Banking::atm, when the case names one. */
    subject?: string;
    /**
     * pass: the script completed, no assert or fail failed and the run observed no uncaught failure
     * or contract violation. A failure caught by try is not one: a passing case may carry
     * run.outcome 'failure-observed' with caught events in its trace. fail: the first failure in the
     * run, the script's own or an uncaught failure or contract violation of the run. inconclusive:
     * the run ended before the script completed without a failure, at the horizon, the step limit or
     * stalled (the script waits but no further event can occur). no checks: the case has no
     * statements and records intent only.
     */
    result: 'pass' | 'fail' | 'inconclusive' | 'no checks';
    /** For fail: Assertion, Failure, a runtime failure code, run-failure or violation. For inconclusive: horizon, limit or stalled. */
    reason?: string;
    message?: string;
    /** The statement identity where the case failed or stopped waiting, or of the observed failure. */
    source?: string;
    /** The occurrence or activation subject of an observed run failure. */
    observed?: string;
    timeNs?: number;
    /** The package run of an executable case, with its trace; absent for no checks. */
    run?: SimulationResult;
}
/** Every use case and test of the supplied application sources, in declaration order. */
export function workspaceCases(models: readonly a.Model[]): a.Scenario[] {
    return models.flatMap(m => m.packages).filter(p => AstUtils.getDocument(p).uri.scheme !== 'builtin').flatMap(p => p.elements.filter(a.isScenario));
}
/**
 * Runs one use case or test, named by its identity such as Banking::Withdraw. A case with
 * statements runs in its own fresh run of its package: the script is released after every on start
 * entry at 0 ns, acts at the ports of its associated interface-only components and the run stops
 * when the script completes or fails, or at the horizon or step limit.
 */
export function runCase(models: a.Model[], name: string, options: SimulationOptions): CaseResult {
    const matches = workspaceCases(models).filter(s => identity(s) === name);
    if (matches.length !== 1)
        throw new Error(matches.length ? `Ambiguous case ${name}.` : `Unknown case ${name}; name a use case or test as Package::Case.`);
    return caseResult(workspace(models), matches[0], options);
}
/** Runs every case of the supplied sources, optionally only one package's or one case's (by identity or name). */
export function runTests(models: a.Model[], options: SimulationOptions, select: { package?: string; case?: string } = {}): CaseResult[] {
    return [...eachTest(models, options, select)];
}
/**
 * Runs the same cases as runTests one at a time: each case runs only when the previous result has been
 * consumed, so a caller that keeps only what it reports never holds more than one case's run.
 */
export function* eachTest(models: a.Model[], options: SimulationOptions, select: { package?: string; case?: string } = {}): Generator<CaseResult> {
    const all = workspace(models), cases = workspaceCases(models).filter(s => (!select.package || owner(s, a.isPackage)!.name === select.package) && (!select.case || identity(s) === select.case || s.name === select.case));
    for (const s of cases)
        yield caseResult(all, s, options);
}
function caseResult(models: a.Model[], s: a.Scenario, options: SimulationOptions): CaseResult {
    const base: CaseResult = { case: identity(s), kind: s.kind as CaseResult['kind'], ...(s.subject?.ref ? { subject: identity(s.subject.ref) } : {}), result: 'no checks' };
    if (!executableCase(s))
        return base;
    const p = owner(s, a.isPackage)!, interpreter = new Interpreter(models, { kind: 'package', identity: p.name, package: p, roots: softwareRoots(p) }, options, s), run = interpreter.run(), f = interpreter.caseFrame;
    const fail = (reason: string, message: string, source: string | undefined, timeNs: number, extra: Partial<CaseResult> = {}): CaseResult => ({ ...base, result: 'fail', reason, message, ...(source ? { source } : {}), timeNs, ...extra, run });
    // The first failure in trace order decides: the script's own, an uncaught failure of another activation or a contract violation.
    const first = run.trace.find(t => t.kind === 'failure' || t.kind === 'violation' && run.status === 'violation');
    if (first?.kind === 'violation')
        return fail('violation', `Contract violation ${String(first.code)}.`, f && !f.done && f.at ? statementIdentity(f.at) : undefined, first.timeNs);
    if (first && f?.failure && first.activation === f.id)
        return fail(f.failure.code, f.failure.message, f.at && statementIdentity(f.at), first.timeNs);
    if (first)
        return fail('run-failure', `${first.subject} failed: ${String(first.reason)}${first.message ? ' (' + String(first.message) + ')' : ''}.`, first.source, first.timeNs, { observed: first.subject });
    if (f?.done && run.status === 'limit')
        return { ...base, result: 'inconclusive', reason: 'limit', message: 'The step limit came before the final instant completed.', timeNs: run.timeNs, run };
    if (f?.done)
        return { ...base, result: 'pass', timeNs: run.timeNs, run };
    // The run ended before the script completed, without a failed check.
    const waiting = f?.at ? statementIdentity(f.at) : undefined, reason = run.status === 'limit' ? 'limit' : interpreter.pending ? 'horizon' : 'stalled';
    const held = reason === 'limit' ? interpreter.heldPart() : undefined;
    const message = { limit: `The step limit came before the script completed.${held ? ` ${held}` : ''}`, horizon: `The horizon of ${run.options.untilNs} ns came before the script completed.`, stalled: 'The script waits for input, but no further event can occur in the run.' }[reason];
    return { ...base, result: 'inconclusive', reason, message, ...(waiting ? { source: waiting } : {}), timeNs: run.timeNs, run };
}
/** The executable that owns a statement: an operation, or a case script. */
const executableOwner = (n: AstNode): n is Executable | a.Scenario => isExecutable(n) || a.isScenario(n);
class Interpreter {
    /** The activation of the case script, in a case run. */
    caseFrame?: Frame;
    /** True when work remained beyond the horizon. */
    pending = false;
    private ended = false;
    private components = new Map<string, Component>();
    /** Port occurrences by path, each element of a port family on its own (PRT-S02): local is port or port[i]. */
    private ports = new Map<string, {
        c: Component;
        p: a.PortUsage;
        local: string;
    }>();
    private aliases = new Map<string, string>();
    private routes: Route[] = [];
    private queues = new Map<string, Message[]>();
    /** Sample cells by port occurrence and member, `${port}.${member}` (WP6-R01). */
    private cells = new Map<string, SampleCell>();
    /** Activations that have not completed, in release order; completed ones never act again. */
    private frames = new Set<Frame>();
    // A dispatch event already exists for each queued frame. Keep an exact subset of live frames
    // so a batch of independent releases does not rescan all its queued siblings after every step.
    private readonly queued = new Set<Frame>();
    private hasStateWaits = false;
    /** Released activations not yet dispatched; an activation completes only after its dispatch. */
    private unstarted = 0;
    private events = new EventQueue();
    private trace: TraceEvent[] = [];
    private machines: SimulationResult['machines'] = {};
    private deployments: SimulationResult['deployments'] = {};
    /** WP8-R01: the ordering key of each entry on a Swaml::Os Task, per component occurrence. */
    private keys = new Map<Component, Map<a.ScheduleEntry, RunKey>>();
    private tasked = false;
    /**
     * WP8-R02: with Tasks, the not completed activations in dispatch-scan order (ascending keys, release order among
     * equal keys), kept sorted on release instead of sorting at every pump. Without Tasks the scan uses frames.
     */
    private ordered: Frame[] = [];
    /** WP8-R02: the activation that runs on each Core (RunKey.core) from its dispatch or resumption to its next wait or end. */
    private running = new Map<string, Frame>();
    /**
     * SCH-R02 (0.5): the activations each Core's holder preempted, innermost last. When the holder waits or ends, the last
     * one holds the Core again and continues with its next statement, unless a preemptor of it is ready (nesting by priority).
     */
    private preempted = new Map<string, Frame[]>();
    /**
     * SCH-R04 (0.5): on a Task, the flow of an activation with parts that runs now: it runs until it waits or ends before
     * another flow of that activation takes a step. Unplaced activations interleave their flows step by step (PAR-R03).
     */
    private flowHolder = new Map<Frame, Frame>();
    /** WP8-R01: entries already numbered on each Task by the deployments applied so far (platform identity|Task path). */
    private taskEntries = new Map<string, number>();
    /** SCH-R03 (0.5): happens-before within each instant and the order dependences found (src/simulation/order.ts). */
    private happens = new OrderTracker();
    /** SCH-R03: the flow whose step runs now (drive), or the delivery whose sample-cell update runs now. */
    private current?: { flow: string; frame?: Frame };
    /** SCH-R03: releases so far, the release order of activations. */
    private releases = 0;
    private time = 0;
    private steps = 0;
    private serial = 0;
    private order = 0;
    private offers = 0;
    /** 0.5: offers are kept only for a case script with expect statements, so other runs do no more work (EXP-R01). */
    private expects: boolean;
    private sent: Sent[] = [];
    /**
     * 0.5 (EXP-R02, approver rulings): the window of an expectation is compared by instant, never by the order of
     * equal-time work. matchTime is the instant of the message the previous expectation matched, actionTime the instant
     * the script's most recent send, call, wait or receive started, and handlerTimes the start of each receive handler
     * the script is in; all 0 before the first. group holds the expectations met by messages of the instant matchTime
     * and an assignment of distinct messages of that instant to them (approver ruling X4).
     */
    private matchTime = 0;
    private actionTime = 0;
    private handlerTimes: number[] = [];
    private group?: ExpectGroup;
    /** 0.5: the resolution of each expect statement, made once per run (review round 3). */
    private resolvedExpects = new Map<a.Expect, Expectation | undefined>();
    /** Marks the start of a send, call, wait or receive of the case script (EXP-R02). */
    private scriptAction(f: Frame): void {
        if (f.script && this.expects)
            this.actionTime = this.time;
    }
    /** Delivery events so far: the delivery order of queued input (SIF-R03, SIF-R05). */
    private deliveries = 0;
    /** The persistent activation of each periodic machine, by operation occurrence (SIF-R14). */
    private periodicMachines = new Map<string, Frame>();
    private stop?: 'violation' | 'limit';
    private options: Required<SimulationOptions>;
    constructor(private models: a.Model[], private target: RunTarget, options: SimulationOptions, private script?: a.Scenario) {
        const problem = simulationOptionsProblem(options);
        if (problem)
            throw new Error(problem);
        this.options = { untilNs: options.untilNs, maxSteps: options.maxSteps ?? 100000, maxPending: options.maxPending ?? 1024, maxConcurrent: options.maxConcurrent ?? 64, latencyNs: options.latencyNs ?? 0, faults: options.faults ?? [] };
        this.expects = !!script && nodes(script).some(a.isExpect);
    }
    private id(prefix: string): string { return `${prefix}${++this.serial}`; }
    /** The trace subject of an activation: the operation, or the case whose script it runs. */
    private label(f: Frame): string { return f.script ? f.c.path : `${f.c.path}.${f.op.name}`; }
    /** Releases the case script as one serial activation of its own. */
    private startScript(): void {
        const s = this.script!, c: Component = { path: identity(s), structure: s.subject!.ref!, store: new Map() };
        const f: Frame = { id: this.id('a'), c, op: undefined!, entry: { concurrent: false } as a.ScheduleEntry, released: this.time, iterator: undefined!, snapshot: new Map(), done: false, suspended: false, started: false, token: 0, script: s, at: s };
        f.iterator = this.scriptBody(f);
        this.addFrame(f);
        this.unstarted++;
        this.caseFrame = f;
        this.log('release', c.path, { activation: f.id, cause: 'case' });
    }
    private *scriptBody(f: Frame): Iterator {
        try {
            yield* this.block(f.script!, f, new Map());
        }
        catch (e) {
            // A top-level return ends the case.
            if (!(e instanceof ReturnValue))
                throw e;
        }
        return voidValue();
    }
    /** The component and port.member an endpoint names: the frame's own port, or for a script an actor's port. */
    private portOf(f: Frame, endpoint: string): { c: Component; local: string } {
        if (!f.script)
            return { c: f.c, local: endpoint };
        const [occurrence, ...rest] = endpoint.split('.');
        return { c: this.components.get(occurrence)!, local: rest.join('.') };
    }
    /** Whether a waiting branch takes a message that reached port.member of component c. */
    private listens(f: Frame, b: a.ReceiveBranch, c: Component, endpoint: string, kind: Message['kind']): boolean {
        if (f.script)
            return a.isReceiveBranch(b) && endpointMatches(b.endpoint, `${c.path}.${endpoint}`) && servesRequest(b) === (kind === 'request');
        return f.c === c && endpointMatches(b.endpoint, endpoint);
    }
    /** White-box access of a test waits until no other activation holds the occurrence's serial lock. */
    private *borrow(f: Frame, target: Component): Iterator {
        while (target.lock && target.lock !== f && !target.lock.done)
            yield { kind: 'step' };
        return voidValue();
    }
    // The AST is immutable during one interpreter run. Many periodic instances share one statement.
    private readonly sourceIds = new WeakMap<AstNode, string | undefined>();
    private source(n?: AstNode): string | undefined {
        if (!n) return undefined;
        if (!this.sourceIds.has(n)) this.sourceIds.set(n, statementIdentity(n));
        return this.sourceIds.get(n);
    }
    /** SCH-R03: who a frame's access is by: its flow, its activation and its Core on a Task. */
    private who(f: Frame): OrderFlow { return { flow: f.id, root: this.rootOf(f).id, core: f.key?.core }; }
    /** SCH-R03: records an access of the frame whose step runs now; accesses outside a step (initialization) are not watched. */
    private accessed(f: Frame, place: string, kind: OrderPlaceKind, access: 'read' | 'write' | 'send', site?: AstNode): void {
        if (this.current?.frame === f)
            this.happens.access(place, kind, this.who(f), { activation: f.id, access, source: this.source(site ?? f.at) });
    }
    private log(kind: string, subject: string, details: Record<string, unknown> = {}): void { this.trace.push({ timeNs: this.time, ordinal: this.trace.length + 1, kind, subject, ...details }); }
    private fuel = (): void => { if (++this.steps > this.options.maxSteps) {
        // At an event between steps no flow runs: the flow whose step ran last is the one that reached the limit.
        this.limitFlow = this.current?.frame ?? this.lastDriven;
        this.limitLoops = [...this.limitFlow?.loops ?? []];
        throw new ContractViolation('StepLimit', this.stepLimitMessage());
    } };
    /** The flow whose step reached the step limit and the loops it ran then (they unwind with the limit), for heldPart. */
    private limitFlow?: Frame;
    private limitLoops: AstNode[] = [];
    private lastDriven?: Frame;
    /** The activations driven at the current instant, in the order they first ran: a StepLimit names them. */
    private stepping = { time: -1, frames: new Set<Frame>() };
    /** A run that loops without time passing ends at the step limit; the report says at which instant and who was stepping. */
    private stepLimitMessage(): string {
        const who = [...this.stepping.frames].map(f => { const m = this.machines[this.label(f)]; return m?.state ? `${this.label(f)} (state ${m.state})` : this.label(f); });
        const held = this.heldPart();
        return `StepLimit: the run reached maxSteps = ${this.options.maxSteps} at ${this.time}ns; activations that ran at this instant: ${[...new Set(who)].join(', ') || 'none'}.${held ? ` ${held}` : ''}`;
    }
    /**
     * SCH-R04 (0.5, approver ruling on the review's S4 finding): when the flow that reached the step limit is a part of a
     * parallel inside a loop that SCH-D01 flags (SW2026), one sentence naming the part and the loop, or undefined. On a Task
     * the part held its Core, so no other part of that parallel ran until the loop ended; a loop with an empty body that holds
     * its flow unplaced too (SCH-D01) ends no step at all (SCH-R01), placed or not.
     */
    heldPart(): string | undefined {
        const f = this.limitFlow;
        if (!f || f.done || !f.part || !f.at)
            return undefined;
        const root = this.rootOf(f), group = f.part.group;
        const flagged = spinningLoops(group.node).filter(x => x.part === f.part!.index + 1);
        // The innermost flagged loop the flow runs, also when the step that reached the limit is in an operation it calls.
        const held = [...this.limitLoops].reverse().map(n => flagged.find(x => x.loop === n)).find(x => x);
        if (!held)
            return undefined;
        const line = (n: AstNode) => (n.$cstNode?.range.start.line ?? 0) + 1;
        const head = (held.loop.$cstNode?.text ?? '').replace(/\s+/gu, ' ').replace(/\s*\{.*$/u, '').trim();
        const part = `Part ${f.part.index + 1} of the parallel at line ${line(group.node)} in ${this.label(root)}`;
        const placed = !!f.key && this.running.get(f.key.core) === root;
        if (held.unplaced)
            return `${part} looped in ${head} at line ${line(held.loop)}, whose body is empty: a round of a loop is no step (SCH-R01), so no other part of that parallel ran while it looped (SW2026).`;
        if (!f.key || !placed || !held.task)
            return undefined;
        return `${part} held the Core of Task ${f.key.task} in the loop ${head} at line ${line(held.loop)}: on a Task the parts of an activation run one at a time until they wait or end (SCH-R04), so no other part of that parallel ran while it looped (SW2026).`;
    }
    private at(time: number, phase: number, run: () => void, live: () => boolean = () => true, key?: RunKey): void { if (!Number.isSafeInteger(time))
        throw new ContractViolation('ClockRange'); this.events.push(key ? { time, phase, order: this.order++, run, live, key } : { time, phase, order: this.order++, run, live }); }
    private keyOf(c: Component, entry: a.ScheduleEntry): RunKey | undefined { return this.tasked ? this.keys.get(c)?.get(entry) : undefined; }
    /** The key of the entry a delivered message releases, or of the activation a reply resumes (WP8-R01). */
    private deliveryKey(m: Message): RunKey | undefined {
        if (!this.tasked)
            return undefined;
        if (m.kind === 'reply')
            return m.correlation?.frame.key;
        const destination = this.ports.get(m.target);
        const entry = destination && schedule(destination.c.structure).find(e => e.kind === 'receive' && !!e.endpoint && endpointMatches(e.endpoint, `${destination.local}.${m.member}`));
        return destination && entry ? this.keyOf(destination.c, entry) : undefined;
    }
    /** The first not completed activation that satisfies test, in release order. */
    private findFrame(test: (f: Frame) => boolean): Frame | undefined { for (const f of this.frames)
        if (test(f))
            return f; return undefined; }
    private leaf(path: string): string { const seen = new Set<string>(); while (this.aliases.has(path) && !seen.has(path)) {
        seen.add(path);
        path = this.aliases.get(path)!;
    } return path; }
    private env(f: Frame, local: Environment): Environment { return new Map([...(f.entry.concurrent ? f.snapshot : f.c.store), ...local]); }
    private cell(f: Frame, local: Environment, name: string): {
        type: string;
        value: Value;
    } { const c = local.get(name) ?? f.c.store.get(name); if (!c)
        throw new RuntimeFault('Type', `Unknown value ${name}`); return c; }
    /**
     * Records a write for the wakes and the own-write re-look: an attribute write of this segment, per occurrence, flushed at
     * its unlock (SIF-R07; a write of an equal value counts, wakes are writes), and any name an event line block writes (SIF-R08).
     */
    private noteWrite(f: Frame, local: Environment, name: string): void {
        const cell = local.get(name);
        // A line's write that a later look can see: an attribute, or a local of the flow around the state (not a local of
        // the line's block, the look or a called operation).
        if (f.lookWrites && (cell ? f.flow?.local.get(name) === cell : f.c.store.has(name)))
            f.lookWrites.add(name);
        if (cell || !f.c.store.has(name))
            return;
        const dirty = f.dirty ??= new Map(), names = dirty.get(f.c) ?? new Set<string>();
        names.add(name);
        dirty.set(f.c, names);
    }
    private assign(f: Frame, local: Environment, name: string, value: Value, site?: AstNode): void { const c = this.cell(f, local, name); c.value = widen(value, c.type); this.noteWrite(f, local, name); if (!local.has(name))
        this.accessed(f, `${f.c.path}.${name}`, 'attribute', 'write', site); this.log('write', `${f.c.path}.${name}`, { activation: f.id, source: this.source(site ?? f.at), scope: local.has(name) ? 'local' : 'attribute', value: plain(c.value) }); }
    /**
     * A place assignment (WP1-R01 to WP1-R03): the target's index expressions left to right, then the right
     * side, then the root cell is read live, every index is checked against the value read and the root is
     * written with exactly one place replaced. A bad index is the runtime failure Bounds and leaves the root
     * unchanged. The read-modify-write runs without suspension, after the right side resumed under the lock.
     */
    private *assignPlace(s: a.Assign, f: Frame, local: Environment): Iterator {
        const steps = valueSteps(s), indexes: number[] = [];
        for (const step of steps)
            if (step.index !== undefined)
                indexes.push((yield* this.evaluate(step.index as a.Expression, f, local)).data as number);
        const value = yield* this.evaluate(s.value, f, local), root = placeRoot(s.target), cell = this.cell(f, local, root);
        const next = copy(cell.value);
        let parent: Value | undefined, key: string | number | undefined, current = next, i = 0, place = root;
        for (const step of steps) {
            parent = current;
            if (step.field !== undefined) {
                unassigned(current, place);
                key = step.field;
                current = (current.data as Record<string, Value>)[step.field];
                place += '.' + step.field;
                continue;
            }
            unassigned(current, place);
            const index = indexes[i++], array = current.data as Value[];
            if (!Number.isSafeInteger(index) || index < 0 || index >= array.length)
                throw new RuntimeFault('Bounds');
            key = index;
            current = array[index];
            place += `[${index}]`;
        }
        const replaced = widen(value, current.type);
        if (typeof key === 'number')
            (parent!.data as Value[])[key] = replaced;
        else
            (parent!.data as Record<string, Value>)[key!] = replaced;
        cell.value = next;
        this.noteWrite(f, local, root);
        if (!local.has(root))
            this.accessed(f, `${f.c.path}.${root}`, 'attribute', 'write');
        this.log('write', `${f.c.path}.${root}`, { activation: f.id, source: this.source(f.at), scope: local.has(root) ? 'local' : 'attribute', value: plain(next), place });
        return voidValue();
    }
    run(): SimulationResult {
        let initializing: { c: Component; attribute: a.Attribute } | undefined;
        try {
            for (const o of this.target.roots.flatMap(r => occurrences(r))) {
                const c: Component = { path: o.path, structure: o.structure, store: new Map() };
                this.components.set(c.path, c);
                this.deployments[c.path] = null;
                for (const p of members(c.structure).filter(a.isPortUsage))
                    for (const local of portElements(p))
                        this.ports.set(`${c.path}.${local}`, { c, p, local });
            }
            for (const c of this.components.values()) {
                const fake = { c, entry: {}, snapshot: new Map() } as Frame;
                for (const v of members(c.structure).filter(a.isAttribute)) {
                    initializing = { c, attribute: v };
                    bind(c.store, v.name, typeKey(v.type), this.sync(this.evaluate(v.value, fake, new Map())));
                }
                initializing = undefined;
                this.initializeCells(c, fake);
                this.log('initialize', c.path, { definition: identity(c.structure) });
                const resolver = connectionResolver(c.structure);
                for (const [connectorIndex,l] of members(c.structure).filter(a.isConnect).entries())
                    // A connection of whole family ends is one route or alias per joined pair (PRT-S04, PRT-S05).
                    for (const pair of resolver.pairs(l).pairs) {
                        const left = resolver.endpoint(pair.source)!, right = resolver.endpoint(pair.target)!;
                        if (left.child !== right.child)
                            this.aliases.set(`${c.path}.${left.child ? pair.target : pair.source}`, `${c.path}.${left.child ? pair.source : pair.target}`);
                        else
                            this.routes.push({ id: pairIdentity(`${c.path}.${l.name ?? `@connect${connectorIndex}`}`, pair), endpoints: [`${c.path}.${pair.source}`, `${c.path}.${pair.target}`], policy: effectiveQos(l), ...routeMembers(l) });
                    }
            }
            // A package run adds the package connections between its top-level ports; a component run leaves them open.
            if (this.target.kind === 'package')
                this.target.package.connections.forEach((l, i) => {
                    for (const pair of packageConnectionPairs(this.target.package, l).pairs)
                        if (packageEndpoint(this.target.package, pair.source) && packageEndpoint(this.target.package, pair.target))
                            this.routes.push({ id: pairIdentity(l.name ?? `@package${i}`, pair), endpoints: [pair.source, pair.target], policy: effectiveQos(l), ...routeMembers(l) });
                });
            for (const r of this.routes)
                r.endpoints = r.endpoints.map(p => this.leaf(p)) as [
                    string,
                    string
                ];
            for (const root of this.target.roots)
                this.place(root);
            for (const c of this.components.values())
                for (const e of schedule(c.structure)) {
                    if (e.kind === 'start')
                        this.at(0, 2, () => this.release(c, e), undefined, this.keyOf(c, e));
                    if (e.kind === 'every') {
                        // A computed period is the constant value of this occurrence (WP4-S04, WP4-R02).
                        const period = entryPeriod(e, c.structure);
                        if (period === undefined)
                            throw new Error(`Period of ${c.path}.${e.operation} is not a positive representable duration`);
                        const key = this.keyOf(c, e), tick = () => { this.release(c, e); this.at(this.time + period, 2, tick, undefined, key); };
                        this.at(this.time + period, 2, tick, undefined, key);
                    }
                }
            // A case script starts after the initialization barrier, released after every on start entry.
            if (this.script)
                this.at(0, 2, () => this.startScript());
            while (true) {
                const next = this.events.peek();
                if (!next || next.time > this.options.untilNs)
                    break;
                const event = this.events.pop()!;
                this.time = event.time;
                this.fuel();
                event.run();
                this.pump();
                // A case whose script has an expect statement ends the instant in which its script completes or fails
                // before the run stops, so its observations name the canonical assignment over every message of that
                // instant (EXP-R05, EXP-T01, approver ruling X5). Other cases stop at once, as in 0.4.
                if (this.caseFrame?.done && !(this.expects && this.events.peek()?.time === this.time)) {
                    this.ended = true;
                    break;
                }
            }
            this.pending = this.events.some(e => e.live());
        }
        catch (e) {
            if (e instanceof RuntimeFault && initializing) {
                const { c, attribute } = initializing;
                this.log('failure', `${c.path}.${attribute.name}`, { phase: 'initialization', reason: e.code, declaration: identity(attribute), uri: AstUtils.getDocument(attribute).uri.toString(), range: attribute.$cstNode!.range });
            }
            else if (e instanceof ContractViolation) {
                this.stop = e.code === 'StepLimit' ? 'limit' : 'violation';
                // An ActivationOverflow of a run with Tasks also says which limit and which Core (WP8-R02); runs without
                // Tasks record the 2.2 observation.
                this.log('violation', this.target.identity, { code: e.code, ...((e.code === 'ActivationOverflow' || e.code === 'StepLimit') && e.message !== e.code ? { message: e.message } : {}) });
            }
            else
                throw e;
        }
        // The expectations met in the last instant name their canonical messages before the run returns (EXP-T01).
        this.finishGroup();
        return { profile: REFERENCE_PROFILE, target: { kind: this.target.kind, identity: this.target.identity }, options: copy(this.options), outcome: this.stop || this.trace.some(t => t.kind === 'failure'||t.kind==='caught') ? 'failure-observed' : 'no-failure-observed', status: this.stop ?? (this.ended ? 'stopped' : this.script ? this.pending ? 'horizon' : 'quiescent' : this.events.size || this.frames.size ? 'horizon' : 'quiescent'), timeNs: this.time, steps: this.steps, sources: this.models.map(m => ({ uri: AstUtils.getDocument(m).uri.toString(), text: AstUtils.getDocument(m).textDocument.getText() })), trace: this.trace, stores: Object.fromEntries([...this.components].map(([path, c]) => [path, Object.fromEntries([...c.store].map(([n, v]) => [n, plain(v.value)]))])), machines: this.machines, deployments: this.deployments, ...(this.happens.found.length ? { orderDependences: this.happens.found } : {}), ...(this.happens.omitted ? { orderDependencesOmitted: this.happens.omitted } : {}), ...(this.happens.limit ? { orderDependencesLimit: { ...this.happens.limit } } : {}) };
    }
    /** Applies the one deployment of a top-level occurrence, if it has one, to that occurrence's tree. */
    private place(root: a.ComponentUsage): void {
        const found = this.models.flatMap(m => m.packages.flatMap(p => p.elements.filter(a.isDeployment))).filter(d => d.root.ref === root);
        if (found.length > 1)
            throw new Error(`At most one deployment per top-level occurrence: ${identity(root)} has ${found.map(d => identity(d)).join(', ')}.`);
        const d = found[0];
        if (!d)
            return;
        for (const path of [...this.components.keys()].filter(p => p === root.name || p.startsWith(`${root.name}.`))) {
            const matches = d.placements.filter(p => !p.target || path === `${root.name}.${p.target}` || path.startsWith(`${root.name}.${p.target}.`) || path.startsWith(`${root.name}.${p.target}[`)).sort((a, b) => (b.target?.length ?? 0) - (a.target?.length ?? 0));
            this.deployments[path] = matches[0] ? `${identity(d.platform.ref!)}.${matches[0].node}` : null;
        }
        // WP8-R01: entries on Swaml::Os Tasks take their Task's priority and their in-task position. A platform without
        // Tasks adds no key, so the run keeps its 2.2 order. When two deployments place work on one Task, the entries of
        // the deployment applied later (the run applies its roots in declaration order) follow those applied earlier.
        const plan = deploymentPlan(d);
        if (!plan?.taskRules)
            return;
        const platform = identity(d.platform.ref!), counts = new Map<string, number>();
        for (const e of plan.entries) {
            const c = this.components.get(e.occurrence.path);
            if (!c || !e.task || e.position === undefined)
                continue;
            this.tasked = true;
            const id = `${platform}|${e.task.path}`, offset = this.taskEntries.get(id) ?? 0;
            counts.set(id, Math.max(counts.get(id) ?? 0, e.position + 1));
            const forComponent = this.keys.get(c) ?? this.keys.set(c, new Map()).get(c)!;
            forComponent.set(e.entry, { priority: Number(e.task.priority ?? 0n), rank: e.task.rank, position: offset + e.position, task: e.task.path, core: `${platform}|${e.task.core}`, preemptive: e.task.preemptive ?? true, isr: e.task.kind === 'isr' });
        }
        for (const [id, n] of counts)
            this.taskEntries.set(id, (this.taskEntries.get(id) ?? 0) + n);
    }
    private sync(g: Iterator): Value { let r = g.next(); while (!r.done && r.value.kind === 'step')
        r = g.next(); if (!r.done)
        throw new Error('A pure expression suspended.'); return r.value; }
    private release(c: Component, entry: a.ScheduleEntry, message?: Message, predecessor?: Frame): void {
        const op = members(c.structure).filter(isExecutable).find(x => x.name === entry.operation)!;
        // SIF-R14: an operation with states released on every is one activation per occurrence, created at the first release
        // and never completed; every later release resumes it for one look (or the skip of a false release guard).
        const persistent = entry.kind === 'every' && flowStates(op).length > 0, label = `${c.path}.${op.name}`;
        const machine = persistent ? this.periodicMachines.get(label) : undefined;
        // SIF-R17: a periodic machine that failed has ended, like a waiting machine: later releases do nothing.
        if (machine?.done)
            return;
        if (machine) {
            const p = machine.periodic!, seq = ++p.seq, deadline = this.releaseDeadline(c, entry);
            this.log('release', label, { activation: machine.id, source: this.source(entry), cause: entry.kind, release: seq, ...(machine.key ? { task: machine.key.task } : {}) });
            // The deadline is per release, from the release (SIF-R15).
            if (deadline)
                this.at(this.time + deadline, 0, () => { if (!machine.done && p.done < seq)
                    throw new ContractViolation('Deadline', machine.id); }, () => !machine.done && p.done < seq);
            // A release finds the machine waiting for it: a deadline at most the period (WP4-S04) stops the run before a
            // release can come while the previous one still runs.
            if (machine.suspended && machine.waiting?.kind === 'receive' && machine.waiting.periodic)
                this.resume(machine, { release: true });
            return;
        }
        if (this.unstarted >= this.options.maxPending)
            throw new ContractViolation('ActivationOverflow', this.tasked ? this.overflowMessage() : undefined);
        const f: Frame = { id: this.id('a'), c, op, entry, released: this.time, iterator: undefined!, snapshot: new Map(), done: false, suspended: false, started: false, token: 0, correlation: message?.correlation, at: entry };
        const key = this.keyOf(c, entry);
        if (key)
            f.key = key;
        if (persistent) {
            f.periodic = { seq: 1, done: 0 };
            this.periodicMachines.set(label, f);
        }
        f.iterator = this.activate(f, message);
        this.addFrame(f);
        this.unstarted++;
        // SCH-R03: a release happens after the send of its message and after the completion of its predecessor.
        this.happens.instant(this.time);
        this.happens.join(f.id, message?.cause);
        if (predecessor)
            this.happens.joinFlow(f.id, predecessor.id);
        f.readiness = f.releaseReadiness = this.happens.snapshot(f.id);
        f.readyBy = message?.cause?.time === this.time ? message.cause.activation : undefined;
        f.seq = ++this.releases;
        // The Task of an activation on a Swaml::Os Task, for Task lanes (WP8-M04); absent otherwise.
        // A served request keeps the trace cause call (0.4 writes its entry on receive, KWR-S01), as an emitted event keeps publish.
        this.log('release', label, { activation: f.id, source: this.source(entry), cause: servesRequest(entry, c.structure) ? 'call' : entry.kind, predecessorActivation: predecessor?.id, ...(persistent ? { release: 1 } : {}), ...(key ? { task: key.task } : {}) });
        const deadline = this.releaseDeadline(c, entry);
        if (deadline && persistent)
            this.at(this.time + deadline, 0, () => { if (!f.done && f.periodic!.done < 1)
                throw new ContractViolation('Deadline', f.id); }, () => !f.done && f.periodic!.done < 1);
        else if (deadline)
            this.at(this.time + deadline, 0, () => { if (!f.done)
                throw new ContractViolation('Deadline', f.id); }, () => !f.done);
    }
    /** One precedence everywhere (entryDeadline): an explicit deadline, literal or computed, then the period (WP4-S04). */
    private releaseDeadline(c: Component, entry: a.ScheduleEntry): number | undefined {
        return entry.deadlineValue || entry.periodValue ? this.computedDeadline(c, entry) : entryDeadline(entry, c.structure);
    }
    /**
     * WP8-R02: with Tasks a Core holds back every release of an instant until the running activation waits or ends, so
     * the pending activations of one Core can reach the run option maxPending; the violation says which Core.
     */
    private overflowMessage(): string {
        const byCore = new Map<string, number>();
        let unkeyed = 0;
        for (const f of this.frames)
            if (!f.started) {
                if (f.key)
                    byCore.set(f.key.core, (byCore.get(f.key.core) ?? 0) + 1);
                else
                    unkeyed++;
            }
        const [core, n] = [...byCore].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0] ?? ['', 0];
        const where = core ? `; ${n} of them wait for core ${core.slice(core.indexOf('|') + 1)} of ${core.slice(0, core.indexOf('|'))}${unkeyed ? ` and ${unkeyed} are not on a task` : ''}` : '';
        return `ActivationOverflow: ${this.unstarted} activations are pending at ${this.time}ns, the limit set by the run option maxPending = ${this.options.maxPending}${where}.`;
    }
    /** Computed deadlines and periods are constant per occurrence (WP4-S04, WP4-R02); each is evaluated once. */
    private readonly deadlines = new Map<Component, Map<a.ScheduleEntry, number | undefined>>();
    private computedDeadline(c: Component, entry: a.ScheduleEntry): number | undefined {
        const known = this.deadlines.get(c) ?? this.deadlines.set(c, new Map()).get(c)!;
        if (!known.has(entry))
            known.set(entry, entryDeadline(entry, c.structure));
        return known.get(entry);
    }
    /** Adds a released activation; with Tasks also to the key-ordered scan, after every activation of an equal or lower key. */
    private addFrame(f: Frame): void {
        this.frames.add(f);
        if (!this.tasked)
            return;
        const list = this.ordered;
        let lo = 0, hi = list.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (compareKeys(list[mid].key, f.key) <= 0)
                lo = mid + 1;
            else
                hi = mid;
        }
        list.splice(lo, 0, f);
    }
    /**
     * WP8-R02: the Core of an activation on a Task is free again when that activation waits or ends. SCH-R02: the activation
     * it preempted last, if any, then holds the Core again (a ready preemptor of that one takes it at the next scan).
     */
    private leaveCore(f: Frame): void {
        const root = this.rootOf(f);
        if (f.key && this.running.get(f.key.core) === root && (!f.part && !f.groups?.length || this.idle(root))) {
            this.running.delete(f.key.core);
            // SCH-R03: the segment that leaves the Core, for those that take it later at this instant.
            this.happens.instant(this.time);
            const clock = this.happens.snapshotAll(this.tree(root).map(x => x.id).concat(root.id));
            this.happens.leave(`core ${f.key.core}`, { activation: root.id, readiness: root.segmentReadiness, start: root.coreStart ?? new Map(), clock, owner: root, before: other => this.scanFirst(root, other as Frame), keeps: other => !(other as Frame).key || !this.preempts((other as Frame).key!, root) });
            const stack = this.preempted.get(f.key.core);
            while (stack?.length) {
                const back = stack.pop()!;
                if (!back.done && !this.idle(back)) {
                    this.running.set(f.key.core, back);
                    // A preemptor that a step of the holder's segment made ready itself (its message or its write, not through
                    // another flow) ran between two fixed statements of it: that flow of the holder goes on after it (SCH-R02,
                    // SCH-R03). Made ready through a flow on another Core, it may have come at another point.
                    const by = root.segmentReadyBy;
                    if (by !== undefined && this.tree(back).some(x => x.id === by) && (root.segmentReadiness?.get(by) ?? 0) > (back.coreStart?.get(by) ?? 0))
                        this.happens.joinClock(by, clock);
                    break;
                }
            }
        }
    }
    /**
     * SCH-R02 (0.5, ADR 0031): b may run between two statements of the holder of its Core when b's Task has a higher priority
     * and the holder's Task is preemptive, or b's Task is an ISR. preemptive belongs to the Task that is preempted (OSEK).
     */
    /**
     * SCH-R03: whether the dispatch scan of WP8-R01 puts x before y in every admissible order: its key comes strictly first
     * (priority, Task before unplaced, in-task position), or the keys are equal and x was released first by a rule, at an
     * earlier instant or after fewer steps of this one (its release happens before y's). Two releases of one instant that
     * nothing orders, such as two releases by time, are in the reference run's order only: they order nothing here.
     */
    private scanFirst(x: Frame, y: Frame): boolean {
        const byKey = compareKeys(x.key, y.key);
        if (byKey)
            return byKey < 0;
        if (x.released !== y.released)
            return x.released < y.released;
        return this.happens.readyBefore(x.releaseReadiness, y.releaseReadiness) && !this.happens.readyBefore(y.releaseReadiness, x.releaseReadiness);
    }
    private preempts(b: RunKey, holder: Frame): boolean {
        const k = holder.key!;
        return b.priority > k.priority && (k.preemptive || b.isr);
    }
    private pump(): void {
        this.consume();
        if (this.queued.size === this.frames.size) return;
        // WP8-R01: dispatches and ready continuations follow the ordering keys; without Tasks, the release order.
        // WP8-R02: an activation on a Task holds its Core from dispatch or resumption to its next wait or end, so no other
        // activation of that Core is dispatched or continued in between, unless it preempts the holder (SCH-R02, 0.5): its
        // Task has a higher priority and the holder's Task is preemptive, or its Task is an ISR. A preemptor never takes a
        // lock the holder holds: the lock test comes first, and the activations of one occurrence share one lock.
        for (const f of this.tasked ? this.ordered : this.frames) {
            // The parts of a parallel run in their owner's activation: its lock and its Core are theirs (PAR-R03).
            if (f.done || f.suspended || this.queued.has(f)) continue;
            const root = this.rootOf(f);
            if ((!f.entry.concurrent || !f.started) && f.c.lock && f.c.lock !== root)
                continue;
            // SCH-R04 (0.5): on a Task, one flow of an activation runs at a time, until it waits or ends.
            const flow = f.key && this.flowHolder.get(root);
            if (flow && flow !== f && !flow.done && !flow.suspended)
                continue;
            const holder = f.key && this.running.get(f.key.core);
            if (holder && holder !== root) {
                if (!this.preempts(f.key!, holder))
                    continue;
                const stack = this.preempted.get(f.key!.core) ?? this.preempted.set(f.key!.core, []).get(f.key!.core)!;
                stack.push(holder);
                this.log('preempt', this.label(root), { activation: root.id, preempted: holder.id, task: f.key!.task, preemptedTask: holder.key!.task, core: f.key!.core.slice(f.key!.core.indexOf('|') + 1) });
            }
            if (f.key) {
                // SCH-R03: an activation that takes the Core, free or from a holder it preempts, starts a segment: it comes
                // after the segments there that hold before it (OrderTracker.take), and its readiness and start are its own.
                if (holder !== root) {
                    this.happens.instant(this.time);
                    const flows = this.tree(root).map(x => x.id);
                    this.happens.take(`core ${f.key.core}`, f.id, root);
                    root.segmentReadiness = f.readiness;
                    root.segmentReadyBy = f.readyBy;
                    root.coreStart = this.happens.snapshotAll(flows);
                }
                this.running.set(f.key.core, root);
                if (f.part || root.groups?.length)
                    this.flowHolder.set(root, f);
            }
            if (f.entry.concurrent && !f.started && this.concurrent(f.c) >= this.options.maxConcurrent)
                throw new ContractViolation('ConcurrentOverflow');
            if (!f.started) {
                f.started = true;
                this.unstarted--;
                f.snapshot = new Map([...f.c.store].map(([n, v]) => [n, copy(v)]));
                this.log('dispatch', this.label(f), { activation: f.id, source: f.script ? undefined : this.source(f.entry), concurrent: f.entry.concurrent });
            }
            if (!f.entry.concurrent) {
                // SCH-R03: the segments that held the lock at this instant happen before this one when this one became
                // ready after a step of one, or when the scan puts one first by a rule and it was ready no later.
                if (f.c.lock !== root) {
                    const flows = this.tree(root).map(x => x.id);
                    this.happens.instant(this.time);
                    this.happens.take(`lock ${f.c.path}`, f.id, root);
                    root.lockStart = this.happens.snapshotAll(flows);
                    root.lockReadiness = f.readiness;
                }
                f.c.lock = root;
            }
            this.queued.add(f);
            // A flow whose Core a preemptor took before its turn came waits for the Core again (SCH-R02).
            this.at(this.time, 4, () => {
                if (!this.queued.delete(f)) return; // A cancelled part has left the live set.
                if (!f.key || this.running.get(f.key.core) === this.rootOf(f)) this.drive(f);
            }, undefined, f.key);
        }
    }
    /** Dispatched, not completed concurrent activations of c. */
    private concurrent(c: Component): number { let n = 0; for (const x of this.frames)
        if (x.c === c && x.entry.concurrent && x.started && !x.part)
            n++; return n; }
    private unlock(f: Frame): void { this.flushWrites(f); const root = this.rootOf(f); if (f.c.lock === root && (!f.part && !f.groups?.length || this.idle(root))) {
        f.c.lock = undefined;
        this.happens.instant(this.time);
        this.happens.leave(`lock ${f.c.path}`, { activation: root.id, readiness: root.lockReadiness, start: root.lockStart ?? new Map(), clock: this.happens.snapshotAll(this.tree(root).map(x => x.id)), owner: root, before: other => this.scanFirst(root, other as Frame), keeps: () => true });
        this.log('unlock', f.c.path, { activation: root.id });
    } }
    /** The frame of the activation that a part of a parallel belongs to: the outermost owner (PAR-R03). */
    private rootOf(f: Frame): Frame { while (f.part) f = f.part.group.owner; return f; }
    /** The flows of an activation in tree order: a frame, then the parts it waits for in block order, each with its own. */
    private tree(f: Frame, out: Frame[] = []): Frame[] {
        out.push(f);
        for (const g of f.groups ?? [])
            for (const p of g.done ? [] : g.parts)
                if (!p.done)
                    this.tree(p, out);
        return out;
    }
    /** An activation is idle (its segment ends, PAR-R03) when no flow of it is running: each waits or has ended. */
    private idle(root: Frame): boolean { return this.tree(root).every(x => x.done || x.suspended); }
    private resume(f: Frame, reply?: Reply, by?: string): void { if (f.done)
        return; this.happens.instant(this.time); this.happens.join(f.id, reply?.input?.cause); f.readiness = this.happens.snapshot(f.id);
        // SCH-R03: the flow whose step made it ready itself, by its message or its write.
        const cause = reply?.input?.cause;
        f.readyBy = by ?? (cause?.time === this.time ? cause.activation : reply?.wake ? f.wakeBy : undefined);
        f.wakeBy = undefined; f.token++; f.waiting = undefined; f.suspended = false; f.reply = reply; this.log('ready', this.label(f), { activation: f.id }); }
    /** One step of a flow (SCH-R03: a step of its clock, after the steps of its Core at this instant). */
    private drive(f: Frame): void {
        if (f.done)
            return;
        const outer = this.current;
        this.happens.instant(this.time);
        this.happens.step(f.id);
        this.current = { flow: f.id, frame: f };
        this.lastDriven = f;
        try {
            this.driveStep(f);
        }
        finally {
            this.current = outer;
        }
    }
    private driveStep(f: Frame): void {
        if (this.stepping.time !== this.time)
            this.stepping = { time: this.time, frames: new Set() };
        this.stepping.frames.add(this.rootOf(f));
        try {
            let step: IteratorResult<Yield, Value>;
            if (f.interrupted) {
                const signal = f.interrupted;
                f.interrupted = undefined;
                step = f.iterator.throw(signal);
            }
            else {
                const reply = f.reply;
                f.reply = undefined;
                step = f.iterator.next(reply);
            }
            this.fuel();
            if (step.done) {
                this.finish(f, step.value);
                return;
            }
            const y = step.value;
            if (y.kind === 'step')
                return;
            // A read after a suspension sees the newer value (WP6-R03).
            f.sampled = undefined;
            if (y.kind === 'receive' && y.flow) this.hasStateWaits = true;
            f.waiting = y;
            f.suspended = true;
            this.unlock(f);
            if (f.skipNote) {
                this.log('skip', this.label(f), f.skipNote);
                f.skipNote = undefined;
            }
            this.leaveCore(f);
            const token = ++f.token;
            // An owner waiting at its parallel records nothing more: the fork said so (PAR-T01).
            if (y.kind === 'join')
                return;
            // A computed wait or receive timeout records its evaluated value; literal ones add nothing (WP4-T01).
            this.log(y.kind === 'request' ? 'requestWait' : y.kind === 'receive' ? 'receiveWait' : y.kind === 'expect' ? 'expectWait' : 'wait', this.label(f), { activation: f.id, source: this.source(f.at), ...(y.kind !== 'request' && y.durationNs !== undefined ? { durationNs: y.durationNs } : {}) });
            if (y.kind === 'wait')
                this.at(this.time + y.duration, 2, () => { if (f.token === token)
                    this.resume(f); }, () => f.token === token && !f.done, f.key);
            // A periodic machine that waits for its next release has ended the work of the current one (SIF-R14).
            if (y.kind === 'receive' && y.periodic && f.periodic) {
                f.periodic.done++;
                this.releaseSuccessors(f);
            }
            if (y.kind === 'receive' && y.timeout !== undefined)
                this.at(this.time + y.timeout!, 1, () => { if (f.token === token && f.suspended)
                    this.resume(f, {}); }, () => f.token === token && !f.done, f.key);
            // An expectation settles at the end of the instant start + D (EXP-R03, approver ruling): its event runs after
            // every other event of that instant, so no order of equal-time work decides the verdict.
            if (y.kind === 'expect')
                this.at(this.time + y.timeout, END_OF_INSTANT, () => { if (f.token === token && f.suspended)
                    this.resume(f, {}); }, () => f.token === token && !f.done, f.key);
            if (y.kind === 'request')
                this.request(f, y);
        }
        catch (e) {
            if (!(e instanceof RuntimeFault))
                throw e;
            this.finish(f, undefined, e.code, e.message);
        }
        this.applyFinalizing();
    }
    private finish(f: Frame, value?: Value, failure?: string, message?: string): void {
        // A flow that ends while parts it forked still run ends them where they are (a failure of the state that holds them;
        // PAR-R06), before it is done itself.
        for (const g of f.groups ?? [])
            if (!g.done)
                this.halt(g, true);
        if (f.part)
            return this.endPart(f, failure, message);
        f.done = true;
        this.queued.delete(f);
        if (this.frames.delete(f) && !f.started)
            this.unstarted--;
        if (this.tasked) {
            const i = this.ordered.indexOf(f);
            if (i >= 0)
                this.ordered.splice(i, 1);
            this.flowHolder.delete(f);
            this.leaveCore(f);
        }
        if (failure)
            f.failure = { code: failure, message: message ?? failure };
        f.suspended = false;
        f.token++;
        this.unlock(f);
        // A waiting machine that completed or failed is not live; its state is the last state it was in (SIF-R13).
        const machine = !f.script && flowStates(f.op).length ? this.machines[this.label(f)] : undefined;
        if (machine)
            this.machines[this.label(f)] = { state: machine.state || f.lastState || '', live: false };
        // A false release guard (WP7-R02, WP7-T01, WP7-T02): skip names the entry, then a receive entry's input is discarded.
        // Both name the operation occurrence, as complete and an activation's noEnabledTransition discard do.
        const skipped = !failure ? f.skipped : undefined;
        if (skipped) {
            this.log('skip', this.label(f), { activation: f.id, source: this.source(f.entry) });
            if (skipped.input)
                this.log('discardInput', this.label(f), { activation: f.id, source: skipped.input.origin, message: skipped.input.id, reason: 'releaseGuard' });
        }
        else
            this.log(failure ? 'failure' : 'complete', this.label(f), { activation: f.id, source: failure ? this.source(f.at) : undefined, value: value ? plain(value) : undefined, reason: failure, message: failure && message !== failure ? message : undefined });
        if (f.correlation)
            this.respond(f.correlation, { value, failure: failure ? 'remoteFailure' : undefined, out: (f as Frame & {
                    out?: Value[];
                }).out });
        // A skip counts as a successful whole completion for after successors (WP7-R03); a failure releases none (WP7-R06).
        if (!failure && !f.script)
            this.releaseSuccessors(f);
    }
    /**
     * Releases the after successors of f's operation: at its completion or skip, and for a periodic machine after the work of
     * each release, a skipped release included (SIF-R15).
     */
    private releaseSuccessors(f: Frame): void {
        for (const e of schedule(f.c.structure))
            if (e.kind === 'after' && e.predecessor === f.op.name) {
                // WP8-R02: a successor of an activation on a Task is released in its predecessor's completion step
                // (OSEK chaining), so that it competes for the freed Core with the work already released at this
                // instant. A predecessor not on a Task keeps the 2.2 release, also in a run that has Tasks.
                if (f.key)
                    this.release(f.c, e, undefined, f);
                else
                    this.at(this.time, 2, () => this.release(f.c, e, undefined, f), undefined, this.keyOf(f.c, e));
            }
    }
    private *activate(f: Frame, message?: Message): Iterator {
        if (f.periodic)
            return yield* this.periodicMachine(f);
        const env: Environment = new Map();
        if (message) {
            this.bindInputs(env, f.entry.bindings, message);
            this.bindIndex(env, f.entry.endpoint, this.concreteOf(message));
        }
        // WP7-R01: a release guard is evaluated at the first execution step, before the dispatch arguments, in their
        // scope: under the serial lock, or for a concurrent entry on its dispatch snapshot, with sample cells and now()
        // read live. A false guard evaluates no argument (WP7-R02), so a guard may protect its own arguments. A runtime
        // failure inside it is an uncaught failure of the release (WP7-R06); its source is the entry (f.at), or the
        // failing statement of an operation the guard calls, as for the arguments.
        if (f.entry.guard) {
            const released = yield* this.evaluate(f.entry.guard, f, env);
            if (released.data !== true) {
                f.skipped = { input: message };
                return voidValue();
            }
        }
        const args: Value[] = [];
        for (const e of f.entry.args)
            args.push(yield* this.evaluate(e, f, env));
        const sig = signature(f.op)!;
        const outNames = f.entry.args.map((arg, i) => sig.parameters[i]?.direction === 'out' && a.isReferenceExpression(arg) ? arg.path : undefined);
        const result = yield* this.call(f.op, args, f, env, outNames);
        if (servesRequest(f.entry, f.c.structure))
            (f as Frame & {
                out: Value[];
            }).out = f.entry.bindings.map(name => copy(env.get(name)!.value));
        return result;
    }
    private *call(op: Executable, args: Value[], f: Frame, caller?: Environment, outNames: (string | undefined)[] = []): Iterator {
        const sig = signature(op)!, local: Environment = new Map();
        sig.parameters.forEach((p, i) => bind(local, p.name, typeKey(p.type), args[i] ?? this.zero(typeKey(p.type))));
        let result = voidValue();
        const at = f.at;
        // Statements of a called operation are not statements of the calling event line (SIF-T02).
        const lineWork = f.lineWork;
        f.lineWork = undefined;
        (f.stack ??= []).push(op);
        try {
            if (identity(sig).startsWith('Swaml::Math::') && ['floor', 'round', 'trunc', 'length'].includes(sig.name))
                return this.intrinsic(sig.name, args);
            const host = libraryIntrinsic(op);
            if (host)
                return this.libraryIntrinsic(host, args);
            yield* this.block(body(op)!, f, local);
        }
        catch (e) {
            if (!(e instanceof ReturnValue))
                throw e;
            result = e.value;
        }
        finally {
            f.lineWork = lineWork;
            f.stack.pop();
        }
        // A failure keeps f.at on the failing statement; a successful callee hands execution back to the caller's statement.
        f.at = at;
        result = widen(result, typeKey(sig.result));
        if (op === f.op)
            (f as Frame & {
                out: Value[];
            }).out = sig.parameters.map(p => copy(local.get(p.name)!.value));
        if (caller)
            sig.parameters.forEach((p, i) => { if (p.direction === 'out' && outNames[i])
                this.assign(f, caller, outNames[i]!, local.get(p.name)!.value); });
        return result;
    }
    private zero(type: string): Value { if (type === 'bool')
        return scalar(type, false); if (type === 'string')
        return scalar(type, ''); if (type === 'void')
        return voidValue(); const m = /^(.*)\[(\d+)\]$/.exec(type); if (m)
        return { type, data: Array.from({ length: Number(m[2]) }, () => this.zero(m[1])) }; return scalar(type, 0); }
    private intrinsic(name: string, args: Value[]): Value { if (name === 'length')
        return checked('uint', [...String(args[0].data)].length); const n = args[0].data as number; return checked('int', name === 'floor' ? Math.floor(n) : name === 'round' ? Math.round(n) : Math.trunc(n)); }
    /**
     * The 3.0 library intrinsics (chapter 6): sqrt (WP3-R01), intText and realText (WP3-R02) and now (WP3-R03),
     * the logical time of the evaluating step. Every activation reads the live clock, a concurrent one too;
     * dispatch snapshots hold attributes only.
     */
    private libraryIntrinsic(name: LibraryIntrinsic, args: Value[]): Value {
        if (name === 'now')
            return checked('duration', this.time);
        if (name === 'sqrt')
            return checked('real', squareRoot(args[0].data as number));
        return scalar('string', name === 'intText' ? intText(args[0].data as number) : realText(args[0].data as number, args[1].data as number));
    }
    private *evaluate(e: a.Expression, f: Frame, local: Environment): Iterator {
        this.fuel();
        const env = this.env(f, local);
        if (a.isLiteral(e))
            return e.duration ? checked('duration', nanos(e.duration)) : e.number !== undefined ? checked(e.$cstNode!.text.includes('.') ? 'real' : 'int', e.number) : e.boolean !== undefined ? scalar('bool', e.boolean === 'true') : scalar('string', e.text!);
        if (a.isReferenceExpression(e)) {
            const head = e.path.split('.')[0];
            let value = env.get(head)?.value, steps = valueSteps(e);
            // SCH-R03: a read of an attribute of the occurrence (a concurrent activation reads its snapshot).
            if (value && !local.has(head) && !f.script)
                this.accessed(f, `${f.c.path}.${head}`, 'attribute', 'read', e);
            if (!value) {
                const en = resolve(e, head, this.models);
                if (a.isEnumType(en))
                    return scalar(identity(en), steps[0]?.field ?? '');
                // A sampled read copies the live cell of an owned port, in every activation, a concurrent one too (WP6-R03, WP6-R07).
                const sampled = !f.script ? sampledReadForm(e, f.c.structure) : undefined;
                if (sampled) {
                    // The first read of a cell in a segment copies the live cell; later reads in the segment see that copy.
                    // An element of a port family has a cell of its own; its index is read when the read runs (PRT-S06, PRT-R01).
                    let element = sampled.port.name;
                    if (sampled.element) {
                        const index = Number((yield* this.evaluate(sampled.element, f, local)).data);
                        if (!Number.isSafeInteger(index) || index < 0 || index >= (portSize(sampled.port) ?? 0))
                            throw new RuntimeFault('Bounds');
                        element = `${sampled.port.name}[${index}]`;
                    }
                    const key = `${f.c.path}.${element}.${sampled.member.name}`, cell = this.cells.get(key);
                    if (!cell)
                        throw new RuntimeFault('Type', `${e.path} has no sample cell`);
                    f.sampled ??= new Map();
                    if (!f.sampled.has(key)) {
                        f.sampled.set(key, copy([cell.value])[0]);
                        // SCH-R03: the first read of a cell in a segment reads the live cell.
                        this.accessed(f, key, 'portAttribute', 'read', e);
                    }
                    value = copy([f.sampled.get(key)!])[0];
                    steps = sampled.steps;
                }
                // A test reads a live attribute of its subject or a part inside it, such as twins[0].link (WP1-S06).
                else {
                    const read = f.script && caseRead(f.script, e);
                    if (!read || read.kind !== 'attribute')
                        throw new RuntimeFault('Type', e.path);
                    const target = this.components.get(read.path);
                    if (!target)
                        throw new RuntimeFault('Type', `${read.path} does not run in this package`);
                    yield* this.borrow(f, target);
                    // SCH-R03: a case script's read of a live attribute pairs with the writes of that instant.
                    this.accessed(f, `${read.path}.${read.attribute.name}`, 'attribute', 'read', e);
                    value = target.store.get(read.attribute.name)!.value;
                    steps = read.steps;
                }
            }
            // Selectors apply left to right; each index is evaluated, checked and applied in turn (WP1-R04).
            for (const step of steps) {
                unassigned(value, e.path);
                if (step.field !== undefined) {
                    value = (value.data as Record<string, Value>)[step.field];
                    continue;
                }
                const index = (yield* this.evaluate(step.index as a.Expression, f, local)).data as number;
                const array = value.data as Value[];
                if (!Number.isSafeInteger(index) || index < 0 || index >= array.length)
                    throw new RuntimeFault('Bounds');
                value = array[index];
            }
            return copy(value);
        }
        if (a.isArrayLiteral(e)) {
            const values: Value[] = [];
            for (const v of e.values)
                values.push(yield* this.evaluate(v, f, local));
            const type = values.some(v => v.type === 'real') ? 'real' : new Set(values.map(v=>v.type)).size===1 ? values[0].type : 'int';
            return { type: `${type}[${values.length}]`, data: values.map(v => widen(v, type)) };
        }
        if (a.isRecordLiteral(e)) {
            // The data type comes from the place of the braces (KWR-S02), as the validator typed it.
            const d = recordTypes.get(e);
            if (!d)
                throw new RuntimeFault('Type', 'a value in braces has no data type from its place');
            const data: Record<string, Value> = {};
            for (const v of e.fields)
                data[v.name] = widen(yield* this.evaluate(v.value, f, local), typeKey(d.fields.find(x => x.name === v.name)!.type));
            return { type: identity(d), data };
        }
        if (a.isTryExpression(e)) {
            try {
                return yield* this.evaluate(e.expression, f, local);
            }
            catch (error) {
                if (!(error instanceof RuntimeFault))
                    throw error;
                f.at = e;
                this.log('caught', f.op ? `${f.c.path}.${f.op.name}` : f.c.path, { activation: f.id, source: this.source(e), reason: error.code });
                return e.fallback ? widen(yield* this.evaluate(e.fallback, f, local),expressionTypes.get(e)!) : voidValue();
            }
        }
        if (a.isCallExpression(e)) {
            const scripted = f.script && e.target.includes('.') ? caseTarget(f.script, e.target) : undefined;
            const remote = e.target.includes('.') && scripted?.kind !== 'operation', op = scripted?.kind === 'operation' ? scripted.operation : remote ? undefined : localOperation(e, e.target, container(e) ? f.c.structure : undefined) ?? resolve(e, e.target, this.models), sig = op && isExecutable(op) ? signature(op) : scripted?.kind === 'port' ? scripted.member : memberEndpoint(f.c.structure, e.target)?.member;
            const args: Value[] = [], outs: (string | undefined)[] = [];
            for (let i = 0; i < e.args.length; i++) {
                if (sig?.parameters[i]?.direction === 'out') {
                    args.push(this.zero(typeKey(sig.parameters[i].type)));
                    outs[i] = (e.args[i] as a.ReferenceExpression).path;
                }
                else
                    args.push(widen(yield* this.evaluate(e.args[i], f, local), typeKey(sig!.parameters[i].type)));
            }
            if (scripted?.kind === 'operation') {
                // A case call executes on the actual driving frame. Switching only
                // a copied frame would emit through actor ports and retain the
                // target lock when drive() suspends its caller.
                const target = this.components.get(scripted.path);
                if (!target)
                    throw new RuntimeFault('Type', `${scripted.path} does not run in this package`);
                this.scriptAction(f);
                yield* this.borrow(f, target);
                const saved = { c: f.c, op: f.op, script: f.script, at: f.at, out: f.out };
                target.lock = f;
                f.c = target;
                f.op = scripted.operation;
                f.script = undefined;
                let completed = false, result: Value, outputs: Value[] | undefined;
                try {
                    result = yield* this.call(scripted.operation, args, f);
                    outputs = f.out?.map(copy);
                    completed = true;
                }
                finally {
                    const failedAt = f.at;
                    this.unlock(f);
                    Object.assign(f, saved);
                    // A failure keeps its actual callee statement; a successful
                    // return and all out writes belong to the restored caller.
                    if (!completed)
                        f.at = failedAt;
                }
                sig!.parameters.forEach((parameter, i) => {
                    if (parameter.direction === 'out' && outs[i])
                        this.assign(f, local, outs[i]!, outputs![i], e);
                });
                return result!;
            }
            if (!remote && op && isExecutable(op))
                return yield* this.call(op, args, f, local, outs);
            const endpointName = this.concrete(f, e.target, local);
            this.scriptAction(f);
            const reply = yield { kind: 'request', endpoint: endpointName, args, site:e };
            if (reply?.failure)
                throw new RuntimeFault(reply.failure);
            outs.forEach((n, i) => { if (n && reply?.out?.[i])
                this.assign(f, local, n, reply.out[i], e); });
            return widen(reply?.value ?? voidValue(), typeKey(sig?.result));
        }
        if (a.isConditionalExpression(e)) {
            // Evaluate the condition, then only the selected branch (WP2-R01); the value takes the conditional's type.
            const selected = (yield* this.evaluate(e.condition, f, local)).data ? e.then : e.otherwise;
            const value = yield* this.evaluate(selected, f, local), type = expressionTypes.get(e);
            return type && type !== '?' ? widen(value, type) : value;
        }
        if (a.isUnaryExpression(e)) {
            const v = yield* this.evaluate(e.operand, f, local);
            return e.operator === 'not' ? scalar('bool', !v.data) : checked(v.type === 'real' ? 'real' : 'int', -(v.data as number));
        }
        const left = yield* this.evaluate(e.left, f, local);
        if (e.operator === 'and' && left.data === false || e.operator === 'or' && left.data === true)
            return left;
        const right = yield* this.evaluate(e.right, f, local);
        try {
            return binary(e.operator, left, right);
        }
        catch (x) {
            // Integer overflow in a computed duration is DurationRange (WP4-R01); elsewhere it stays Arithmetic.
            if (x instanceof RuntimeFault && x.code === 'Arithmetic' && x.message === 'Integer overflow' && inDuration(e))
                throw new RuntimeFault('DurationRange', 'Duration is not a representable number of nanoseconds');
            throw x;
        }
    }
    private *block(b: a.Block | a.ElseIf | a.OperationBody | a.Scenario, f: Frame, parent: Environment): Iterator {
        const local = new Map(parent);
        // A jump lands in the statement list that contains its target state (SIF-R09, SIF-R10): the blocks and loops between
        // the jump and that list end as the signal unwinds them; a declaration between the target and the jump runs again.
        for (let i = 0; i < b.statements.length; i++) {
            try {
                yield* this.statement(b.statements[i], f, local);
            }
            catch (e) {
                if (!(e instanceof JumpSignal))
                    throw e;
                const j = b.statements.findIndex(x => a.isStateStep(x) && (x.name === e.target || !!this.pathInside(x, e.target)));
                if (j < 0)
                    throw e;
                f.flowTarget = e.target;
                f.flowTrigger = e.node;
                i = j - 1;
            }
        }
        return voidValue();
    }
    /** One statement, or one statement standing in a state's braces at a look. */
    private *statement(s: a.Statement | Exclude<a.StateMember, a.StateAction | a.EventLine | a.StateStep | a.Parallel>, f: Frame, local: Environment): Iterator {
        this.fuel();
        f.at = s;
        // Work of an event line block (SIF-T02): every statement but an if test counts; a true test counts below.
        if (f.lineWork !== undefined && !a.isIf(s))
            f.lineWork++;
        // A state adds no step of its own after it ends: leaving continues into the next statement (SIF-R12).
        if (a.isStateStep(s))
            return yield* this.flowMachine(s, f, local);
        // A parallel adds no step of its own either: its owner waits at once, and its parts take the steps (PAR-R03).
        if (a.isParallel(s))
            return yield* this.parallelFlow(s, f, local);
        if (a.isExit(s) || a.isJump(s))
            throw new LeaveSignal(s);
        if (a.isLocalVariable(s))
            bind(local, s.name, typeKey(s.type), yield* this.evaluate(s.value, f, local));
        else if (a.isAssign(s) && isPlace(s))
            yield* this.assignPlace(s, f, local);
        else if (a.isAssign(s))
            this.assign(f, local, s.target, yield* this.evaluate(s.value, f, local));
        else if (a.isExpressionStatement(s))
            yield* this.evaluate(s.expression, f, local);
        else if (a.isReturn(s))
            throw new ReturnValue(s.value ? yield* this.evaluate(s.value, f, local) : voidValue());
        else if (a.isIf(s)) {
            const holds = !!(yield* this.evaluate(s.condition, f, local)).data;
            if (holds && f.lineWork !== undefined)
                f.lineWork++;
            if (holds)
                yield* this.block(s.then, f, local);
            else if (s.otherwise)
                yield* this.block(s.otherwise, f, local);
        }
        else if (a.isWhile(s) || a.isUntil(s)) {
            const limit = s.limit ? widen(yield* this.evaluate(s.limit, f, local), 'uint').data as number : Infinity;
            // The loops a flow runs, innermost last, also those of operations it calls (heldPart).
            (f.loops ??= []).push(s);
            try {
                for (let i = 0; i < limit; i++) {
                    this.fuel();
                    // The body moves f.at; a condition belongs to the loop statement again.
                    f.at = s;
                    if (a.isWhile(s) && !(yield* this.evaluate(s.condition, f, local)).data)
                        break;
                    yield* this.block(s.body, f, local);
                    f.at = s;
                    if (a.isUntil(s) && (yield* this.evaluate(s.condition, f, local)).data)
                        break;
                }
            }
            finally {
                f.loops.pop();
            }
        }
        else if (a.isFor(s)) {
            const loop = new Map(local);
            f.at = s.initializer;
            bind(loop, s.initializer.name, typeKey(s.initializer.type), yield* this.evaluate(s.initializer.value, f, loop));
            (f.loops ??= []).push(s);
            try {
                while ((f.at = s, yield* this.evaluate(s.condition, f, loop)).data) {
                    this.fuel();
                    yield* this.block(s.body, f, loop);
                    f.at = s.update;
                    this.assign(f, loop, s.update.target, yield* this.evaluate(s.update.value, f, loop));
                }
            }
            finally {
                f.loops.pop();
            }
        }
        else if (a.isForEach(s)) {
            const values = copy((yield* this.evaluate(s.collection, f, local)).data as Value[]);
            for (const v of values) {
                const loop = new Map(local);
                bind(loop, s.variable.name, typeKey(s.variable.type), v);
                yield* this.block(s.body, f, loop);
            }
        }
        else if (a.isWait(s) && s.delay) {
            // A computed wait is evaluated when the statement starts waiting (WP4-S03, WP4-R02).
            const duration = durationValue(yield* this.evaluate(s.delay, f, local));
            this.scriptAction(f);
            yield { kind: 'wait', duration, durationNs: duration };
        }
        else if (a.isWait(s)) {
            this.scriptAction(f);
            yield { kind: 'wait', duration: nanos(s.duration!) };
        }
        else if (a.isReceive(s)) {
            // A computed timeout is evaluated when the statement starts waiting, before any input is taken (WP4-S03, WP4-R02).
            const computed = s.timeoutValue ? durationValue(yield* this.evaluate(s.timeoutValue, f, local)) : undefined;
            this.scriptAction(f);
            const reply = yield computed !== undefined ? { kind: 'receive', branches: s.branches, timeout: computed, durationNs: computed } : { kind: 'receive', branches: s.branches, timeout: s.timeout ? nanos(s.timeout) : undefined };
            if (reply?.input && reply.branch && a.isReceiveBranch(reply.branch)) {
                const scope = new Map(local);
                this.bindInputs(scope, reply.branch.bindings, reply.input);
                this.bindIndex(scope, reply.branch.endpoint, reply.input.member);
                // Inside a receive handler of the script, an expectation's window starts no earlier than the handler (EXP-R02).
                const handler = !!f.script && this.expects;
                if (handler)
                    this.handlerTimes.push(this.time);
                try {
                    if (servesRequest(reply.branch))
                        yield* this.answer(reply.branch, reply.input, f, scope);
                    else
                        yield* this.block(reply.branch.body, f, scope);
                }
                finally {
                    if (handler)
                        this.handlerTimes.pop();
                }
            }
            else if (s.timeoutBody)
                yield* this.block(s.timeoutBody, f, local);
        }
        else if (a.isSend(s)) {
            const args: Value[] = [];
            for (const e of s.args)
                args.push(yield* this.evaluate(e, f, local));
            this.scriptAction(f);
            this.emit(f, this.concrete(f, s.endpoint, local), args, s);
        }
        else if (a.isAssert(s)) {
            const passed = !!(yield* this.evaluate(s.condition, f, local)).data;
            f.at = s;
            this.log('assert', this.label(f), { activation: f.id, source: this.source(s), passed });
            if (!passed)
                throw new RuntimeFault('Assertion', f.script ? `Assertion failed: ${s.$cstNode!.text}` : 'Assertion');
        }
        else if (a.isFail(s))
            throw new RuntimeFault('Failure', s.reason);
        else if (a.isExpect(s))
            yield* this.expect(s, f, local);
        // SCH-R01 (0.5, ADR 0031): every statement that runs to its end is one step, wherever it is written; the 0.4
        // exception for an if in a state's braces (SIF-R12) is gone.
        yield { kind: 'step' };
        return voidValue();
    }
    // ---- States in the flow (SIF-R01 to SIF-R06, SIF-R09 to SIF-R13): a waiting machine is an activation released on start
    // whose body contains states. A state is reached by the flow, a leave or a jump (enter), looks at its items (look),
    // waits between looks (wait) and is left in text order (leave). flowMachine runs one top-level state statement.
    /** The members the event lines of an operation with states name: the members it owns (SIF-R05, SIF-R06). */
    private ownedMembers = new Map<Executable, Set<string>>();
    private owned(op: Executable): Set<string> {
        let o = this.ownedMembers.get(op);
        if (!o) {
            o = new Set(flowStates(op).flatMap(s => s.statements.flatMap(x => a.isEventLine(x) && x.endpoint ? [x.endpoint] : [])));
            this.ownedMembers.set(op, o);
        }
        return o;
    }
    /**
     * SCH-R03: the place of a send's input. A member that a state's event line or a receive statement takes is part of the
     * input of the operation (or case script) that takes it, which takes the first-delivered message among its members:
     * two sends to two of them are open as two sends to one member are. Any other member's input is its own place.
     */
    private takers = new Map<Structure, Map<string, string | undefined>>();
    private scriptReceives?: Set<string>;
    private inputPlace(target: string, member: string): string {
        const destination = this.ports.get(target);
        if (!destination)
            return `${target}.${member}`;
        const { c, local } = destination, endpointName = `${local}.${member}`;
        const received = (n: AstNode | undefined): Set<string> => new Set(n ? nodes(n).flatMap(x => a.isReceiveBranch(x) ? [x.endpoint] : []) : []);
        this.scriptReceives ??= received(this.script);
        if (this.script && anyMatches(this.scriptReceives, `${c.path}.${endpointName}`))
            return `${identity(this.script)} input`;
        const known = this.takers.get(c.structure) ?? this.takers.set(c.structure, new Map()).get(c.structure)!;
        if (!known.has(endpointName))
            known.set(endpointName, members(c.structure).filter(isExecutable).find(op => anyMatches(this.owned(op), endpointName) || anyMatches(received(body(op)), endpointName))?.name);
        const taker = known.get(endpointName);
        return taker === undefined ? `${target}.${member}` : `${c.path}.${taker} input`;
    }
    /** The operation with states of c that owns endpointName, if any. */
    private flowOwners = new Map<Structure, Map<string, Executable | undefined>>();
    private flowOwner(c: Component, endpointName: string): Executable | undefined {
        const known = this.flowOwners.get(c.structure) ?? this.flowOwners.set(c.structure, new Map()).get(c.structure)!;
        if (!known.has(endpointName))
            known.set(endpointName, members(c.structure).filter(isExecutable).find(op => flowStates(op).length > 0 && anyMatches(this.owned(op), endpointName)));
        return known.get(endpointName);
    }
    /**
     * The ready input heads of f's operation, in delivery order (SIF-R03): one head per queue addressed to f's occurrence
     * whose member the operation owns. A head older than its maxAge is discarded first, as consume() does.
     */
    private flowHeads(f: Frame): { queue: Message[]; m: Message; endpointName: string }[] {
        const heads: { queue: Message[]; m: Message; endpointName: string }[] = [], owned = this.owned(f.op);
        for (const queue of this.queues.values()) {
            while (queue.length) {
                const m = queue[0];
                if (!(m as Message & { ready?: boolean }).ready || m.kind === 'reply' || m.kind === 'request')
                    break;
                const destination = this.ports.get(m.target);
                if (!destination || destination.c !== f.c)
                    break;
                const policy = this.policyOf(m.route, m.member);
                if (policy.maxAge !== undefined && this.time - m.emitted > policy.maxAge) {
                    queue.shift();
                    this.log('discardAge', m.route.id, { source: m.origin, message: m.id });
                    continue;
                }
                const endpointName = `${destination.local}.${m.member}`;
                if (anyMatches(owned, endpointName))
                    heads.push({ queue, m, endpointName });
                break;
            }
        }
        return heads.sort((x, y) => (x.m.delivered ?? Infinity) - (y.m.delivered ?? Infinity));
    }
    /**
     * Takes a queue head as delivered input, as consume() does (deliver observation, argument widening). A message put back
     * by a look that left before a line on its member ran (SIF-R06) was delivered once: taking it again records nothing.
     */
    private take(queue: Message[], m: Message, endpointName: string, c: Component): Message {
        queue.shift();
        if (!this.putBack.has(m))
            this.log('deliver', m.route.id, { source: m.origin, message: m.id, correlation: m.correlation?.id, targetPort: m.target });
        const ep = memberEndpoint(c.structure, endpointName);
        if (ep) {
            const types = ep.member.kind === 'attribute' ? [typeKey(ep.member.type)] : ep.member.parameters.map(p => typeKey(p.type));
            m.args = m.args.map((v, i) => widen(v, types[i]));
        }
        const input = { ...m, member: endpointName };
        this.taken.set(input, { queue, m });
        return input;
    }
    /** Where a message presented at a look came from, so that it can stay queued when no line on its member ran (SIF-R06). */
    private taken = new WeakMap<Message, { queue: Message[]; m: Message }>();
    private putBack = new WeakSet<Message>();
    /** SIF-R06: a message presented at a look that left before a line on its member ran stays queued, at the head of its queue. */
    private keepQueued(input: Message): void {
        const from = this.taken.get(input);
        if (!from)
            return;
        this.putBack.add(from.m);
        from.queue.unshift(from.m);
    }
    /**
     * SIF-R05, SIF-R15: the input a waiting state or a release looks at: queued input of owned members, in delivery order;
     * input of a member not named at the state is dropped (inactiveOwner) until a named message is taken, which is returned.
     */
    private nextNamed(f: Frame, named: Set<string>): Message | undefined {
        for (let h = this.flowHeads(f)[0]; h; h = this.flowHeads(f)[0]) {
            const m = this.take(h.queue, h.m, h.endpointName, f.c);
            if (anyMatches(named, h.endpointName))
                return m;
            this.log('discardInput', h.endpointName, { source: m.origin, reason: 'inactiveOwner' });
        }
        return undefined;
    }
    /** The chain of inner states from a child of p down to the state named name, or undefined (direct entry, SIF-S06). */
    private pathInside(p: a.StateStep, name: string): a.StateStep[] | undefined {
        for (const s of innerStates(p)) {
            if (s.name === name)
                return [s];
            const deeper = this.pathInside(s, name);
            if (deeper)
                return [s, ...deeper];
        }
        return undefined;
    }
    /** A state has something to look at when some level has an event line or a statement (SIF-R01 step 5, SIF-R11). */
    private hasSomething(levels: readonly FlowLevel[]): boolean { return levels.some(l => stateItems(l.state).some(x => !a.isStateAction(x))); }
    /** The members named at the current state: an on receive line on some level (SIF-R03). */
    private namedAt(levels: readonly FlowLevel[]): Set<string> { return new Set(levels.flatMap(l => l.state.statements.flatMap(x => a.isEventLine(x) && x.endpoint ? [x.endpoint] : []))); }
    private timerLines(l: FlowLevel): a.EventLine[] { return l.state.statements.filter((x): x is a.EventLine => a.isEventLine(x) && x.endpoint === undefined); }
    /** The moment a timer of a level runs out: its arrival plus its duration (SIF-R01 step 2). */
    private due(l: FlowLevel, t: a.EventLine): number { return l.entered + (t.delay ? nanos(t.delay) : l.delays.get(t)!); }
    private timersDue(levels: readonly FlowLevel[]): boolean { return levels.some(l => this.timerLines(l).some(t => !l.presented.has(t) && this.time >= this.due(l, t))); }
    /**
     * SIF-R01: reaching the states of path in order. Each gets its state observation, its timer start, its on entry once and
     * its computed timers (steps 1 to 4); parents on the way get only these, outermost first (direct entry). A parent reached
     * as the last of path is entered at its first inner state.
     */
    private *enter(levels: FlowLevel[], path: readonly a.StateStep[], f: Frame, local: Environment, key: string, trigger?: AstNode): Iterator {
        const queue = [...path];
        while (queue.length) {
            const s = queue.shift()!;
            const level: FlowLevel = { state: s, entered: this.time, delays: new Map(), presented: new Set() };
            levels.push(level);
            this.setMachine(f, key, s.name);
            f.at = s;
            // SIF-R16: in a periodic machine, the state reached is entered as usual; reached a second time in this release
            // (the state current at the release counts), its arrival is held: no arrival look, and the release ends there.
            let held = false;
            if (f.reached && !queue.length && !innerStates(s).length) {
                held = f.reached.has(s);
                f.reached.add(s);
                f.held = held;
            }
            this.log('state', key, { state: s.name, activation: f.id, source: this.source(s), ...(trigger ? { trigger: this.source(trigger) } : {}), ...(held ? { held: true } : {}) });
            for (const action of s.statements.filter(a.isStateAction).filter(x => x.kind === 'entry'))
                yield* this.block(action.body, f, local);
            // Computed durations are evaluated once, when the entry actions finish (WP4-R02); the timer counts from arrival.
            for (const t of this.timerLines(level).filter(x => !!x.delayValue)) {
                f.at = t;
                const value = durationValue(yield* this.evaluate(t.delayValue!, f, local));
                level.delays.set(t, value);
                this.log('timer', key, { state: s.name, source: this.source(t), timerNs: value, expiresNs: level.entered + value });
            }
        }
        return voidValue();
    }
    /** Runs on exit of every level at depth n or deeper, innermost first (SIF-R09 step 2). */
    private *exitTo(levels: FlowLevel[], n: number, f: Frame, local: Environment): Iterator {
        while (levels.length > n) {
            // The parts of a parallel the state holds end first, and their states are left before it (PAR-R05).
            if (levels.at(-1)!.group)
                yield* this.closeGroup(levels.at(-1)!, f);
            const l = levels.pop()!;
            for (const action of l.state.statements.filter(a.isStateAction).filter(x => x.kind === 'exit'))
                yield* this.block(action.body, f, local);
        }
        return voidValue();
    }
    /**
     * SIF-R02 to SIF-R04: one look. Levels outermost first; within a level its items in written order, skipping on entry and
     * on exit: an event line runs when its event is present, every statement runs. The look ends at the first exit; or to S;
     * it runs, which is returned with the level it was written at. Records the stay observation (SIF-T02) and the discard of
     * a message that no line acted on (SIF-R06). In a waiting machine, a look that does not leave and whose event line
     * block wrote a name that a statement run before that line in walk order reads returns those names (SIF-R08): the
     * state looks again at once.
     */
    private *look(levels: FlowLevel[], f: Frame, local: Environment, key: string, present: Present, from = 0, base?: Environment): Generator<Yield, { node: a.Exit | a.Jump; level: number } | { relook: string[] } | undefined, Reply | undefined> {
        // SIF-R08: the names read by the statements run so far in this look, and those a later line wrote.
        const passed = new Set<string>(), relook = new Set<string>(), own = this.relooks(f);
        // Every timer of a level walked that has run out when the look starts and was not present before (SIF-R03).
        const timers = new Set<a.EventLine>();
        if (present.timers)
            for (const l of levels.slice(from))
                for (const t of this.timerLines(l))
                    if (!l.presented.has(t) && this.time >= this.due(l, t)) {
                        timers.add(t);
                        l.presented.add(t);
                    }
        const input = present.input, leaf = levels.at(-1)!.state;
        let level = from, lineRan = false, messageWork = 0, lineWork = 0, firstLine: a.EventLine | undefined, left: a.Exit | a.Jump | undefined;
        // A local declared in a state's braces is a local of the look, seen by the later items of that state and by the items
        // of its inner states (SIF-R10); the arrival look of a parent's first inner state goes on with the parent's scope.
        const scope = new Map(base ?? local);
        f.flow!.scope = scope;
        try {
            for (level = from; level < levels.length; level++) {
                for (const item of stateItems(levels[level].state)) {
                    if (a.isStateAction(item))
                        continue;
                    if (!a.isEventLine(item)) {
                        yield* this.statement(item, f, scope);
                        if (own)
                            this.readsOf(item, f.c.structure).names.forEach(x => passed.add(x));
                        continue;
                    }
                    if (item.endpoint !== undefined ? !input || !endpointMatches(item.endpoint, input.member) : !timers.has(item))
                        continue;
                    const lineScope = new Map(scope);
                    if (input && item.endpoint !== undefined) {
                        this.bindInputs(lineScope, item.bindings, input);
                        this.bindIndex(lineScope, item.endpoint, input.member);
                        lineRan = true;
                    }
                    f.at = item;
                    f.lineWork = 0;
                    const writes = f.lookWrites = own ? new Set<string>() : undefined;
                    try {
                        yield* this.block(item.body, f, lineScope);
                    }
                    finally {
                        f.lookWrites = undefined;
                        writes?.forEach(x => { if (passed.has(x)) relook.add(x); });
                        const worked = (f.lineWork ?? 0) > 0;
                        f.lineWork = undefined;
                        if (worked) {
                            lineWork++;
                            firstLine ??= item;
                            if (item.endpoint !== undefined)
                                messageWork++;
                        }
                    }
                }
            }
        }
        catch (e) {
            if (!(e instanceof LeaveSignal)) {
                // A look ended by its parts' escape or a failure has looked at its message without a line (PAR-R07).
                const shared = input && this.sharedInput(input);
                if (shared)
                    this.settle(f, shared, lineRan, messageWork > 0);
                throw e;
            }
            left = e.node;
        }
        // PAR-R07: a message presented to several flows of one activation is settled when all of them have looked.
        const shared = input && this.sharedInput(input);
        if (shared)
            this.settle(f, shared, lineRan, messageWork > 0);
        // SIF-R06: a message is taken when a line on its member runs for it; a look that left before such a line leaves it
        // queued for the state reached. A taken message whose lines did no work is noEnabledTransition.
        if (shared) {
            if (!left && lineWork && firstLine)
                this.log('state', key, { state: leaf.name, activation: f.id, source: this.source(firstLine), stay: true });
        }
        else if (input && !lineRan)
            this.keepQueued(input);
        else if (input && !messageWork)
            this.log('discardInput', key, { activation: f.id, source: input.origin ?? this.source(leaf), reason: 'noEnabledTransition' });
        else if (!left && lineWork && firstLine)
            this.log('state', key, { state: leaf.name, activation: f.id, source: this.source(firstLine), stay: true });
        return left ? { node: left, level } : relook.size ? { relook: [...relook] } : undefined;
    }
    /**
     * SIF-R09: leaving in text order. The block before the leave has run; on exit of every state left runs, innermost first;
     * then the target is reached, entering parents on the way outermost first. Returns true when exit; (or the end of a
     * state's parts, PAR-R04) leaves the outermost state, so the next statement follows; a jump to a state outside this machine's levels is thrown to the
     * statement list that contains it.
     */
    private *leave(levels: FlowLevel[], level: number, node: a.Exit | a.Jump | undefined, f: Frame, local: Environment, key: string): Generator<Yield, boolean, Reply | undefined> {
        if (!node || a.isExit(node)) {
            // exit; at level L leaves L; the next inner state of L's parent follows, or after the last the parent is left too.
            for (let at = level; ; at--) {
                const left = levels[at].state;
                yield* this.exitTo(levels, at, f, local);
                const parent = levels[at - 1];
                if (!parent)
                    return true;
                const siblings = innerStates(parent.state), i = siblings.indexOf(left);
                if (i < siblings.length - 1) {
                    yield* this.enter(levels, [siblings[i + 1]], f, local, key, node);
                    return false;
                }
            }
        }
        // to T: from the level the jump is written at outwards, leave every state up to the innermost level that contains T
        // (everything inside the written level is left too), then enter down to T (direct entry, SIF-R11).
        for (let k = level; k >= 0; k--) {
            const path = this.pathInside(levels[k].state, node.target);
            if (!path)
                continue;
            yield* this.exitTo(levels, k + 1, f, local);
            yield* this.enter(levels, path, f, local, key, node);
            return false;
        }
        yield* this.exitTo(levels, 0, f, local);
        throw new JumpSignal(node.target, node);
    }
    /**
     * SIF-R05: when a state begins to wait, timers that ran out make a look now. Otherwise it waits, and consume() looks at
     * its queued input as at every delivery, the moment the wait begins as in 2.2: owned input in delivery order, input not
     * named here dropped until a named message is taken (a look with it); a pending wake with no named message is a look
     * with nothing present. Then a timer (phase 1), a named delivery (phase 2) or a wake (SIF-R07) ends the wait.
     */
    private *wait(levels: FlowLevel[], f: Frame): Generator<Yield, Present, Reply | undefined> {
        // SIF-R14, SIF-R15: a periodic machine waits for its next release only. At the release (its guard held) the state
        // current then counts as reached (SIF-R16); queued input of owned members not named here is dropped, then the
        // first-delivered named message is present at the release look, with every timer that has run out.
        if (f.periodic) {
            const named = this.namedAt(levels), leaf = levels.at(-1)!.state;
            f.at = leaf;
            yield* this.nextRelease(f, named);
            f.at = leaf;
            f.reached = new Set([leaf]);
            return { input: this.nextNamed(f, named), timers: true, cause: 'release' };
        }
        if (this.timersDue(levels))
            return { timers: true, cause: 'timer' };
        const named = this.namedAt(levels);
        f.at = levels.at(-1)!.state;
        let expires: number | undefined;
        for (const l of levels)
            for (const t of this.timerLines(l))
                if (!l.presented.has(t) && (expires === undefined || this.due(l, t) < expires))
                    expires = this.due(l, t);
        if (expires !== undefined && !Number.isSafeInteger(expires))
            throw new ContractViolation('ClockRange');
        const reply: Reply | undefined = yield { kind: 'receive', branches: [], timeout: expires === undefined ? undefined : Math.max(0, expires - this.time), flow: { named } };
        if (reply?.input)
            return { input: reply.input, timers: true, cause: 'message' };
        if (reply?.wake)
            return { timers: true, cause: reply.pending ? 'pending' : 'wake' };
        return { timers: true, cause: 'timer' };
    }
    /**
     * A state standing in a statement list, reached by the flow or by a jump into it or into a state inside it (SIF-R01):
     * arrival, then looks until a look leaves; exit; from the outermost state returns to the list, which goes on with the
     * next statement. A state with nothing to look at waits like any other (0.4, SIF-R01): the flow rests there. A look whose line
     * wrote what an earlier statement of the look read is followed at once by a look with nothing present (SIF-R08).
     */
    private *flowMachine(top: a.StateStep, f: Frame, local: Environment): Iterator {
        const key = this.label(f), target = f.flowTarget, trigger = f.flowTrigger;
        f.flowTarget = f.flowTrigger = undefined;
        const levels: FlowLevel[] = [], flow: NonNullable<Frame['flow']> = f.flow = { levels, local };
        try {
            yield* this.enter(levels, target !== undefined && target !== top.name ? [top, ...this.pathInside(top, target)!] : [top], f, local, key, trigger);
            // from: the first level the next look walks. A parent reached is looked at (its levels) before its first inner
            // state is entered; that state's arrival look then walks its own level only, with the parent's scope (SIF-R11).
            let present: Present = { timers: true, cause: 'arrival' }, from = 0, arrivedBy: AstNode | undefined = trigger;
            while (true) {
                let left: { node: a.Exit | a.Jump | undefined; level: number } | undefined;
                try {
                    // SIF-R16: a held arrival makes no look; the state is current and its first look is the next release's.
                    if (f.held) {
                        f.held = false;
                        present = yield* this.wait(levels, f);
                        from = 0;
                    }
                    if (!from)
                        flow.scope = undefined;
                    // A state that holds a parallel is a parent of its parts (PAR-R02). From 0.4 a state with nothing to look at
                    // is no longer left at once (the 3.2 named step): it makes its arrival look and waits like every state, and
                    // nothing in it can leave it (SIF-R01).
                    const leaf = levels.at(-1)!, held = stateParallel(leaf.state), inner = innerStates(leaf.state).length > 0, parent = inner || !!held;
                    // PAR-R04: every part has ended; the state that holds them is left as by exit;.
                    if (leaf.group?.done && !leaf.group.escape)
                        left = { node: undefined, level: levels.length - 1 };
                    else if (!parent || this.hasSomething(levels.slice(from))) {
                        this.beginLook(f, levels, key, present);
                        const looked = yield* this.look(levels, f, local, key, present, from, from ? flow.scope : undefined);
                        if (looked && 'relook' in looked) {
                            this.log('wake', key, { activation: f.id, state: levels.at(-1)!.state.name, cause: 'own', names: looked.relook });
                            present = { timers: false, cause: 'own' };
                            from = 0;
                            continue;
                        }
                        left = looked;
                        if (!left && leaf.group?.done && !leaf.group.escape)
                            left = { node: undefined, level: levels.length - 1 };
                        // PAR-R07: a state that holds running parts and leaves while a message presented to it and to other
                        // flows is still looked at waits until they have all looked; then its leave goes on, unless a part's
                        // leave came first (that one is delivered as the end of the parts).
                        // A deferred leave of a part came first: it is the leave taken (PAR-R07).
                        const pending = left ? levels.find(l => l.group && !l.group.done && l.group.escape)?.group : undefined;
                        if (pending)
                            left = yield* this.groupEnded(pending, levels, f);
                        const looking = left && !pending && levels.some(l => l.group && !l.group.done) ? this.shared.find(x => x.root === this.rootOf(f) && x.waiting.size && x.receivers.has(f)) : undefined;
                        if (looking) {
                            if (!levels.some(l => l.group?.escape)) {
                                (looking.holders ??= []).push(f);
                                levels.forEach(l => { if (l.group && !l.group.done) l.group.closing = true; });
                            }
                            yield { kind: 'join' };
                        }
                    }
                    if (!left && inner) {
                        const at = levels.length;
                        // The first inner state is reached by the leave that reached its parent (SIF-T01 trigger).
                        yield* this.enter(levels, [innerStates(levels.at(-1)!.state)[0]], f, local, key, arrivedBy);
                        present = { timers: true, cause: 'arrival' };
                        from = at;
                        continue;
                    }
                    if (!left) {
                        // PAR-R02: the arrival look did not leave: the state forks its parts once, then waits as a parent of
                        // them; its later looks walk its own levels and never fork again.
                        if (held && !leaf.group)
                            this.fork(held, f, local, leaf);
                        present = yield* this.wait(levels, f);
                        from = 0;
                        continue;
                    }
                }
                catch (e) {
                    if (!(e instanceof GroupEnd) || e.group !== levels.at(-1)?.group)
                        throw e;
                    left = yield* this.groupEnded(e.group, levels, f);
                }
                if (!left)
                    continue;
                const outermost = levels[0].state;
                if (yield* this.leave(levels, left.level, left.node, f, local, key)) {
                    // The flow goes on outside every state: no state is entered (SIF-T09, 4.5, 4.6). A state written next
                    // in the same list is reached at once, and its arrival says so.
                    const list = top.$container as AstNode & { statements?: AstNode[] };
                    f.lastState = outermost.name;
                    if (!a.isStateStep(list.statements?.[(top.$containerIndex ?? -1) + 1])) {
                        this.setMachine(f, key, '');
                        this.log('leave', key, { activation: f.id, source: this.source(left.node ?? outermost) });
                    }
                    return voidValue();
                }
                present = { timers: true, cause: 'arrival' };
                from = 0;
                arrivedBy = left.node;
            }
        }
        finally {
            if (f.flow === flow)
                f.flow = undefined;
        }
    }
    // ---- 3.1 parallel (PAR-R01 to PAR-R08, chapter 6.5). The parts of a parallel are frames of their owner's activation:
    // they share its lock, deadline and Task. When one part stops and another goes on is decided in one place, the scan of
    // ready activations (pump): a part is one more ready activation of the same instant, after the activations released
    // before its parallel started, in block order, and it runs one step per turn as they do (PAR-R03). This is the 3.0 rule
    // for activations at one instant, so the outcome of voidaliot/swaml#72 for them applies to parts unchanged.
    /** The current state of a flow for the run's machines result (SIF-T09, PAR-T04): a part reports under parts. */
    private setMachine(f: Frame, key: string, state: string): void {
        if (!f.part) {
            const parts = this.machines[key]?.parts;
            this.machines[key] = { state, live: true, ...(parts ? { parts } : {}) };
            return;
        }
        const m = this.machines[key] ??= { state: '', live: true };
        (m.parts ??= {})[f.id] = state;
    }
    /**
     * PAR-R01, PAR-R02: forks the parts of s. Each part runs its block as its own flow, in a copy of the scope around the
     * parallel (locals declared in a part are its own; the locals around it are only read, PAR-S06), as a frame of f's
     * activation with the id f.id.n, numbered across every parallel f runs. The parts join the scan of ready activations in
     * block order (PAR-R03).
     */
    private fork(s: a.Parallel, f: Frame, local: Environment, level?: FlowLevel): Group {
        const group: Group = { node: s, owner: f, parts: [], live: new Set(), level, done: false, exits: [] };
        (f.groups ??= []).push(group);
        if (level)
            level.group = group;
        s.blocks.forEach((b, index) => {
            const p: Frame = { id: `${f.id}.${f.forked = (f.forked ?? 0) + 1}`, c: f.c, op: f.op, entry: f.entry, released: f.released, iterator: undefined!, snapshot: f.snapshot, done: false, suspended: false, started: true, token: 0, at: b, part: { group, index }, ...(f.key ? { key: f.key } : {}), ...(f.stack ? { stack: [...f.stack] } : {}) };
            // A part starts with a copy of every local around the parallel (PAR-R01); writes of a parallel forked by a look
            // count as writes of that look (SIF-R08).
            p.iterator = this.partFlow(b, p, new Map([...local].map(([n, c]) => [n, { ...c, value: copy(c.value) }])));
            if (!level && f.lookWrites)
                p.lookWrites = f.lookWrites;
            group.parts.push(p);
            group.live.add(p);
        });
        this.log('fork', this.label(f), { activation: f.id, source: this.source(s), parts: group.parts.map(p => p.id) });
        for (const p of group.parts) {
            // SCH-R03: a fork happens before its parts.
            this.happens.instant(this.time);
            this.happens.joinFlow(p.id, f.id);
            p.readiness = this.happens.snapshot(p.id);
            p.readyBy = f.id;
            p.seq = f.seq;
            this.addFrame(p);
            // Only an operation with states has a machines entry (PAR-T04).
            if (flowStates(p.op).length)
                this.setMachine(p, this.label(p), '');
        }
        return group;
    }
    /** A part's flow (PAR-R01): its block. A return or a jump out of the part ends the part and every other one (PAR-R05). */
    private *partFlow(b: a.Block, p: Frame, local: Environment): Iterator {
        try {
            yield* this.block(b, p, local);
        }
        catch (e) {
            if (!(e instanceof ReturnValue) && !(e instanceof JumpSignal))
                throw e;
            p.escape = e;
        }
        return voidValue();
    }
    /**
     * PAR-R04 to PAR-R06: a part ended. At its end the others go on, and the last part to end joins the group; a return, a
     * jump out of the part or a failure ends every other part at once, where it is (PAR-R05), and the owner goes on with it.
     */
    private endPart(p: Frame, failure?: string, message?: string): void {
        const group = p.part!.group, reason = failure ? 'failure' : p.escape instanceof ReturnValue ? 'return' : p.escape ? 'leave' : 'end';
        if (failure)
            p.failure = { code: failure, message: message ?? failure };
        this.retire(p);
        this.log('partEnd', this.label(p), { activation: p.id, source: this.source(group.node), reason, ...(failure ? { failure, at: this.source(p.at), message: message !== failure ? message : undefined } : {}) });
        if (!group.done && (reason === 'failure' || reason !== 'end' && !group.escape && !group.closing)) {
            group.escape = { part: p, reason, signal: p.escape, failure: p.failure, at: p.at };
            // PAR-R07: a leave or return while a presented message is being looked at takes effect when every flow it was
            // presented to has looked, so that each of them reacts; a failure ends every part at once.
            // Only a leave taken in the part's look at the message waits; any other leave ends every part at once (PAR-R05).
            const looking = reason !== 'failure' ? this.shared.find(x => x.root === this.rootOf(p) && x.waiting.size && x.receivers.has(p)) : undefined;
            if (looking) {
                group.deferred = true;
                (looking.deferred ??= []).push(group);
            }
            else
                this.halt(group, reason === 'failure');
        }
        else if (!group.done && !group.live.size)
            group.done = true;
        if (group.done)
            this.deliver(group);
        this.unlock(p);
        this.leaveCore(p);
    }
    /** A part leaves the run: it is done, its timers and turns are stale and the machines result forgets it. */
    private retire(p: Frame): void {
        p.done = true;
        p.suspended = false;
        p.token++;
        this.queued.delete(p);
        this.frames.delete(p);
        if (this.tasked) {
            const i = this.ordered.indexOf(p);
            if (i >= 0)
                this.ordered.splice(i, 1);
        }
        p.part!.group.live.delete(p);
        const m = this.machines[this.label(p)];
        if (m?.parts) {
            delete m.parts[p.id];
            if (!Object.keys(m.parts).length)
                delete m.parts;
        }
    }
    /**
     * PAR-R05: ends every live part of group at once, where it is, each with the parts it waits for. Their on exit actions
     * are kept, in the order they run, for the owner to run; a failure runs none, as a failed machine runs none (SIF-R17).
     */
    private halt(group: Group, failed: boolean): void {
        group.done = true;
        for (const p of group.parts.filter(x => !x.done))
            group.exits.push(...this.haltPart(p, failed));
    }
    /**
     * The on exit actions of a halted part, in the order they run: its states from the innermost outwards, the parts that
     * a state holds before that state, the parts its flow waits for first (PAR-R05).
     */
    private haltPart(p: Frame, failed: boolean): Group['exits'] {
        const exits: Group['exits'] = [], local = p.flow?.local;
        const inner = (g: Group | undefined) => {
            if (!g)
                return;
            if (!g.done)
                this.halt(g, failed);
            exits.push(...(failed ? [] : g.exits));
            g.exits = [];
            this.log('join', this.label(p), { activation: p.id, source: this.source(g.node), reason: 'halted' });
        };
        for (const g of (p.groups ?? []).filter(x => !x.level))
            inner(g);
        for (const l of [...(p.flow?.levels ?? [])].reverse()) {
            inner(l.group);
            if (!failed && local)
                for (const action of l.state.statements.filter(a.isStateAction).filter(x => x.kind === 'exit'))
                    exits.push({ frame: p, action, local });
        }
        const shared = this.shared.find(x => x.waiting.has(p));
        if (shared)
            this.settle(p, shared, false, false);
        if (p.request?.state === 'pending') {
            p.request.state = 'interrupted';
            this.log('cancelRequest', p.request.route.id, { source: p.request.origin, correlation: p.request.id });
        }
        const iterator = p.iterator;
        this.retire(p);
        this.log('partEnd', this.label(p), { activation: p.id, source: this.source(p.part!.group.node), reason: 'halted' });
        this.flushWrites(p);
        iterator.return(voidValue());
        return exits;
    }
    /**
     * Tells the owner that its parts have ended (PAR-R04 to PAR-R06). A state that holds them and is busy with a look of
     * its own finishes that look and then sees the join; an escape ends the owner's look at once, like every part.
     */
    private deliver(group: Group): void {
        const o = group.owner;
        // SCH-R03: the owner goes on after its parts' steps.
        this.happens.instant(this.time);
        for (const p of group.parts)
            this.happens.joinFlow(o.id, p.id);
        if (o.done || group.level && !group.escape && !(o.suspended && o.waiting?.kind === 'receive' && o.waiting.flow))
            return;
        if (o.request?.state === 'pending') {
            o.request.state = 'interrupted';
            this.log('cancelRequest', o.request.route.id, { source: o.request.origin, correlation: o.request.id });
        }
        o.interrupted = new GroupEnd(group);
        if (o.suspended)
            this.resume(o);
    }
    /** PAR-R01: a parallel in the flow. The owner forks its parts and waits until they end; then the flow goes on after it. */
    private *parallelFlow(s: a.Parallel, f: Frame, local: Environment): Iterator {
        const group = this.fork(s, f, local);
        try {
            yield { kind: 'join' };
        }
        catch (e) {
            if (!(e instanceof GroupEnd) || e.group !== group) {
                if (!group.done)
                    this.halt(group, true);
                throw e;
            }
        }
        finally {
            f.groups = f.groups?.filter(x => x !== group);
        }
        return yield* this.endGroup(group, f);
    }
    /** After the parts (PAR-R04 to PAR-R06): the on exit actions of halted parts run, then the join, then the escape goes on. */
    private *endGroup(group: Group, f: Frame, reason?: string): Iterator {
        yield* this.runExits(group, f);
        const e = group.escape;
        this.log('join', this.label(f), { activation: f.id, source: this.source(group.node), reason: e ? e.reason : reason ?? 'end', ...(e ? { part: e.part.id } : {}) });
        if (e?.failure) {
            f.at = e.at;
            throw new RuntimeFault(e.failure.code, e.failure.message);
        }
        if (e?.signal)
            throw e.signal;
        return voidValue();
    }
    /** Runs the kept on exit actions of halted parts, as those parts, within the owner's activation (PAR-R05). */
    private *runExits(group: Group, f: Frame): Iterator {
        while (group.exits.length) {
            const { frame, action, local } = group.exits.shift()!;
            // A wait or request in it is recorded as the owner's, which runs it, at the on exit action (PAR-T02).
            f.at = action;
            yield* this.block(action.body, frame, local);
            // Their writes belong to the owner's segment (SIF-R07).
            for (const [c, names] of frame.dirty ?? []) {
                const into = (f.dirty ??= new Map()).get(c) ?? f.dirty.set(c, new Set()).get(c)!;
                names.forEach(n => into.add(n));
            }
            frame.dirty = undefined;
        }
        return voidValue();
    }
    /**
     * PAR-R02, PAR-R05: the state level that holds a parallel is left. Its parts end first (halted where they are, unless they
     * ended already), their states are left with their on exit actions, and the join is recorded.
     */
    private *closeGroup(l: FlowLevel, f: Frame): Iterator {
        const group = l.group!, reason = group.escape?.reason ?? (group.done ? 'end' : 'left');
        l.group = undefined;
        f.groups = f.groups?.filter(x => x !== group);
        if (!group.done)
            this.halt(group, false);
        const escape = group.escape;
        yield* this.runExits(group, f);
        this.log('join', this.label(f), { activation: f.id, source: this.source(group.node), reason, ...(escape ? { part: escape.part.id } : {}) });
        return voidValue();
    }
    /**
     * PAR-R04 to PAR-R06 for a state that holds parts: when they all ended, the state is left as by exit;; a jump out of a
     * part leaves it as that jump written on the state (closeGroup runs the kept exits and records the join); a failure
     * fails the activation and a return ends the operation, after the join.
     */
    private *groupEnded(group: Group, levels: FlowLevel[], f: Frame): Generator<Yield, { node: a.Exit | a.Jump | undefined; level: number }, Reply | undefined> {
        const e = group.escape, level = levels.length - 1;
        if (e?.signal instanceof JumpSignal)
            return { node: e.signal.node, level };
        if (e) {
            levels[level].group = undefined;
            f.groups = f.groups?.filter(x => x !== group);
            yield* this.endGroup(group, f);
        }
        return { node: undefined, level };
    }
    // ---- input of an activation with parts (PAR-R07)
    private shared: (SharedInput & { root: Frame })[] = [];
    private sharedInput(input: Message): SharedInput | undefined { return this.shared.find(x => x.input === input); }
    /**
     * PAR-R07: a flow has looked at a presented message. When every flow it was presented to has looked (or ended), the
     * message is settled as the message of one state is (SIF-R06): taken when a line on its member ran in some look; a
     * taken message whose lines did no work is noEnabledTransition; one that no line looked at stays queued.
     */
    private settle(f: Frame, shared: SharedInput, ran: boolean, worked: boolean): void {
        if (!shared.waiting.delete(f))
            return;
        shared.ran ||= ran;
        shared.worked ||= worked;
        if (shared.waiting.size)
            return;
        this.shared = this.shared.filter(x => x !== shared);
        if (!shared.ran)
            this.keepQueued(shared.input);
        else if (!shared.worked)
            this.log('discardInput', shared.key, { activation: this.rootOf(f).id, source: shared.input.origin ?? this.source(shared.leaf), reason: 'noEnabledTransition' });
        // The first leave taken while the message was looked at now takes effect (PAR-R07): a state's own leave that came
        // first goes on and the leaves of parts after it are dropped; otherwise the first part's leave ends every part.
        if (shared.holders?.length) {
            for (const g of shared.deferred ?? [])
                if (!g.done) {
                    g.escape = undefined;
                    g.deferred = false;
                }
            shared.holders.forEach(h => this.resume(h));
        }
        else
            this.finalizing.push(...(shared.deferred ?? []));
    }
    /**
     * Deferred leaves of parts (PAR-R07) take effect at the end of the step in which the last flow finished its look at
     * the message, before any other flow runs; meanwhile a leave of the state that holds the parts takes the deferred one.
     */
    private finalizing: Group[] = [];
    private applyFinalizing(): void {
        while (this.finalizing.length) {
            const g = this.finalizing.shift()!;
            if (g.done)
                continue;
            g.deferred = false;
            this.halt(g, false);
            this.deliver(g);
            this.unlock(g.owner);
            this.leaveCore(g.owner);
        }
    }
    private waitsInState(x: Frame): boolean {
        const w = x.waiting;
        return x.suspended && w?.kind === 'receive' && !!w.flow && !w.periodic;
    }
    /**
     * PAR-R07: the input of an activation with parts, looked at when none of its flows is running (each waits or has ended),
     * as a 3.0 machine looks at its input when it begins to wait. A queued message of an owned member is presented once, at
     * the same time, to every flow that waits in a state naming its member (the state holding the parts included); each
     * looks with it. A message that no waiting flow names is dropped when every flow waits in a state or at a parallel
     * (inactiveOwner), and stays queued while a flow is suspended elsewhere (a wait, a request, the block of a line), for
     * the state that flow reaches. While a presented message is looked at, no other is.
     */
    private consumeTree(root: Frame): void {
        if (this.shared.some(x => x.root === root))
            return;
        const flows = this.tree(root).filter(x => !x.done);
        if (flows.some(x => !x.suspended))
            return;
        const waiting = flows.filter(x => this.waitsInState(x));
        const busy = flows.some(x => !this.waitsInState(x) && !(x.suspended && x.waiting?.kind === 'join'));
        for (let again = true; again;) {
            again = false;
            for (const h of this.flowHeads(root)) {
                const receivers = waiting.filter(x => anyMatches(this.namedAt(x.flow!.levels), h.endpointName));
                if (receivers.length) {
                    const input = this.take(h.queue, h.m, h.endpointName, root.c);
                    this.shared.push({ root, input, waiting: new Set(receivers), receivers: new Set(receivers), ran: false, worked: false, key: this.label(root), leaf: receivers[0].flow!.levels.at(-1)!.state });
                    for (const x of receivers)
                        this.resume(x, { input });
                    return;
                }
                if (!busy) {
                    const m = this.take(h.queue, h.m, h.endpointName, root.c);
                    this.log('discardInput', h.endpointName, { source: m.origin, reason: 'inactiveOwner' });
                    again = true;
                    break;
                }
            }
        }
        for (const x of waiting)
            if (x.wakePending)
                this.resume(x, { wake: true, pending: true });
    }
    /**
     * SIF-R14 to SIF-R17: a periodic machine, one activation for the life of its occurrence. Each release first evaluates
     * the release guard (WP7, under the lock): a false guard is a skip that carries the machine's activation and leaves its
     * place, timers and queues unchanged. The first release runs the flow from the top until a state's look does not leave
     * (wait then ends the release); when the flow reaches its end or return, no state is active (periodicEnd) and the next
     * release starts it again from the top, declaring its locals again.
     */
    private *periodicMachine(f: Frame): Iterator {
        if (!(yield* this.guardHolds(f)))
            yield* this.nextRelease(f, new Set());
        while (true) {
            f.reached = new Set();
            yield* this.call(f.op, [], f, new Map());
            f.flow = undefined;
            this.machines[this.label(f)] = { state: '', live: true };
            this.log('periodicEnd', this.label(f), { activation: f.id, release: f.periodic!.seq });
            yield* this.nextRelease(f, new Set());
        }
    }
    /** Waits for the next release of a periodic machine whose release guard holds (SIF-R15); each false guard is a skip. */
    private *nextRelease(f: Frame, named: Set<string>): Generator<Yield, void, Reply | undefined> {
        while (true) {
            yield { kind: 'receive', branches: [], flow: { named }, periodic: true };
            if (yield* this.guardHolds(f))
                return;
        }
    }
    /** WP7-R01, WP7-R02 for a periodic machine: the release guard, evaluated at the release; false is a skip of this release. */
    private *guardHolds(f: Frame): Generator<Yield, boolean, Reply | undefined> {
        if (!f.entry.guard)
            return true;
        const at = f.at;
        f.at = f.entry;
        const holds = (yield* this.evaluate(f.entry.guard, f, new Map())).data === true;
        f.at = at;
        // The skip is recorded after the activation's unlock, as for every entry (WP7-T01): drive() records it.
        if (!holds)
            f.skipNote = { activation: f.id, source: this.source(f.entry), release: f.periodic!.seq };
        return holds;
    }
    /**
     * Before every look: the pending wake is served by it (SIF-R05 step 3: one look serves every write made while the machine
     * was busy; a look that it causes records it now, with pending: true).
     */
    private beginLook(f: Frame, levels: readonly FlowLevel[], key: string, present: Present): void {
        const pending = f.wakePending;
        f.wakePending = undefined;
        if (pending && present.cause === 'pending')
            this.log('wake', key, { activation: f.id, state: levels.at(-1)!.state.name, ...pending, pending: true });
    }
    // ---- Values that wake a state (SIF-R07) and the own-write re-look (SIF-R08) ----
    /** Whether a machine looks again after its own line's write (SIF-R08): waiting machines only. */
    private relooks(f: Frame): boolean { return !f.periodic; }
    private reads = new Map<AstNode, Map<Structure, StatementReads>>();
    /** What one statement standing in a state reads in the effective structure c (statementReads), computed once. */
    private readsOf(item: AstNode, c: Structure): StatementReads {
        const known = this.reads.get(item) ?? this.reads.set(item, new Map()).get(item)!;
        let r = known.get(c);
        if (!r)
            known.set(c, r = statementReads(item, c));
        return r;
    }
    /**
     * The read set of a waiting machine's current state (SIF-R07): the attributes and sample cells (occurrence path, port.member)
     * read by the statements standing in its levels; event lines' blocks and on entry/on exit are not in it.
     */
    private readSet(g: Frame): { attributes: Set<string>; cells: Set<string> } {
        const out = { attributes: new Set<string>(), cells: new Set<string>() };
        for (const l of g.flow?.levels ?? [])
            for (const item of stateItems(l.state))
                if (!a.isStateAction(item) && !a.isEventLine(item)) {
                    const r = this.readsOf(item, g.c.structure);
                    r.attributes.forEach(x => out.attributes.add(x));
                    r.cells.forEach(x => out.cells.add(`${g.c.path}.${x}`));
                }
        return out;
    }
    /** The machines that a write or a cell update of occurrence c may wake: in a state, waiting machines only (SIF-R07). */
    private wakeable(c: Component, writer?: Frame): Frame[] {
        const out: Frame[] = [];
        for (const g of this.frames)
            if (g !== writer && !g.done && g.c === c && !g.script && g.flow && this.relooks(g) && !this.forkedInFlow(writer, g))
                out.push(g);
        return out;
    }
    /** Whether writer is a part, at any depth, of a parallel that g forked in its flow (not as a state's parts): its writes are g's own. */
    private forkedInFlow(writer: Frame | undefined, g: Frame): boolean {
        for (let w = writer; w?.part; w = w.part.group.owner)
            if (!w.part.group.level && w.part.group.owner === g)
                return true;
        return false;
    }
    /** Wakes g now when its state waits (a look with no message), or remembers the wake while it is busy (SIF-R07). */
    private wakeOrPend(g: Frame, why: WakeCause): void {
        // SCH-R03: a look that a write or a sample-cell update wakes happens after it (the writer's unlock, the delivery).
        if (this.current) {
            this.happens.instant(this.time);
            this.happens.joinFlow(g.id, this.current.flow);
            g.wakeBy = this.current.frame?.id;
        }
        const w = g.waiting;
        if (g.suspended && w?.kind === 'receive' && w.flow && !w.periodic) {
            this.log('wake', this.label(g), { activation: g.id, state: g.flow!.levels.at(-1)?.state.name, ...why });
            this.resume(g, { wake: true });
        }
        else
            g.wakePending ??= why;
    }
    /**
     * SIF-R07: at the end of a segment (its unlock at suspension, completion or failure) the attributes it wrote wake the
     * waiting machines of the occurrence written whose read set holds them.
     */
    private flushWrites(f: Frame): void {
        const dirty = f.dirty;
        if (!dirty)
            return;
        f.dirty = undefined;
        for (const [c, names] of dirty) {
            for (const g of this.wakeable(c, f)) {
                const reads = this.readSet(g).attributes, hit = [...names].filter(n => reads.has(n));
                if (hit.length)
                    this.wakeOrPend(g, { cause: 'write', writer: f.id, attributes: hit });
            }
        }
    }
    /**
     * SIF-R07: a sample-cell update, at its delivery event, wakes the machines of the port's occurrence that read the cell. A
     * state that also names the member in a line is not woken: the delivery itself makes its one look, with the message.
     */
    private cellUpdated(m: Message): void {
        const destination = this.ports.get(m.target), cell = `${m.target}.${m.member}`;
        if (!destination)
            return;
        const endpointName = `${destination.local}.${m.member}`;
        for (const g of this.wakeable(destination.c))
            if (this.readSet(g).cells.has(cell) && !anyMatches(this.namedAt(g.flow!.levels), endpointName))
                this.wakeOrPend(g, { cause: 'sample', cell: `${m.target}.${m.member}` });
    }
    /** A script's on call branch answers a request at an actor port; return inside it is the reply. */
    private *answer(branch: a.ReceiveBranch, input: Message, f: Frame, scope: Environment): Iterator {
        const t = caseTarget(f.script!, branch.endpoint), result = t?.kind === 'port' ? typeKey(t.member.result) : 'void';
        let value = voidValue();
        try {
            yield* this.block(branch.body, f, scope);
        }
        catch (e) {
            if (!(e instanceof ReturnValue)) {
                if (e instanceof RuntimeFault && input.correlation)
                    this.respond(input.correlation, { failure: 'remoteFailure' });
                throw e;
            }
            value = e.value;
        }
        if (input.correlation)
            this.respond(input.correlation, { value: widen(value, result), out: branch.bindings.map(n => copy(scope.get(n)!.value)) });
        return voidValue();
    }
    /** Binds the index name of an input at a port family to the element a message came through (PRT-S07, PRT-R02). */
    private bindIndex(env: Environment, pattern: string | undefined, concrete: string): void {
        const name = indexBinding(pattern), index = concreteIndex(concrete);
        if (name !== undefined && index !== undefined)
            bind(env, name, 'uint', scalar('uint', index));
    }
    /** The endpoint a delivered message reached, port.member or port[i].member of its target occurrence. */
    private concreteOf(m: Message): string {
        const d = this.ports.get(m.target);
        return d ? `${d.local}.${m.member}` : m.member;
    }
    /**
     * The concrete endpoint of an emission or request (PRT-S06, PRT-R01): a name index of a port family is replaced by its
     * value, read from the statement's scope when the statement runs. An index outside the count fails with Bounds.
     */
    private concrete(f: Frame, path: string, scope: Environment): string {
        const parts = path.split('.'), at = parts.length - 2, seg = at >= 0 ? segment(parts[at]) : undefined;
        if (!seg || seg.index === undefined || isLiteralIndex(seg.index))
            return path;
        const value = scope.get(indexName(seg.index))?.value;
        if (!value)
            throw new RuntimeFault('Type', `${seg.index} is not a value here`);
        const { c, local } = this.portOf(f, path), port = members(c.structure).filter(a.isPortUsage).find(x => x.name === segment(local.split('.')[0]).name), index = Number(value.data);
        if (!port || !Number.isSafeInteger(index) || index < 0 || index >= (portSize(port) ?? 0))
            throw new RuntimeFault('Bounds');
        parts[at] = `${seg.name}[${index}]`;
        return parts.join('.');
    }
    private bindInputs(env: Environment, bindings: string[], message: Message): void { bindings.forEach((n, i) => { if (message.args[i])
        bind(env, n, message.args[i].type, message.args[i]); }); }
    private emit(f: Frame, endpointName: string, args: Value[], site: a.Send): void {
        // 0.4 (KWR-S03): send emits an attribute value or an event, as the member is declared; 3.2 wrote publish for events.
        const { c, local } = this.portOf(f, endpointName), declared = memberEndpoint(c.structure, local)!.member, kind = declared.kind === 'event' ? 'event' : 'attribute';
        const types = declared.kind === 'attribute' ? [typeKey(declared.type)] : declared.parameters.map(p => typeKey(p.type));
        args = args.map((v, i) => widen(v, types[i]));
        const [port, member] = local.split('.'), source = this.leaf(`${c.path}.${port}`);
        const origin = this.source(site);
        this.log(kind === 'event' ? 'publish' : 'send', `${source}.${member}`, { activation: f.id, source: origin, emitter:{declaration:identity(owner(site,executableOwner)!),uri:AstUtils.getDocument(site).uri.toString(),range:site.$cstNode!.range}, args: args.map(plain) });
        for (const route of this.routes.filter(r => r.endpoints.includes(source))){const target=route.endpoints.find(p=>p!==source)!,destination=this.ports.get(target),memberTarget=destination&&portMembers(destination.p).find(m=>m.name===member&&m.kind===kind&&direction(destination.p,m)==='requires');if(!memberTarget)continue;this.offer({id:this.id('m'),route,source,target,member,args:copy(args),emitted:this.time,kind,origin,...this.sendersOf(f)});}
    }
    private request(f: Frame, y: Extract<Yield, {
        kind: 'request';
    }>): void {
        const { c, local } = this.portOf(f, y.endpoint), [port, member] = local.split('.'), source = this.leaf(`${c.path}.${port}`), route = this.routes.find(r => r.endpoints.includes(source));
        if (!route) {
            this.resume(f, { failure: 'unavailable' });
            return;
        }
        const correlation: Correlation = { id: this.id('r'), frame: f, route, state: 'pending', expiry: this.time + this.policyOf(route, member).requestTimeout, origin: this.source(y.site) };
        f.request = correlation;
        this.log('request', `${source}.${member}`, { activation: f.id, source: correlation.origin, correlation: correlation.id, route: route.id, caller:y.site?{declaration:identity(owner(y.site,executableOwner)!),uri:AstUtils.getDocument(y.site).uri.toString(),range:y.site.$cstNode!.range}:undefined });
        this.at(correlation.expiry, 0, () => { if (correlation.state === 'pending') {
            correlation.state = 'failed';
            this.log('timeout', y.endpoint, { source: correlation.origin, correlation: correlation.id });
            this.resume(f, { failure: 'timeout' });
        } }, () => correlation.state === 'pending', f.key);
        try {
            this.offer({ id: this.id('m'), route, source, target: route.endpoints.find(p => p !== source)!, member, args: copy(y.args), emitted: this.time, correlation, kind: 'request', origin: correlation.origin, ...this.sendersOf(f) });
        }
        catch (e) {
            if (!(e instanceof RuntimeFault))
                throw e;
            correlation.state = 'failed';
            this.resume(f, { failure: e.code });
        }
    }
    /** 0.5: the operations running in f when it sends, kept on the message only for a script with expectations (EXP-R01). */
    private sendersOf(f: Frame): { senders?: Executable[] } {
        return this.expects ? { senders: [...new Set([f.op, ...f.stack ?? []].filter(x => !!x))] } : {};
    }
    /** 0.5: keeps an offer for the expectations and meets the one a script waits at, if it now can be (EXP-R01 to EXP-R03). */
    private sentOffer(m: Message): void {
        const sent: Sent = { time: this.time, id: m.id, ...(m.origin ? { origin: m.origin } : {}), ...(m.cause ? { cause: m.cause } : {}), source: m.source, target: m.target, member: m.member, kind: m.kind, args: copy(m.args), senders: m.senders ?? [] };
        this.sent.push(sent);
        if (this.group?.time === sent.time)
            for (const member of this.group.members)
                if (member.matches(sent))
                    member.candidates.push(sent);
        for (const f of this.frames)
            if (f.suspended && f.waiting?.kind === 'expect') {
                const met = f.waiting.meet(sent);
                if (met)
                    this.resume(f, { sent: met });
            }
    }
    /**
     * 0.5: an expect statement of a case script (EXP-R01 to EXP-R04). The expected values and the deadline are evaluated
     * when it starts. It is met by a message of the earliest instant of its window in which it and the expectations met
     * before it in that instant can each have a different matching message (approver ruling X4), at once or when an offer
     * up to the end of the instant start + D makes that possible. Otherwise the case fails with reason Expectation.
     */
    private *expect(s: a.Expect, f: Frame, local: Environment): Iterator {
        if (!this.resolvedExpects.has(s))
            this.resolvedExpects.set(s, expectation(s).expectation);
        const resolved = this.resolvedExpects.get(s);
        if (!resolved)
            throw new RuntimeFault('Type', `${s.$cstNode?.text ?? 'expect'} names no message of the subject`);
        // A call in the statement's own values or deadline is part of the expectation, not an action before it (EXP-R02).
        const mark = this.actionTime, values: Value[] = [];
        for (let i = 0; i < s.args.length; i++)
            values.push(widen(yield* this.evaluate(s.args[i], f, local), resolved.valueTypes[i]));
        const deadline = s.deadlineValue ? durationValue(yield* this.evaluate(s.deadlineValue, f, local)) : s.deadline ? nanos(s.deadline) : undefined;
        this.actionTime = mark;
        f.at = s;
        const from = this.expectFloor(), start = this.time, end = start + (deadline ?? 0);
        const matches = (x: Sent) => x.time >= from && this.expectMatches(resolved, values, x);
        let met = this.meetFrom(matches, from);
        // A plain expect settles at the end of its instant, with a deadline of zero; within D at the end of the instant
        // start + D, inclusive (EXP-R03, approver ruling). With the window compared by instant (EXP-R02) and the messages
        // of an instant assigned, not taken in turn (X4), the verdict never depends on the order of equal-time work.
        if (!met) {
            // While it waits, its matching messages of the instant of the group are kept as they are offered (review round 4).
            const waiting = { time: this.time, candidates: this.group?.time === this.time ? this.sentAt(this.time).filter(matches) : [] };
            const reply = yield { kind: 'expect', timeout: deadline ?? 0, meet: (x: Sent) => x.time <= end ? this.meetOffer(matches, x, waiting) : undefined, ...(s.deadlineValue ? { durationNs: deadline } : {}) };
            met = reply?.sent;
        }
        f.at = s;
        if (met) {
            // SCH-R03: the script goes on after the messages assigned in this instant were offered.
            this.happens.instant(this.time);
            for (const x of this.group!.assigned)
                this.happens.join(f.id, x.cause);
            this.log('expect', this.label(f), { activation: f.id, source: this.source(s), result: 'met', message: met.id, offeredNs: met.time, sourcePort: met.source, targetPort: met.target, member: met.member });
            this.group!.members.at(-1)!.observation = this.trace.at(-1);
            return voidValue();
        }
        const near = this.nearest(resolved, values, from);
        this.log('expect', this.label(f), { activation: f.id, source: this.source(s), result: 'missed', ...(near ? { nearest: near.id } : {}) });
        const none = deadline === undefined ? 'no such message was sent by the end of its instant (within waits longer)' : 'no such message was sent in time';
        throw new RuntimeFault('Expectation', `Expectation not met: ${s.$cstNode!.text.replace(/\s*;\s*$/, '')}: ${near ? this.nearMiss(resolved, values, near, from) : none}`);
    }
    /** 0.5: the first instant whose messages may meet an expectation (EXP-R02). */
    private expectFloor(): number { return Math.max(this.matchTime, this.actionTime, this.handlerTimes.at(-1) ?? 0); }
    /** The index of the first kept offer of the instant from or later: offers are kept in time order. */
    private sentFrom(from: number): number {
        let lo = 0, hi = this.sent.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (this.sent[mid].time < from)
                lo = mid + 1;
            else
                hi = mid;
        }
        return lo;
    }
    /** The kept offers of one instant. */
    private sentAt(time: number): Sent[] {
        const out: Sent[] = [];
        for (let i = this.sentFrom(time); i < this.sent.length && this.sent[i].time === time; i++)
            out.push(this.sent[i]);
        return out;
    }
    /** An expectation starts: the earliest instant of its window that can meet it (EXP-R02, approver ruling X4). */
    private meetFrom(matches: (x: Sent) => boolean, from: number): Sent | undefined {
        for (let i = this.sentFrom(from); i < this.sent.length;) {
            const time = this.sent[i].time, of: Sent[] = [];
            for (; i < this.sent.length && this.sent[i].time === time; i++)
                of.push(this.sent[i]);
            const candidates = of.filter(matches);
            const met = candidates.length ? this.joinInstant(time, matches, candidates) : undefined;
            if (met)
                return met;
        }
        return undefined;
    }
    /**
     * An offer while an expectation waits: it may meet it, or free a message for it in the instant of the group. waiting
     * holds the expectation's matching messages of the current instant, kept as they are offered.
     */
    private meetOffer(matches: (x: Sent) => boolean, x: Sent, waiting: { time: number; candidates: Sent[] }): Sent | undefined {
        if (waiting.time !== x.time) {
            waiting.time = x.time;
            waiting.candidates = [];
        }
        const own = matches(x);
        if (own)
            waiting.candidates.push(x);
        if (this.group?.time === x.time) {
            if (!own && !this.group.members.some(m => m.matches(x)))
                return undefined;
            const met = this.joinInstant(x.time, matches, waiting.candidates);
            // A member keeps its own list of candidates, to which later offers of the instant are added (sentOffer).
            if (met)
                this.group.members.at(-1)!.candidates = [...waiting.candidates];
            return met;
        }
        return own ? this.joinInstant(x.time, matches, [x]) : undefined;
    }
    /**
     * An expectation is met by a message of the instant time when it and the expectations met before it in that instant
     * can each have a different matching message of that instant: an augmenting path from it (approver ruling X4).
     */
    private joinInstant(time: number, matches: (x: Sent) => boolean, candidates: Sent[]): Sent | undefined {
        if (!candidates.length)
            return undefined;
        if (this.group?.time !== time) {
            this.finishGroup();
            this.group = { time, members: [{ matches, candidates }], assigned: [candidates[0]], owner: new Map([[candidates[0].id, 0]]) };
            this.matchTime = time;
            return candidates[0];
        }
        const g = this.group, i = g.members.length;
        g.members.push({ matches, candidates });
        if (this.augment(g, i, new Set(), 0))
            return g.assigned[i];
        g.members.pop();
        return undefined;
    }
    /** Kuhn's augmenting path from member i; members below fixed keep their messages. A free message is taken first. */
    private augment(g: ExpectGroup, i: number, seen: Set<string>, fixed: number): boolean {
        for (const x of g.members[i].candidates)
            if (!seen.has(x.id) && !g.owner.has(x.id)) {
                seen.add(x.id);
                g.assigned[i] = x;
                g.owner.set(x.id, i);
                return true;
            }
        for (const x of g.members[i].candidates) {
            if (seen.has(x.id))
                continue;
            seen.add(x.id);
            const j = g.owner.get(x.id);
            if (j === undefined || (j >= fixed && this.augment(g, j, seen, fixed))) {
                g.assigned[i] = x;
                g.owner.set(x.id, i);
                return true;
            }
        }
        return false;
    }
    /**
     * The canonical order of the messages of one instant: sending port, member, target port, values, sending operations,
     * sending statement. Messages with one key match the same expectations, so which of them is named does not matter.
     */
    private static messageKey(x: Sent): string {
        return [x.source, x.member, x.target, JSON.stringify(x.args.map(plain)), JSON.stringify(x.senders.map(identity)), x.origin ?? ''].join('\u0000');
    }
    /**
     * When an instant's group is complete, its observations name the canonical assignment (EXP-T01, approver ruling X4):
     * in the order they were met, each expectation takes the first message in key order that still leaves an assignment
     * for those after it. It is the least assignment in that order, so it does not depend on the order of the offers.
     */
    private finishGroup(): void {
        const g = this.group;
        if (!g)
            return;
        // The messages of the instant are put in key order once; each member's candidates follow that order.
        const keyed = this.sentAt(g.time).map(x => ({ x, key: Interpreter.messageKey(x) })).sort((p, q) => p.key < q.key ? -1 : p.key > q.key ? 1 : 0).map(p => p.x);
        for (const member of g.members) {
            const ids = new Set(member.candidates.map(x => x.id));
            member.candidates = keyed.filter(x => ids.has(x.id));
        }
        // Which members take each message, for the reachability pass below.
        const takers = new Map<string, number[]>();
        g.members.forEach((member, i) => {
            for (const x of member.candidates)
                (takers.get(x.id) ?? takers.set(x.id, []).get(x.id)!).push(i);
        });
        for (let i = 0; i < g.members.length; i++) {
            // The members after i that can give up their message: one with a candidate that is free, or that i gives up, or
            // that another such member gives up (one pass back from the free messages, review round 4).
            const movable = new Set<number>(), queue = [g.assigned[i].id, ...keyed.filter(x => !g.owner.has(x.id)).map(x => x.id)];
            for (let q = 0; q < queue.length && movable.size < g.members.length - i - 1; q++)
                for (const j of takers.get(queue[q]) ?? [])
                    if (j > i && !movable.has(j)) {
                        movable.add(j);
                        queue.push(g.assigned[j].id);
                    }
            for (const x of g.members[i].candidates) {
                const j = g.owner.get(x.id);
                if (j === i)
                    break;
                if (j !== undefined && !movable.has(j))
                    continue;
                // i takes x; the member that held x moves along an alternating path to a free message, which exists.
                g.owner.delete(g.assigned[i].id);
                g.owner.set(x.id, i);
                g.assigned[i] = x;
                if (j !== undefined && !this.augment(g, j, new Set([x.id]), i + 1))
                    throw new Error('expectation assignment: a movable member found no message');
                break;
            }
        }
        g.members.forEach((member, i) => {
            const x = g.assigned[i];
            if (member.observation)
                Object.assign(member.observation, { message: x.id, offeredNs: x.time, sourcePort: x.source, targetPort: x.target, member: x.member });
        });
    }
    /**
     * 0.5: whether a message is assigned to an expectation met in its instant. An expectation that missed with a matching
     * message of that instant finds every such message assigned: one that is not would have met it (EXP-R04).
     */
    private assignedInGroup(x: Sent): boolean { return this.group?.time === x.time && this.group.owner.has(x.id); }
    /** 0.5: whether an offer is the expected message: sender's port, member, a reached port of the receiver, values, operation (EXP-R01). */
    private expectMatches(e: Expectation, values: Value[], x: Sent): boolean {
        return this.sameMessage(e, x) && this.sameValues(e, values, x) && (!e.operation || x.senders.includes(e.operation));
    }
    private sameMessage(e: Expectation, x: Sent): boolean {
        return x.source === e.sender.portPath && x.member === e.sender.member.name && x.kind === e.kind && e.targets.includes(x.target);
    }
    /** The values a message carries that an expectation compares: a request's in parameters, otherwise every value. */
    private expectedArgs(e: Expectation, x: Sent): Value[] {
        const m = e.sender.member;
        return m.kind === 'operation' ? x.args.filter((_, i) => m.parameters[i]?.direction !== 'out') : x.args;
    }
    private sameValues(e: Expectation, values: Value[], x: Sent): boolean {
        if (!values.length)
            return true;
        const args = this.expectedArgs(e, x);
        return values.every((v, i) => !!args[i] && binary('==', v, widen(args[i], e.valueTypes[i])).data === true);
    }
    /**
     * The message sent instead that a missed expectation names, the latest of the first kind found: in the window with the
     * expected values (another operation sent it), before the window and otherwise matching (sent too early), in the
     * window with other values, any other.
     */
    private nearest(e: Expectation, values: Value[], from: number): Sent | undefined {
        // The instant has ended, so the assignment it names is the canonical one (EXP-T01).
        this.finishGroup();
        const same = this.sent.filter(x => this.sameMessage(e, x)), inWindow = (x: Sent) => x.time >= from && !this.assignedInGroup(x);
        const full = (x: Sent) => this.sameValues(e, values, x) && (!e.operation || x.senders.includes(e.operation));
        // Of several, the one of the latest instant, and of that instant the first in key order, never the last offered.
        const latest = (xs: Sent[]) => xs.length ? xs.filter(x => x.time === xs.at(-1)!.time).reduce((p, q) => Interpreter.messageKey(q) < Interpreter.messageKey(p) ? q : p) : undefined;
        return latest(same.filter(x => inWindow(x) && this.sameValues(e, values, x))) ?? latest(same.filter(x => !inWindow(x) && full(x))) ?? latest(same.filter(inWindow)) ?? latest(same);
    }
    private nearMiss(e: Expectation, values: Value[], x: Sent, from: number): string {
        const shown = `${e.sender.portPath}.${x.member}(${this.expectedArgs(e, x).map(v => JSON.stringify(plain(v))).join(', ')})`;
        const handler = this.handlerTimes.at(-1) ?? 0;
        const early = handler >= this.actionTime && handler >= this.matchTime && handler > 0 ? 'in an instant before the receive handler started' : this.matchTime > this.actionTime ? 'in an instant before the message the previous expectation matched' : 'in an instant before the script\'s last send, call, wait or receive started';
        const why = this.assignedInGroup(x) ? 'and met an earlier expectation' : x.time < from ? early : !this.sameValues(e, values, x) ? 'with other values' : `from ${x.senders.map(op => op.name).join(', ') || 'no operation'}`;
        return `the nearest was ${shown} to ${x.target}, sent at ${x.time}ns ${why}`;
    }
    private respond(correlation: Correlation, response: Reply): void {
        if (correlation.state !== 'pending') {
            this.log('lateReply', correlation.route.id, { source: correlation.origin, correlation: correlation.id, terminal: correlation.state });
            return;
        }
        const request = (correlation as Correlation & {
            message?: Message;
        }).message;
        if (!request)
            return;
        try {
            this.offer({ ...request, id: this.id('m'), source: request.target, target: request.source, emitted: this.time, kind: 'reply', args: [], response, correlation, origin: correlation.origin });
        }
        catch (e) {
            if (!(e instanceof RuntimeFault))
                throw e;
            correlation.state = 'failed';
            this.resume(correlation.frame, { failure: 'transport' });
        }
    }
    /** The effective policy of a member route: member policy, else connection policy, else Default (WP6-R05). */
    private policyOf(route: Route, member: string): Policy { return route.members?.get(member) ?? route.policy; }
    /**
     * WP6-R01: one sample cell per port occurrence and sampled member, holding the member's initial value before any
     * startup work is released. consumed records whether the occurrence also owns the member's input (WP6-R04).
     */
    private initializeCells(c: Component, f: Frame): void {
        const owned = inputEndpoints(c.structure);
        for (const path of [...sampledMembers(c.structure)].sort()) {
            const [, member] = path.split('.'), ep = memberEndpoint(c.structure, path);
            if (!ep?.member.initial || !ep.member.type)
                continue;
            const type = typeKey(ep.member.type);
            // Every element of a sampled family member has its cell (PRT-S02).
            for (const element of portElements(ep.port))
                this.cells.set(`${c.path}.${element}.${member}`, { value: widen(this.sync(this.evaluate(ep.member.initial, f, new Map())), type), type, consumed: anyMatches(owned, `${element}.${member}`), offer: 0 });
        }
    }
    private offer(message: Message): void {
        // SCH-R03: a message carries its sender's happens-before context (a reply its server's, not its request's).
        message.cause = this.current ? this.happens.cause(this.current.flow, this.current.frame?.id ?? this.current.flow) : undefined;
        const { route } = message, policy = this.policyOf(route, message.member), key = JSON.stringify([route.id, message.source, message.target, message.member, message.kind === 'reply' ? 'reply' : 'input']);
        // A sampled member updates its cell at each delivery (WP6-R02); without a consuming owner it has no queue (WP6-R04).
        const cell = message.kind === 'attribute' ? this.cells.get(`${message.target}.${message.member}`) : undefined, queued = !cell || cell.consumed;
        let queue = this.queues.get(key);
        if (!queue && queued) {
            queue = [];
            this.queues.set(key, queue);
        }
        queue ??= [];
        const admit = (): boolean => {
            if (!queued)
                return true;
            if (message.kind === 'attribute') {
                if (queue.length)
                    this.log('replaceAttribute', route.id, { source: message.origin, count: queue.length });
                queue.length = 0;
            }
            else if (queue.length >= policy.capacity) {
                this.log('overflow', route.id, { source: message.origin, policy: policy.overflow, member: message.member });
                if (policy.overflow === 'reject')
                    throw new RuntimeFault('rejected');
                if (policy.overflow === 'dropNewest')
                    return false;
                queue.shift();
            }
            return true;
        };
        if (!admit())
            return;
        const offer = ++this.offers;
        const fault = this.options.faults.find(x => x.offer === offer);
        if (fault?.kind === 'transport')
            throw new RuntimeFault('transport');
        if (fault?.kind === 'drop' && policy.delivery !== 'atLeastOnce') {
            this.log('drop', route.id, { source: message.origin, message: message.id });
            return;
        }
        if (fault?.kind === 'drop' && policy.delivery === 'atLeastOnce') {
            this.log('drop', route.id, { source: message.origin, message: message.id, attempt: 1 });
            this.log('retry', route.id, { source: message.origin, message: message.id, attempt: 2 });
        }
        const copies = fault?.kind === 'duplicate' && policy.delivery !== 'atMostOnce' ? 2 : 1;
        for (let i = 0; i < copies; i++) {
            if (i && !admit())
                break;
            const m = i ? { ...message, id: this.id('m'), args: copy(message.args) } : message;
            if (queued)
                queue.push(m);
            // SCH-R03: two sends to one member of one port occurrence at one instant are taken in the order they came, and so
            // are two sends to two members that one waiting operation or case takes (inputPlace).
            if (queued && !i && m.kind !== 'reply' && this.current?.frame)
                this.happens.access(this.inputPlace(m.target, m.member), 'queue', this.who(this.current.frame), { activation: this.current.frame.id, access: 'send', source: m.origin });
            const latency = this.options.latencyNs + (fault?.delayNs ?? 0);
            if (policy.maxLatency !== undefined && latency > policy.maxLatency)
                throw new ContractViolation('MaxLatency');
            this.log('offer', route.id, { source: m.origin, message: m.id, member: m.member, correlation: m.correlation?.id, sourcePort: m.source, targetPort: m.target });
            if (this.expects && m.kind !== 'reply')
                this.sentOffer(m);
            this.at(this.time + latency, 2, () => {
                if (cell) {
                    // The delivery event updates the cell, whether or not an owner consumes the value, unless the value
                    // is older than maxAge at delivery; replacement in the owner's queue does not affect it (WP6-R02).
                    if (policy.maxAge !== undefined && this.time - m.emitted > policy.maxAge) {
                        if (queue!.includes(m))
                            queue!.splice(queue!.indexOf(m), 1);
                        this.log('discardAge', route.id, { source: m.origin, message: m.id });
                        return;
                    }
                    // A cell never goes back: a value offered before the one it holds, delivered later because of a
                    // fault delay, does not update it and is not a sample (WP6-R02). Copies of one offer all update it.
                    if (offer >= cell.offer) {
                        cell.value = widen(copy(m.args)[0], cell.type);
                        cell.offer = offer;
                        this.log('sample', `${m.target}.${m.member}`, { source: m.origin, message: m.id, targetPort: m.target, member: m.member, value: plain(cell.value) });
                        // SCH-R03: the update is a write of the cell after its send, by the flow of its connection's deliveries
                        // to this member, which keeps their order (a later offer never puts the cell back, WP6-R02).
                        const delivery = `delivery ${route.id}|${m.source}|${m.target}|${m.member}`, outer = this.current;
                        this.happens.instant(this.time);
                        this.happens.join(delivery, m.cause);
                        this.happens.step(delivery);
                        this.happens.access(`${m.target}.${m.member}`, 'portAttribute', { flow: delivery, root: delivery }, { activation: m.cause?.activation ?? delivery, access: 'write', source: m.origin });
                        this.current = { flow: delivery };
                        try {
                            // An update of a cell a waiting state reads wakes it, at this delivery event (SIF-R07).
                            this.cellUpdated(m);
                        }
                        finally {
                            this.current = outer;
                        }
                    }
                }
                if (!queue!.includes(m))
                    return;
                if (policy.maxAge !== undefined && this.time - m.emitted > policy.maxAge) {
                    queue!.splice(queue!.indexOf(m), 1);
                    this.log('discardAge', route.id, { source: m.origin, message: m.id });
                    return;
                }
                (m as Message & { ready: boolean }).ready = true;
                m.delivered = ++this.deliveries;
            }, undefined, this.deliveryKey(m));
        }
    }
    private consumeStateWaits(): void {
        const trees = new Set<Frame>();
        for (const f of this.frames) {
            const w = f.waiting;
            if (f.done || f.script || w?.kind !== 'receive' || !w.flow || w.periodic || !f.suspended)
                continue;
            const root = this.rootOf(f);
            if (root !== f || root.groups?.some(x => !x.done)) {
                if (!trees.has(root)) {
                    trees.add(root);
                    this.consumeTree(root);
                }
                continue;
            }
            const m = this.nextNamed(f, w.flow.named);
            if (m)
                this.resume(f, { input: m });
            else if (f.wakePending)
                this.resume(f, { wake: true, pending: true });
        }
    }
    private consume(): void {
        // SIF-R05, SIF-R06: a waiting state takes the first-delivered message of a member it names, which makes a look; input
        // of an owned member it does not name is dropped until then. A pending wake with no named message makes a look with
        // nothing present (SIF-R07). A busy machine leaves its input queued.
        // Until the first state wait, only regular queue delivery below can resume a flow.
        if (this.hasStateWaits) this.consumeStateWaits();
        for (const queue of this.queues.values()) {
            while (queue.length) {
                const m = queue[0];
                if (!(m as Message & {
                    ready?: boolean;
                }).ready)
                    break;
                if (this.policyOf(m.route, m.member).maxAge !== undefined && this.time - m.emitted > this.policyOf(m.route, m.member).maxAge!) {
                    queue.shift();
                    this.log('discardAge', m.route.id, { source: m.origin, message: m.id });
                    continue;
                }
                const remove = () => { queue.shift(); this.log('deliver', m.route.id, { source: m.origin, message: m.id, correlation: m.correlation?.id, targetPort: m.target }); };
                if (m.kind === 'reply') {
                    remove();
                    const c = m.correlation!;
                    if (c.state !== 'pending') {
                        this.log('lateReply', m.route.id, { source: c.origin, correlation: c.id, terminal: c.state });
                        continue;
                    }
                    c.state = m.response?.failure ? 'failed' : 'succeeded';
                    this.log('reply', m.route.id, { source: c.origin, correlation: c.id, state: c.state });
                    this.happens.instant(this.time);
                    this.happens.join(c.frame.id, m.cause);
                    this.resume(c.frame, m.response, m.cause?.time === this.time ? m.cause.activation : undefined);
                    continue;
                }
                const destination = this.ports.get(m.target);
                if (!destination) {
                    remove();
                    continue;
                }
                const { c } = destination, endpointName = `${destination.local}.${m.member}`, ep = memberEndpoint(c.structure, endpointName)!;
                if (ep) {
                    const types = ep.member.kind === 'attribute' ? [typeKey(ep.member.type)] : ep.member.parameters.map(p => typeKey(p.type));
                    m.args = m.args.map((v, i) => m.kind === 'request' && ep.member.parameters[i]?.direction === 'out' ? this.zero(types[i]) : widen(v, types[i]));
                }
                if (m.kind === 'request' && m.correlation) {
                    if (m.correlation.state !== 'pending') {
                        remove();
                        continue;
                    }
                    (m.correlation as Correlation & {
                        message: Message;
                    }).message = m;
                }
                const entry = schedule(c.structure).find(e => e.kind === 'receive' && !!e.endpoint && endpointMatches(e.endpoint, endpointName));
                if (entry) {
                    remove();
                    this.release(c, entry, m);
                    continue;
                }
                const waiting = this.findFrame(f => !f.done && f.waiting?.kind === 'receive' && f.waiting.branches.some(b => this.listens(f, b, c, endpointName, m.kind)));
                if (waiting && waiting.waiting?.kind === 'receive') {
                    remove();
                    const branch = waiting.waiting.branches.find(b => this.listens(waiting, b, c, endpointName, m.kind))!;
                    this.resume(waiting, { input: { ...m, member: endpointName }, branch });
                    continue;
                }
                const flowOwner = this.flowOwner(c, endpointName);
                if (flowOwner) {
                    // Kept while the machine runs, for its next waiting state to decide; discarded after it completed (SIF-R06, SIF-R13).
                    // A periodic machine lives as long as its occurrence: its input waits for its next release, also before its
                    // first release and after it reached its end (SIF-R06); after it failed, its input is discarded like a failed waiting machine's (SIF-R17).
                    if (this.findFrame(x => x.c === c && x.op === flowOwner && !x.done) || schedule(c.structure).some(e => e.kind === 'every' && e.operation === flowOwner.name) && !this.periodicMachines.get(`${c.path}.${flowOwner.name}`)?.done)
                        break;
                    remove();
                    this.log('discardInput', endpointName, { source: m.origin, reason: 'inactiveOwner' });
                    continue;
                }
                break;
            }
        }
    }
}
