# swa.ml 0.4

**Software Architecture Modeling Language.** Readable source for software structure, typed communication and executable behavior.

When migrating a 3.2 interruptible wait, check simultaneous arrivals. A 0.4 state timer wins at expiry even when a delivery could interrupt the old wait. A message arriving before entry can also be retained. The migrator refuses the conversion by default. Only use `swaml migrate --allow-timer-ties` after reviewing both differences. Inspect the dry run before adding `--write`.

**swa.ml 0.4** (10 December 2026) is the current edition, the edition of release **0.4.0**, which follows 3.2: a state with nothing to look at rests instead of passing through, `record`, `void`, `idempotent`, `publish`, `call`, `times` and `interruptible` are no longer words, and a part may be written inline inside a component. `swaml migrate` rewrites 3.2 sources ([0.4.0 release notes](docs/RELEASE_0_4_0.md), [migration guide](docs/MIGRATION_0_4.md), [complete 0.4 reference](docs/SWAML-0.4-Reference.md)). The edition is the major and minor number of the release ([release numbers](docs/RELEASE_NUMBERS.md)). The host of release 0.4.0 selects 0.4 (`--language-version 0.4`, package 0.4.0).

The main branch implements **swa.ml 0.5**, the edition of the coming release 0.5.0, and its host selects 0.5: views leave the language and are kept as saved views in the editor's diagram side file, and the language states what may run between two statements (every statement is a step, a higher Task preempts a lower preemptive one, the parts of an activation on a Task run one at a time, and a run lists equal-time accesses whose order it chose, not every kind of them). `swaml migrate` moves the views of 0.4 sources and notes where a run can change ([0.5.0 release notes](docs/RELEASE_0_5_0.md), [migration guide](docs/MIGRATION_0_5.md)).

The previous edition, **swa.ml 3.2** (28 November 2026), makes usages additive: a part written again without `redefines`, in an instance or a specialising definition, adds to the part it inherits, its operations, attributes, ports, parts and schedule entries included, and nothing is dropped; replacing stays possible with `redefines`, also before a schedule entry. Two warnings point to statements after a state that is never left (SW2022) and to a schedule entry that is ignored because an inherited one already has its trigger and operation (SW2023). Every valid 3.1 source keeps its meaning ([3.2 release notes](docs/RELEASE_3_2.md), [ADR 0028](docs/decisions/0028-additive-usages.md), [complete 3.2 reference](docs/SWAML-3.2-Reference.md)). Release **0.3.3** (1 December 2026) is the 3.2 language unchanged, with editor help for every keyword ([0.3.3 release notes](docs/RELEASE_0_3_3.md)); the published 3.2 host is implementation 4.2.0.

The previous edition, **swa.ml 3.1** (28 November 2026), adds one contextual word, `parallel`: two or more blocks that run at the same time as parts of an operation, in the flow or as the parts of a state; every 3.0 source keeps its meaning ([3.1 release notes](docs/RELEASE_3_1.md), [ADR 0027](docs/decisions/0027-parallel.md), [complete 3.1 reference](docs/SWAML-3.1-Reference.md)). The published 3.1 host is implementation 4.1.0.

Before it, **swa.ml 3.0** (19 November 2026) is a major edition: states are steps of the flow (`state s { … }` with `on entry`, event lines, `exit;` and `to S;`, parent states and periodic machines released `on every P`), `if` is the one word for conditions, and 3.0 adds places, the whole-expression conditional, contextual words, association lists, the `Swaml::Numeric`, `Swaml::Text`, `Swaml::Time` and `Swaml::Os` libraries, durations as values, sampled reads, member policies, release guards and task placement ([3.0 release notes](docs/RELEASE_3_0.md)). Valid 2.2 models without a state machine keep their meaning; `swaml migrate` rewrites 2.2 state machines ([migration guide](docs/MIGRATION_3_0.md)). The published 3.0 host is implementation 4.0.0; the published 2.2 host is implementation 3.1.0.

