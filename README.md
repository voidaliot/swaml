# swa.ml 0.6

**Software Architecture Modeling Language.** Readable source for software structure, typed communication and executable behavior.

[Release 0.6.0](docs/RELEASE_0_6_0.md) · [Reference](docs/SWAML-0.6-Reference.md) · [Opening older models](docs/MIGRATION_0_6.md) · [Standard library and task modeling](libraries/README.md)

swa.ml 0.6 uses the model syntax, validation rules, saved views and execution semantics of 0.5. Existing 0.5 source and diagrams need no conversion.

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
