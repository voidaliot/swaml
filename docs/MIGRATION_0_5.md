# Migrating swa.ml 0.4 sources to 0.5

swa.ml 0.5 is the edition of release 0.5.0. It follows 0.4 ([RELEASE_NUMBERS.md](RELEASE_NUMBERS.md)). The normative text is the [0.5 specification](LANGUAGE_SPECIFICATION.md); this guide explains what changes for a 0.4 source and what `swaml migrate` does about it. The [release notes](RELEASE_0_5_0.md) list everything 0.5.0 adds.

Two changes reach 0.4 sources. Views leave the language and are kept in the editor's diagram side file ([ADR 0030](decisions/0030-views-in-the-side-file.md)): `swaml migrate` moves them. And the language now states what may run between two statements ([ADR 0031](decisions/0031-what-runs-between-two-statements.md)): no text changes, but some runs do, and `swaml migrate` notes each place where that can happen. Sources of release 0.3.3 (the 3.2 language) and older are migrated with `--from 3.2`, which applies the [0.4 migration](MIGRATION_0_4.md) first.

## What changes

| 0.4 | 0.5 | Rule |
| --- | --- | --- |
| `import Swaml::Views;` and `view overview: General of Demo;` in the source | no view in the source; a saved view `overview` in the side file of that source, with the same selection and the same layout | VEW-G01, VEW-M01 |
| `view def` | gone: a saved view names one of the seven kinds | VEW-G01 |
| `include`, `recursive`, `where`, `view`, `kind`, `name`, `path` | ordinary names | VEW-G01 |
| the test of an `if` in a state's braces ran within the step of the statements around it | every statement that runs to its end ends a step; other work of the instant may run between | SCH-R01 |
| on a Core with Tasks an activation ran to its wait or end, whatever the priorities | a higher Task runs between two statements of a lower one when the lower Task is preemptive (the default) or the higher one is an isr | SCH-R02 |
| the parts of a parallel took turns step by step | on a Task the parts of an activation run one at a time until they wait or end; unplaced, they still take turns | SCH-R04 |
| (nothing) | a run lists accesses at one instant whose order it chose (`orderDependences`, not every kind); no verdict changes | SCH-R03 |

In 0.5 a view form is one syntax error SW2000 at `view` or at the import, which says that views are kept in the editor's diagram side file and ends with `swaml migrate <file> rewrites it.` (VEW-D01). The other syntax errors of the file stay at their places. A `view` that is an ordinary name, such as `attribute view: bool;`, gets no diagnostic.

## Running swaml migrate

```sh
swaml migrate [--write] [--from 0.4|3.2] [--side-file-root <dir>] file.swaml|directory [more files or directories...]
```

- **One source edition per run.** The command reads 0.4 by default and says so on its first line. Pass `--from 3.2` for the sources of release 0.3.3 and older: they are rewritten to 0.4 as the [0.4 guide](MIGRATION_0_4.md) shows, then to 0.5. A run that mixes files that parse only as 3.2 with files that also parse as 0.4 is refused until `--from` decides.
- **Dry run by default.** For each file that changes it prints every view it moves and every import it removes, with their positions, and the changed lines. `--write` writes the files and the side files.
- **Every file or none.** Every migrated text is validated with the 0.5 language as one workspace with the other files given, and every side file must be able to take its views. When one cannot, nothing is written for any file.
- **Notes for every file.** The scheduling notes below are printed for every file given, also one with nothing to rewrite. A 0.4 file without views already parses as 0.5: the command says `already swa.ml 0.5 (it parses as 0.5), nothing to migrate` and still prints its notes.
- **Exit codes**: 0 when every file migrates or has nothing to migrate (a dry run included), 1 when a file is refused, a migrated text does not validate or a side file cannot take its views, 2 on a usage error, a file that cannot be read or a write that fails.

The traceability example of 0.4.0, in a repository:

