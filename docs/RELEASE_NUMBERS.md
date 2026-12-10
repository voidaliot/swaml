# Release numbers

On 30 November 2026 the owner decided that swa.ml returns to semantic versioning in a 0.x line. One number names both the edition and the implementation package. Version 1.0.0 is given later, once the language is stable. Under 0.x a minor release may break sources, and a patch release never does.

The first release under these numbers is **0.3.3**, a patch release of the 3.2 language. The next minor release is **0.4.0**. It follows 3.2 and holds the work planned as 4.0. From that release this rule replaces the MAJOR.MINOR numbering in [VERSIONING.md](VERSIONING.md), which stays unchanged because it is part of the published 3.2 book; where it names the package version (4.2.0), this page holds the current number.

## Renumbered releases

The releases published so far get new tags. Their documents keep their bytes and their names, so the 3.2 reference still says 3.2. Each renamed release page starts with the line "Published as swa.ml X", where X is the number the release was published under.

| Published as | Old tag | New tag |
| --- | --- | --- |
| 0.1.0, the first prototype | `v0.1.0` | `archive/v0.1.0` |
| 1.0.0 | `v1.0.0` | `v0.1.0` |
| 1.1.0 | `v1.1.0` | `v0.1.1` |
| 1.1.1 | `v1.1.1` | `v0.1.2` |
| 1.2.0 | `v1.2.0` | `v0.1.3` |
| 1.2.1 | `v1.2.1` | `v0.1.4` |
| 1.3.0 | `v1.3.0` | `v0.1.5` |
| 1.3.1 | `v1.3.1` | `v0.1.6` |
| 2.0.0 | `v2.0.0` | `v0.2.0` |
| 2.1 | `v2.1` | `v0.2.1` |
| 2.2 | `v2.2` | `v0.2.2` |
| 3.0 | `v3.0` | `v0.3.0` |
| 3.1 | `v3.1` | `v0.3.1` |
| 3.2 | `v3.2` | `v0.3.2` |

Every new tag names the same commit as the old one. Only the name `v0.1.0` changes its commit, from the prototype to 1.0.0, so the links of the 0.1.0 PDF open the 1.0.0 files from then on. This move is the owner's one exception to the rule in VERSIONING.md that a release tag never moves. This supersedes the note in [ADR 0003](decisions/0003-reference-execution-and-publication.md) that keeps the `v0.1.0` tag for the prototype.

The published PDFs and release notes link to files at their old tags. Those links keep working only while the old tags exist.

## Releases after the renumbering

| Release | Language | Tag |
| --- | --- | --- |
| 0.3.3, a patch release with keyword help ([notes](RELEASE_0_3_3.md)) | 3.2 | `v0.3.3` |
| 0.4.0, resting states, removed words and inline parts ([notes](RELEASE_0_4_0.md), [PDF](../output/pdf/SWAML-0.4-Specification.pdf)) | 0.4 | `v0.4.0` |

A patch release never breaks a source: it keeps the edition, never rejects a source the release before it accepted and never changes the meaning of a valid source. It may add help texts and tools. 0.3.3 changes nothing a host accepts, rejects or reports apart from its package version. It has no new reference and no PDF, so `scripts/release-tags.json` gets no row for it; its tag is `v` followed by its number.

## Tags in code

Scripts, tests and workflows take the tags from [scripts/release-tags.json](../scripts/release-tags.json) through `scripts/release-tags.mjs`, which also records each commit. An edition that the table does not list is tagged `v` followed by its release number: the edition 0.4 is release 0.4.0, tagged `v0.4.0`. While both sets of names may exist, a lookup tries the new tag first and the old tag second, and accepts a tag only when it reaches the recorded commit. If the old tags are deleted, the old names and this fallback are removed as well.

A clone made before the renumbering still holds the prototype under `v0.1.0`, and `git fetch --tags` refuses to replace it. Run `git fetch --tags --force` once to take the new tags.

## Until 0.4.0

From 0.3.3 on, the package version is the release number: 0.3.3 is the package of release 0.3.3, which implements the 3.2 language (4.2.0 implemented it when it was published). `spec/standard.json`, the language version the host accepts and the reported edition stay 3.2 and change with the 0.4.0 release.

## Editions from 0.4.0

The edition is the MAJOR.MINOR of the release number. Release 0.4.0 implements the edition **0.4**: `spec/standard.json`, `--language-version`, the edition a host reports, generated inventories and the site name 0.4, the profile is `swaml-reference/0.4`, and the package is 0.4.0. A patch release 0.4.x keeps the edition 0.4, as a patch release never changes what a host accepts. So the one number of a release names its edition by its first two parts, and `spec/standard.json` keeps the MAJOR.MINOR form that [VERSIONING.md](VERSIONING.md) requires. The edition's reference, PDF, figures, notation and trace use 0.4 paths (`SWAML-0.4-Reference.md`, `SWAML-0.4-Specification.pdf`); its tag is `v0.4.0`. A host refuses `--language-version 0.4.0` with the hint to pass 0.4.

The editions from 0.4 on follow 3.2: code that compares editions uses `editionRank` (`src/language/edition.ts`), never the number's first part. The edition 0.4 changes some 3.2 sources, which `swaml migrate` rewrites ([migration guide](MIGRATION_0_4.md)).

The owner was not available when this rule was set on 10 December 2026. The approval of the 0.4.0 release chose the edition 0.4 over a three-part edition 0.4.0, which would have needed a patch component in `spec/standard.json` and a new edition for every patch release.
