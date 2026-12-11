# swa.ml 0.5.0 release

Unreleased until the tag `v0.5.0` exists. Release 0.5.0, edition **0.5**. Standard 0.5, parser and host semantics 0.5, reference profile `swaml-reference/0.5`, reference implementation package 0.5.0. The edition is the major and minor number of the release ([release numbers](RELEASE_NUMBERS.md)); 0.5 follows 0.4.

swa.ml 0.5 changes some 0.4 sources. Views leave the language and are kept in the editor's diagram side file, and the language states what may run between two statements, which changes the order of some steps at one instant. `swaml migrate` moves the views of a 0.4 source into its side file and notes every place where the order of a run can change ([migration guide](MIGRATION_0_5.md)).

## Views in the side file (issue #79)

`view def`, `view`, the include clause and the library package `Swaml::Views` are gone (VEW-G01, chapter 4.3, [ADR 0030](decisions/0030-views-in-the-side-file.md)). `view`, `include`, `recursive`, `where`, `kind`, `name` and `path` are ordinary names. A view is presentation: it names existing elements for a picture and changes nothing that runs, so the editor keeps it as a saved view in its diagram side file `<root>/.vscode/swaml/diagrams/<source path>.json`, version 13, beside the layout it already keeps there, under the anchor `@view:<package>::<name>` it already used.

- A saved view follows the tool format `spec/saved-view.schema.json`, schema `swaml-saved-view/1`, with a version of its own, independent of the language edition and of the side-file version: package, name, kind (General, Interconnect, Case, Sequence, Grid, Flow or Timing), and one subject `of` or a list of selections `include` with `path`, `recursive` and a `where` filter in the grammar of the 0.4 filters.
- The language package exports the selection as a non-normative presentation helper (`readSavedViews`, `parseViewFilter`, `selectView`, `viewProblems`, `viewCandidates` in `@swaml/language/presentation`). It reports no diagnostic.
- A 0.4 view form is one syntax error SW2000 at `view` or at the import, which names `swaml migrate` (VEW-D01). A name `view` gets no diagnostic.
- Release 0.22.0 of the editor keeps `views` and version 13 when it writes a side file, but does not show saved views.

## What runs between two statements (issue #72)

Chapter 6 states what one step is and what may run between two statements of an activation, for activations and the parts of a parallel together ([ADR 0031](decisions/0031-what-runs-between-two-statements.md)):

- **Every statement is a step (SCH-R01).** Every statement that runs to its end ends a step, wherever it stands; the 0.4 exception for an `if` in a state's braces (SIF-R12) is gone. Seven examples of 0.4.0 change the order of observations inside some components at one instant; no verdict, final store or state changes.
- **Preemption (SCH-R02).** On one Core, a higher Task runs between two statements of a lower one when the lower Task is preemptive (the library default) or the higher one is an isr; the Task of the preempted activation decides, as in OSEK. A preemptor never takes a lock the lower activation holds, preemptions nest by priority, and the run records each as `preempt` (SCH-T01). In 0.4 nothing preempted. In the review's probe, `x.c` on Task `low` (priority 1) sends to `z.b` on Task `high` (priority 9) and then writes `log` twice: 0.4 ran `x.c` to its end first, 0.5 runs `z.b` at the send. `redefines const attribute preemptive: bool = false;` on the lower Task keeps the 0.4 order against every Task but an isr. This rule is an approval ruling, open for the owner.
- **Parts on a Task (SCH-R04).** The parts of an activation on a Task run one at a time until they wait or end; unplaced, they take turns step by step as before. A part that loops until a sibling part writes no longer sees the write on a Task: `until (flag, 100) { count = count + 1; }` beside `flag = true;` counts to 100 where 0.4 counted 1, and `while (not flag) { … }` never ends, so every case of the model ends inconclusive at the step limit, with a message that names the part and the loop. The new warning SW2026 marks such a loop whatever its placement (SCH-D01). There is no automatic rewrite: restructure the parts, or make the Task extended and let the loop wait a positive time. No example of 0.4.0 has such a loop.
- **Order dependences (SCH-R03).** The language leaves open the order of steps of one instant that no happens-before relation orders, and the reference run's order is one admissible order. A run result lists `orderDependences`, the accesses at one instant to one attribute, queue or port attribute whose order it chose (bounded at 100, with `orderDependencesOmitted`); `swaml test` prints their count after each verdict. The list never changes a verdict or an exit code, and an empty list is not proof that every order gives the same result.
- **Response bounds stay static.** `responseNs` keeps only the static rule T5: with zero-cost steps a run has no response time to compare with it. This is an approval ruling, open for the owner.

## Migration

`swaml migrate` reads 0.4 by default and says so; `--from 3.2` migrates the sources of release 0.3.3 and older to 0.4 and then to 0.5, and one run reads one source edition. It moves every view of a 0.4 source into the side file of that source in the same run, writes every file or none, prints each side-file root with the reason it chose it, prints each side file it writes and warns when git ignores one: commit side files with their sources. The side-file root is the nearest folder from the source upward that holds the editor's swaml folder, never above the source's git repository root, else that root; `--side-file-root <dir>` names it. For every file given, also one with nothing to rewrite, it prints a note for each Core where 0.5 can preempt and 0.4 could not, with the line that keeps the 0.4 order, and for each loop that SW2026 marks. It never adds the keeping line or rewrites a loop.

## Compatibility

Gate E (`scripts/compatibility-0-4.mjs`, chapter 8 E29) runs every example of the 0.4.0 release, recorded with the built v0.4.0 release, after `swaml migrate`, and compares validity, case verdicts and messages, final stores, machines, the identities of routes, ports and samples and observation counts per kind; it checks that every workspace example is exactly what `swaml migrate` makes of its 0.4.0 text, that every view of its view fixtures selects as a saved view what 0.4.0 selected, and runs two fixtures written for the review, the preemption probe and a spinning part. Every difference is accepted by name with a reason: the order of observations of seven examples (SCH-R01), the probe (SCH-R02) and the spinning part that runs to its loop limit (SCH-R04). Identities are never accepted. Gates 1, 2, B, C and D still compare the 2.2, 3.0 and 0.3.3 corpora through the migration; gate C measured the accepted difference C-3 of 3.0 closed by SCH-R01 for its own model.

## Open points

- **Owner rulings.** Who decides preemption (the preempted Task, SCH-R02) and that `responseNs` has no runtime effect are approval rulings of 11 December 2026, open for the owner (ADR 0031).
- **The editor.** The editor release planned with 0.5.0 is to open, save and rename saved views and to offer the migration and its notes from its Migrate commands.
