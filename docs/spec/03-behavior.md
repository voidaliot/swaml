# 3. Operations, schedules and states

Normative chapter of [swa.ml 0.5](../LANGUAGE_SPECIFICATION.md).

## 3.1 Operations and effects

An operation declaration always has parentheses and an optional returns T result; without returns it has no result (from 0.4 `returns void` is no longer written, KWR-G01). operation def is package-owned reusable behavior. An operation usage has a type after a colon, no parentheses/result, and optionally replaces the whole inherited body. Names are unique and call graphs acyclic. Nested operations precede executable statements and never capture enclosing locals/parameters. A body owns its flow directly, in which states are statements (section 3.6); the body grouping has no executable identity.

Calls are expressions. A call of an operation without a result is a statement; a non-void result cannot be silently discarded. Calls with out arguments are statements; each out argument is a mutable compatible local, out parameter or component attribute. In/out values are copied and out copy-back occurs only after successful whole return. An operation of a component cannot invoke a different component by a structural path; it must use its own required port operation. Case scripts have the explicitly limited subject/helper access of section 3.7. An operation with states is released by its one schedule entry and never called (SIF-S01).

| ID | Rule |
| --- | --- |
| WP1-S04 | **Out arguments.** Out arguments remain bare names; a place is not an out argument in 3.2 (SW2006, WP1-D03). |

Effects are inferred transitively through the acyclic call graph: pure, reads state, writes state, communicates, suspends. The implementation MUST also retain a writes flag when a higher effect dominates, so communicating/suspending callees cannot conceal a write. Passing an attribute as out is a write. A place assignment has the write effect of its root, and an attribute root is an attribute write. Attribute initializers are pure. Release guards and state timer durations may only be pure or read state. Concurrent schedule entries cannot write state through any reachable callee or out argument.

| ID | Rule |
| --- | --- |
| WP3-S01 | **`now()` effect.** `Swaml::Time::now()` has the effect class *reads state*, like a read of an attribute, although it reads the run clock rather than component state. It is therefore rejected in attribute and member initializers, requirement attributes and redefined attribute values included (SW2006, WP3-D01), and a package operation definition that calls it is rejected like any package definition that reads state (`Package definitions may use only parameters and nested operations.`). It is allowed in every other expression: statements, return values, schedule arguments, release guards, concurrent entries (which may read state) and case scripts, except the condition of an `if` standing directly in a state of a waiting machine (SIF-S05). It is rejected in the constant sublanguage of periods and deadlines (SW2007, WP4-S05). |

Suspending calls may be the whole var initializer, assignment right side or expression statement, optionally wrapped in try; these must be ordinary statement values, not for-header initializers or updates. Evaluate the call before the loop when its result is needed there. Suspending calls cannot be embedded in arithmetic, call arguments, return values or predicates. Other expressions can have nonsuspending effects. Arguments evaluate left to right; only and/or short-circuit. Declarations and source order do not select overloads or change resolution.

| ID | Rule |
| --- | --- |
| WP2-S04 | **Conditional effects.** The effect of a conditional is the union of its condition and both branches, whichever branch a run selects; a concurrent entry therefore cannot write through either branch. No suspending call may appear anywhere in a conditional, including inside try, a record or array literal or a nested conditional (SW2006, WP2-D02); store the result of a suspending call first. Outside conditionals the whole-expression suspension rule is unchanged. |

## 3.2 Failure

Runtime failures unwind the current expression/frame/activation without rolling back committed effects. try(e, fallback) catches all runtime expression failures from valid source, including arithmetic, ranges, indexes, assert/fail in called operations and remote failures. Fallback is assignable to the expression type and evaluated only on failure. Nested try is valid. try(e) of a call without a result explicitly ignores failure; a fallback without a result can run recovery behavior.

Static errors are never caught. Cancellation by a leave and deadline/activation/resource violations bypass try. The failure reason is recorded in evidence and unavailable as an implicit binding. Void has no value; completion is not a sentinel value. Non-void flow must structurally return or fail on every path; a positive-extent copied for-in body or an until body with a proven positive/no limit can establish this, while a dynamic possibly-zero limit cannot; bounded/unbounded loops that can execute zero times are insufficient to establish a return.

| ID | Rule |
| --- | --- |
| WP4-R01 | **`DurationRange`.** A computed duration (sections 3.3, 3.6) is checked as an integer before any widening to `uint`. A value that is not positive or not a safe integer number of nanoseconds, including an integer overflow of the duration expression's own arithmetic, is the runtime failure `DurationRange`, never `Bounds` or `Arithmetic`. It is an ordinary runtime failure of the statement or state timer that evaluated it: it unwinds to the nearest `try` around a calling expression or fails the activation, and it is observed before any wait begins. An expiry that leaves the clock range remains the `ClockRange` violation. |

## 3.3 Statements and scopes

var declares a typed local; assignment replaces a copied mutable cell or one place inside it. if requires bool. while tests first; until executes at least once unless its explicit limit is zero, and stops when its bool condition becomes true. Optional n times takes a uint-compatible expression evaluated once at entry; reaching the limit exits normally. for uses an initializer-local scope, bool condition, body and assignment update. for (x: T in values) iterates one copied fixed-array snapshot with a fresh element/body scope each time. Locals do not leak from blocks. There is no break, continue, do, bound or forEach syntax. From 3.1, `parallel { … } { … }` runs its blocks as parts at the same time (section 3.6, PAR-G01).

wait D suspends for a positive duration. on receive p.m(bindings) { ... } or receive ... or after D { ... } waits for one input or optional timeout. Each payload is explicitly bound, each member has that statement as exclusive owner, and input received before the statement waits stays in the connector queue. Without timeout the wait is unbounded, subject to an entry deadline and host limits. Selecting a branch consumes one message once.

