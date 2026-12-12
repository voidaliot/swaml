# Contributing to swa.ml

swa.ml 0.6 uses the model syntax, validation rules, saved views and execution semantics of 0.5. Existing 0.5 source and diagrams need no conversion. See the [release notes](docs/RELEASE_0_6_0.md). The reference baseline in `test/fixtures/behavior-0-5.json` is checked by `scripts/check-behavior.mjs`.

Use the pinned Node.js 26.12.0 runtime from [.node-version](.node-version) and npm 10.2.3+ for local validation. The source confirmation job reads the same runtime file:

```sh
npm ci
npm run check
```

The gate generates the AST/TextMate grammar, compiles TypeScript, runs the language/runtime/host tests, validates examples and simulations, and checks maintained documentation, exhaustive inventories, generated references, diagrams and site sources. Generated parser files, out/, dependencies and bundles are not committed.

Start an independent adversarial review subagent before every PR and fix its actionable findings with reviewer verification. Run the complete gate, CI helper tests, workflow lint and the production showcase build locally before marking a draft PR ready. The single Linux Node 26 source job confirms only an explicit ready-for-review transition and the reviewed main merge. PR creation, pushes, synchronization and reopening do not allocate hosted testing; returning to draft cancels the ready run. Return to draft before every subsequent commit. `Publication and compatibility` is release acceptance: `Release` runs it on the commit it is about to tag as a new edition, and it can be dispatched by hand; PDF archive checks run only on a manual request. Merging a release publishes it: once the merge passes Language checks, `Release` (`.github/workflows/release.yml`, with the rules in `scripts/release-on-main.mjs`) tags the release commit, creates the GitHub release and deploys Pages. A version that is not ready releases nothing (an X.Y.0 release is ready once its reference manifest is pinned; a patch release once its notes exist, so they land with the pull request that completes it), the repository variable `RELEASE_ON_MERGE=false` stops it, a version tag pushed by hand is released by a re-run of its commit's run, a run by hand with the commit or the next merge of the same version, and Pages can still be deployed by hand. A run for a push is about the version of the commit pushed, so a merge that moves main to the next version meanwhile does not pass over the release, and the pushes of the next version warn while the version before is ready or tagged but not released. See the [CI security audit](CI_SECURITY_AUDIT.md).

The standard version is MAJOR.MINOR only and is owned by spec/standard.json. Implementation packages use independent npm SemVer. Read [the version policy](docs/VERSIONING.md) before changing either; existing published tags and artifact filenames remain intact.

A language proposal must identify concrete syntax, ownership, types, effects, failure behavior, runtime observations and normalization. Substantial changes need an ADR, changelog entry and support-matrix update. Every production needs a mapping entry; every keyword needs a reference and graphical/textual coverage. A proposed KerML mapping does not establish kernel conformance.

Implement grammar and prose together. Add a positive example and a negative regression, multi-file tests for name resolution, malformed-input tests for recovery, and trace/store tests for runtime changes. Run the complete gate. Never make an example pass by widening private scopes or inventing a communication route. Use small reviewable changes and stable SW2xxx codes.

Regenerate books with npm run docs:build. Complete swaml fences are validated examples; use text fences for fragments. Regenerate vectors and notation with the documented Python builders. Preserve the 1.x publication bytes. For a new edition follow [the publication policy](docs/PDF_PUBLICATION.md). The reference and manifest ship independently of optional PDFs.
