# Reference tests

The current TypeScript suite lives under `test/v2`. Run `npm run check` with the pinned Node runtime. The explicit view importer builds its single saved grammar from `test/fixtures/compatibility-0-4/swaml-0.4.langium`. No historical grammar is used for model validation.

`scripts/check-behavior.mjs` compares the unchanged examples to `test/fixtures/behavior-0-5.json`, recorded from commit 9724f5f (v0.5.0). Each entry is the SHA-256 of a JSON result, normalizing the reference profile and host edition only. The comparison includes model diagnostics, saved selections, case results and ordered reference traces. A difference needs investigation, not automatic regeneration.