Up to 3.2, `interruptible { body } on receive p.m(bindings) { handler }` armed an unnamed region only while its protected body ran, discarded input that arrived outside it with a warning (SW2012), and on input cancelled the body and ran the handler. 0.4 removes it (KWR-G01, issues [#80](https://github.com/voidaliot/swaml/issues/80) and [#72](https://github.com/voidaliot/swaml/issues/72)): a running operation continues unless a state says that a message cuts it off. Work that a message may cancel is a state whose event line leaves it, with each timed step an `after` line (section 3.6), as in the [interruptible function example](../../examples/19-interruptible-function.swaml): `state Region1 { on receive input.message(value) { last = value; exit; } after 8ms { last = 99; exit; } }`. `swaml migrate` writes this state for a region whose body is steps that do not suspend separated by top-level waits, in an operation that may hold states, and refuses every other region with its reason ([migration guide](../MIGRATION_0_4.md)).

| ID | Rule |
| --- | --- |
| WP1-S05 | **Place roots.** The assignment target is a place (section 1.4). In an operation, its root is a mutable local, an `out` parameter or a non-const attribute of the executing component. In a case script, it is one of the script's own locals or an out binding of an `on receive` branch that answers a request (KWR-S01). `in` parameters, const attributes, ports, child components and qualified names are rejected (SW2006, WP1-D01). A dotted target without an index is a place too. The `for` header update keeps a bare name. |
| WP1-S07 | **`out` roots.** An `out` parameter used as a place root must be definitely assigned before the assignment (SW2006, WP1-D02). In a case script, an out binding of an `on receive` branch that answers a request must be assigned as a whole before it is used as a place root or read with selectors (SW2006, WP1-D02); an empty reply and the 2.2 read forms keep their 2.2 rules. |
| WP1-R01 | **Place evaluation order.** Evaluate the target's index expressions left to right, then the right side, then read the root cell, check every index against the value read, and write the root with exactly one place replaced. Writes performed by the right side are kept. |
| WP1-R02 | **Place failure.** An index outside its extent at runtime is the runtime failure `Bounds`; the root is unchanged. |
| WP2-S05 | **No conditional statement.** A conditional is never a statement (grammar WP2-G02): `if (c) g() else h();` is a syntax error whose message explains it (WP2-D04), so a branch without a value cannot occur. The `if` statement keeps its block form. |
| SIF-G01 | **Else if (3.0).** The `else` of an `if` statement is followed by a block or by another `if` statement: `if (a) { … } else if (b) { … } else { … }`. `else if (b) { … }` means exactly `else { if (b) { … } }`: the same typing, scopes, definite assignment, returns, stale reads, effects and runs. A chain nests to the right, and a final `else` belongs to the last `if`. A token after `else` that starts neither a block nor an `if` is the 2.2 error at the missing `{`. The `if` of an `else if` and its statements have the identities of the same statements written `else { if … }` (`…/otherwise/0/…`, chapter 7), so rewriting one spelling as the other keeps every identity. The 2.2 grammar rejects `else if`, so no 2.2 source changes. |

```swaml
package Places {
  datatype Status {
    confirmed: bool;
    occurrences: uint;
  }
  component def Memory {
    attribute counters: int[3] = [0, 0, 0];
    attribute statuses: Status[3] = [{ confirmed = false; occurrences = 0; }, { confirmed = false; occurrences = 0; }, { confirmed = false; occurrences = 0; }];
    operation note(index: uint, counter: int) {
      counters[index] = counter;
      statuses[index].occurrences = statuses[index].occurrences + 1;
    }
    operation copyOut(out result: Status[3]) {
      result = statuses;
      result[0].confirmed = true;
    }
  }
}
```

send p.attribute(v) updates a provided attribute and send p.event(args) emits a provided event; the member's kind tells them apart (KWR-S03). An operation member is never sent: a required one is called, p.op(args), and a provided one is served by a schedule entry on receive (SW2004). Up to 3.2 an event was emitted with publish. Return completes a frame, fail fails it, assert requires a bool and fails when false. Private state writes, emissions and successful local call effects remain committed when a later statement fails.

| ID | Rule |
| --- | --- |
| WP4-S03 | **Computed waits.** `wait (e);` and `or after (e) { … }` take an integral expression without suspending calls (SW2002 with WP4-D02, SW2006), in the scope of the statement. It is evaluated when the statement starts waiting, before any queued input is taken; its reads happen before the suspension, so the stale-read warning (SW2011) treats them like other reads of the statement. A value that is not a positive representable duration is `DurationRange` (WP4-R01). Outside the constant sublanguage `/` yields `real` (chapter 1.4), so `wait (n * 1ms / 2);` is rejected. Without a unit, such as `wait (n);`, the duration counts nanoseconds and the validator warns (SW2016, WP4-D06). |

```swaml
package ComputedWaits {
  port def Ack {
    provides event ack(id: uint);
  }
  component def Retry {
    reversed port acks: Ack;
    const attribute ackTimeoutMs: uint = 20;
    attribute backoffMs: uint = 5;
    attribute acked: uint = 0;
    attribute lost: uint = 0;
    operation await() {
      wait (backoffMs * 1ms);
      on receive acks.ack(id) {
        acked = acked + 1;
      } or after (ackTimeoutMs * 1ms) {
        lost = lost + 1;
        backoffMs = backoffMs * 2;
      }
    }
    schedule {
      on start await();
    }
  }
  component def Peer {
    port acks: Ack;
    operation go() {
      wait 1ms;
      send acks.ack(1);
    }
    schedule {
      on start go();
    }
  }
  component retry: Retry;
  component peer: Peer;
  connect (peer.acks, retry.acks);
}
```

## 3.4 Suspension and locks

Every component occurrence has one serial lock. Serial dispatch evaluates/copies schedule arguments under this lock. wait, requests, receive and a waiting state release it. Resumption reacquires it and reads live attributes. Other activations may run and modify state while a serial activation is suspended. Activation locals remain its own copies. Concurrent entries overlap and read attributes from the dispatch snapshot throughout, including after resumption; they read sample cells and `now()` live; they never write state (WP6-R07).

| ID | Rule |
| --- | --- |
| WP6-R07 | **Concurrent reads (amends 3.4).** Concurrent entries read attributes from the dispatch snapshot throughout, including after resumption; they read sample cells (chapter 2.6) and `now()` live; they never write state. Each cell read copies the whole value atomically, so a record is never observed half-updated. The 2.2 snapshot guarantee is unaffected, because 2.2 models have no cells. |

| ID | Rule |
| --- | --- |
| WP1-R03 | A place assignment's read-modify-write happens under the serial lock after any resumption; no suspension splits it. |
| WP1-M01 | The stale-read warning (SW2011) treats a place write as a write of its root. Index values read before a suspension are tracked like other pre-suspension reads. |
| WP3-S02 | **Stale reads.** The stale-read warning (SW2011) never reports a value obtained from `now()`: the clock is not component state, so a time stamp taken before a suspension and used after it, directly, through a helper that returns it or in a condition, is not a stale read. An attribute read in the same expression is still tracked. A 2.2 operation that happens to be named `now` and reads an attribute is an ordinary operation and keeps its warnings. |

A stale-read warning identifies a pre-suspension state read that may affect a later write. Recheck live state after resuming. This warning is conservative and is not a race-freedom proof. A successful static check does not establish scheduling, termination or deadlock freedom.

## 3.5 Schedule

A component owns at most one schedule block. Effective entries inherit and are replaced by repeating their (trigger, operation) identity; from 3.2 a replacing entry may be written `redefines`, and in an addition (chapter 1.2) it must be (ADD-S04). Duplicate identities in one authored block are errors. Trigger identity includes a receive/call member, an every period, or an after predecessor. One operation can have several entries.

**Combined schedules (3.2).** The effective schedule of an occurrence combines the entries of its definition, of the part it is (and the parts it specializes or adds to) and of its additions, base first (`schedule` in `semantic.ts`).

| ID | Rule |
| --- | --- |
| ADD-S04 | **Entries of an addition.** An entry of an addition is added to the inherited entries, also a second entry for an operation that already has one (another trigger is another entry). An entry with the trigger identity (WP4-S07) of an inherited entry, written without `redefines`, is the same entry: it is ignored, the inherited entry stays with its arguments, guard, deadline and `concurrent` flag, it never releases and adds no second release, and a warning says so (SW2023, ADD-D03), naming the arguments, guard, deadline or `concurrent` flag in which it differs, which are not used; so an addition never replaces an entry silently. Same means the same trigger identity: the kind (`start`, `every`, `receive`, `call`, `after`), the member, period or predecessor in canonical form, and the operation; arguments, guard, deadline and `concurrent` do not make another entry. Written `redefines`, it replaces the inherited entry with its guard, deadline and `concurrent` flag, in that entry's place. `redefines` on an entry needs an inherited entry with the same trigger identity, in any structure (SW2007, ADD-D04); for a part redefinition (`redefines component`) the entries of the part it redefines count as inherited, as for WP7-D04. In a specializing definition and in a usage of a definition, an entry with an inherited entry's trigger identity replaces it without `redefines`, as in 3.1, and may be written `redefines` with the same meaning. |
| ADD-R02 | **Combined order.** The effective schedule lists the base's effective entries, then the entries the structure writes in source order; a replacing entry takes the place of the one it replaces. Definition, part and instance entries therefore combine in the instance as definition first, then part, then instance (each addition level after the one it adds to). The run arms the entries of each occurrence in this order (occurrences in effective member order, an addition at the place of its part, ADD-R01), so releases due at the same instant are ordered by the keys of WP8-R01 with the insertion ordinal of this order: entries of equal period are released in combined order at every instant; an entry whose next release was scheduled later keeps the 3.1 order by when it was scheduled. The in-task position of WP8-M01 counts entries in the same order. |
| ADD-R03 | **Guards and deadlines.** Nothing is merged: each entry keeps its own release guard, deadline and `concurrent` flag, and two entries of one operation are two releases, which the component's serial lock orders as any two activations. An added entry therefore never weakens an inherited guard: the inherited entry still runs only when its guard holds, and the added entry runs under its own. A guard can only be dropped by replacement: by a `redefines` entry (or a 3.1 implicit replacement) without a guard, which WP7-D04 reports as before, the inherited entry then being the one of the part the addition adds to. |

| Trigger | Release and signature |
| --- | --- |
| on start | Once after the initialization barrier |
| on every D | At root epoch + kD, k at least 1, unless its release guard is false (chapter 6.2); deadline defaults to D |
| on receive p.m(bindings) | One activation per received required event/attribute, unless its release guard is false (chapter 6.2) |
| on receive p.m(bindings) on a provided operation | Serve it (KWR-S01): typed result/out values form the reply. 3.2 wrote this trigger on call; traces keep the release cause `call` |
| after predecessor | Fresh activation after successful whole same-owner predecessor completion and unlock, unless its release guard is false (chapter 6.2); a skipped predecessor counts as completed |

Entry arguments evaluate and copy at dispatch. Entries other than serving entries release operations without a result and without out parameters; after targets are parameterless operations without a result. Predecessors are scheduled same-owner operation names, never paths/qualified names/port members; the effective after graph is acyclic. Failure releases nothing. A fresh activation has its own release/deadline/locals/snapshot/backlog accounting; results and parameters are not forwarded. An operation with states completes when its flow reaches its end or `return` (SIF-R13), never while a state waits; a periodic machine never completes, and its `after` successors are released after the work of each release (SIF-R15).

An explicit deadline is positive. An every entry's deadline cannot exceed its period. Deadline omission elsewhere is permitted; a host may impose additional documented validation requirements. concurrent is entry-local and requires a non-writing operation without states. Source WCET, timing blocks and root profiles do not exist; target bindings own execution-cost evidence.

**Computed periods and deadlines (3.0).** A period or deadline may be an expression of the constant sublanguage, which the validator evaluates for each expanded occurrence (the [derived period](../../examples/43-derived-period.swaml) example).

| ID | Rule |
| --- | --- |
| WP4-S04 | **Computed periods and deadlines.** `on every (e)` and `deadline (e)` take an expression of the constant sublanguage (WP4-S05), evaluated once per expanded occurrence. Its value is integral (SW2002, WP4-D02); in this sublanguage `/` on integral operands is integral. |
| WP4-S05 | **Constant sublanguage.** Allowed: integer, duration and boolean literals; const attributes of the owning occurrence with their effective value after redefinition, whose effective initializers are themselves in the sublanguage (and acyclic; an attribute initializer cannot read another attribute in 3.2, so chains and cycles of const attributes cannot occur yet and the evaluator only guards against them); unary `-` and `not`; `+ - * / %`; comparisons; `and`, `or`; the conditional; parentheses. `/` on two integral operands is exact integral division and must divide exactly in every occurrence: a non-exact quotient or a zero divisor (of `/` or `%`) is SW2013 `{expression} divides {a} by {b} in {occurrence}, which is not an exact integral division.` (WP4-D07). Rejected with SW2007 `{expression} is not a constant duration: {kind} are not allowed.` (WP4-D03), where the kind is `calls` (calls and `try`), `mutable state` (non-const attributes, locals, parameters and receive bindings), `now()` (a call for which `isClockRead` is true, WP3-S01) or `values other than integers, durations and booleans` (enum literals, record or array values and fields of const attributes); sampled reads join with WP6. Literals of other types are left to the type rules (SW2002). |
| WP4-S06 | **Per-occurrence values.** For every expanded occurrence of every top-level occurrence of a package, each computed period and deadline is a positive, safe integer number of nanoseconds (SW2013 `{period \| deadline} of {entry} is {value} ns in {occurrence}; it must be a positive representable duration.`, WP4-D04) and an `every` entry's deadline does not exceed its period (SW2007 `Periodic deadline cannot exceed its period in {occurrence}.`, WP4-D05; two literals keep the 2.2 message without the occurrence). Each finding of an expression is reported once, for the first occurrence where it fails. The deadline is read with one precedence everywhere (`entryDeadline`): an explicit deadline, literal or computed, then the period, literal or computed. A definition that is never instantiated is checked for sublanguage membership and typing only, because its default const values need not be meaningful. |
| WP4-S07 | **Trigger identity.** The trigger of an `every` entry is identified by `triggerIdentity` (`semantic.ts`). A literal period (`every 20ms`) and a single literal in parentheses (`every (20ms)`) are their value in nanoseconds, exactly as 2.2 keyed literal periods, so `every 20ms`, `every 20000us` and `every (20ms)` are one trigger. Any other expression is its canonical text (`expressionText`, which is `displayText` for it): comments and layout removed, integers in decimal, names in canonical spelling, one space between tokens except none after `(` `[` `.` `::`, none before `)` `]` `,` `.` `::`, none before the index `[` of a value or the argument list `(` of a call or `try`, and none inside a duration literal; a parenthesized subexpression and an array literal are spaced like operands (`a * (b + c)`, `arr[0] * 1ms`). Tokens stay separated otherwise, so an operator sequence never equals a name. `every (2 * 10ms)` is therefore another trigger than `every 20ms`, even where both are 20 ms; the warning SW2019 (WP4-D08) reports such a pair in one occurrence. This identity drives inheritance replacement, duplicate detection (SW2007 `Duplicate (trigger, operation) entry.`) and `entryKey`; a release guard (WP7) is not part of it. |
| WP4-M02 | **One evaluator.** `constantValue(expression, occurrence)` in `semantic.ts` evaluates the sublanguage exactly (bigint) and reports the first membership or value problem. The validator, `projection.ts`, the simulator and consuming tools use it; consumers read an occurrence's period and deadline in nanoseconds with `entryPeriod(entry, occurrence)` and `entryDeadline(entry, occurrence)` and the trigger identity with `triggerIdentity(entry)`; `displayText(expression)` is the text shown in messages and projections. `constantNumber` stays the literal-only fold of the 2.2 type and index rules, so those keep their diagnostics. |

```swaml
package CyclePeriods {
  component def Poller {
    const attribute cyclePeriodMs: uint = 10;
    attribute polls: uint = 0;
    operation poll() {
      polls = polls + 1;
    }
    schedule {
      on every (cyclePeriodMs * 1ms) poll() deadline (cyclePeriodMs * 1ms / 2);
    }
  }
  component standard: Poller;
  component fast: Poller {
    redefines const attribute cyclePeriodMs: uint = 4;
  }
}
```

In `fast` the poller runs every 4 ms with a 2 ms deadline; in `standard` every 10 ms with a 5 ms deadline.

**Release guards (3.0).** `if (g)` after the operation call of an `every`, `receive` or `after` entry gates each release: a false guard skips it (chapter 6.2, WP7-R01 to WP7-R07). The [LIN master](../../examples/50-lin-master-mode-gating.swaml) and [ComMain](../../examples/51-com-main-release-guard.swaml) examples gate their periodic work by a sampled power mode instead of returning early from every release. A skip counts as a completion for `after` successors (WP7-R03) but has none of the skipped operation's effects, so a successor that depends on them must test the same condition in its own guard, as example 51 does; the validator does not detect a successor that relies on a skipped predecessor.

| ID | Rule |
| --- | --- |
| WP7-S01 | **Release guards.** `if (g)` may follow the operation call of an `every`, `receive` or `after` entry, before `deadline` and `concurrent` (WP7-G01, SIF-G01). On a `start` entry or an entry that serves a provided operation (KWR-S01; `on call` in 3.2) it is an error (SW2007 `A release guard is allowed only on every, after and on receive entries that take a message, not on entries that serve an operation.`, from 0.4; 3.2 said `A release guard is allowed only on every, receive and after entries.`, WP7-D01), reported once, at the guard where the entry is written; such a guard is not typed. A guard that folds to false is a warning (SW2020, WP7-D03): the entry never runs its operation. |
| WP7-S02 | **Guard effects and scope.** A release guard is `bool` (SW2007 `Release guard must be bool, found {type}.`) and pure or reads state: a call of an operation that writes or communicates is SW2007 `Release guard must be pure or read state.`, at the call; an unresolved, remote or suspending call is reported by the call rules only (WP7-D02). Its scope is the scope of the entry's arguments: the component's attributes, its sampled ports (WP6-S01; a sampled read in a guard is a sampled read of the component for WP6-S03 and WP6-S04), `now()` and the entry's receive bindings, which hide a port of the same name. The operation's parameters are not in scope; a name outside the scope keeps its unresolved-name message (SW2002). Like the arguments, the guard of an inherited entry is typed in every effective structure, so a redefined helper that writes is reported before any run; a guard whose own document has syntax errors is typed nowhere until its syntax is fixed: the validation of a document with syntax errors reports only those errors, and a structure in another document that inherits the entry skips the guard, so a valid file that specializes it gets no error for the unfinished guard. |
| WP7-S03 | **Identity.** A release guard is not part of entry identity, so two entries that differ only in their guard are duplicates (SW2007 `Duplicate (trigger, operation) entry.`), and an entry of a specialization or usage with the same trigger and operation replaces an inherited entry together with its guard (in an addition only when written `redefines`, ADD-S04); a replacement without a guard removes it, which is a warning (SW2020, WP7-D04) unless the inherited guard folds to true: write `if (true)` to remove a guard deliberately. |

```swaml
package ReleaseGuards {
  enum PowerMode {
    run,
    sleep
  }
  port def ModeState {
    provides attribute current: PowerMode = PowerMode.run;
  }
  component def StateManager {
    /** Interface-only actor that broadcasts the power mode. */
    port mode: ModeState;
  }
  component def Slots {
    reversed port mode: ModeState;
    attribute headers: uint = 0;
    attribute checkpoints: uint = 0;
    operation slot() {
      headers = headers + 1;
    }
    operation checkpoint() {
      checkpoints = checkpoints + 1;
    }
    schedule {
      on every 20ms slot() if (mode.current != PowerMode.sleep) deadline 2ms;
      after slot checkpoint();
    }
  }
  component manager: StateManager;
  component lin: Slots;
  connect (manager.mode, lin.mode);
}
```

While the sampled mode is `sleep`, no `slot` runs, its 2 ms deadline is cancelled and its releases stay on the 20 ms grid; each skip still releases `checkpoint`.

## 3.6 States

A state is an ordinary step of an operation's flow; this section and chapter 6.5 are normative; [ADR 0026](../decisions/0026-states-in-the-flow.md) records the decisions and the [migration guide](../MIGRATION_3_0.md) the rewrite of 2.2 machines. The flow reaches a state, its `on entry` runs once, and it stays entered, waiting, until a look leaves it. Every state waits: from 0.4 a state with nothing to look at rests there for good (RST-S01), where up to 3.2 the flow passed through it. Inside its braces a state holds `on entry`, `on exit`, event lines (`on receive p.m(x) { … }`, `after D { … }`), ordinary statements and, last, inner states; a state with inner states is a parent, and what is written on it applies in every state inside it. `if` checks now and never waits: the state looks again at what is inside its braces each time something happens to it (chapter 6.5). `exit;` leaves and goes on with what is written next; `to S;` goes to state `S`; only these two may drop their braces (`after 250ms exit;`). A message that a waiting state does not name is dropped; what must be kept until a state can act on it is a variable. A periodic machine is an operation with states released `on every P`. States replace the state machines of 2.2, whose syntax is a syntax error (SW2000) that names [`swaml migrate`](../TOOLING.md#migrating-22-state-machines), which rewrites them by the recipe below.

**The migration of a 2.2 machine** (informative; the tool is normative only in what it refuses). For each machine: the initial state comes first and final states last, the other states ordered so that as many states as possible are followed by a state they go to; each state keeps its `on entry`; timer transitions become lines `after D { effect; leave }` sorted by duration, and an unguarded timer not shorter than an earlier one, never taken in 2.2, is removed; the receive transitions of one member become one line `on receive p.m(x) { … }` holding an `if` / `else if` chain in declaration order with the unguarded one as the final `else`, transitions after an unguarded one on the same member (never taken) are removed, and bindings of later transitions are renamed to the first transition's names; a state whose `on exit` is not empty and that has a leaving transition with an effect writes its exit statements at the start of every leaving block; a leave to the state written next is `exit;`, every other leave `to T;`, and a body that is only the leave drops its braces; final states become ordinary states at the end, with `return;` after each but the last; nothing is written for unhandled input. The tool refuses a machine with a dead-end state, a capture by a renamed binding, a binding written before `.`, a removed transition that held the only publish of a member, and forms of the unreleased draft (completion and internal transitions, guarded timers, `defer`); see the [migration guide](../MIGRATION_3_0.md).

| ID | Rule |
| --- | --- |
| SIF-S01 | **Which operations may contain states.** An operation with states is directly owned by a component definition, has no parameters and no result; it has exactly one effective schedule entry in every occurrence of its component, `on start` (a waiting machine) or `on every P` (a periodic machine), with or without `deadline` and a release guard, never `concurrent`; it is never called and never nested in an operation; it contains no plain receive statement. Case scripts contain no states. Violations are SW2008 (SIF-D01) with the messages listed in chapter 4.4. |
| SIF-S02 | **Structure.** A state has at most one `on entry` and one `on exit`; state names are unique within an operation (SW2008, SIF-D03). |
| SIF-S03 | **Items before inner states.** A state's braces hold its items, then inner states only (SW2008, SIF-D03); from 3.1 they may instead end with one parallel, the state's parts (PAR-S03). |
| SIF-S04 | **Where leaves stand.** `exit;` and `to S;` stand only inside a state's braces, directly or at any depth of `if`/`else` blocks standing there or inside an event line's block; never in `on entry`, `on exit`, a loop body or the flow outside states. `on entry`, `on exit` and event line blocks contain no state, no plain receive statement and no `return`; `return` does not stand in a state's braces (SW2008, SIF-D02). |
| SIF-S05 | **What statements in a state read.** Attributes of the executing occurrence, sampled port members, locals visible at the statement, constants and calls of operations that read state. In a waiting machine, the condition of an `if` standing directly in a state that reads `now()`, directly or through a called operation, is SW2006 (SIF-D04): a waiting state tests its conditions only when something wakes it, and time passing wakes nothing, so the condition would not be tested when the time it waits for comes; `after D` says that. `now()` in plain statements, event line blocks, `on entry`/`on exit` and periodic machines (which look at every release) is allowed. A port member that is not sampled is not readable at all (WP6-S01). |
| SIF-S06 | **Jump targets.** `to S` names a state in a list containing the jump's state or an enclosing list, or inside parents standing directly in such a list; never through an `if` branch or loop body; never over a declaration used at or after the target (SW2008, SIF-D02). |
| SIF-S07 | **Bindings.** An event line's bindings are visible in its block only. |
| SIF-S08 | **Short bodies.** A body without braces is exactly `exit;` or `to S;` (grammar; anything else is a syntax error). |
| WP4-S08 | **Computed state timers.** `after (e) { … }` takes an integral expression that is pure or reads state (SW2008 `State timers may only be pure or read state.`), in the machine's scope, with the unit warning SW2016. It is evaluated once per arrival of its state, when the entry action finishes (SIF-R01), so a timer whose operands the entry action changes uses the new value: `state Backoff { on entry { delayMs = minInt(delayMs * 2, capMs); } after (delayMs * 1ms) to Connecting; }` waits the doubled delay. A line or a look does not re-evaluate it; a new arrival does. A value that is not a positive representable duration is `DurationRange` and fails the machine's activation (WP4-R01). The [computed backoff](../../examples/41-computed-backoff.swaml) and [lock pulse](../../examples/42-lock-pulse.swaml) examples show both. |

```swaml
package LockController {
  port def Requests {
    provides event request(lock: bool);
  }
  port def Power {
    provides event off();
  }
  component def Lock {
    reversed port requests: Requests;
    reversed port power: Power;
    attribute pulses: uint = 0;
    attribute locked: bool = false;
    operation control() {
      var wanted: bool = false;
      state powered {
        on receive requests.request(lock) {
          wanted = lock;
        }
        on receive power.off() exit;
        state unlocked {
          on entry {
            locked = false;
          }
          if (wanted) exit;
        }
        state locking {
          on entry {
            pulses = pulses + 1;
          }
          after 250ms exit;
        }
        state isLocked {
          on entry {
            locked = true;
          }
          if (not wanted) exit;
        }
        state unlocking {
          on entry {
            pulses = pulses + 1;
          }
          after 250ms to unlocked;
        }
      }
    }
    schedule {
      on start control();
    }
  }
  component def Body {
    port toLock: Requests;
    port toPower: Power;
  }
  component lock: Lock;
  component body: Body;
  connect (body.toLock, lock.requests);
  connect (body.toPower, lock.power);
}
```

One variable remembers the latest request; every state of `powered` sets it through the parent's line, and the resting states ask it. More examples: a state as a step followed by a decision in the flow ([interior light](../../examples/54-interior-light.swaml)), a parent whose stop line, `on exit` and timer apply to both of its inner states ([window auto-up](../../examples/55-window-auto-up.swaml)), a condition on a sampled value checked again at each delivery ([cooling fan](../../examples/56-cooling-fan.swaml)), a periodic machine with timers counted across releases ([turn signal flasher](../../examples/57-turn-signal-flasher.swaml)), a parent line that leaves from every inner state ([uplink session](../../examples/44-uplink-session.swaml)), the latest request kept in a variable ([lock latest request](../../examples/45-lock-latest-request.swaml)), lines that stay ([circuit breaker](../../examples/46-circuit-breaker.swaml)) and a computed timer whose line checks a value once ([sensor warm-up](../../examples/47-sensor-warmup.swaml)).

**Unreachable after a state (3.2).** A state that is never left keeps the flow in it, so what is written after it in the same list does not run.

```text
operation run() {
  state Heating { after 10s { stop(); } }
  if (temp > 90) { operate(); }
  state idle { }
}
```

`Heating` has no `exit;` and no `to S;`, so the `if` and `idle` are never reached: a warning (SW2022, UNR-D01) says `Nothing after state Heating is reached: Heating is never left.` at the `if`. A state left only by a `to S;` reaches S, not what is written after it; its warning says `… is left only by to, never by exit.` A state with nothing to look at, such as `state Done { on entry { report(); } }`, rests (RST-S01), so what follows it is never reached either; written `state Done { on entry { report(); } exit; }` it goes on.

**Resting states (0.4).** A state is left only by `exit;`, `to S;`, `return` or a failure ([issue #77](https://github.com/voidaliot/swaml/issues/77)). A state with nothing to look at therefore rests: an end state such as `state Fault { }` keeps the machine in it. Up to 3.2 such a state was a *named step* that the flow passed through, as if `exit;` were written in it; `swaml migrate` writes that `exit;` into every such state of a 3.2 source, so a migrated source keeps its meaning ([migration guide](../MIGRATION_0_4.md)). A source that was not migrated would change its meaning silently, so the validator marks each such state with the information SW2024 (RST-D01) and offers the `exit;` as a quick fix.

```text
state Fault { }                          // rests here
state Step { on entry { a(); } exit; }   // to pass through, say so
```

| ID | Rule |
| --- | --- |
| UNR-S01 | **Unreachable statements.** Reachability is computed forwards over the statement lists of an operation's own flow (its body, blocks, a state's braces and the parts of a parallel; nested operations on their own): the first item of a list is reached when its owner is reached, the next item when the previous one is reached and is not a state that is never left (any other statement counts as going on), and a state named by a `to S;` written in reached code is reached, with every state around it, since a jump enters the parents on the way. Every leaf state makes its arrival look and, unless that look leaves, waits (SIF-R01, SIF-R11), so a state whose items are only plain statements or event lines is left only by what they run, and a state with nothing to look at (RST-S01) is never left. A state is never left when no reached `exit;` in its braces leaves it (one at its own level, or in an inner state from which exits cascade to it, as the last inner state of each parent on the way) and its braces hold no reached `parallel` (whose parts may end, counted conservatively). A `to S;` out of the state reaches S, not what follows the state; `return` and a failure end the operation. For a reached state that is never left, the statements after it in its list up to the first reached one are unreachable. The rule is the same for waiting and periodic machines. It is a warning only (UNR-D01). The reference implementation exposes the statements as `unreachableStatements(op)` of `@swaml/language/semantic` (runs of `{ state, statements }`) and `stateFallsThrough(s)`, so tools can grey them out. |
| RST-S01 | **A state with nothing to look at rests (0.4).** A state with no inner state and no `parallel` has nothing to look at when neither it nor any parent it stands in holds an item other than `on entry` and `on exit` (an empty state, or one with only these; the parents counted end at the list of the flow or of a part, PAR-R02). Like every state it makes its arrival look and waits (SIF-R01); since nothing in it or in its parents can leave it, the flow rests there for good, unless a failure ends the activation or, inside a part, something ends the part. These are exactly the states that 3.2 passed through as *named steps*. The validator reports each with the information SW2024 (RST-D01), whose quick fix writes `exit;` as the state's last item, as `swaml migrate` does. `hasNothingToLookAt(s)` of `@swaml/language/semantic` tells tools. |

### Parallel (3.1)

`parallel { … } { … }` is a statement of two or more blocks; each block is a part that runs at the same time as the others, a flow of its own, which may contain states ([ADR 0027](../decisions/0027-parallel.md)). In the flow it forks: the flow waits at the parallel until every part has ended and then goes on with the next statement. Written last in a state's braces it holds the state's parts, its inner content as inner states are a parent's: the state forks them once, when its arrival look does not leave, and never again while it stays entered, because a parallel is not an item of a look; while they run the state waits as their parent, its lines, timers and statements apply, and when every part has ended the state is left as by `exit;`. A leave out of a part, a leaving line of a state around the parts, `return` and a failure end every part at once (chapter 6.5). A message is presented once to every part, and to every state around them, that waits with a line for it, and each of them reacts. `parallel` is a contextual word: a 3.0 name `parallel` keeps its meaning.

| ID | Rule |
| --- | --- |
| PAR-G01 | **Grammar.** `Parallel: 'parallel' blocks+=Block+;` is a statement of the flow (`Statement`) and an item of a state's braces (`StateMember`). `parallel` is contextual: it starts a parallel only before `{`, so `parallel = 1;`, `parallel();` and a state, operation or attribute named `parallel` keep their 3.0 meaning, and a 3.1 workspace writes the name unquoted. The statements of a part have the identity of the parallel followed by `blocks`, the part index and the statement index, such as `Pkg::C.run/1/blocks/0/2` (chapter 7). The formatter writes the next block on the line of the closing brace: `} {`. |
| PAR-S01 | **Where it stands.** In an operation, in the flow (the body, a block of the flow, a loop body, a part) or directly in a state's braces (PAR-S03); never in `on entry`, `on exit`, an event line's block, a receive branch or timeout, a statement standing in a state (such as an `if` in its braces) or a case script (SW2008, PAR-D01). |
| PAR-S02 | **Parts.** A parallel has two or more blocks (SW2008, PAR-D02). |
| PAR-S03 | **In a state's braces.** A parallel stands last, after the state's items; the state has no inner states and no other parallel (SW2008, PAR-D03). Such a state is a parent of its parts. |
| PAR-S04 | **Waiting machines only.** An operation with states that contains a parallel is released `on start`; a periodic machine contains no parallel (SW2008, PAR-D04). A plain operation with a parallel may have any entry, and may be called. |
| PAR-S05 | *Removed in 0.4* with interrupt regions (KWR-G01): up to 3.2, no interrupt region stood in a part (SW2008, PAR-D05) and no parallel in an interrupt region. |
| PAR-S06 | **Scopes.** Each part is a block of its own: a local declared in one part is not visible in another. A part reads the locals, parameters and bindings visible at the parallel but never assigns them, also not as the root of a place (SW2008 and SW2006, PAR-D06); the parts share only the component's attributes. The parts of a parallel in a state's braces see the flow's scope, not the locals of the state's look (SIF-R10). |
| PAR-S07 | **Leaves and jumps.** `exit;` and `to S;` stand in the states of a part, never in its plain flow (SW2008, PAR-D07). A jump finds its target in its own lists outwards (SIF-S06), which leads out of the parallel but never into a part: a state inside a part is reached only from that part, so a jump to a state of another part of the same parallel and a jump into a part from outside are errors (PAR-D07). `return` stands where SIF-S04 allows it: in a part of a parallel in the flow, not in a part of a parallel in a state's braces; for the rule that an operation with a result returns on every path, a parallel never counts as returning. State names stay unique in the operation, parts included (SIF-S02). |

```swaml
package Startup {
  port def Supply {
    provides event ok();
    provides event lost();
  }
  component def Station {
    reversed port supply: Supply;
    attribute cableChecked: bool = false;
    attribute supplied: bool = false;
    attribute ready: bool = false;
    attribute lostCount: uint = 0;
    operation control() {
      parallel {
        wait 3ms;
        cableChecked = true;
      } {
        state waitSupply {
          on receive supply.ok() {
            supplied = true;
            exit;
          }
        }
      }
      ready = true;
      state running {
        on receive supply.lost() {
          lostCount = lostCount + 1;
        }
        parallel {
          state metering {
            on receive supply.lost() exit;
          }
        } {
          state logging {
            on receive supply.lost() exit;
          }
        }
      }
      ready = false;
    }
    schedule {
      on start control();
    }
  }
  component def Grid {
    port supply: Supply;
  }
  component station: Station;
  component grid: Grid;
  connect (grid.supply, station.supply);
}
```

The station is ready when the cable check has waited 3 ms and the supply has said `ok`, whichever comes last. In `running` one `lost()` is counted once by `running` and taken by both parts; both parts then end, so `running` is left as by `exit;` and `ready` is false again.

## 3.7 Case scripts

A use case or test whose body holds statements after its optional documentation is a case script ([ADR 0019](../decisions/0019-package-context.md)). Its statements are the statement language of section 3.3: var, assignment to places rooted in its own locals or answering-branch out bindings (WP1-S05), send, calls, on receive … or receive … or after D, wait, if, while, until, for, for in, assert, fail and return, and from 0.5 expect (EXP-S01). A case owns no nested operations, states or schedule entries. A case with statements needs of; a case without statements records intent only. Case scripts do not sample ports; they keep `on receive` at actor ports (WP6-S09): `occurrence.port.member` on a port that opts in to sampling is SW2010 `A case script cannot sample {port}.{member}; use on receive.` (WP6-D08).

A script is the environment of its subject. Its endpoints are occurrence.port.member, where occurrence is a top-level component occurrence of the case's package that is not the subject, is associated with the case by associate occurrence to Case; and is interface-only. send sets a provided attribute or emits a provided event of that actor port; on receive waits for a required attribute or event of it; a call such as customer.panel.withdraw(200) requests a required operation and suspends like any request. on receive occurrence.port.op(bindings) { … } on a provided operation of the actor port is a branch of on … or … that answers a request for it (KWR-S01; 3.2 wrote on call), allowed only in case scripts. Inside it return v; is the reply exactly like the result of a served operation: out bindings are mutable and their values return with the reply, a non-void branch returns or fails on every path, and a failure inside the branch replies with a remote failure and fails the case. Any other return ends the case and has no value. Operations keep port.member endpoints and serve requests through schedule entries on receive.

Both case kinds may call operations of their exact primary subject, such as atm.withdraw(20), using its normal serial context ([ADR 0021](../decisions/0021-case-subject-calls.md)). The operation may communicate through its own ports, receive and wait; the case resumes on return. An operation with states is never called (SIF-S01), and suspending calls obey the whole-expression rule. The call is local within the case activation, not a fresh schedule release or an implicit port request.

A use case cannot inspect private attributes or directly call subject parts or associated components. A test may additionally read attributes of its subject, explicitly associated software component occurrences and the parts inside those roots, including record fields and array elements, such as atm.dispensedToday, atm.dispenser.count or backend.twins[0].link. Helper calls on those extra owners remain restricted to operations that neither communicate nor suspend. A referenced root must be an executed, non-multiple software occurrence of the same package; platform roots have no runtime store. Association grants no ownership and does not select execution roots. Dotted value reads retain lexical local precedence; dotted operation calls retain their occurrence-call namespace. A case never assigns component attributes directly; assignment targets are places rooted in the script's own locals or answering-branch out bindings (WP1-S05). Reads observe the live store under the target's serial lock. Calls borrow the occurrence's actual execution context; suspension releases its lock and resumption reads live state. Results and output values copy back only on successful return, after restoring the caller context.

| ID | Rule |
| --- | --- |
| WP1-S06 | **Indexed test paths.** In a test's inspection path, a component segment with multiplicity takes a literal index, for reads (`backend.twins[0].link`) and helper calls (`backend.twins[0].currentView()`). A non-literal index on a component segment is an error (SW2010, WP1-D05). A literal index outside the multiplicity is an error (SW2002, WP1-D06). Roots stay non-multiple top-level occurrences; only parts inside the root are indexed. This amends "Nested/indexed association paths and intermediate component indexes remain unsupported" of ADR 0020 for intermediate indexes only. Association paths stay unindexed. |
| WP1-S08 | **Indexed call paths elsewhere.** Outside test scripts, a call path that contains an index is an error (SW2006, WP1-D07). |

A single part takes no index, and an unindexed part family is not an inspection path (SW2002). Helper calls on an indexed part keep the restrictions of every extra owner: they neither communicate nor suspend.

```swaml
package Fleet {
  enum LinkState {
    offline, online
  }
  datatype VehicleView {
    vehicleId: string;
    speed: int;
  }
  component def Twin {
    attribute link: LinkState = LinkState.offline;
    attribute latest: VehicleView = { vehicleId = ""; speed = 0; };
    operation attach(vehicle: string) {
      link = LinkState.online;
      latest.vehicleId = vehicle;
    }
    operation currentView() returns VehicleView {
      return latest;
    }
  }
  component def Backend {
    component twins: Twin[2];
  }
  component backend: Backend;
  test 'Twin inspection' of backend {
    assert backend.twins[0].link == LinkState.offline;
    backend.twins[0].attach("TRK-101");
    var shown: VehicleView = backend.twins[0].currentView();
    assert shown.vehicleId == "TRK-101" and backend.twins[0].latest.vehicleId == "TRK-101";
    assert backend.twins[1].link == LinkState.offline;
  }
}
```

SW2010 reports a script without of, an actor that is not associated or not interface-only, the subject used as an actor, private reads or non-subject direct calls from a use case, and test inspection outside the subject and explicitly associated software roots. SW2004 reports emission and call endpoints of the wrong shape, kind or direction and SW2005 input endpoints; SW2006 reports a receive statement answering a request outside case scripts, communicating or suspending test-helper calls outside the primary subject and answering branches without a reply on every path; SW2002 reports values, bindings and results.

### Expected messages (0.5)

A case script states a message the parts of its subject must exchange with `expect` ([ADR 0033](../decisions/0033-case-expectations.md), issue #88). The run checks it at the message's offer; the statement never sends, injects or changes a message, so destination injection stays forbidden (chapter 2.1). In [example 67](../../examples/67-case-expectations.swaml) the anti-pinch function of a door reports to the watchdog manager, and stops the motor once the actor strip detects an obstacle:

```text
expect door.antiPinch.wd.alive(true) from check to door.wdgM within 20ms;
send strip.sensor.obstacle();
expect door.antiPinch.motor.stop() from detect to door.driver within 1ms;
expect door.antiPinch.wd.alive(false) from detect to door.wdgM;
```

| ID | Rule |
| --- | --- |
| EXP-G01 | **Grammar.** `expect sender.port.member ( values )? (from operation)? to receiver (within Duration \| within ( Expression ))? ;`. `expect`, `from` and `within` are contextual words of 0.5: they stay basic names everywhere else, and a 0.4 name `expect`, `from` or `within` keeps its meaning. A statement beginning `expect` followed by a path was a syntax error in 0.4. |
| EXP-S01 | **Where.** `expect` is a statement of a use case or test script, wherever a script statement may stand; anywhere else it is SW2030 (EXP-D01). |
| EXP-S02 | **Sender and message.** The sender path is the case's subject or an occurrence inside it, a part family member named by a literal index (WP1-S06), followed by one of its ports, a port family element named by a literal index (PRT-S10), and a member of that port. A path outside the subject is SW2010 (EXP-D02), and so is a part family named without its index (SW2002, EXP-D02). The member is one the sender's port sends after reversal: a provided event or attribute, or a required operation, whose request is the message (EXP-D04). A boundary port that forwards the member from a part inside sends nothing itself; the expectation names the port that sends it (EXP-D04). |
| EXP-S03 | **Receiver and route.** The receiver is the subject or an occurrence inside it, or one of that occurrence's ports. A route of the member from the sender's port must reach a port of the receiver after forwarding, or a port inside it that one of its boundary ports forwards to (the run offers the message to that inner port), as a run of the case's package resolves routes (chapter 2.3); otherwise SW2030 names the ports it does reach (EXP-D05). |
| EXP-S04 | **from.** `from op` names an operation of the sender occurrence (EXP-D06). If op neither sends the member through the sender's port, or element, nor calls locally an operation that does, the statement warns with SW2031 (EXP-D07): a case may be written before the send exists, and fails until it does. |
| EXP-S05 | **Values and deadline.** Values, when the parentheses are written, are as many as the message carries: the attribute's value, the event's parameters or the request's `in` parameters (EXP-D08), each typed as that payload, with the expression rules of a send. Without parentheses any values meet the expectation. The deadline has the rules of a `wait`: a duration literal, or a computed duration in parentheses (WP4-S03), evaluated when the statement starts. |

What is missing for an expectation, a part, a port, a member, a route or the `from` operation, is one SW2030 at its place whose diagnostic data names what is missing and where it would go (`data.missing` with the occurrence, structure, port or connection ends), so an editor offers to create it in the same edit (EXP-D03, EXP-D05, EXP-D06). An edit that would also add emitters to other providers of a port definition shows its preview before it is applied. Expectations run as chapter 6.7 states (EXP-R01 to EXP-R04).