```text
Reading the files as swa.ml 0.4 (the default; pass --from 3.2 for the sources of release 0.3.3 and older).
m04/16-requirements-and-views.swaml: 2 view(s) moved to the side file and 1 import(s) of Swaml::Views removed
  2:3 import Swaml::Views; removed
  41:3 view Traceability::overview -> saved view in the side file
  42:3 view Traceability::delivery -> saved view in the side file
    @@ line 2 @@
    -  import Swaml::Views;
    @@ line 41 @@
    -  view overview: General of Demo;
    -  view delivery: Sequence of Startup;
Side-file root /work: the root of the git repository of m04/16-requirements-and-views.swaml, since no folder between them holds the editor's swaml folder. The editor reads these side files when this folder is the workspace folder it opens.
.vscode/swaml/diagrams/m04/16-requirements-and-views.swaml.json: would write 2 saved view(s) of m04/16-requirements-and-views.swaml (a new file, version 13)
Dry run: 1 file(s) and 1 side file(s) would change, 0 file(s) have nothing to migrate; nothing written (run again with --write).
```

## Views move to the side file (issue #79)

With `--write`, the side file of the example holds:

```json
{
  "version": 13,
  "structuredDefaults": "inherited",
  "anchors": {},
  "views": [
    { "schema": "swaml-saved-view/1", "package": "Traceability", "name": "overview", "kind": "General", "of": "Demo" },
    { "schema": "swaml-saved-view/1", "package": "Traceability", "name": "delivery", "kind": "Sequence", "of": "Startup" }
  ]
}
```

Each saved view follows `spec/saved-view.schema.json` (chapter 4.3): its package, name, kind, and `of` or `include` with `path`, `recursive` and `where` as the view had them, and its documentation. Its layout stays under `@view:<package>::<name>`, the anchor the editor already used, so the picture looks as before.

- **Where the side file goes.** A side file is `<root>/.vscode/swaml/diagrams/<path of the source below root>.json`. The root is the folder given with `--side-file-root`, which must hold the source; otherwise the nearest folder, from the source's own folder upward, that holds the editor's swaml folder (the folder that holds `.vscode/swaml/diagrams`), but never above the root of the git repository the source is in; otherwise that repository root. Outside a repository it is the folder you named on the command line, or the folder of the file you named. The command prints each root once, with the reason it chose it.
- **Open that folder.** The editor finds side files from the workspace folder it opens, so open the root the command printed.
- **Commit the side files.** A saved view lives only in its side file. The command prints every side file it writes and warns when git ignores one; commit it with the source.
- **An existing side file.** A version 12 file keeps every member and gains `views` (version 13, which differs from 12 only by `views`). A file of version 1 to 11 keeps its version and gains `views`; the editor updates its anchors the next time it writes it. A file with a version above 13, text that is not a JSON object, or a `views` member that is not an array is refused. Every other member and anchor is kept as it is, in its order. A saved view with the package and name of a moved view is replaced in place, and the command says so.
- **Editor 0.22.0.** Release 0.22.0 of the editor keeps `views` and version 13 when it writes the side file (it writes back what it read), but it does not show saved views; the editor release planned with 0.5.0 opens them.

## What runs between two statements (issue #72)

These changes need no rewrite: no text has another meaning, but the order of some steps at one instant does. The command notes each place where a run can change.

### Preemption

From 0.5, on one Core, a higher Task runs between two statements of a lower one when the lower Task is preemptive (`preemptive = true` is the library default) or the higher one is an isr (SCH-R02). In 0.4 each activation ran on its Core to its wait or end first. The command prints one note per Core where this can happen, at the first lower Task, naming the Tasks. It gathers the Tasks of a Core over every deployment of the files given, so give it every file that deploys on the platform: two deployments that each place one Task on a Core get one note together. The lines a note names are lines of the file (a Task in another file is named with that file):

```text
m04/probe.swaml:22:5 note: on the implicit core of hw, swa.ml 0.5 lets a higher Task run between two statements of a lower one (SCH-R02), where 0.4 ran each activation to its wait or end first: hw.low (priority 1, line 22) by hw.high (priority 9). To keep the 0.4 order, write redefines const attribute preemptive: bool = false; in the lower Task.
```

