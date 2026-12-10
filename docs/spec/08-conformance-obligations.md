# 8. Conformance obligations and evidence

Normative chapter of [swa.ml 3.2](../LANGUAGE_SPECIFICATION.md). Acceptance levels are separate; implementations report the tested subset and limitations in their support matrix.

## 8.1 Static obligations

| ID | Required validation | Diagnostic group |
| --- | --- | --- |
| V01 | Headerless pinned edition, portable tokens, malformed recovery and literal domains | syntax, SW2000/2002 |
| V02 | Legal basic/quoted name spelling, unique names, explicit imports, unambiguous qualified/short references, no live-name shadowing | SW2001 |
| V03 | Finite nominal records/enums/fixed arrays, complete typed values, no void data, index ranges at every selector | SW2002 |
| V04 | Component-only definitions/usages, finite containment, acyclic single base, explicit compatible whole replacement, typed root additions, positive multiplicity | SW2003 |
| V05 | Directed port shape, reversal, nominal payloads and structural variance with per-member diagnostics | SW2004 |
| V06 | Immediate-child indexed routes, derived forwarding/connection, policy-free unique aliases, no duplicate resolved routes, package connections between top-level occurrences of one package, per-package closure/cardinality | SW2004 |
| V07 | Every required event/attribute and provided operation has one input owner; provided event/attribute emission provenance; interface-only components are exempt | SW2005 |
| V08 | Operation signatures, no nested captures, typed calls/out/result, acyclic graph, return paths, pure initializers | SW2002/2006 |
| V09 | Transitive effect inference, read-only guards, non-writing concurrent entries, suspension only in allowed whole expressions and never in a conditional | SW2006 |
| V10 | One schedule, unique effective identities (computed periods by canonical text), matching trigger/binding signatures, same-owner acyclic after, fresh void targets, period/deadline rules per occurrence and release guards (WP7) | SW2007 |
| V11 | An operation with states: parameterless void signature, exactly one effective `on start` or `on every` entry, never concurrent, called or nested, no plain receive statement (SIF-S01); state structure and leaves (SIF-S02 to SIF-S08) | SW2008 |
| V12 | Typed complete policies with duration literals for the time settings, effective-use idempotency, positive safe time/capacity domains | SW2013 |
| V13 | Node-only target content, root/occurrence/index placement resolution, unique exact paths and at most one deployment per top-level occurrence | SW2009 |
| V14 | Immutable requirements, case subjects in the same package, legal associate/satisfy/verify links, case script environment role and white-box access, seven library view kinds/subjects and stable selection union, association lists by pair | SW2010 |
| V15 | Stale-read and inactive interrupt-input warnings without a race-freedom claim | SW2011/2012 |
| V16 | Place roots, selector typing, `out` roots, no places as out arguments, literal component indexes in test paths | SW2002/2006/2010 |
| V17 | Conditional typing, whole-expression placement, no suspension; contextual words in every name position; association lists without repeated pairs | SW2000/2002/2006/2010 |
| V18 | `Swaml::Numeric`, `Swaml::Text` and `Swaml::Time` without new ambiguity for 2.2 sources; `now()` reads state and is rejected in initializers; no stale-read warning for `now()` values | SW2001/2006/2011 |
| V19 | Duration values, policy setting literals, the constant sublanguage per occurrence, trigger identity, unit warning | SW2002/2007/2008/2013/2016/2019 |
| V20 | States in the flow: SIF-D01 to SIF-D03 (structure, leaves, entries) and SIF-D04 (`now()` in a condition of a waiting state) | SW2006/2008 |
| V21 | Parallel (3.1): where it stands, two or more parts, the parts of a state last and alone, waiting machines only, no interrupt region in a part, part scopes and outer locals read only, leaves and jumps of parts (PAR-D01 to PAR-D07) | SW2008/2006 |
| V21 | Sampled-read ports and positions, mandatory initial values, zero-or-one owners of sampled members, member policies | SW2004/2005/2006/2007/2010/2013 |
| V22 | Release guards on every, receive and after entries only, bool with read-only effects, in the scope of the entry's arguments; not part of entry identity | SW2007 |
| V23 | Operation placement, specificity, T1–T7 on Swaml::Os platforms (T6 per Core), in-task position, constant Task attributes, no Task as platform root, operation placements without effect | SW2009/2021 |
| V25 | Unreachable statements after a state that is never left (3.2, UNR-S01): reachability forwards over statement lists, jumps in reached code only, exits cascading from last inner states, a state with nothing to look at never left (0.4, RST-S01), parallels counted as ending; no statement a run reaches is reported; one warning per state at its first unreachable statement | SW2022 |
| V26 | A state with nothing to look at at any level (0.4, RST-S01) rests and is marked with the information SW2024 at its name, with an `exit;` quick fix (RST-D01); no other state is marked | SW2024 |
| V24 | Additive usages (3.2): an addition to an inherited part needs no definition and names no other one (ADD-D02); a member with an inherited name needs redefines in an addition (ADD-D01); an entry with an inherited trigger identity is ignored in an addition with a warning naming its differences (ADD-D03) and redefines on an entry needs one (ADD-D04); every rule of the combined occurrence applies; each suggested edit is the stated insertion or removal of `redefines` | SW2001/2003/2005/2007/2008/2023 |
| V27 | Inline parts (0.4): a child usage with a body and no definition that adds to no inherited part is valid (INL-S01); a count after it is a syntax error at the count (INL-D02); a usage with neither a definition nor a body is an error (INL-D03); an inline part named close to an inherited part warns with the inherited name as quick fix, by the length-scaled limit (INL-D01) | SW2000/2003/2025 |

