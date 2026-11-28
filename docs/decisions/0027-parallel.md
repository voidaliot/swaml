# ADR 0027: Parallel

Status: accepted for standard 3.1, 28 November 2026; released with swa.ml 3.1 on the same day. An addition to [ADR 0026](0026-states-in-the-flow.md); every 3.0 source keeps its meaning. The normative rules are chapter [3.6](../spec/03-behavior.md#parallel-31) (text and static rules, PAR-G01 and PAR-S01 to PAR-S07), [4.4](../spec/04-systems-and-conformance.md) (diagnostics PAR-D01 to PAR-D07) and [6.5](../spec/06-execution-contract.md) (execution PAR-R01 to PAR-R08, observations PAR-T01 to PAR-T04).

## Context

States in the flow (3.0) give one operation one place at a time. A controller that checks two things at once, or a state in which two independent concerns wait, such as a charge that ramps and counts energy while a watcher checks the temperature, needed a second operation released on start and attributes to coordinate the two, or a product of states written by hand. The owner asked for the minimum: one new keyword, for parts that run at the same time, which states may contain.

## Decision

1. **One contextual word, `parallel`, followed by two or more blocks**: `parallel { a(); } { b(); }`. Each block is a part, a flow of its own, which may contain states. There is no `fork`, `join`, `and` or `region`. `parallel` stays a basic name, so every 3.0 source keeps its meaning (`parallel = 1;` and `parallel();` are an assignment and a call).
2. **In the flow, a fork and its join.** The flow waits at the parallel until every part has ended, then goes on with the next statement.
3. **In a state's braces, the state's parts.** The parallel stands last in the braces, after the items, and the state has no inner states and no second parallel: the parts are its inner content, as inner states are a parent's. It is forked once, when the state's arrival look does not leave, and never again while the state stays entered: "`if` never waits. The state waits, and looks at what is inside its braces again each time something happens to it" applies to the state's items, and the parallel is not an item. While its parts run the state waits as a parent: its lines, timers and statements apply. When every part has ended, the state is left as by `exit;`, as a parent is left when its last inner state exits.
4. **A leave ends every part.** A `to S;` whose target is outside the parallel, a line of the state that holds the parts (or of a state around it) that leaves, a `return` and a failure end every part at once, where it is. Leaving runs `on exit` of what is left, innermost first, as 3.0 does when a parent is left: the leaving part's states (it left them), then the other parts in block order, each from its innermost state outwards, then the states around the parallel. A failure runs no `on exit` (SIF-R17). `return` stands where 3.0 allows it, in the flow, so in a part of a parallel in the flow; it ends every part and the operation, and in a called operation it returns from that operation.
5. **One message, every part that waits for it.** A message is presented once, at the same time, to every flow of the activation that waits in a state naming its member, the state that holds the parts included; each of them looks with it and each reacts. A message that no waiting flow names is dropped while every flow waits, as today, and stays queued while a flow is busy elsewhere.
6. **Interleaving is the 3.0 rule for activations at one instant.** Parts of one parallel run in the activation of the operation, share its lock, deadline and Task, and interleave with each other and with other activations statement by statement, in a deterministic order: the parts after the activations released before the parallel started, in block order, with exactly the switching points 3.0 has (an `if` in a state's braces is no step, SIF-R12). No new step rule is introduced: the one scan of ready activations in the reference interpreter decides it for parts too, so the outcome of [issue #72](https://github.com/voidaliot/swaml/issues/72) for activations applies to parts unchanged.

## Decided beyond the owner's rules (conservative)

- **Locals.** A local declared in one part is not visible in another. A part reads the locals and parameters visible at the parallel but never assigns them (PAR-D06): parts share only the component's attributes, so no local is written by two flows. The parts of a parallel in a state's braces see the flow's scope, not the locals of the state's look.
- **Fewer than two blocks** is an error (PAR-D02), not a syntax error, so a half-typed parallel keeps the rest of the operation.
- **Jumps.** A part never jumps into a state of another part, and nothing jumps into a part from outside it (PAR-D07); `exit;` and `to S;` stand in a part's states, not in its plain flow.
- **Where a parallel stands.** In the flow or directly in a state's braces; never in `on entry`, `on exit`, an event line, a receive, an interrupt region, a statement standing in a state or a case script (PAR-D01). A part contains no interrupt region (PAR-D05), and a periodic machine contains no parallel (PAR-D04): their interplay with parts would need rules of their own.
- **Wakes.** A write of one part wakes another flow of the activation whose state reads it, at the end of the writer's segment, as a write of another activation does (SIF-R07).
- **Input while a flow runs.** The activation's input is looked at when none of its flows is running, as a 3.0 machine looks at its input when it begins to wait. While a message presented to several flows is being looked at, no other message is presented; when no flow ran a line for it, it stays queued for the states they reach (SIF-R06). A leave taken in one of these looks waits until all of them have looked, so that each reacts, and the first leave is taken; a leave of a flow that was not presented the message is not delayed. A busy part does not see a message that waiting flows took.
- **Locals at the fork.** A part starts with a copy of the values of the locals around the parallel; a later write of the forking flow is not seen by the part.
- **A parallel in a called operation.** Its parts write for the flow that waits at it: a state whose statement calls such an operation is not woken by its own call.

## Alternatives not taken

- **Parts as separate activations** (one activation per part, each with its own lock): parts could not share the state that holds them, and a leave could not end them in one step.
- **A whole part, then the next** (no interleaving): simpler, but a part that never waits would starve the others, and it would be a step rule of its own, which issue #72 is to decide for every construct.
- **Restarting the parallel at every look** of the state that holds it: it would contradict the rule that a state waits and its statements only check.

## Consequences

- Every 3.0 source keeps its AST, diagnostics, results and traces apart from `profile` and `languageVersion` (compatibility gates 1, 2 and B; the 3.0 examples, compared with a 3.0 build).
- Part activations are named `a.n` after their owner `a`; `fork`, `partEnd` and `join` observations record them, and `machines["c.op"].parts` names the state of each running part.
- The stale-read warning (SW2011) sees suspensions inside parts but does not analyse the interleaving of parts with each other.
- Flow View and the other projections of the adjacent editor do not draw parallels yet; that is the editor's own work.
