# AI authoring with swa.ml 3.2

Treat swa.ml as typed source that must be validated, rather than prose to approximate. Start with [the usage guide](USER_GUIDE.md), inspect a relevant [complete example](../examples/), and read the affected normative chapter. Pin parser 3.2 and the exact package revision. Use the portable repository skills [swaml-author](../skills/swaml-author/SKILL.md) and [swaml-validate](../skills/swaml-validate/SKILL.md); they are versioned with the language and may be installed in the user's agent skill directory. They do not authorize publication or external messages.

## Build a model from intent

Identify execution roots and reusable component definitions. Assign each persistent value to one component attribute, configuration to const attribute and scratch data to var. Identify every exchange before writing behavior: give its two sides owned port members with provides/requires, then an explicit connect route. Decide which inputs are queued events and which are latest attributes. Bind each input exactly once.

Write operations with explicit parameter/result types. Use return for values, expressions for calls and statements for void calls. Nested operations take explicit inputs; they do not capture enclosing locals. A package operation def is parameter-only reusable behavior. Use a usage to reuse its signature/body. No class/function/calc/interface, role suffixes, call/as syntax, profile or 2.2 state-machine syntax is accepted.

Put activation in one schedule. Use on start/every/receive/call or after same-owner operation. Select complete policy definitions where Default is unsuitable. Keep remote calls as whole initializer/assignment/statement forms, optionally in try. Recheck live attributes after suspension; use concurrent only when the transitive operation graph cannot write. Copy-back of out parameters occurs only on success.

