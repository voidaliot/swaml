# 2. Ports and communication

Normative chapter of [swa.ml 0.4](../LANGUAGE_SPECIFICATION.md).

## 2.1 Directed port members

A port def owns named provides/requires attribute, event and operation members. An attribute carries one typed value, an event has copied in parameters, and an operation has in/out parameters and an optional returns result; without returns it has no result. From 0.4 no member is marked idempotent (KWR-S04). Interfaces, interface kinds, versions, roles and separate signals do not exist.

A component uses port p: Definition; or an inline port body. From 0.5 a port written with a definition may have a count, port lower: Link[2];, which makes it a port family of separate element ports (section 2.3, PRT-S01). reversed flips every member direction. optional is a prefix that waives that port's closure requirement; it does not waive required ports elsewhere on a forwarding chain. A provided attribute/event is emitted by this side; a provided operation is implemented by this side. Requires means the opposite.

Every provided attribute/event MUST have syntactic operation emission provenance. Every required event and provided operation, and every required attribute that is not sampled (section 2.6), MUST have exactly one owner: a schedule entry, the event lines of one operation with states (chapter 3.6), or one receive statement (0.4 has no interrupt regions, KWR-G01). Several event lines on the member in that one operation, in one state or in several, are one owner. A sampled required attribute has zero or one consuming owner; sampling is not ownership. A forwarded boundary is never also locally handled or emitted. An interface-only component (section 1.2) is exempt from these provenance and owner rules.

| ID | Rule |
| --- | --- |
| WP6-S02 | **Initial value.** An attribute member may declare an initial value, `provides attribute ajar: bool = false;` (grammar WP6-G01). The expression is pure (SW2006) and assignable to the member type (SW2002), with the attribute-initializer messages (WP6-D04); it is checked once where the member is declared. Event and operation members have none (grammar). |
| WP6-S03 | **Mandatory when sampled.** A member is sampled only when its declaration in the sampling port's definition, the one the port has in the executing occurrence after redefinition, has an initial value (WP6-S01), so a read of a member without one keeps its 2.2 diagnostics. A port redefinition (`redefines port`, in a specialization or a usage) that removes the initial value of a member that inherited behaviour samples is SW2004 `Sampled attribute {member} of {portDefinition} needs an initial value: inherited {operation} samples {port}.{member}.` at the redefinition, and one that changes its type (which a forwarding-compatible redefinition may widen) is SW2004 `… must keep type {type}: …` (WP6-D02), because the inherited read was typed with the base's member; a redefinition may change the value, and the cell then starts with the value of the port the occurrence has. The provider side's initial value, if any, has no runtime meaning in 3.2. |
| WP6-S04 | **Ownership.** A sampled required attribute has zero or one consuming owner; sampling is not ownership. Two owners keep the SW2005 message `{port}.{member} needs exactly one input owner.`; a sampled member with no owner is not reported (WP6-D03). A member is sampled by a component when one of its executables or schedule-entry arguments contains a sampled read of it (`sampledMembers`). |

All input stimuli, including operator/test drivers, are ordinary typed emissions from validated source operations or case scripts through routes; a case script emits only at the ports of its associated interface-only occurrences. Hidden harness releases and destination injection are forbidden. An unconnected optional request fails unavailable. An optional unconnected event/attribute emission has no recipient and remains observable.

## 2.2 Structural compatibility

Connection compares names independently of declaration order or port-definition identity. Every requires member on either side has a provides member of the same name and kind on the peer. Extra provides are permitted. For attribute/event delivery the provided payload is assignable to the required payload. For operation in parameters the required type is assignable to the provided type; out parameters reverse this variance. The provided result is assignable to the required result. Directions and parameter arity agree. Records and enums are nominal; numeric widening is permitted. Every missing/mismatched member produces an individual diagnostic.

Forwarding compares a boundary and immediate child's port in the same direction. The child supplies every boundary member with preserved direction and compatible payload/signature. Child requirements cannot be lost at the boundary. This aliases identities rather than generating messages.

## 2.3 Connectors and closure

connect (a, b); joins owned ports or ports of immediate children. A child with multiplicity requires a literal index. Name and policy are optional: connect link: Reliable (a, b);. Endpoints are unordered.