The edition before that, swa.ml 2.2, used the concrete syntax of 2.1 and added normal primary-subject calls in both use cases and tests, plus explicit associated-component access for tests; see the [2.2 release notes](docs/RELEASE_2_2.md) and [complete 2.2 reference](docs/SWAML-2.2-Reference.md). swa.ml 3.0 retains one component concept, one operation concept and the package execution context. Hosts select an edition and an exact implementation revision. All published books, PDFs, manifests, checksums and figures retain their original bytes. See the [3.0 release notes](docs/RELEASE_3_0.md) and [complete 3.0 reference](docs/SWAML-3.0-Reference.md).

```swaml
package CounterReadme {
  component Demo {
    attribute count: int = 0;
    operation increment() { count = count + 1; }
    schedule { on every 10ms increment(); }
  }
}
```

Start with the [usage guide](docs/USER_GUIDE.md), [quick start](docs/QUICK_START.md), [examples](examples/), the [window-lifter ECU tutorial](examples/tutorial/window-lifter/) (a model built up in seven steps) and [AI authoring guide](docs/AI_GUIDE.md). Portable [authoring](skills/swaml-author/SKILL.md) and [validation](skills/swaml-validate/SKILL.md) skills ship with the source.

```sh
npm ci
npm run check
node out/src/cli/main.js --json examples/01-hello.swaml
node out/src/cli/simulate.js Hello::Demo examples/simulation/01-hello.json examples/01-hello.swaml
```

Components own private attributes, typed ports, child occurrences and operations. Directed members connect structurally through explicit routes. Schedules activate operations; suspension releases serial locks; try catches expression failures without rollback. Multiplicity retains separate state. Use cases and tests are package members whose scripts act through interface-only actors and run with swaml test; requirement links record intent and seven library views project existing identities.

Read the [normative specification](docs/LANGUAGE_SPECIFICATION.md), [ADR 0016](docs/decisions/0016-swaml-2-0.md), [ADR 0019](docs/decisions/0019-package-context.md), [support matrix](docs/IMPLEMENTATION_STATUS.md), [graphical catalog](docs/GRAPHICAL_CATALOG.md) and [contribution rules](CONTRIBUTING.md). A bounded reference run does not prove production scheduling, universal verification or KerML conformance.

The production website presents validated source views and bounded reference evidence. The 0.4.0 release includes the [complete 0.4 PDF](output/pdf/SWAML-0.4-Specification.pdf), [source manifest](output/pdf/SWAML-0.4-Specification.manifest.json) and [checksum](output/pdf/SWAML-0.4-Specification.sha256); the 3.2 release keeps its [PDF](output/pdf/SWAML-3.2-Specification.pdf), [manifest](output/pdf/SWAML-3.2-Specification.manifest.json) and [checksum](output/pdf/SWAML-3.2-Specification.sha256), the 3.1 release keeps its [PDF](output/pdf/SWAML-3.1-Specification.pdf), [manifest](output/pdf/SWAML-3.1-Specification.manifest.json) and [checksum](output/pdf/SWAML-3.1-Specification.sha256), the 3.0 release its [PDF](output/pdf/SWAML-3.0-Specification.pdf), [manifest](output/pdf/SWAML-3.0-Specification.manifest.json) and [checksum](output/pdf/SWAML-3.0-Specification.sha256), and the 2.2 release its [PDF](output/pdf/SWAML-2.2-Specification.pdf), [manifest](output/pdf/SWAML-2.2-Specification.manifest.json) and [checksum](output/pdf/SWAML-2.2-Specification.sha256). See the historical [2.1 release notes](docs/RELEASE_2_1.md), with the migration from 2.0, the [frozen 2.1 reference](docs/SWAML-2.1-Reference.md) and the [complete 2.1 PDF](output/pdf/SWAML-2.1-Specification.pdf) with its [manifest](output/pdf/SWAML-2.1-Specification.manifest.json) and [checksum](output/pdf/SWAML-2.1-Specification.sha256). The published 2.0 edition keeps its [release notes](docs/RELEASE_2_0_0.md) and [complete PDF](output/pdf/SWAML-2.0.0-Specification.pdf). From release 0.3.3 swa.ml uses 0.x semantic versions, and the published releases got 0.x tags (3.2 is v0.3.2) while their documents keep their names; from 0.4.0 the edition is the major and minor number of the release. See the [release numbers](docs/RELEASE_NUMBERS.md) and the [version policy](docs/VERSIONING.md) of 3.2. License: [MIT](LICENSE).