Write behaviour that waits as states in the flow ([usage guide](USER_GUIDE.md#model-behaviour-over-time-with-states), [chapter 3.6](spec/03-behavior.md#36-states)): `state s { … }` holds `on entry`, `on exit`, event lines `on receive p.m(x) { … }` and `after D { … }`, statements and, last, inner states; it is left by `exit;` (go on with what is written next) or `to s;`, the only bodies written without braces. Translate a lifecycle sketch directly: the first state is the first `state` in the flow; a choice between next states is an `if` in the flow or `if (g) to s;` in the state; several outcomes of one message are an `if`/`else if` chain in its line; the end is the end of the flow; behaviour shared by several states is written once on a parent; a request that must survive a state that cannot act on it is a variable written by a parent's line, because a waiting state drops what it does not name; a condition that waits for time is `after D`, never a `now()` test in a state's `if`. `if` never waits. Plain statements in a state run at every look, so count events in a line's block. A periodic behaviour is an operation with states released `on every P`, with no extra keyword. An operation with states is parameterless and void, has exactly one `on start` or `on every` entry and is never called. Do not write `initial`, `final`, `when` or `defer`; they are not swa.ml syntax since 3.0. Convert an existing 2.2 file with `swaml migrate` ([tooling](TOOLING.md#migrating-22-state-machines)) rather than by hand, and review the dry run before `--write`.

For work that runs at the same time, write `parallel { … } { … }` (3.1, [chapter 3.6](spec/03-behavior.md#parallel-31)): in the flow it waits for every part, last in a state's braces it holds the state's parts, forked once. Write each part's locals in that part and share values through attributes; a part never assigns a local declared outside it, never jumps into another part, and its leave out of the parallel ends every part. Do not write a parallel in `on entry`, `on exit`, an event line, a periodic machine, an interrupt region or a case script.

Multiplicity is literal and paths are indexed explicitly. Deployment targets are platform Node occurrences. Requirements express intent. A case without statements records intent; a case with statements drives its primary subject through normal operation calls or associated interface-only actor ports and runs with swaml test, as bounded evidence rather than proof. A package is a closed context: declare top-level component occurrences, join their ports with package connections, connect (customer.panel, atm.panel);, and write use case Name of subject { … } or test Name of subject { … } as package members, where the subject is a top-level occurrence of the same package. Write script-driven external systems and stubs as interface-only components (ports only) and associate them with associate customer to Name;. Script endpoints use occurrence.port.member, and on call bank.link.authorize(amount) { return true; } answers a stub request. Private reads and direct helper calls on parts/peers remain test-only; a normal primary-subject call works in either case kind. Claims are package links: satisfy Requirement by design; and verify Requirement by Test;. Quote names that contain spaces, letters outside ASCII or reserved words, such as 'Withdraw cash'; from 3.0, view, state, in and out are contextual and need no quotes. One associate statement may list occurrences and cases, associate truck, van to 'A', 'B';, which associates every pair; never repeat a pair. Select a value with the whole-expression conditional x = if (c) a else b;, parenthesized as an operand, never as a statement. View definitions select existing identities, with geometry separate.

To add to a part a definition already has (3.2, [chapter 1.2](spec/01-structure-and-types.md#additive-usages-32)), write the part's name again inside the instance, without a type and without `redefines`, and write only what is new; nest for deeper parts. Write `redefines` only to replace an inherited member or entry on purpose: a member with an inherited name is an error without it, and an entry with an inherited entry's trigger and operation is ignored with a warning (SW2023).

## Validate–fix loop

```sh
npm run build
node out/src/cli/main.js --json model.swaml dependency.swaml
node out/src/cli/main.js --format model.swaml
node out/src/cli/main.js --json model.swaml dependency.swaml
```

Inspect errorCount and diagnostic code/range/message/data. Resolve parser/name errors before reasoning from a recovered AST. Fix the smallest relevant declaration, keeping private scopes and explicit routes intact. A suggested edit is advice to revalidate, never permission to apply a stale edit. Validate the complete source workspace after changes, including negative lookups made ambiguous by newly loaded files. Never invent a library, untyped value, implicit port, hidden event or direct destination injection to silence diagnostics.

Run a bounded simulation only after validation. Choose the run target: a package runs its top-level occurrences with their package connections, Package::component runs one top-level occurrence with its ports open. Record source bytes/hashes, target, profile, options, deployments and trace; trace sources name the statements that caused each observation. Inspect final occurrence stores and relevant failure/timeout/discard/interrupt observations. A caught failure is still evidence of that runtime failure; no-failure-observed is a finite-run statement. Show declared timing separately from observed intervals and never label zero-cost logical steps as measured WCET.

## Common diagnostics

| Group | Repair direction |
| --- | --- |
| SW2000 | Fix the first syntax error; a 2.2 state machine is rewritten with swaml migrate |
| SW2001 | Load/import the correct package, disambiguate a name, remove shadowing |
| SW2002 | Correct explicit types, record shape, fallback/result or array bounds |
| SW2003 | Add explicit redefines only for a real compatible inherited member; to add to an inherited part, write it again without a type and without redefines (3.2); break cycles |
| SW2004/2005 | Repair member direction/type/route/closure, emission provenance or exclusive input owner |
| SW2006 | Correct nested scope, return/out use, effects or whole-expression suspension |
| SW2007/2008 | Repair schedule identity/signature/after graph, or the operation with states (one start/every entry, no parameters, never called) and where `exit;`/`to s;` stand |
| SW2009/2010 | Resolve occurrence/Node paths, case subjects, associate/satisfy/verify targets in the same package, view subject, or a script actor that must be associated and interface-only |
| SW2011/2012 | Recheck live state after resumption; account for inactive interrupt input |
| SW2013 | Supply complete typed policy values and safe positive durations |

Keep diagnostics/evidence honest. Consult [implementation status](IMPLEMENTATION_STATUS.md) before claiming full V/E/G/K support. Publishing a page or release is a separate user-authorized action; this project requires a design preview before publication.

For tests, resolve each inspection root to the subject or an explicit same-package `associate` occurrence. Follow only existing single parts and, from 3.0, members of part families named by a literal index such as `backend.twins[0].link` (WP1-S06); preserve effective inherited members and exact occurrence identity. Both case kinds may call operations of the exact primary subject normally, including its own port communication and waits; use cases gain no private reads, part calls or peer calls. Calls on extra test owners remain immediate noncommunicating helpers. Unassociated peers, same-prefix names, platform roots, unindexed multiplicity families and non-literal component indexes do not gain access. Association never owns an occurrence or narrows the whole-package run. Actor interaction keeps its associated interface-only port rules. See [ADR 0020](decisions/0020-associated-test-access.md) and [ADR 0021](decisions/0021-case-subject-calls.md).
