# Tool integration

swa.ml 0.7.

The language core is portable TypeScript over Langium 4.4.2 and the normative grammar. Node CLI/server adapters own file access and source hashing. Build with npm run build; validate with node out/src/cli/main.js --json and explicitly load all application dependencies. The host selects parser 0.7; unsupported edition flags are errors.

JSON diagnostics expose stable SW2xxx codes, range, URI and identity metadata. --format applies canonical token-preserving whitespace, printing places and selectors without spaces inside the path, as in statuses[i].confirmed = true; (WP1-M03), conditionals with every parenthesis of the source, as in x = 1 + (if (c) 2 else 3) + 4;, and association lists on one line when they fit in 100 characters, otherwise with one occurrence or case per continuation line; a list that contains a comment is not wrapped (WP2-M05); --check-format checks it without writing. It prints computed durations in parentheses, as in wait (n * 1ms); and on every (periodMs * 1ms) poll() deadline (periodMs * 1ms / 2);, and literal durations without them, as in wait 5ms; (WP4-M08). It prints one state item per line in source order and keeps a body written without braces short, as in after 250ms exit; and if (wanted) exit;, and a braced body braced. It prints a release guard between the operation call and `deadline`, as in on every 20ms slot() if (mode.current != PowerMode.sleep) deadline 2ms; (WP7-M03). It keeps else if on one line, with any comment between else and if, as in } else if (b) { (SIF-G01). The LSP exposes full-document formatting. Source repairs must be validated against the complete workspace before application.

node scripts/mutations-wp8.mjs [M1,X7,...] applies the WP8 mutations (the author's M1 to M26, the review's X1 to X17 and the review fixes) one at a time to the build output, runs the WP8 unit tests, the example cases and the extended 2.2 sets, and prints which mutations each kills. It edits out/ in place: run it only after npm run build and never beside other work on the same build. It is not part of npm run check.

swaml binding check [--language-version 0.7] [--json] binding.json file.swaml [more files...] validates a target binding (schema swaml-binding/1, spec/binding.schema.json, versioned independently of the language edition; a root "$schema" string for editors is allowed; WP8-M02, WP8-M03) and resolves its identities against the validated sources: the deployment by its canonical qualified identity (DoorEcu::'Front left door'), operations as occurrence path plus operation name from the deployed root (dcu.comMain.rxMainFunction), Tasks as Swaml::Os Task occurrence paths of the platform (vehicle.doorModules[0].core1.task20ms) and connections as route identities (owner.name, owner.@connectN counting every connect member, name or @packageN for package connections). Identities use canonical spelling (a quoted name keeps its quotes, app.'my link'), while traces record decoded names, so a route id with a quoted name differs from its binding identity by the quotes. It prints one line per finding, error|finding {JSON Pointer} {identity}: {reason}. (the root pointer is printed "", as in --json), then a summary; --json prints schema, deployment, errorCount, findingCount, modelErrors and findings. Exit 0: every identity resolves (placed operations without a cost are findings and do not fail). Exit 1: a schema error (an unknown or missing property, a wrong type or range, another schema version), an unresolved or duplicate identity, bcetNs > wcetNs, a file that is not JSON, or sources with errors. Exit 2: a usage error or a file that cannot be read. It computes no schedule; a resolved binding is not schedulability evidence (WP8-M05).

The simulator requires validated models and records swaml-reference/0.7, sources, options, trace, final stores and deployment; from 0.5 a result may also list `orderDependences` (SCH-R03), equal-time accesses whose order the run chose (not every kind; chapter 6 SCH-R03 names what is not watched), which never change a verdict. Source digests are added by the CLI. Its finite logical run does not supply production timing or universal verification.


<a id="migrating-04-sources-to-05"></a>
<a id="migrating-32-sources-to-04"></a>
<a id="migrating-22-state-machines"></a>

## Importing 0.4 views

For 0.7, update [time values](MIGRATION_0_7.md) separately from the 0.4 view importer. 0.5 and 0.6 read the same source. Only projects with views in the source need the 0.4 importer. For older models see [opening older models](MIGRATION_0_6.md).

```sh
swaml migrate [--write] [--from 0.4] [--side-file-root directory] file.swaml|directory
```

The command shows changed lines, saved views and scheduling notes. It writes only with `--write`, after checking each changed file in the combined workspace and checking the target diagram files. A refused conversion writes nothing. Keep the diagram JSON files with the source. Existing version 12 layouts keep their anchors and become version 13. Older or unknown versions must be converted separately. Exit codes are 0 for success, 1 for refusal or failed validation and 2 for invocation and I/O errors.

The portable `@swaml/language/migrate` export provides `migrateFile(text, await declaresViewsPackage(snapshot))`, `sideFileWithViews`, `validateMigrated` and `schedulingNotesOf`. The editor can validate its own immutable snapshots before applying the source and view replacements together.

## Editors

From 0.4 an editor may create a part inside a component without a type, `component cpu { … }`, as at package level (INL-S01). Before writing a new part it can ask `misspelledPart` whether the name is close to an inherited part, which INL-D01 would warn about, and `isInlinePart` and `hasDefinition` tell an inline part from a typed part or an addition. An editor writes no `redefines` for an inline part (INL-D04); it offers the SW2024 quick fix (`exit;`) for a resting state from the diagnostic data.

From 3.2 an editor that adds a member to the part of an instance writes an addition, `component ioIn { … }` inside the instance, without a type and without `redefines` (chapter 1.2). It can show where each member of the combined part comes from with `memberOrigins(c)` and `scheduleOrigins(c)` of `@swaml/language/semantic` (ADD-M01), and offer the `redefines` quick fixes of ADD-D01 to ADD-D04 from `data.suggestedEdits` of the diagnostic, revalidating the workspace before applying them.

From 0.5 an editor keeps saved views in its diagram side file (chapter 4.3) and can read and select them with `readSavedViews`, `selectView` and `viewProblems` of `@swaml/language/presentation`, which report no diagnostic; a path in a saved view is a semantic string path that a rename must rewrite.

The adjacent editor repository has separate acceptance, diagram, refactoring and packaging gates. Paths with multiplicity, port members, schedules, nested operations, deployments, cases and saved views need semantic path-aware navigation/rename; generic Langium references alone are insufficient. Preserve occurrence identity and validated source transactions, with geometry in sidecars. See [implementation status](IMPLEMENTATION_STATUS.md) for the current evidence boundary.