Validation MUST rebuild semantic string paths as well as indexed references after workspace changes/additions/deletions. Negative lookups matter: a newly loaded declaration may make a previously resolved short name ambiguous. Malformed source remains editable and invalid; recovery cannot silently accept a different program. Definite-return analysis may be conservative rather than solving arbitrary conditions. Dynamic numeric/index/termination failures remain runtime obligations.

## 8.2 Runtime obligations

| ID | Required observable evidence |
| --- | --- |
| E01 | Distinct occurrence/multiplicity stores, copied values, activation-local scopes and successful out copy-back |
| E02 | Initialization barrier, dispatch arguments, serial lock release/reacquisition and concurrent dispatch snapshots |
| E03 | Separate occurrence/direction/member queues, Default policy, latest attributes, overflow/order/age/delivery behavior |
| E04 | Unique routed correlations, result/out reply, failure propagation, timeout tie and terminal late-reply suppression |
| E05 | Ordered expression/flow execution, loop limits, copied iteration, checked arithmetic/indexes, lazy try without rollback |
| E06 | States in the flow: entry once, looks in written order, one message per look, timers once per arrival, unnamed input dropped while a state waits, completion at the end of the flow |
| E07 | Entry release/deadline accounting, finite step/backlog/concurrent resources and explicit violations outside try |
| E08 | Armed interrupt extent across callees/suspensions, same-activation unwind, terminal cancellation and no server rollback |
| E09 | One fresh after activation per successful whole completion after unlock, failure suppression and new context/deadline |
| E10 | Run/source/target/profile/option provenance, package and isolated component targets, trace ordinals with statement sources, occurrence stores and open observed timing intervals |
| E11 | Fresh package run per case script, release after startup entries, retained early actor input, on call replies, normal primary-subject calls with actual context/lock suspension and restoration, test inspection/helper access under its serial lock, stop on script completion or failure and pass/fail/inconclusive/no checks results with statement identities |
| E12 | Place evaluation order, kept right-side writes, `Bounds` with unchanged root, `write.place` |
| E13 | Conditional evaluates only the selected branch |
| E14 | `sqrt` correctly rounded and `Arithmetic` below zero; `intText`; `realText` with ties away from zero, unsigned zero, `Bounds` above 15 decimals and from 1e21; `now()` live logical time in every activation |
| E15 | Computed waits and timeouts evaluated when they start waiting, with `durationNs`; state timers evaluated after entry with `timer` observations; per-occurrence periods and deadlines; `DurationRange` |
| E16 | States in the flow: arrival, look order and what is present (SIF-R01 to SIF-R03), waiting with timers before input and queued input looked at at the next scheduling point, in activation order (SIF-R05), the two discard reasons and a message kept queued by a look that left before its line (SIF-R06), wakes by writes and sample updates with pending wakes (SIF-R07), the own-write re-look (SIF-R08), leaving in text order (SIF-R09), unwinding (SIF-R10), parents (SIF-R11), an `if` test in a state is not a step (SIF-R12), periodic machines with one look per release, timers across skipped releases, the bound within one release, the periodic end and failure (SIF-R14 to SIF-R17), a loop without time passing ending at the step limit (SIF-R18); 2.2 machines through the migration (gates B and C); the door showcase with periodic heater and supply machines (gate F) |
| E17 | Sample cells updated at delivery (after latency and faults, ordered within the instant by the event order), independent of consumption, read live and stable within an activation segment, with `sample` observations; per-member policies |
| E18 | Release guards at dispatch before the arguments (a false guard evaluates none), deadline cancellation, skip as completion for successors, `skip` observations, `releaseGuard` discard, guard failure sourced at the entry or at the failing statement of a called operation, with no successor, unchanged grid |
| E19 | Priority and in-task ordering keys for releases, dispatches and ready continuations, Task-placed before unplaced at equal priority, unplaced case scripts; unchanged order without Tasks; `task` on releases on a Task |
| E20 | Every run, use case and test of a 2.2 corpus source without a state machine keeps its status, full final stores, machines, deployments, verdict and message and its complete trace, ignoring only `profile` and `languageVersion` (compatibility gate 2, compared with a fixture recorded with implementation 3.1.0); a 2.2 source with a machine gives the same results after `swaml migrate`, apart from the accepted differences r10 and C-3 (gates B and C) |
| E21 | Parallel (3.1): fork and join in the flow (PAR-R01), parts of a state forked once per arrival and the state left as by `exit;` when they all ended (PAR-R02, PAR-R04), step-by-step interleaving in block order under one lock (PAR-R03), a leave, return or failure ending every part with `on exit` in the stated order or none (PAR-R05, PAR-R06), one message presented to every waiting flow that names it (PAR-R07), wakes between parts (PAR-R08), `fork`, `partEnd`, `join` and `machines.parts` (PAR-T01 to PAR-T04) |
| E22 | Every 3.0 source keeps its 3.0 diagnostics, results and traces apart from `profile` and `languageVersion`; `parallel` stays a basic name |
| E23 | Additive usages (3.2): an addition runs as the occurrence of its part with the part's members and entries and its own (ADD-S01), every element of a family separately (ADD-S05); combined schedules base first with replacements in place, released in that order at equal period (ADD-R02); each entry with its own guard and deadline (ADD-R03); an addition keeps its part's place among occurrences and releases (ADD-R01); every 3.1 source keeps its diagnostics, results and traces apart from `profile` and `languageVersion`, except the new warning SW2022 (UNR-D01), which a valid 3.1 source with statements after a state that is never left now gets (none in the repository does) |
| E24 | Inline parts (0.4): each occurrence of an owner has one occurrence of each inline part, with its own store, schedule and connected ports (INL-S01); an addition to an inline part keeps it and adds to it |

