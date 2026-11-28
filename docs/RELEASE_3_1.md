# swa.ml 3.1 release

28 November 2026. Standard 3.1, parser and host semantics 3.1, reference profile `swaml-reference/3.1`, reference implementation package 4.1.0. The edition is published by the `v3.1` tag with its [complete reference](SWAML-3.1-Reference.md), [PDF](../output/pdf/SWAML-3.1-Specification.pdf), [source manifest](../output/pdf/SWAML-3.1-Specification.manifest.json) and [SHA-256 checksum](../output/pdf/SWAML-3.1-Specification.sha256) ([VERSIONING.md](VERSIONING.md)).

swa.ml 3.1 is an additive edition after the [3.0 release](RELEASE_3_0.md): every 3.0 source is a valid 3.1 source with the same meaning, so there is no migration. A 2.2 source with a state machine is still rewritten by `swaml migrate` ([3.0 migration guide](MIGRATION_3_0.md)); its result is a 3.0 source and therefore a 3.1 source.

## Parallel

One new contextual word, `parallel`, followed by two or more blocks. Each block is a part that runs at the same time as the others, a flow of its own, which may contain states ([ADR 0027](decisions/0027-parallel.md), chapter [3.6](spec/03-behavior.md#parallel-31), execution rules PAR-R01 to PAR-R08 in [6.5](spec/06-execution-contract.md)).

```text
operation run() {
  selfTest();
  parallel {
    checkCable();
  } {
    checkGrid();
  }
  state charging {
    on receive plug.removed() to ready;
    parallel {
      state ramping { after 2ms exit; }
      state full { on receive meter.tick() { addEnergy(); } }
    } {
      state watching { on receive sensor.high(t) { if (t > 80) { stop(); to fault; } } }
    }
  }
}
```

- **In the flow** the parallel forks; the flow goes on after it when every part has ended.
- **In a state's braces**, last, it holds the state's parts. The state forks them once, when it is reached and its arrival look does not leave, and never again while it stays entered: a state looks at its items each time something happens to it, and the parallel is not an item. While its parts run the state waits as their parent; when every part has ended it is left as by `exit;`.
- **A leave ends every part.** A `to S;` out of a part, a leaving line of the state that holds the parts or of a state around it, `return` and a failure end every part at once. `on exit` runs for every state left, innermost first: the leaving part's states, then the other parts in block order, then the states around the parallel; a failure runs none.
- **One message, every part.** A message is presented once to every part, and every state around them, that waits with a line for it, and each of them reacts. A message that nobody names is dropped while every flow waits, as before.
- **Interleaving.** Parts interleave with each other statement by statement in block order, exactly as activations at one instant do in 3.0; the open question of what one step is ([issue #72](https://github.com/voidaliot/swaml/issues/72)) is decided for parts and activations together.
- **Conservative rules.** A local of one part is not visible in another, and a part reads the locals around it but never assigns them; a part never jumps into another part and nothing jumps into a part; a periodic machine, an interrupt region and a case script contain no parallel (PAR-D01 to PAR-D07).

Traces record `fork`, `partEnd` and `join`; the part activations are named after their owner (`a3.1`, `a3.2`), and `machines["c.op"].parts` names each running part's state.

Examples: [58 startup checks](../examples/58-startup-checks.swaml) (fork and join), [59 charging parts](../examples/59-charging-parts.swaml) (parts in a state), [60 shared message](../examples/60-shared-message.swaml) (both parts get the message), [61 seat heater](../examples/61-seat-heater.swaml) (a leave ends every part).

## Compatibility

`parallel` was a basic name in 3.0 and stays one: `parallel = 1;`, `parallel();` and states, operations and attributes named `parallel` keep their meaning. The 91 3.0 sources of the repository (examples and test fixtures) give the same diagnostics, case results and runs under 3.1 as under a 3.0 build, apart from `profile` and `languageVersion`; the 2.2 compatibility gates 1, 2 and B are unchanged. A host pinned to 3.1 refuses `--language-version 3.0` with the hint that every 3.0 source is valid 3.1.

The published 3.0 and older references, PDFs, manifests, checksums, figures, notes and traces keep their bytes (`check-frozen-publications.mjs`). Behaviour remains bounded evidence of deterministic reference runs, not production scheduling or universal verification.

## Open points

- **What one step is.** The rule that decides how far an activation, and from 3.1 a part, runs before another one runs at the same instant is under revision ([issue #72](https://github.com/voidaliot/swaml/issues/72)). 3.1 keeps the 3.0 rule unchanged and applies it to parts; a later edition that changes it changes it for activations and parts together.

## Publication

Following [VERSIONING.md](VERSIONING.md) and [PDF_PUBLICATION.md](PDF_PUBLICATION.md): the complete `npm run check` and `node --test test/ci/*.test.mjs` on Node 26.12.0; the figure builders with `--check`; `python scripts/build-spec-pdf-3.1.py`, the strict current-source check `python scripts/check-spec-pdf-3.1.py` and `python scripts/test-publication-3-1.py`; every page rendered and inspected; the 3.1 PDF, manifest and checksum pinned in `check-frozen-publications.mjs`; the Publication and compatibility workflow on the release commit; then the `v3.1` tag and the GitHub release with the reference, PDF, manifest and checksum.
