/**
 * SCH-R03 (swa.ml 0.5, ADR 0031): the order dependences of a run. Within one instant the language leaves the order of the
 * steps of different flows open, except where one happens before the other; the reference simulator runs one admissible
 * order. An order dependence is a pair of accesses at one instant to one place, by two flows, at least one a write, that
 * no happens-before relation orders: another admissible order runs them the other way round, so the result may depend on
 * that order. The list is a result, never a verdict: it changes no outcome, status or exit code, and an empty list is no
 * proof that the result is order-independent (only the places below are watched, and see the Core rule).
 *
 * Happens-before within an instant is tracked with one vector clock per flow (an activation's frame or a part's), reset at
 * every instant: a flow's steps in program order; a send before what its message causes (a release, an input taken, a
 * reply, a sample-cell update and the wake it makes); a fork before its parts and a part's end before its owner goes on;
 * a segment's unlock before the looks its writes wake (SIF-R07); a completed activation before its after successors.
 * Everything due by time at an instant (releases, wait and timeout ends, deliveries sent earlier) is ready before any step
 * of the instant, so its readiness is the empty clock, before every other. Where two activations X and Y compete for the
 * lock of one occurrence or for a Core that Y takes free, X's segment happens before the flow of Y that takes it (not Y's
 * other parts) when Y became ready after a step of that segment and cannot preempt X (X held what Y needs when Y became
 * ready), or when X was ready no later than Y could take it and the scan of WP8-R01 puts X first by a rule: X's key comes strictly first (priority, Task before unplaced, in-task
 * position), or the keys are equal and X was released at an earlier instant or its release happens before Y's. Two
 * releases of one instant that nothing orders (two releases by time) are in the reference run's insertion order only, so
 * they order nothing here. A segment in which parts of the activation ran orders nothing: where it ends depends on when
 * the parts wait. A preemptor that a step of its holder's own flow made ready while it held the Core runs between two
 * fixed statements of the holder (SCH-R02): the holder's continuation happens after it. A preemptor made ready otherwise
 * (by a flow on another Core, or by time) orders nothing after it.
 *
 * Places: an attribute of an occurrence (reads and writes by its activations, and reads by a case script), the input of
 * a member at a port occurrence (two sends), the input of an operation or case script that takes members by its states'
 * event lines or by receive statements (two sends to members it takes; it takes the first delivered), and a sample cell (its update at delivery and the first read of a segment). Two parts of one activation on a Task are
 * never paired: they run one at a time in a fixed order (SCH-R04).
 *
 * The analysis is bounded in work, not only in output: past WORK_PER_INSTANT units in one instant it stops for the rest of
 * that instant, and past WORK_PER_RUN units for the rest of the run (`limit`), so a zero-time loop that runs to the step
 * limit costs no more than the run itself. Work counts the clock entries merged, compared and copied and the accesses
 * compared.
 */
export type OrderPlaceKind = 'attribute' | 'queue' | 'portAttribute';
export interface OrderAccess {
    /** The activation (or part) that accessed the place. */
    activation: string;
    access: 'read' | 'write' | 'send';
    /** The statement identity of the access. */
    source?: string;
}
export interface OrderDependence {
    place: string;
    kind: OrderPlaceKind;
    timeNs: number;
    /** The access that ran first in the reference order, then the one that ran second. */
    first: OrderAccess;
    second: OrderAccess;
}
/** At most this many order dependences are listed; the rest are counted (orderDependencesOmitted). */
export const ORDER_DEPENDENCE_BOUND = 100;
/** The work of the analysis in one instant and in one run, past which it stops (OrderTracker.limit). */
export const WORK_PER_INSTANT = 2_000_000;
export const WORK_PER_RUN = 20_000_000;
/** Where the analysis stopped: the first instant it was cut at, how many instants were cut, and whether the run's work ran out. */
export interface OrderLimit {
    timeNs: number;
    instants: number;
    run: boolean;
}

type Clock = Map<string, number>;
/** The happens-before context of a send: the sender's clock at that instant. */
export type OrderCause = { time: number; clock: Clock; activation: string };
/** Who accesses: the flow, its activation's root (for parts) and its Core when it runs on a Task. */
export type OrderFlow = { flow: string; root: string; core?: string };
/**
 * A segment that held a Core or a lock at this instant: the activation (its flow id; its parts' ids start with it and a
 * dot), what it was ready after, the clock of its flows when it took what it held and when it gave it back, whether the
 * scan of WP8-R01 puts it before another holder by a rule, and whether it keeps what it holds against that one (no
 * preemption).
 */