| ID | Rule |
| --- | --- |
| WP6-S05 | **Member policies.** A connection may end in a body of member policies instead of `;` (grammar WP6-G02), `connect bodyCan: Cyclic (bcm.bus, dcu.canBus) { crash: CanEvent; }`. Each names a member present, by name, in both connected ports, and so routed by this connection, at most once per connection. A body on a derived forwarding is an error. Package connections may carry member policies. All are SW2004 (WP6-D06): `Member policies are not allowed on forwarding {connection}.`, `{member} is not a member of both ports of {connection}.`, `{member} has two policies in {connection}.`, where `{connection}` is the connection's name or `connect ({source}, {target})`. [Example 49](../../examples/49-body-can-member-policies.swaml) queues event frames and keeps only the newest cyclic frame on one connection. |
| WP6-S06 | **Redefinition.** `redefines connect` replaces the whole inherited connection, including all its member policies; nothing is merged. |

A connect may also be a package member. Each end of a package connection is occurrence.port, where occurrence is a top-level component occurrence declared in the same package; a nested path, a definition or an imported occurrence is an error (SW2004). A package connection is always a connection, never forwarding, and follows the same compatibility, duplicate and policy rules. It cannot redefine.

Boundary-to-child endpoints derive forwarding when same-direction compatibility holds. Forwarding has no queue or policy; a policy is an error. Each boundary and child port is forwarded at most once. Other endpoints derive a connection using opposite-direction compatibility. Invalid endpoints report the applicable compatibility failures. Self connections and duplicate endpoint pairs, including duplicates after forwarding resolution, are errors.

Closure is checked per package. Every nonoptional port of every occurrence of the package's top-level occurrences MUST resolve through any forwarding aliases to a connection: inside its component as before or, for a port of a top-level occurrence, through package connections. Closure inside a component is unchanged. A required attribute or operation has exactly one peer after forwarding. Event-only required ports permit multiple peers. A connector owns its queue identities per expanded occurrence, direction and member; sharing a named policy never shares queues. Distinct connections remain independent under fanout. Partial fanout effects committed before a failed offer remain committed.

### Port families (0.5)