The probe of that note (gate E runs it as `test/fixtures/compatibility-0-4/runs/h4-preemption-probe.swaml`):

```text
component def X {
  port out: P;
  attribute log: int = 0;
  operation c() { send out.e(1); log = log * 10 + 1; log = log * 10 + 2; }
  schedule { on every 10ms c(); }
}
component def Z {
  reversed port inp: P;
  attribute seen: int = -1;
  operation b(v: int) { seen = v; }
  schedule { on receive inp.e(v) b(v); }
}
component def Board specializes Node {
  component low: Task { redefines const attribute priority: uint = 1; redefines const attribute periodNs: uint = 10ms; }
  component high: Task { redefines const attribute priority: uint = 9; }
}
deployment D of Demo on hw { deploy x on low; deploy z on high; }
```

In 0.4, `x.c` sends, writes `log` twice and ends; then `z.b` runs. In 0.5, `z.b` runs at the send, between the send and the first write, and the run records `preempt`. `log` ends as 12 and `z.seen` as 1 in both. To keep the 0.4 order, write the line the note names in the lower Task:

```text
component low: Task { redefines const attribute priority: uint = 1; redefines const attribute periodNs: uint = 10ms; redefines const attribute preemptive: bool = false; }
```

The command never adds it: whether the lower Task may be preempted is a design decision. An isr preempts a non-preemptive Task too, and then the note says that this preemption cannot be turned off. A preemptor never takes a lock the lower activation holds, so an activation of the same occurrence still waits for it.

### Parts on a Task, and parts that wait for a sibling

From 0.5, the parts of a parallel of an activation on a Task run one at a time: the part that runs keeps running until it waits or ends, then the next part goes on (SCH-R04). Unplaced, the parts still take turns step by step, as in 0.4. Most models do not notice. A part that loops until another part of the same parallel writes does: on a Task the other part cannot run while the loop runs.

```text
parallel {
  while (not flag) {
    count = count + 1;
  }
  seen = true;
} {
  flag = true;
}
```

