# swa.ml 3.2 release

28 November 2026. Standard 3.2, parser and host semantics 3.2, reference profile `swaml-reference/3.2`, reference implementation package 4.2.0. The edition is published by the `v3.2` tag with its [complete reference](SWAML-3.2-Reference.md), [PDF](../output/pdf/SWAML-3.2-Specification.pdf), [source manifest](../output/pdf/SWAML-3.2-Specification.manifest.json) and [SHA-256 checksum](../output/pdf/SWAML-3.2-Specification.sha256) ([VERSIONING.md](VERSIONING.md)).

swa.ml 3.2 is an additive edition after the [3.1 release](RELEASE_3_1.md): every valid 3.1 source is a valid 3.2 source with the same meaning, so there is no migration. A 2.2 source with a state machine is still rewritten by `swaml migrate` ([3.0 migration guide](MIGRATION_3_0.md)); its result is a 3.0 source and therefore a 3.2 source.

## Additive usages

Writing an inherited part again without `redefines` adds to it ([ADR 0028](decisions/0028-additive-usages.md), issue [#63](https://github.com/voidaliot/swaml/issues/63), chapter [1.2](spec/01-structure-and-types.md#additive-usages-32), schedules in [3.5](spec/03-behavior.md#35-schedule)):

```text
component def DoorControlUnit {
  component ioIn: IoHwAbInput {
    operation filterGlitch() { }
    schedule { on every 5ms filterGlitch(); }
  }
}
component dcu: DoorControlUnit {
  component ioIn {
    operation selfTest() { filterGlitch(); }
    schedule { on every 100ms selfTest(); }
  }
}
```

- **Nothing is dropped.** `dcu.ioIn` keeps `filterGlitch` and its 5 ms entry and gains `selfTest` and its 100 ms entry. No type is repeated; repeating the same type and multiplicity is allowed and changes nothing. Another type without `redefines` is an error (ADD-D02).
- **Where.** In an instance, in a part, in a specialising definition and in another addition. Deeper parts nest: `component heater { component mats { … } }`. An addition to a family adds to every element.
- **Same name, then `redefines`.** A member whose name the part already has is an error without `redefines`: `Inherited member filterGlitch needs redefines: the part ioIn already has it from Door::DoorControlUnit.ioIn.` (ADD-D01, SW2003). With `redefines` it replaces the inherited member, as in 3.1.
- **Schedules combine.** An added entry applies together with the inherited ones, also a second entry for an operation that already has one. An entry with the same trigger and operation as an inherited one is ignored, and the inherited entry stays, with a warning (SW2023, ADD-D03) that names what it would have changed: `Entry on every 5ms filterGlitch is already inherited from Door::DoorControlUnit.ioIn; this one is ignored, and its different deadline is not used. Write redefines to replace it.` To replace it, write `redefines`, the one new word position of 3.2: `redefines on every 5ms filterGlitch() deadline 1ms;`. `redefines` on an entry without such an inherited entry is ADD-D04. Definition, part and instance entries combine in the instance in that order, a replacement in its place; entries of equal period are released in this order at every instant (ADD-R02).
- **Guards and deadlines stay with their entries.** Nothing is merged; only a replacement can drop a guard, which WP7-D04 still reports (ADD-R03).
- **Names in an addition** resolve in its effective members: an added operation calls the inherited ones, and an inherited body calls a redefinition written in the addition, as for every redefinition.
- **Quick fixes.** ADD-D01 to ADD-D03 carry `data.suggestedEdits`, the insertion of `redefines ` at the start of the member or entry (offered only when the redefinition it writes is valid), and `data.inherited`, the identity of what it would replace; ADD-D03 also offers `data.alternativeEdits`, removing the ignored entry, and lists `data.differences`; ADD-D04 removes the word.
- **Provenance.** `memberOrigins(c)` and `scheduleOrigins(c)` of `@swaml/language/semantic` give every effective member and entry with the definition, part, addition or instance that declares it and what it replaces (ADD-M01). Renaming a part renames its additions.
- **`redefines component`** keeps its 3.1 meaning: it replaces the part, with another type if needed, and drops what the part wrote.

Examples: [62 door self test](../examples/62-door-self-test.swaml) (the example above), [63 combined schedule](../examples/63-combined-schedule.swaml) (definition, part and instance entries in order), [64 redefined in an addition](../examples/64-redefined-in-addition.swaml) (`redefines` for an operation and an entry) and [65 deeper addition](../examples/65-deeper-addition.swaml) (two levels down, to a family).

## Unreachable after a state

A new warning, SW2022 (UNR-D01, chapter [3.6](spec/03-behavior.md#36-states)): when a state can never be left and statements or states follow it in the same list that no `to` reaches, the first of them gets `Nothing after state Heating is reached: Heating is never left.` (or `… is left only by to, never by exit.` when only a jump leaves it). A state is left by a reached `exit;` (also one that cascades from its last inner state) or a parallel in its braces, and a state with nothing to look at (only `on entry` and `on exit`, or empty, with nothing to look at in a parent around it either) is a named step that the flow passes through, as the run does, so `state Done { on entry { report(); } } return;` gets no warning; a `to S;` makes S, and the states around it, reachable, unless the jump itself is unreachable. A final state with nothing after it gets nothing. Waiting and periodic machines follow the same rule. The unreachable statements are `unreachableStatements(op)` of `@swaml/language/semantic`, for tools that grey them out. It is a warning, so every valid model stays valid; no example or fixture of the repository gets it.

## Compatibility

Every addition was an error in 3.1 (`Inherited member ioIn needs redefines.`, or `A child usage requires a component definition.`), and `redefines` before an entry was a syntax error, so no valid 3.1 source changes its meaning. The one change a valid 3.1 source can see is the new warning SW2022, for statements after a state that is never left; no source of the repository gets it. The 122 sources of the repository (examples, test fixtures and the complete swaml fences of the documentation) give the same diagnostics, 298 case results and 107 package runs (stores, traces, deployments and machines) on this build and on a 3.1 build, ignoring `profile`, `languageVersion` and source texts; the compatibility gates 1, 2, B and C are unchanged. For invalid 3.1 sources: a part written again without a type or with the same type is now valid, one with another type gets ADD-D02 instead of `Inherited member {name} needs redefines.`, and the 3.1 `needs redefines` diagnostics carry `data.inherited`. A host pinned to 3.2 refuses `--language-version 3.1` and `3.0` with the hint that every such source is valid 3.2.

The published 3.1 and older references, PDFs, manifests, checksums, figures, notes and traces keep their bytes (`check-frozen-publications.mjs`). Behaviour remains bounded evidence of deterministic reference runs, not production scheduling or universal verification.

## Open points

- **What one step is.** The rule that decides how far an activation, or a part of a `parallel`, runs before another one runs at the same instant is under revision ([issue #72](https://github.com/voidaliot/swaml/issues/72)). 3.2 keeps the 3.0 rule unchanged; a later edition that changes it changes it for activations and parts together.
- **States that are passed through will go.** A state with nothing to look at (empty, or with only `on entry` and `on exit`) does not wait today: the flow passes through it as a named step (SIF-R01), and SW2022 follows that rule. The next major edition removes this exception ([issue #77](https://github.com/voidaliot/swaml/issues/77)): a state will be left only by `exit;` or `to S;`, so `state Fault { }` will be a state the machine rests in. That changes the meaning of valid 3.x models, so it waits for the next major edition and its migration, which is planned to add `exit;` where a state is passed through today.
- An addition cannot address one element of a family, and a deeper part is reached only by nesting, not by a dotted path.
- A second input owner added by an addition is reported, as in 3.1, at the inherited port, which may be in the definition.
- The reachability behind SW2022 takes one pass over an operation per chained `to`, so an operation with hundreds of states that jump to each other in a chain takes noticeable time (800 in a ring about 4 s); realistic sizes take milliseconds. Statements after a parallel or a loop that contains a stuck state are not reported (conservative).
- No warning compares an added unguarded entry with an inherited guarded entry of the same operation; both are shown by the provenance.

## Publication

Following [VERSIONING.md](VERSIONING.md) and [PDF_PUBLICATION.md](PDF_PUBLICATION.md): the complete `npm run check` and `node --test test/ci/*.test.mjs` on Node 26.12.0; the figure builders with `--check`; `python scripts/build-spec-pdf-3.2.py`, the strict current-source check `python scripts/check-spec-pdf-3.2.py` and `python scripts/test-publication-3-2.py`; every page rendered and inspected; the 3.2 PDF, manifest and checksum pinned in `check-frozen-publications.mjs`; the Publication and compatibility workflow on the release commit; then the `v3.2` tag and the GitHub release with the reference, PDF, manifest and checksum. The site's specification reader shows the 3.2 book; the 3.1 book stays in the 3.1 release and its PDF.
