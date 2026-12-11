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
 * of the instant, so its readiness is the empty clock, before every other. Where two activations X and Y compete, X's
 * segment happens before Y's when X is ready no later than Y (its readiness is before or equal to Y's) and comes first in
 * the scan (WP8-R01: by key on a Task, else by release): for the lock of one occurrence, and for a Core that Y takes free.
 * A preemptor that its holder's own segment made ready runs between two fixed statements of the holder (SCH-R02): the
 * holder's continuation happens after it.
 *
 * Places: an attribute of an occurrence (reads and writes), the input of a member at a port occurrence (two sends), and a
 * sample cell (its update at delivery and the first read of a segment). Two parts of one activation on a Task are never
 * paired: they run one at a time in a fixed order (SCH-R04).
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

type Clock = Map<string, number>;
/** The happens-before context of a send: the sender's clock at that instant. */
export type OrderCause = { time: number; clock: Clock; activation: string };
/** Who accesses: the flow, its activation's root (for parts) and its Core when it runs on a Task. */
export type OrderFlow = { flow: string; root: string; core?: string };
/** A segment that held a Core at this instant: what it was ready after, and every step its flows made. */
export type OrderSegment = { readiness: Clock | undefined; clock: Clock; before: (other: unknown) => boolean; owner: unknown };
type Access = OrderFlow & { n: number; info: OrderAccess };

const merge = (into: Clock, from: Clock | undefined): void => {
    if (from)
        for (const [k, v] of from)
            if ((into.get(k) ?? 0) < v)
                into.set(k, v);
};

export class OrderTracker {
    private time = Number.NaN;
    private clocks = new Map<string, Clock>();
    private places = new Map<string, Access[]>();
    private cores = new Map<string, OrderSegment[]>();
    private keys = new Set<string>();
    readonly found: OrderDependence[] = [];
    omitted = 0;

    /** Starts a new instant when time moved: accesses at different instants are ordered by time. */
    instant(time: number): void {
        if (time === this.time)
            return;
        this.time = time;
        this.clocks.clear();
        this.places.clear();
        this.cores.clear();
    }
    private clock(flow: string): Clock {
        let c = this.clocks.get(flow);
        if (!c)
            this.clocks.set(flow, c = new Map());
        return c;
    }
    /** A step of a flow begins. */
    step(flow: string): void {
        const c = this.clock(flow);
        c.set(flow, (c.get(flow) ?? 0) + 1);
    }
    /** A segment left its Core (it waits or ends). */
    leaveCore(core: string, segment: OrderSegment): void {
        const list = this.cores.get(core) ?? [];
        list.push(segment);
        this.cores.set(core, list);
    }
    /**
     * flow takes a free Core for its activation (flows): they happen after every segment of this instant on that Core that
     * comes first in the scan (before(owner)) and was ready no later than flow could take it (its clock: what it comes
     * after); while such a segment ran, flow could not have taken the Core before it.
     */
    takeCore(core: string, flow: string, flows: readonly string[], owner: unknown): void {
        // What the taking flow is known to come after grows with each segment it comes after: repeat until none is added.
        const done = new Set<OrderSegment>();
        for (let added = true; added;) {
            added = false;
            for (const segment of this.cores.get(core) ?? [])
                if (!done.has(segment) && segment.owner !== owner && segment.before(owner) && OrderTracker.readyBefore(segment.readiness, this.clock(flow))) {
                    done.add(segment);
                    added = true;
                    for (const f of new Set([flow, ...flows]))
                        merge(this.clock(f), segment.clock);
                }
        }
    }
    /** The cause a send carries: the sender's clock now. */
    cause(flow: string, activation: string): OrderCause {
        return { time: this.time, clock: new Map(this.clock(flow)), activation };
    }
    /** The flow's clock now (a copy), for the readiness of an activation. */
    snapshot(flow: string): Clock {
        return new Map(this.clock(flow));
    }
    /** The clock of several flows together (an activation and its parts). */
    snapshotAll(flows: readonly string[]): Clock {
        const out: Clock = new Map();
        for (const flow of flows)
            merge(out, this.clocks.get(flow));
        return out;
    }
    /** What a cause of this instant happened after, the flow happens after too. */
    join(flow: string, cause: OrderCause | undefined): void {
        if (cause && cause.time === this.time)
            merge(this.clock(flow), cause.clock);
    }
    /** flow happens after everything from has done at this instant. */
    joinFlow(flow: string, from: string): void {
        if (flow !== from && this.clocks.has(from))
            merge(this.clock(flow), this.clocks.get(from));
    }
    joinClock(flow: string, clock: Clock | undefined): void {
        merge(this.clock(flow), clock);
    }
    /** Whether readiness a is no later than readiness b: empty (ready by time), or before or equal to b. */
    static readyBefore(a: Clock | undefined, b: Clock | undefined): boolean {
        if (!a?.size)
            return true;
        for (const [k, v] of a)
            if ((b?.get(k) ?? 0) < v)
                return false;
        return true;
    }
    /** Records an access and every order dependence it makes with an earlier access of this instant. */
    access(place: string, kind: OrderPlaceKind, who: OrderFlow, info: OrderAccess): void {
        const list = this.places.get(place) ?? [];
        this.places.set(place, list);
        const clock = this.clock(who.flow), n = clock.get(who.flow) ?? 0;
        for (const b of list) {
            if (b.flow === who.flow || b.info.access === 'read' && info.access === 'read')
                continue;
            // Two parts of one activation on a Task run one at a time in a fixed order (SCH-R04).
            if (who.core && b.core === who.core && b.root === who.root)
                continue;
            // b happened before this access.
            if ((clock.get(b.flow) ?? 0) >= b.n)
                continue;
            this.report(place, kind, b.info, info);
        }
        const same = list.find(x => x.flow === who.flow && x.info.access === info.access && x.info.source === info.source);
        if (same)
            same.n = n;
        else
            list.push({ ...who, n, info });
    }
    private report(place: string, kind: OrderPlaceKind, first: OrderAccess, second: OrderAccess): void {
        // One record per place and statement pair (in either order).
        const key = `${place}\u0000${[first.source ?? first.activation, second.source ?? second.activation].sort().join('\u0000')}`;
        if (this.keys.has(key))
            return;
        this.keys.add(key);
        if (this.found.length < ORDER_DEPENDENCE_BOUND)
            this.found.push({ place, kind, timeNs: this.time, first: { ...first }, second: { ...second } });
        else
            this.omitted++;
    }
}
