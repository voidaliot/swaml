# 9. Formal semantics

Normative schemas of [swa.ml 0.7](../LANGUAGE_SPECIFICATION.md). These constrain implementations without claiming a mechanically proved metatheory.

## 9.1 Domains

Let D be the resolved declaration/effective-member graph, O the finite indexed occurrence tree, Γ a typed lexical environment, σ occurrence stores, ρ activation locals, Q per-connection/direction/member buffers, A activations, M state/timer generations, R correlations, L serial locks, B pending releases and t integer nanoseconds.

```text
C = (D, O, σ, Q, A, M, R, L, B, t)
D ⊢ O valid
D; Γ ⊢ e : T ! ε
D; Γ ⊢ s ⇒ Γ'
C —observation→ C'
```

The configuration also holds sample cells S, per port occurrence and sampled member (WP6), initialized to the member's initial value. Queued messages in Q carry their delivery ordinal; an operation with states looks at its owned input in delivery order (chapter 6.5, SIF-R05).

Values are bounded primitive scalars, nominal enums/records and fixed copied arrays; void has no inhabitant. Effect ε retains read/write/communication/suspension flags, with pure as empty. Transitive union over an acyclic call graph computes effects. The maximum class is a presentation of these flags rather than permission to erase a write beneath suspension.

## 9.2 Typing schemas

| Construct | Premises and result |
| --- | --- |
| x / x.field / x[i] | x in Γ; nominal record field or integral array index; result declared type; dynamic index must be in extent |
| x[i].f… / x[i][j]… | x in Γ; each selector is a record field or an integral array index; the result is the selected type; literal indexes are in extent; a copy |
| Enum.literal | No live first-segment value shadows the enum; unambiguous accessible nominal enum and literal |
| operation(args) | Resolved same-owner/nested or imported pure definition; copied typed in arguments; mutable compatible out targets; result declared type; effect is union of arguments and callee |
| p.member(args) | p is owned, member requires operation; arguments satisfy signature; effect communicates and suspends |
| case subject call | Exact primary software subject; copied typed arguments/results, actual serial operation context and normal effects; suspension releases/reacquires its lock, caller context restores on return/failure; local activation semantics, no implicit route or schedule release |
| test occurrence access | Resolved own-package executed software root is the subject or an explicit association, followed by single effective parts or part family members with literal indexes in range; reads use its live store under its lock, helper calls outside the exact primary subject neither communicate nor suspend; no ownership transfer or direct attribute assignment |
| try(e, f) | e:T and f:U assignable to T; lazy f; effect union; no fallback only when T is void |
| if (c) a else b | c : bool; a : T1, b : T2 with common type T under scalar widening, otherwise identical types; neither void; effect ε(c) ∪ ε(a) ∪ ε(b) without suspension; only the selected branch evaluates; a whole expression, never a statement |
| now() | result duration, elapsed simulation time t; effect reads state; not in initializers or constant expressions (SW2007, WP4-S05) and not in the condition of an `if` standing directly in a state of a waiting machine (SW2006, SIF-S05); never a stale read |
| duration literal | Result duration (DUR-S01), a nonnegative safe integer in nanoseconds; positive in the 2.2 positions |
| computed duration `(e)` | e has type duration (DUR-S02); in wait and receive timeouts without suspending calls; in state timers pure or reads state; in periods and deadlines in the constant sublanguage, with exact integral `/`, valued per occurrence |
| `p.m` sampled | p an owned, non-forwarded port; m a required attribute that declares an initial value in the definition p has in the occurrence; result the member type; effect reads state (WP6) |
| release guard | bool; pure or reads state; on every, receive and after entries; scope: attributes, sampled ports, `now()`, receive bindings, not the operation's parameters (WP7) |
| var x:T=e | Compatible value, fresh live name; Γ extends with mutable x; suspension allowed only when e is whole call/try |
| x=e | Mutable local/out/attribute, compatible type; attribute write adds write effect; same whole-expression suspension rule |
| place = e | The root is a mutable local, an assigned out or a non-const attribute; e is assignable to the place type; the effect adds a write of the root; the whole-expression suspension rule applies |
| return e | e assignable to owning operation result; expression does not suspend; success copy-back |
| if/while/until/assert | bool condition; optional loop limit uint-compatible and evaluated once |
| for | Fresh initializer scope; bool condition; mutable typed update; fresh body scope each iteration |
| for in | Collection T[n], explicit compatible element type; copied collection; fresh element/body scope |
| wait/receive | Suspended continuation; owned input with explicit payload binding for receive; no implicit failure/payload name |
| state condition | bool, effects pure or reads state; an `if` in a state's braces is tested at every look of the state (SIF-R02) |
| concurrent entry | Callee transitive effect has no write and body has no states |
| parallel (3.1) | Two or more parts, each a block typed in the scope around the parallel with its outer locals read only (PAR-S06); in the flow or last in a state's braces; effect the union of its parts' effects |
| addition (3.2) | A child usage without redefines named like a part of its owner's base: its base is that part, so its environment is the part's effective members followed by its own (ADD-S01, ADD-S06); no other definition or multiplicity (ADD-S02); a written member or entry with an inherited name or trigger identity only with redefines (ADD-S03, ADD-S04) |
| inline part (0.7) | An untyped child body that is no addition supplies its entire environment, including when it explicitly replaces an inline part. Expand one occurrence per index before execution (INL-S01, INL-S02, INL-S05). |
| attribute initializer | Explicit destination type; empty state environment; pure effect |