A port may have a count, as a part has one ([ADR 0032](../decisions/0032-port-counts.md), issue #84). Each element of a port family is a port of its own, so a component that talks to every element of a part family has one port per element without writing one, and one `connect` joins them element to element ([example 66](../../examples/66-port-families.swaml)):

```swaml
package Channels {
  port def Link {
    provides event frame(seq: uint);
    requires event ack(seq: uint);
  }
  component def Adapter {
    port lower: Link;
    attribute seq: uint = 0;
    operation transmit() {
      seq = seq + 1;
      send lower.frame(seq);
    }
    operation confirmed(n: uint) {
    }
    schedule {
      on every 10ms transmit();
      on receive lower.ack(n) confirmed(n);
    }
  }
  component def Hub {
    reversed port lower: Link[2];
    attribute frames: uint[2] = [0, 0];
    operation take(channel: uint, seq: uint) {
      frames[channel] = frames[channel] + 1;
      send lower[channel].ack(seq);
    }
    schedule {
      on receive lower[k].frame(seq) take(k, seq);
    }
  }
  component Station {
    component channels: Adapter[2];
    component hub: Hub;
    connect radio (channels.lower, hub.lower);
  }
}
```

| ID | Rule |
| --- | --- |
| PRT-S01 | **Count.** `port p: D[n];` declares a port family of n element ports, also with `redefines`, `optional` and `reversed`, in a definition, a part or an instance; a boundary port may be a family. The count is a positive literal, as a part's (a count that is not a positive safe integer is SW2004, and one above the reference validation limit of 10000 ports is SW2013 `The count of port {port} exceeds the reference validation limit of 10000 ports (PRT-S01).`, as expanded occurrences have one; an expanded top-level occurrence whose port families have more than 100000 elements in all, counted over its expanded parts, is SW2013 `Expanded root exceeds the reference validation limit of 100000 port family elements (PRT-S01).` at the occurrence and is not expanded). A port written with a body takes none (grammar). |
| PRT-S02 | **Elements.** `p[0]` to `p[n-1]` are separate ports of every occurrence: each has its own connections, routes, queues, sample cells (WP6-R01), owners, closure and peer rule (a port that requires attributes or operations needs one peer, per element). `optional` makes every element optional and `reversed` reverses every element. The family name alone names no port. So a boundary family may forward some elements and sample others: sampling an element that is forwarded is SW2005 `{port}.{member} cannot be sampled: {port}[i] is a forwarded boundary.` (WP6-S08), also for a name index whose family has a forwarded element, since the name may select it. |
| PRT-S03 | **Structure names an element by a literal.** A connection end, of a component or of a package, names an element as a part family member is named: `hub.lower[1]`, `lower[0]`, `channels[0].lower`, `radio.lower[1]`. An index on a single port, an index outside the count and a name as index are SW2002 (PRT-D01, PRT-D02). |
| PRT-S04 | **Whole ends.** A connection end written without the index of one family stands for every element of it in index order: a port family (`hub.lower`) or the port of a part family (`channels.lower`). An end that leaves out the index of both a part family and a port family is an error (PRT-D03). Two whole ends of the same count join element i to element i; a whole end and a single port join every element to that port; whole ends of different counts are an error (PRT-D04), with no default pairing and no every-to-every. Each joined pair is a connection, or a forwarding, of its own under every rule of this section: compatibility, policies and member policies, duplicates, a port forwarded at most once, the peer rule and closure. So a whole family forwarded to a single port forwards that port more than once (SW2004). A finding of one pair of several names the pair's two ends after the connection (PRT-D05); a compatibility finding shared by every pair is reported once. |
| PRT-S05 | **Identities.** A port element is `occurrence.port[i]` wherever a port has an identity: sample cells, run and trace port fields, the projection and diagram keys (PRT-T01, PRT-M01). Each joined pair of a connection of whole ends is a route whose identity is the connection's own followed by the element index of the family end, `radio[1]`, `@connect2[0]`, `@package1[1]`; a connection between two single ports, the only kind 0.4 has, keeps its 0.4 identity. A binding file (`swaml-binding/1`) names element routes the same way, without a schema change (WP8-M03). |
| PRT-S06 | **Behaviour names an element.** A send, a request and a sampled read at a family name the element, `send lower[0].frame(f);`, `lower[k].read()`, `lower[k].rssi`, by a literal or by a name of a visible integral local, parameter or binding; an expression is written into a local first, so an endpoint stays a path (PRT-D07). A literal outside the count is SW2002 (PRT-D02). The family name without an index is an error in every behaviour position (PRT-D06): a send to every element is a loop that says so. |
| PRT-S07 | **Inputs bind the index.** In an input position, a schedule `on receive`, a receive branch or a state's event line, the index is a literal, for one element, or a name, for every element: `on receive lower[k].frame(f) take(k, f);` binds `k`, a read-only `uint`, to the index of the element the message came through, as the trigger binds `f` to a value. The name is always a new binding: a name already visible there, an attribute, a constant, a parameter, a local or a binding of the same trigger, is an error (PRT-D08), never a filter by its value and never a shadow. Triggers that differ only in the name of a bound index are the same trigger (WP4-S07). |
| PRT-S08 | **Owners and emissions per element.** An input with a bound index owns its member on every element, one with a literal on that element; every element member still needs exactly one owner (chapter 2.1), so `on receive lower[k].frame(f)` and `on receive lower[0].frame(f)` in one component are two owners of `lower[0].frame` (SW2005). A send with a literal emits on that element and a send with a name on every element, for the emission provenance rule of chapter 2.1. |
| PRT-S09 | **Redefinition keeps the count.** A `redefines port` with another count, or with a count where the inherited port has none, or none where it has one, is the redefinition error SW2003 `Redefinition of {name} must preserve category, signature and type.`: inherited behaviour names the elements. |
| PRT-S10 | **Case scripts.** A case script sends at, calls and receives from an element of an actor's port family by the same rules, `send panel.keys[1].press();`, `on receive panel.lamps[k].show(v) { … }`, and an expectation names an element of a subject part's port by a literal (EXP-S02). |
| PRT-R01 | **An index read at run time.** A name index of a send, request or sampled read is read when the statement runs; a value outside the count is the runtime failure `Bounds`, as for an array place (WP1-R04), and nothing is sent or read. |
| PRT-R02 | **Bound index.** A message delivered to an element of a family whose input binds the index binds it to that element's index for the activation, branch or line it starts, with its values. |
| PRT-R03 | **Routes per pair.** Every joined pair of a connection of whole ends has its own queues under the effective policy of each member route (WP6-R05); fanout from a single port to a whole family end follows route order, element 0 first. |

Nothing changes for 0.4 sources: a count after a port, an index on a port, a connection end without the index of a part family, and an index in a trigger, an endpoint or a call path to a port were all errors in 0.4, and port and route identities change only for port families and connections of whole ends.

## 2.4 Versioned policies and queues

A named qos def is typed by Swaml::Qos::Policy and supplies complete valid delivery, ordering, capacity, overflow and requestTimeout fields, plus optional maxLatency/maxAge. Values use the typed Delivery, Ordering and Overflow enums. Member policies select a named policy per member; inline policies and field overrides do not exist. Each effective use is checked, including inherited connections.

| ID | Rule |
| --- | --- |
| WP6-S07 | **Effective policy of a member route.** The effective policy of a member route is its member policy, else the connection policy, else `Swaml::Qos::Default` (`memberQos` in `semantic.ts`). Every completeness check (SW2013) applies per member route (WP6-D07). Up to 3.2 an `atLeastOnce` member policy also needed an idempotent provided operation, and a member policy that was not `atLeastOnce` lifted that obligation of an `atLeastOnce` connection policy; 0.4 has no such obligation (KWR-S04). A member policy names a `qos def`, whose completeness is checked at the definition. |

| ID | Rule |
| --- | --- |
| WP4-S02 | **Policy setting values.** A setting is `name = Expression;` (grammar WP4-G01). `requestTimeout`, `maxLatency` and `maxAge` are duration literals, optionally parenthesized; a computed value such as `requestTimeout = 2 * 1s;` is SW2013 `{setting} must be a duration literal such as 1s.` (WP4-D01). Any other setting is not a duration: a duration literal inside a larger value, such as `capacity = 4ms * 2;`, is SW2013 `{setting} is not a duration setting.`. The 2.2 forms keep their 2.2 rules and messages: `capacity = 5ms;` stays SW2013 `capacity needs a positive integer count, not a duration.` and a timeout without a duration, such as `requestTimeout = 5;`, stays `requestTimeout needs a duration.`. |
| WP4-M01 | `settingDuration` (`semantic.ts`) is the duration literal of a 2.2-form setting (`Literal.duration` of the setting's value); `effectiveQos` and the validator read the duration through it, so the effective policies of 2.2 sources are unchanged (gate 1 under normalization N1, and the sixth extended 2.2 set). |

Default is atMostOnce, fifo, capacity 16, reject, requestTimeout 1s, without latency/age bounds. Latest is atMostOnce/fifo/1/dropOldest/1s. Reliable is atLeastOnce/fifo/16/reject/1s. BestEffort is bestEffort/unordered/16/dropNewest/1s. These are pinned library values, always inspectable.

| ID | Rule |
| --- | --- |
| KWR-S04 | **No idempotent operations (0.4).** A connection or member route with `atLeastOnce` delivery may carry any provided operation. A request may then be delivered, and served, more than once; a model that needs a repeated request to be harmless says so in its behaviour, for example with a schedule entry that remembers what it served. Up to 3.2 such an operation had to be marked `idempotent` (SW2013), a declaration the language never checked against the behaviour. `swaml migrate` drops the mark. |

Policy buffering applies to events and requests. Attribute members keep only the latest pending value independently of capacity and overflow. fifo preserves order within its queue. Unordered allows other orders, although the deterministic reference interpreter chooses insertion order. Overflow rejects the offer with a runtime failure or discards the selected oldest/newest message observably. Age discards are observable; latency assumptions are contract obligations. A backend identifies delivery and failure assumptions explicitly.

## 2.5 Requests, replies and failure

A required operation is called as p.member(args). Its timeout comes from the effective policy of its member route (WP6-S07). Each request has a unique correlation and its response returns on the same member/route in reverse. Successful result and out values are copied back together; failure copies neither. Timeout, unavailable, rejected, transport and remoteFailure are failure reasons recorded as Swaml::Calls::CallFailure values or local runtime kinds in evidence. The model cannot inspect the reason.

A request suspends and releases the caller's serial lock. Timeout and reply at the same timestamp resolve as timeout; terminal correlations never reopen. Late replies are suppressed observably. A leave that ends a part of a parallel waiting on a request (PAR-R05) cancels the local request continuation and correlation; the server continues and its committed effects remain. The cancelled terminal is not a catchable failure. try catches expression failures and supplies a compatible lazy fallback; bare calls propagate failure to the activation.

## 2.6 Sampled reads

An attribute member opts in to sampling when it declares an initial value. A component reads the latest value delivered to such a required attribute without a receive handler, as `door.ajar`, where `door` is the port and `ajar` the member ([example 48](../../examples/48-door-status-sampling.swaml)):

```text
port def DoorState { provides attribute ajar: bool = false; }
component def ComMain {
  reversed port door: DoorState;
  operation txMain() { send tx.status({ ajar = door.ajar; }); }
}
```

| ID | Rule |
| --- | --- |
| WP6-S01 | **Form.** In an operation body (states and their conditions included, 3.0), or in an argument or release guard (WP7-S02) of a schedule entry of the owning component (evaluated at dispatch, in the activation's first segment, WP6-R03, WP7-R01), `p.m` is a sampled read when `p` is an owned port of the executing component, its member `m`, in the definition the port has in the executing occurrence after redefinition, is an attribute that declares an initial value (the member opts in to sampling), and no local, parameter, loop variable or binding named `p` is visible at the read, by the scope rules of chapter 1.3 (a local of another branch, of a later statement or of a nested operation does not hide the port; `localVisible` in `semantic.ts`). `m` must be required after reversal (SW2006 `{port}.{member} is not a required attribute of an owned port.`, WP6-D05). Fields, an index and selectors may follow the member. The value is the member's type and the effect class is *reads state*. A reference `p.m` to a member that declares no initial value keeps its 2.2 meaning and diagnostics (SW2002 `Unknown local value p.m; …`), also when another member of the same port opts in, so no 2.2 source changes (owner decision A of WP6). |
| WP6-S08 | **Forbidden ports and positions.** Sampling a forwarded boundary port is SW2005 `{port}.{member} cannot be sampled: {port} is a forwarded boundary.` (WP6-D01). `p.m` on a child's port remains an error with its 2.2 diagnostic (SW2002). A sampled read is not allowed in an attribute initializer (SW2006 `A sampled read is not allowed in an initializer.`) or in the constant sublanguage of chapter 3.5 (SW2007 `A sampled read is not allowed in a constant duration.`, WP6-D05). A member's initial value is checked without a component, so a reference in it is unknown (SW2002). Case scripts do not sample (WP6-S09). |
| WP6-R01 | **Cell.** Each port occurrence holds one sample cell per sampled member, initialized to the member's initial value before startup work is released. A read never fails. |
| WP6-R02 | **Update instant.** A cell takes a value at the instant the value is delivered to the port: the message's delivery time after the route's latency and fault delay. This is independent of whether a receive owner consumes it, and of a newer value replacing it in the owner's pending queue. A dropped offer, and a value older than the route's `maxAge` at delivery (observed as `discardAge`), does not update the cell. Each duplicate copy updates it at its own delivery instant. A cell never goes back to an older value: a value whose offer precedes the offer of the value the cell holds, delivered later because of a fault delay or a longer latency, updates nothing and produces no observation (no `sample` and no other kind; its `offer` is the last observation of that value), so the cell agrees with the newest value offered among those delivered, as an owner's pending queue keeps the newest offer (owner decision B of WP6). Within one logical instant, events run in the deterministic event order (time, phase, insertion ordinal). An activation sees the cell updates ordered before its reading step in that order. A delivery produced later in the same instant, for example by a zero-latency send from an activation that runs in that instant, is seen only by reads ordered after it. Worked example: at t = 20 ms a periodic `producer.tick` sends `level.value(v)` over a zero-latency connection, and a periodic `consumer.slot()` of another component, whose body first tests `if (level.value > 0)`, is released at the same instant. If the consumer's first step is ordered before the producer's step, its test reads the previous value; the new value is delivered later in the same instant and is seen by the next activation that reads it after that delivery, at the latest the release at t = 40 ms (the rest of this activation keeps the value it read, WP6-R03). If the producer's step and the delivery come first, the test reads the new value. |
| WP6-R03 | **Live reads, stable within a segment.** Every activation, serial or concurrent, reads the live cell: cells are not part of a concurrent dispatch snapshot. The first read of a cell in an activation segment, after the activation starts or resumes, copies the live cell, and later reads of that cell until the next suspension see that copy, although the steps of activations of other occurrences interleave with them. So a guard and the body of one activation, and the schedule-entry arguments and release guard evaluated at dispatch, see the same value unless the body suspends in between, and a read after a suspension sees the newer value. |
| WP6-R04 | **No consumer.** A sampled member without a consuming owner has no pending-value queue and no `deliver` or `replaceAttribute` observation. Its cell is the only store, and its offers and drops remain observable. |

Sampled reads serve level-triggered use. Edge reactions, such as resetting on a mode change, switching outputs off on entering sleep or detecting wake-up, keep receive handlers. A release guard cannot detect an edge on the member its own `receive` entry consumes: the cell is updated at delivery (WP6-R02), before that entry is released, so in `on receive mode.current(p) onMode(p) if (p != mode.current);` the binding and the sampled read hold the same new value and the guard is always false. A state whose statements read a cell is looked at again at each update of the cell (chapter 6.5, SIF-R07), so a condition written in a state's braces is checked again at every delivery, as in the [cooling fan](../../examples/56-cooling-fan.swaml) example.

B21 (service discovery) is rejected. A team models each binding as a static, optionally `optional`, connection, exposes availability as `provides attribute available: bool = false;` and samples it.
