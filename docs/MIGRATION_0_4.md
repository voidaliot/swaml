# Migrating swa.ml 3.2 sources to 0.4

swa.ml 0.4 is the edition of release 0.4.0. It follows 3.2: the project renumbered its releases into 0.x, and the edition is the major and minor number of the release ([RELEASE_NUMBERS.md](RELEASE_NUMBERS.md)). The normative text is the [0.4 specification](LANGUAGE_SPECIFICATION.md); this guide explains what changes for a 3.2 source and how `swaml migrate` rewrites it. The [release notes](RELEASE_0_4_0.md) list everything 0.4.0 adds.

Run `swaml migrate` on 3.2 sources (it also still rewrites 2.2 state machines, as in 3.0). Every rewrite is a token edit of the source, so comments, layout and every other token are kept. Two later changes are planned for 0.5.0: views move to an editor side file (#79) and schedules change (#72); each will come with a migration of its own.

## What changes

| 3.2 | 0.4 | Rule |
| --- | --- | --- |
| `record Reading { value = 2.5; unit = "C"; }` | `{ value = 2.5; unit = "C"; }`: a value in braces takes its data type from its place | KWR-S02 |
| `operation reset() returns void { … }` | `operation reset() { … }`: an operation without `returns` has no result | KWR-G01 |
| `publish p.changed(1);` | `send p.changed(1);`: `send` emits attributes and events alike | KWR-S03 |
| `on call api.get(k) get(k);` (schedule entry), `on call bank.link.authorize(a) { return false; }` (receive branch or case script) | `on receive …`: a schedule entry or branch on a provided operation serves it | KWR-S01 |
| `while (c, 3 times) { … }`, `until (c, n times) { … }` | `while (c, 3) { … }`, `until (c, n) { … }` | KWR-G01 |
| `provides idempotent operation get(key: int) returns real;` | `provides operation get(key: int) returns real;`: a request on an `atLeastOnce` route may be served more than once, as before; 3.2 required the mark on such a route (SW2013) but never checked that the operation is harmless to repeat, and 0.4 drops that requirement | KWR-S04 |
| `interruptible { B } on receive p.m(x) { H }` | a state whose event line handles the message and leaves, or a hand rewrite (below) | KWR-G01 |
| a state with nothing to look at (only `on entry` and `on exit`, in it and its parents), which 3.2 passed through | the same state rests for good; write `exit;` as its last item to go on | RST-S01 |

The removed words are basic names in 0.4: an attribute, a member or a binding may be called `record`, `call` or `times`, as example 32 shows. In 0.4 each removed form is one syntax error SW2000 at its word, which says what 0.4 writes and ends with `swaml migrate <file> rewrites it.` (KWR-D01); the other syntax errors of the file stay at their places. A resting state gets the information SW2024 with the quick fix that writes `exit;` (RST-D01).

Runs do not change apart from the cases below: an event is still observed with the kind `publish`, and a served request is still released with the cause `call`, so traces and tools that read them keep working.

New in 0.4, with nothing to migrate: a part may be written inline inside a component, `component cpu { … }` without a definition (INL-S01, [ADR 0029](decisions/0029-inline-parts-and-definitions.md)). Two messages change, their codes do not: `component x;` (INL-D03) and a `redefines component` without a definition (INL-D04), which 3.2 reported as `A child usage requires a component definition.`.

## Running swaml migrate

```sh
swaml migrate [--write] file.swaml|directory [more files or directories...]
```

- **Dry run by default.** For each file that changes it prints the forms it rewrote with their counts, each rewritten region and each state that gets `exit;`, and the changed lines, old (`-`) then new (`+`). `--write` writes the files.
- **Every file or none.** Every migrated text is validated with the 0.4 language as one workspace with the other files given, unchanged ones included, so give every file a model needs. When a file is refused or a migrated text does not validate, nothing is written for any file; the errors are reported at positions of the file as it is on disk. Files that are separate models, such as the steps of a tutorial that each declare the same package, are migrated one at a time.
- **A 0.4 file is left as it is.** A file that holds no 3.2 form has nothing to migrate, and a state in it with nothing to look at gets no `exit;`: it rests, which SW2024 marks with its quick fix; the command's last line says so when a file has nothing to migrate. Run the command on 3.2 sources only: a 0.4 file that uses a removed word as a basic name, such as an attribute named `times`, is not a 3.2 form.
- **Exit codes**: 0 when every file migrates or has nothing to migrate (a dry run included), 1 when a file is refused or a migrated text does not validate, 2 on a usage error or a file that cannot be read.

The 3.2 [service example](../examples/07-client-server.swaml):

```text
m32/07-client-server.swaml: 3.2 forms rewritten (idempotent x1, publish x1, call x1)
    @@ line 4 @@
    -    provides idempotent operation get(key: int) returns real;
    +    provides operation get(key: int) returns real;
    @@ line 15 @@
    -      publish api.changed(1);
    +      send api.changed(1);
    @@ line 18 @@
    -      on call api.get(k) get(k);
    +      on receive api.get(k) get(k);
Dry run: 1 file(s) would change, 0 file(s) have nothing to migrate; nothing written (run again with --write).
```

A value in braces needs a place that gives it a data type (KWR-S02): the value of a typed variable, attribute, field, parameter or result, an element of an array of a data type, or a comparison with a typed value. `record T { … }` in a place that gives no type, such as the operand of a conditional assigned to nothing typed, migrates to a text that does not validate, SW2002 `A value in braces needs a data type from its place: …` (KWR-D02); give the place a type, for example with a typed `var`.

## States that rest (issue #77)

Up to 3.2 the flow passed through a state with nothing to look at, a *named step*. From 0.4 every state waits, and such a state rests there for good (RST-S01), unless a failure ends the activation or, in a part of a `parallel`, something ends the part. `swaml migrate` writes `exit;` as the last item of every such state, which keeps the 3.2 run:

```text
m32/04-stateful-function.swaml: exit; added to 1 state(s)
  18:13 States::Demo.lamp: state Done gets exit; (3.2 passed through it, 0.4 would rest there)
    @@ line 19 @@
    +        exit;
```

A state that should rest, such as a terminal fault state, keeps no `exit;`; the information SW2024 then marks it, and the trace shows the flow waiting there.

## Interrupt regions

0.4 has no interrupt regions. Work that a message cancels is a state whose event line names the message and leaves the state: leaving cancels what waits in it and keeps every committed effect, and a part waiting on a request has the request cancelled (PAR-R05). `swaml migrate` rewrites a region as such a state when that keeps the 3.2 meaning of every message that arrives while the operation runs: the region's handler becomes the event line `on receive p.m(x) { H exit; }`, and the statements between the region's waits become timer lines `after D { … }`. The 3.2 [interrupt example](../examples/19-interruptible-function.swaml):

```text
m32/19-interruptible-function.swaml: 3.2 forms rewritten (publish x1, interruptible x1)
  19:7 Interrupts::Receiver.work: interruptible region -> state Region1
    note: a message on input.message that arrives at the instant work is released, before it reaches the region, was discarded by 3.2 and now reaches state Region1 (SIF-R06)
    @@ line 19 @@
    -      interruptible {
    -        wait 8ms;
    -        last = 99;
    -      } on receive input.message(value) {
    -        last = value;
    +      state Region1 {
    +        on receive input.message(value) {
    +          last = value;
    +          exit;
    +        }
    +        after 8ms {
    +          last = 99;
    +          exit;
    +        }
```

The state is named `Region1` (`Region2`, … for more regions of an operation, avoiding names in use); rename it to say what the work is. One difference stays, and the command prints it as a note with every region it rewrites: a message that arrives at the very instant the operation is released, before its activation reaches the region, was discarded by 3.2, since no region was armed yet, and in 0.4 it reaches the state, whose arrival look takes it (SIF-R06). Check that this cannot happen in your system, or that keeping the message is what you want.

### Regions the command refuses

`swaml migrate` refuses a region, with its position and the reason, where a state would change what a message does; nothing is written then. Rewrite these regions by hand:

| Reason | How to rewrite it |
| --- | --- |
| The region stands inside another statement (an `if`, a loop, a receive branch, another region) | States stand in the flow of their operation. Write the surrounding steps as states too: a receive statement becomes a state with one event line per branch. |
| The operation has parameters or a result | An operation with states has neither (SIF-S01). Release a waiting operation `on start` and let its first state receive what the parameters carried. |
| The operation is not released by exactly one `on start` entry | Before and after the region 3.2 discarded the region's message; a state that waits for the request itself keeps that meaning only when it names it. Release the operation `on start` and wait for the request in a first state. |
| The region stands in an operation usage (`operation work: Def { … }`) | Write the work in an operation of the component, whose flow the states can stand in. |
| The operation waits outside the region | 3.2 discarded the region's message during that wait, a state would keep it. Write the wait as a state, or move it into the region's state. |
| The region suspends other than at a wait written in it, or the handler suspends | A state's timers stand for the region's waits only when the region waits directly. Split the work into states with their own timers. |
| The operation, the region or its handler calls an operation of a component | A part or a specialization, in any file, may redefine that operation with a body that waits (an operation usage `operation pause: Delay { wait 4ms; }` included), and the command cannot see every such file, so it does not rewrite the region. A call of a nested operation or of a package operation runs its own body and is followed. Check what the operation does where the component is used, then write its waits as states. |
| The operation calls a name that no file of the run declares | It may be inherited from a definition the command was not given. Give the command every file of the model, or rewrite the region by hand. |
| The region returns | `return` does not stand in a state (SIF-S04). End the flow instead. |
| The region holds another region | Rewrite both, as nested states or as states one after another. |

The three regions of the 0.3.3 examples that the command refuses were rewritten by hand this way, and their compatibility gate keeps every verdict and final store:

- **Example 32, `listen`**: the region stood in a receive branch. The receive statement became the state `Waiting` with one event line per branch, the region the state `Converting`, whose timer runs the conversion and whose line on `input.abort` ends it, and a final `Done`:

```text
operation listen() {
  var raw: byte = 0;
  wait 3ms;
  state Waiting {
    on receive input.sample(value, times) { raw = value; last = value; use = use + times; exit; }
    on receive control.hold(code) { path = "held"; use = code; to Done; }
  }
  state Converting {
    after 1ms { scale(raw, test); exit; }
    on receive input.abort(reason, code) { path = reason; approval = { by = name; to = path; associate = reason; case = code; }; exit; }
  }
  state Done { exit; }
}
```

- **V2X showcase, `backoff(attempt)`**: the operation had a parameter and was released by every `backoffRequested` event. It became `backoff()`, released `on start`, with the state `Idle`, whose line on `backoffRequested(attempt)` computes the delay, and the state `Waiting`, whose 250 ms timer counts it down and whose line on `backoffAborted` goes back to `Idle`.
- **Door controller showcase, `writeAllJob`**: the operation was released by the request `writeAll`. It became a machine released `on start` with the states `Idle` (waiting for `writeAll`), `Programming` (4 ms) and `Hanging` (300 ms when the flash hangs); `cancelWriteAll` leaves either busy state for `Idle`, and the shared work moved to the operations `finishWriteAll` and `cancelWriteAll`.

## Tools

A tool that reads the projection sees a port member without `idempotent` and a serving schedule entry with the trigger `receive {endpoint}` (3.2: `call {endpoint}`), so the trigger identity of a serving entry changes (KWR-M01). The AST has no `Interruptible` node and no `RecordLiteral.type`; `recordTypes` gives the data type of a value in braces.