export type OrderSegment = { activation: string; readiness: Clock | undefined; start: Clock; clock: Clock; before: (other: unknown) => boolean; keeps: (other: unknown) => boolean; owner: unknown; parted?: boolean };
type Access = OrderFlow & { n: number; info: OrderAccess };


export class OrderTracker {
    private time = Number.NaN;
    private clocks = new Map<string, Clock>();
    private places = new Map<string, Access[]>();
    /** The segments that held each Core or lock (by resource name) at this instant, in the order they gave it back. */
    private held = new Map<string, OrderSegment[]>();
    private keys = new Set<string>();
    /** The instant of each readiness snapshot: a readiness of an earlier instant is ready by time now. */
    private stamps = new WeakMap<Clock, number>();
    readonly found: OrderDependence[] = [];
    omitted = 0;
    /** Where the analysis stopped (see WORK_PER_INSTANT), or undefined when it covered the whole run. */
    limit?: OrderLimit;
    private work = 0;
    private instantWork = 0;
    /** True while the analysis is stopped: for the rest of this instant, or of the run. */
    private off = false;
    constructor(private readonly perInstant = WORK_PER_INSTANT, private readonly perRun = WORK_PER_RUN) { }

    /** Starts a new instant when time moved: accesses at different instants are ordered by time. */
    instant(time: number): void {
        if (time === this.time)
            return;
        this.time = time;
        this.clocks.clear();
        this.places.clear();
        this.held.clear();
        this.instantWork = 0;
        this.off = !!this.limit?.run;
    }
    /** Counts work; past a bound the analysis stops for the rest of the instant or of the run. */
    private spend(n: number): void {
        this.work += n;
        this.instantWork += n;
        if (this.off || this.instantWork <= this.perInstant && this.work <= this.perRun)
            return;
        this.off = true;
        this.limit ??= { timeNs: this.time, instants: 0, run: false };
        this.limit.instants++;
        this.limit.run ||= this.work > this.perRun;
        this.clocks.clear();
        this.places.clear();
        this.held.clear();
    }
    private merge(into: Clock, from: Clock | undefined): void {
        if (!from)
            return;
        this.spend(from.size);
        for (const [k, v] of from)
            if ((into.get(k) ?? 0) < v)
                into.set(k, v);
    }
    private clock(flow: string): Clock {
        let c = this.clocks.get(flow);
        if (!c)
            this.clocks.set(flow, c = new Map());
        return c;
    }
    /** A step of a flow begins. */
    step(flow: string): void {
        if (this.off)
            return;
        const c = this.clock(flow);
        c.set(flow, (c.get(flow) ?? 0) + 1);
    }
    /** A segment gave back what it held (a Core or a lock, named by resource): it waits or ends. */
    leave(resource: string, segment: OrderSegment): void {
        if (this.off)
            return;
        const list = this.held.get(resource) ?? [];
        list.push(segment);
        this.held.set(resource, list);
    }
    /**
     * Whether a segment happens before a flow that takes what the segment held (its Core or its lock), with the flow's clock
     * now: the flow became ready after a step of the segment and cannot take it from the segment, or the segment was ready
     * no later than the flow and the scan of WP8-R01 puts it first by a rule (segment.before). A segment in which parts of the activation ran orders nothing:
     * where it ends depends on when its parts wait, which another order may change.
     */
    private holdsBefore(segment: OrderSegment, clock: Clock, owner: unknown): boolean {
        if (segment.owner === owner)
            return false;
        if (segment.parted === undefined) {
            this.spend(segment.clock.size);
            const prefix = `${segment.activation}.`;
            segment.parted = [...segment.clock].some(([k, v]) => k.startsWith(prefix) && v > (segment.start.get(k) ?? 0));
        }
        if (segment.parted)
            return false;
        const at = segment.start.get(segment.activation) ?? 0;
        if (segment.keeps(owner) && (clock.get(segment.activation) ?? 0) > at)
            return true;
        return segment.before(owner) && this.readyBefore(segment.readiness, clock);
    }
    /**
     * flow takes a Core or a lock (resource): it happens after every segment of this instant that held it and that
     * holdsBefore says it comes after; while such a segment held it, flow could not have taken it. Only the taking flow:
     * another flow of its activation that runs in the same hold may have become ready on its own (review A).
     */
    take(resource: string, flow: string, owner: unknown): void {
        if (this.off)
            return;
        // Latest first: a segment the flow comes after carries what the segments it came after carried, so the flow knows
        // their last step already and they add nothing. What the flow comes after grows with each segment it comes after,
        // so a pass that added one is followed by another, until none is added.
        const segments = this.held.get(resource);
        if (!segments?.length) return;
        const clock = this.clock(flow), open = new Set(segments);
        for (let added = true; added && open.size && !this.off;) {
            added = false;
            for (let k = segments.length - 1; k >= 0 && !this.off; k--) {
                const segment = segments[k];
                if (!open.has(segment))
                    continue;
                this.spend(1);
                if ((clock.get(segment.activation) ?? 0) >= (segment.clock.get(segment.activation) ?? 0) && segment.clock.has(segment.activation)) {
                    open.delete(segment);
                    continue;
                }
                if (!this.holdsBefore(segment, clock, owner))
                    continue;
                open.delete(segment);
                added = true;
                this.merge(clock, segment.clock);
            }
        }
    }
    /** The cause a send carries: the sender's clock now. */
    cause(flow: string, activation: string): OrderCause {
        return { time: this.time, clock: this.snapshot(flow), activation };
    }
    /** The flow's clock now (a copy), for the readiness of an activation; it stands for this instant only. */
    snapshot(flow: string): Clock {
        if (this.off)
            return new Map();
        const c = this.clock(flow);
        this.spend(c.size);
        const copy = new Map(c);
        this.stamps.set(copy, this.time);
        return copy;
    }
    /** The clock of several flows together (an activation and its parts). */
    snapshotAll(flows: readonly string[]): Clock {
        const out: Clock = new Map();
        if (!this.off)
            for (const flow of flows)
                this.merge(out, this.clocks.get(flow));
        return out;
    }
    /** What a cause of this instant happened after, the flow happens after too. */
    join(flow: string, cause: OrderCause | undefined): void {
        if (!this.off && cause && cause.time === this.time)
            this.merge(this.clock(flow), cause.clock);
    }
    /** flow happens after everything from has done at this instant. */
    joinFlow(flow: string, from: string): void {
        if (!this.off && flow !== from && this.clocks.has(from))
            this.merge(this.clock(flow), this.clocks.get(from));
    }
    joinClock(flow: string, clock: Clock | undefined): void {
        if (!this.off)
            this.merge(this.clock(flow), clock);
    }
    /**
     * Whether readiness a is no later than clock b: empty or of an earlier instant (ready by time, before every step of this
     * instant), or before or equal to b.
     */
    readyBefore(a: Clock | undefined, b: Clock | undefined): boolean {
        if (!a?.size || this.stamps.get(a) !== this.time)
            return true;
        this.spend(a.size);
        for (const [k, v] of a)
            if ((b?.get(k) ?? 0) < v)
                return false;
        return true;
    }
    /** Records an access and every order dependence it makes with an earlier access of this instant. */
    access(place: string, kind: OrderPlaceKind, who: OrderFlow, info: OrderAccess): void {
        if (this.off)
            return;
        // A sampled member's queue and value cell share a path and have independent access histories.
        const id = kind + '\u0000' + place;
        const list = this.places.get(id) ?? [];
        if (!list.length) this.places.set(id, list);
        const clock = this.clock(who.flow), n = clock.get(who.flow) ?? 0;
        this.spend(list.length);
        let same: Access | undefined;
        for (const b of list) {
            if (b.flow === who.flow) {
                if (b.info.access === info.access && b.info.source === info.source) same = b;
                continue;
            }
            if (b.info.access === 'read' && info.access === 'read')
                continue;
            // Two parts of one activation on a Task run one at a time in a fixed order (SCH-R04).
            if (who.core && b.core === who.core && b.root === who.root)
                continue;
            // b happened before this access.
            if ((clock.get(b.flow) ?? 0) >= b.n)
                continue;
            this.report(place, kind, b.info, info);
        }
        if (same)
            same.n = n;
        else
            list.push({ ...who, n, info });
    }
    private report(place: string, kind: OrderPlaceKind, first: OrderAccess, second: OrderAccess): void {
        // One record per place and statement pair (in either order).
        const key = `${kind}\u0000${place}\u0000${[first.source ?? first.activation, second.source ?? second.activation].sort().join('\u0000')}`;
        if (this.keys.has(key))
            return;
        this.keys.add(key);
        if (this.found.length < ORDER_DEPENDENCE_BOUND)
            this.found.push({ place, kind, timeNs: this.time, first: { ...first }, second: { ...second } });
        else
            this.omitted++;
    }
}
