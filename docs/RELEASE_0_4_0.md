# swa.ml 0.4.0 release

10 December 2026. Release 0.4.0, edition **0.4**, published by the tag `v0.4.0` with its [complete reference](SWAML-0.4-Reference.md), [PDF](../output/pdf/SWAML-0.4-Specification.pdf), [source manifest](../output/pdf/SWAML-0.4-Specification.manifest.json) and [checksum](../output/pdf/SWAML-0.4-Specification.sha256). Standard 0.4, parser and host semantics 0.4, reference profile `swaml-reference/0.4`, reference implementation package 0.4.0. The edition is the major and minor number of the release ([release numbers](RELEASE_NUMBERS.md)); 0.4 follows 3.2 and holds the work planned as 4.0.

swa.ml 0.4 changes some 3.2 sources: it removes seven words and the pass-through of states with nothing to look at. `swaml migrate` rewrites a 3.2 source ([migration guide](MIGRATION_0_4.md)). The release adds inline parts, which change no valid 3.2 source.

## States rest (issue #77)

Every state waits. A state with nothing to look at (only `on entry` and `on exit`, in it and its parents) now rests there for good, where 3.2 passed through it as a named step (RST-S01, chapter 3.6). The information SW2024 marks such a state, with the quick fix that writes `exit;` as its last item (RST-D01); `swaml migrate` writes the same `exit;` in every state 3.2 passed through, so a migrated source keeps its 3.2 run. A run records the state arrival and then nothing more for that flow.

## Removed words (issue #80)

`record`, `void`, `idempotent`, `publish`, `call`, `times` and `interruptible` are no words of 0.4 (KWR-G01, chapters 1 to 4) and are basic names now:

- a value in braces takes its data type from its place, `attribute last: Reading = { value = 2.5; unit = "C"; };` (KWR-S02); a place that gives no data type is SW2002 (KWR-D02);
- an operation without `returns` has no result; `returns void` is gone;
- `send` emits attributes and events (`publish` is gone), and `send` to an operation member is SW2004 (KWR-S03, KWR-D03);
- a schedule entry or receive branch `on receive` on a provided operation serves it (KWR-S01), where 3.2 wrote `on call`;
- a loop limit is `while (c, n)`, without `times`;
- an `atLeastOnce` route may carry any provided operation (KWR-S04): the `idempotent` mark, which 3.2 required on such a route (SW2013) but whose operation it never checked for being harmless to repeat, is gone;
- work that a message cancels is a state whose event line leaves it: interrupt regions are gone, and so are the warning SW2012 and the trace observations `arm` and `interrupt` for 0.4 sources.

Each 3.2 form is one syntax error SW2000 at its word that says what 0.4 writes and that `swaml migrate` rewrites it (KWR-D01). The trace vocabulary is kept: an event is still observed with the kind `publish`, and a served request still releases with the cause `call`.

`until`, `in` as a parameter direction, `associate`, `concurrent`, `def` and both meanings of `exit` are kept; [ADR 0029](decisions/0029-inline-parts-and-definitions.md) records the keyword review of #80.

## Inline parts (issue #80)

Inside a component definition, an occurrence, a part or an addition, `component cpu { … }` written without a definition and without `redefines` is a new part whose body is its structure, unless an inherited part has its name, when it is an addition as in 3.2 (INL-S01, chapter 1.2). Each occurrence of its owner has one occurrence of it with its own store, ports, connects and schedule. An inline part named almost like an inherited part warns, SW2025, with the inherited name as quick fix (INL-D01). An inline part has no count (INL-D02), `component x;` needs a definition or a body (INL-D03), and a `redefines component` of an inline part, or one without a definition, is refused (INL-D04): replacing an inline part is left open for the owner. ADR 0029 records the audit of the places where the language requires a definition or a type, with each decision and its reason.

## Migration

`swaml migrate` rewrites every removed form and every state 3.2 passed through, writes every file or none, validates the migrated files as one workspace and reports errors at positions of the files on disk. It rewrites an interrupt region as a state where that keeps the meaning of every message that arrives while the operation runs, and prints a note with each: a message that arrives at the instant the operation is released, before it reaches the region, was discarded by 3.2 and reaches the state in 0.4. It rewrites a region only when nothing its operation calls can be shown to wait from the files it is given, and refuses a call of an operation of a component, which a part or a specialization in any file may redefine with a waiting body. It refuses the other regions, with the reason, for a rewrite by hand ([migration guide](MIGRATION_0_4.md#regions-the-command-refuses)).

## Compatibility

Gate D (`scripts/compatibility-0-3-3.mjs`, chapter 8 E25) runs every example of the 0.3.3 release, recorded with the built v0.3.3 release, after `swaml migrate`, and compares whether each source is valid (with its first error messages when it is not), case verdicts and messages, final stores, machines and observation counts per kind; warnings are not compared. Every difference is accepted by name with a reason, and none changes a verdict, a status or a final store: the `exit;` the migration adds to example 04, the state `Region1` it writes for example 19, and the hand rewrites of the three regions it refuses (example 32 and the V2X and door controller showcases). The 2.2 gates read the recorded 2.2 sources through `swaml migrate` and keep their results.

Tools that read the projection see port members without `idempotent` and serving entries with the trigger `receive {endpoint}` (KWR-M01).

## Open points

- **Views and schedules move in 0.5.0.** Views move to an editor side file (#79) and schedules change (#72) in release 0.5.0. Each brings a second migration of 0.4 sources, which `swaml migrate` will rewrite.
- **Left open by #80.** A count on an inline part, the redefinition of an inline part, defaults for the type or initial value of attributes and variables, QoS settings written on a connection, and what a definition diagram shows of an inline part stay unchanged in 0.4 and open ([ADR 0029](decisions/0029-inline-parts-and-definitions.md#the-audit)).
- **Port counts and access** (#84, #88) are not part of 0.4.0; they need the owner's design.

## Publication

Following [PDF_PUBLICATION.md](PDF_PUBLICATION.md) and the [release numbers](RELEASE_NUMBERS.md): the complete `npm run check` and `node --test test/ci/*.test.mjs` on Node 26.12.0; the figure builders with `--check`; `python scripts/build-spec-pdf-0.4.py`, the strict current-source check `python scripts/check-spec-pdf-0.4.py` and `python scripts/test-publication-0-4.py`; every page of the PDF rendered and inspected. The 0.4 PDF, manifest and checksum are pinned as frozen with the 0.4 reference, these release notes, the migration guides, figures, notation, trace and publication tools. The tag `v0.4.0` and its GitHub release establish the publication; the 3.2, 3.1 and 3.0 publications keep their bytes.