Scalar type assignability uses widening, with checked integral value conversion in assignments/parameter initialization. Port compatibility is structural by member name with contravariant operation inputs and covariant output/result payloads. Nominal records/enums do not become structurally equivalent. Array values preserve invariant element type/extent; literals are checked elementwise.

## 9.3 Transition schemas

| Rule | Configuration change and observation |
| --- | --- |
| initialize | Expand O, create separate σ[o], initialize all before startup release |
| release | Add fresh activation to B with release time/cause/deadline; bounded admission or explicit violation |
| dispatch | Acquire L[o] for serial work; copy entry arguments under lock; concurrent work captures σ[o] snapshot |
| local step | Evaluate in ρ plus live serial σ or captured concurrent snapshot; update copied cells and emit source-provenanced observations |
| place write | Evaluate indexes, then the right side; read σ[o] or ρ at the root; check the indexes; write the root with one place replaced; `write` with `place` |
| suspend | Save continuation/ρ; remove serial lock; register wait timer, receive alternatives or pending request |
| computed duration | Evaluate e when the statement starts waiting, or for a state timer when the entry actions finish; v ≤ 0 or v unsafe is `DurationRange`; wait/timeout register expiry t + v with `durationNs`; a state timer registers expiry t_update + v with a `timer` observation |
| ready | Mark continuation ready; serial continuation must reacquire lock before reading current σ |
| offer | Resolve alias chain, select connection/member queue, copy payload, apply latest attribute replacement or policy overflow/delivery |
| request | Create unique pending R[r] with expiry t + requestTimeout; offer request; suspend caller |
| reply | Before expiry and while pending, set immutable succeeded/failed terminal, copy success result/out, ready caller |
| timeout | At expiry, pending becomes failed; ready failure continuation; tie beats reply |
| try success/failure | Return e value on success; on RuntimeFault evaluate fallback lazily with existing σ/Q effects retained |
| state arrival | Observation, timer start, entry once, computed timers; a parent reaches its first inner state, every other state makes its arrival look and waits unless it leaves; from 0.4 a state with nothing to look at rests (SIF-R01, RST-S01) |
| look | Levels outermost first, items in written order; present lines and every statement run; the first leave ends it; it runs to completion holding L[o] unless a block suspends (SIF-R02, SIF-R12) |
| state wait | Timers that ran out first, then drop unnamed owned input, then a queued named message (picked now) or a pending wake in zero time (the wait end at phase 2), else wait without L[o] for a timer (phase 1), a named delivery (phase 2) or a wake (SIF-R05, SIF-R07) |
| wake | At the unlock of another activation of o that wrote an attribute in the read set of a waiting state, or at the delivery event of a sample in its read set: a look with nothing present; while the machine is busy, a pending wake served by its next look (SIF-R07) |
| own re-look | After a look of a waiting machine that did not leave and whose event line wrote a name read by a statement before it: one look with nothing present (SIF-R08) |
| zero-time loop | A loop that runs without time passing ends at the step limit (`StepLimit`, SIF-R18); there is no loop detection |
| periodic release | Resume the one activation of a periodic machine: evaluate the release guard (false: `skip` with the activation), drop unnamed owned input, take the first-delivered named message, look once; leaving continues in the release; a second arrival of a state in the release ends it (held); the end of the body ends the release with no state (`periodicEnd`), and the next release starts the flow again (SIF-R14 to SIF-R17) |
| leave | Block statements before the leave, exits innermost first, entries outermost first, the target's arrival look (SIF-R09) |
| fork | Add one flow per part to the activation, each with a copy of ρ; the forking flow waits at the parallel, or its state waits as their parent (PAR-R01, PAR-R02) |
| part step | Unplaced, a part takes steps as an activation of the instant does, in block order after the activations released before the fork, sharing L[o]; on a Task the part that runs keeps running until it waits or ends, then the next ready part of its activation goes on in block order (SCH-R04); L[o] is released when no flow of the activation runs (PAR-R03) |
| join / end parts | The last part to end resumes the owner (the state that holds the parts is left as by `exit;`); a leave, return or failure ends every part, then `on exit` of the states left in the stated order (none on failure) (PAR-R04 to PAR-R06) |
| shared input | When no flow of the activation runs, present one owned message to every flow waiting in a state that names it; settle it when all looked (PAR-R07) |
| sample | At the delivery event of a value whose offer is not older than the offer of the value S[p, m] holds, S[p, m] := value, with a `sample` observation; a read sees the updates ordered before it in the event order (time, phase, insertion ordinal), and one activation sees one value of a cell between two suspensions (WP6) |
| guarded dispatch | At the first execution step, before the arguments, evaluate the release guard. False (no argument is evaluated): cancel the deadline, release L[o], record `skip`, release `after` targets as on completion, and discard a receive entry's input (`discardInput`, `releaseGuard`). Failure: `failure` with the entry as source (the failing statement of a called operation), no successors (WP7) |
| ordered selection | Equal (t, phase) items are ordered by descending Task priority (unplaced items at 0), then Task-placed before unplaced, then by Task declaration rank and in-task position, then by insertion ordinal (WP8-R01); on a Core that has Tasks only the activation that holds the Core (from its dispatch or resumption to its next wait or end) may take a step, unless a ready activation preempts it: its Task has a higher priority and the holder's Task is preemptive or its own Task is an isr, and it needs no lock another activation holds; it then holds the Core until it waits or ends, and the one it preempted holds it again (SCH-R02, `preempt`). The selection among the others applies when the Core is free (WP8-R02). Every statement that runs to its end ends a step (SCH-R01). This is one admissible order: the language leaves the order of steps that no happens-before relation orders open, and the run lists accesses whose order it chose (`orderDependences`, SCH-R03), at the places SCH-R03 covers; the kinds it does not cover (parts of one activation on one Task, a key order that a lock on another Core could have changed, a holder's statements after a preemptor it made ready, instants past the work bound) are never listed |
| complete | Finish activation and unlock; correlated reply is offered separately; successful whole completion releases after targets fresh |
| violation | Deadline, activation overflow, step/concurrent resource or clock failure stops the reference run and bypasses try |
| case script | A fresh package configuration adds one serial script activation after startup releases; direct primary-subject calls borrow its actual serial context, script emissions/requests/receives use actor ports, on call replies to the pending correlation, and script completion or failure stops the run |

At terminal correlation, later replies cannot change R. Receive statements preserve queued early input. A state's unnamed input is dropped while it waits and leaves its timers intact. A state's timers count from its arrival, before `on entry`. When a state begins to wait, timers that ran out make a look first, then queued input is looked at in delivery order (chapter 6.5, SIF-R01 to SIF-R06). Deadline/timeout measurements include suspension and backlog; zero-cost interpreter steps do not supply physical cost evidence.

## 9.4 Projection and adequacy

A conforming reference trace records enough identity and order to reconstruct observable writes, messages, state changes, waits and terminals under its chosen assumptions, including the statement identity that caused each one. The initial configuration of a package target expands every top-level software occurrence and adds the package connection queues; a component target expands one top-level occurrence and adds none. A view, from 0.5 a saved view of a tool (chapter 4.3), is a pure identity selection function over D/O; Timing additionally projects a separately identified trace. No view transition changes C. A bounded run ending at a horizon retains live/open intervals. Source hashing belongs to hosts. Kernel/target refinement must preserve these observations or explicitly report unsupported semantics; syntax acceptance alone is insufficient.