A deterministic reference run may choose one permitted order/delivery outcome. Its tests do not establish all possible traces or real transport reliability. A target implementation identifies additional scheduling/transport assumptions and evidence. Idempotency annotations are checked declarations, not proofs of side-effect behavior.

## 8.3 Analysis, kernel and graphical claims

Case realization needs a witness execution with payloads/assumptions; a passing case script is one such deterministic witness under its recorded assumptions, not a proof for every execution. Requirement fulfillment needs identified test/analysis/review evidence beyond satisfy/verify links. Schedulability needs target scheduler, cost and transport assumptions plus measurement/proof. A validated `Swaml::Os` task mapping and a resolved target binding (`swaml binding check`) are static evidence of a declared mapping. They are not schedulability evidence. Race/deadlock freedom requires analysis of suspension/interleaving and requests. A finite search without failure is not universal proof.

K requires the complete normalized model, a pinned semantic library/exporter, kernel validation and round trips. Inventory coverage is not K. G requires Browser plus seven source views, occurrence-aware identity, notation, source-validated edits, sidecar layout and atomic native undo/redo. LSP syntax/formatting alone is not G. Semantic paths need path-aware rename/reference/navigation; generic name references are insufficient.

Conformance reports identify edition, exact implementation revision, groups checked, unsupported capabilities, run limits and evidence links. [Implementation status](../IMPLEMENTATION_STATUS.md) is the reference report; it must change when behavior or evidence changes.