In 0.4 the second part set `flag` after one round (`count` 1). In 0.5, with this parallel in an operation on a Task (the review's probe: [example 60](../examples/60-shared-message.swaml) with a component `spin` that runs it on start, deployed on a Task `u`), the loop never ends: the run reaches its step limit, and every case of the model ends inconclusive with a message that names the part and the loop:

```text
The step limit came before the script completed. Part 1 of the parallel at line 83 in spin.go held the Core of Task ecu.u in the loop while (not flag) at line 84: on a Task the parts of an activation run one at a time until they wait or end (SCH-R04), so no other part of that parallel ran while it looped (SW2026).
```

With a limit, `until (flag, 100) { count = count + 1; }` runs to its limit before the other part starts: `count` ends as 100 where 0.4 counted 1 (gate E runs this as `test/fixtures/compatibility-0-4/runs/s4-spinning-part.swaml`).

Such a loop gets the warning SW2026 in 0.5, whatever its placement, since a deployment can change (SCH-D01): a `while`, `until` or `for` loop of a part whose condition reads an attribute that another part of the same parallel assigns, with no `wait`, `receive`, state, nested `parallel`, request or call of an operation that may suspend in it. An attribute the loop assigns itself does not count, unless what it assigns depends on what another part writes; nor does a write of an earlier part that comes before anything in that part that may wait (on a Task that part runs first), nor, when the loop's part waits a written duration before the loop, such an early write of any other part. A read or a write through a call is not followed. `swaml migrate` prints the same finding as a note for every such loop that saw the write in 0.4:

```text
m04/spin.swaml:84:9 note: this loop of part 1 reads flag, which part 2 of the parallel writes, and nothing in it waits: swa.ml 0.5 runs the parts of an activation on a Swaml::Os Task one at a time until they wait or end (SCH-R04), where 0.4 let them take turns step by step, so on a Task part 2 cannot run before the loop ends and the loop never sees its write (SW2026). There is no automatic rewrite: restructure the parts, or let the loop wait a positive time on an extended Task.
```

A loop with an empty body, such as `while (not flag) { }`, is different: a round of a loop is no step (SCH-R01, as in 0.4), so unplaced too it holds its flow, and it did so in 0.4 too, unless the turns of the parts run the write first. Such a loop gets SW2026 with its own message, and the command prints no note for it, since nothing changed:

```text
This loop of part 1 reads flag, which part 2 of the parallel writes, and its body is empty: a round of a loop is no step (SCH-R01), so part 2 cannot run before the loop ends, on a Swaml::Os Task or not, and the loop never sees its write. Restructure the parts (SCH-D01).
```

Where a Task runs the writing part to its end first, as when part 1 is `{ n = 1; flag = true; }` and part 2 the loop, the loop holds its flow unplaced only, and the message says `where the parts take turns step by step (unplaced)` in place of `on a Swaml::Os Task or not`. Where the turns run the write first but a Task does not, as when part 1 is `{ n = 1; while (not flag) { } }` and part 2 `{ flag = true; }`, the loop saw the write in 0.4 and holds its flow on a Task only: it gets the first message and the note.

There is no automatic rewrite. `wait 0ms` is not a duration (SW2013), and a basic Task, the default kind, may not wait at all (SW2009). Restructure the parts so that the loop does not wait for the other part, for example by letting the part that writes go first or by waiting in a state for the value; or make the Task extended and let the loop wait a positive time, which moves time. No example of release 0.4.0 has such a loop.

### Every statement is a step

In 0.4 the test of an `if` written in a state's braces ran within the step of what came before it. From 0.5 every statement that runs to its end ends a step, the `if` included (SCH-R01), so work of other occurrences ready at the same instant may run between. Seven examples of release 0.4.0 show it: the order of observations inside some components changes, and a machine that waited for its input in 0.4 may find it already delivered (one `receiveWait` and one `unlock` fewer). Every verdict, final store and state is kept. The command prints no note for it, since the change is in the order of steps of one instant, which a model should not depend on.

### Order dependences

Within one instant the language leaves open the order of steps that no happens-before relation orders, and the reference run takes one admissible order (SCH-R03). A run now lists accesses at one instant to one attribute, queue or port attribute, with a write or a send, whose order it chose. `swaml test` prints how many it found after each verdict:

```text
pass         CoolingFan::Runs at least the minimum time
             1 order dependence(s) found, SCH-R03 (another admissible order of equal-time steps may give another result; not a verdict, and not every kind of dependence is watched): fan.coolant.celsius
```

The list is evidence, not a verdict: it never changes a result or the exit code, and an empty list is not proof that every order gives the same result. It covers the attributes of occurrences (also a case script's reads), the input of a port member, the input of an operation or case that takes several members (two sends to them: it takes the first delivered) and sample cells. It does not cover the parts of one activation on one Task, an order the Task keys fixed where a lock on another Core could have changed it, a holder's statements after a preemptor it made ready, or an instant past the analysis' work bound, which the run states as `orderDependencesLimit` and `swaml test` prints (chapter 6, SCH-R03). Where a result must not depend on the order, make it explicit with a message, a wait, a lock (one occurrence) or a state that waits for the value.

## Tools

A tool that reads the projection no longer sees views: there is no view node, no `Swaml::Views` and no view selection in the model. The presentation export `@swaml/language/presentation` reads saved views from a side file (`readSavedViews`) and selects them (`selectView`, `viewProblems`); `@swaml/language/migrate` exports `migrateTo0_5`, `sideFileWithViews`, `preemptionNotes`, `spinningLoopNotes` and `schedulingNotesOf` for editors that migrate. A run result may carry `orderDependences`, `orderDependencesOmitted` and `orderDependencesLimit`, and its trace the observation `preempt` (chapter 6, SCH-T01, SCH-T02). `schedulingNotesOf` takes a third argument that names a file as the host shows it, for a Task a note names in another file.
