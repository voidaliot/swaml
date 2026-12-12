# Publication and historical editions

Since 0.5, the [release policy](RELEASE_NUMBERS.md) publishes a Markdown reference and a checked source manifest. PDF export is optional and has no part in tagging or deploying the site. To inspect old PDF publications, manually run Publication and compatibility with `check_pdf` selected.

## From release 0.5.0

The language edition follows the major and minor numbers of the package. A new edition publishes the Markdown reference and its source manifest. PDF export is optional. Historical PDF files and their checksums stay frozen.

After checking the release date and running `npm run docs:build`, run `node scripts/freeze-reference.mjs` once for the untagged edition. Check the chapter and model list in `docs/publications/X.Y.json`, record its digest under `referenceEditions` in `scripts/check-frozen-publications.mjs`, and run the showcase build and all release checks. Commit the manifest, pin, reference, notes and site data with the release. A dated main commit with these inputs publishes after successful language and compatibility checks. A patch release continues to use its own release notes.

## Archived PDF workflow through 0.4

swa.ml 0.4 is the current release edition, the edition of release 0.4.0 (tag `v0.4.0`), with parser/host semantics 0.4 and profile swaml-reference/0.4; its reference is SWAML-0.4-Reference.md and its PDF, manifest and checksum are under output/pdf (see "0.4 commands" below). From 0.4 the edition is the major and minor number of the release ([release numbers](RELEASE_NUMBERS.md)), so the files keep X.Y names and the tag names the release. swa.ml 3.2 is the previous edition, with SWAML-3.2-Reference.md and its PDF, manifest and checksum (see "3.2 commands"), 3.1 the edition before it (see "3.1 commands") and 3.0 the one before that (see "3.0 commands"). swa.ml 2.2 came before 3.0. Its dedicated [reference](SWAML-2.2-Reference.md), PDF, source manifest and checksum use new 2.2 paths. Published 2.1 artifacts remain frozen: the [2.1 reference book](SWAML-2.1-Reference.md), PDF, source manifest and checksum use dedicated X.Y files, SWAML-2.1-Reference.md and SWAML-2.1-Specification.pdf, .manifest.json and .sha256. The published 2.0 standard uses the legacy v2.0.0 tag and filenames; preserve those artifacts. Its frozen [reference](../history/2.0.0/docs/SWAML-2.0.0-Reference.md) stays under history/2.0.0, and docs/SWAML-2.0.0-Reference.md remains as a pointer so that existing links work. No compatibility parser is part of the language; the [2.1 release notes](RELEASE_2_1.md) describe the migration from 2.0.

Preserve every published 1.x Markdown/PDF, source manifest, checksum and historical figure file. Their embedded sources retain their own grammar and provenance. The pinned 1.3.1 builder refuses a different workspace edition; do not relabel current development as an archived release. [The tooling pin](../scripts/publication-tooling-1.3.1.json) and archive/rebuild scripts retain the original source/tool hashes. Archive-aware checks compare an older PDF to its own embedded manifest rather than the evolving current chapters.

## Preparing a new edition

Run npm ci on a fresh checkout or after dependency changes, then npm run check. Regenerate the current library, inventories as needed, vector worked examples, notation and consolidated reference. Verify figure reproducibility with python scripts/build-graphical-examples.py --check and python scripts/build-notation.py --check. SVG, PNG, scene JSON and model-subject manifests must agree. Do not hand-edit generated books or parser output.

The existing scripts/build-spec-pdf-2.0.py and scripts/check-spec-pdf-2.0.py identify the legacy 2.0.0 publication of standard 2.0. Preserve that tooling and its frozen inputs. For a new standard edition, prepare a builder/checker whose release and specificationRevision use X.Y and whose implementation package revision is recorded separately, following [VERSIONING.md](VERSIONING.md). Produce the PDF, per-source manifest and SHA-256 checksum under new X.Y filenames. Preserve clickable contents/bookmarks/links, selectable code, readable tables and vector figures. Unsupported Markdown must fail rather than disappear.

Before release, render every page with Poppler or a verified PDF renderer and inspect all pages for clipping, overlap, tiny text, broken figures, orphan headings and excessive whitespace. Inspect dense tables and code at full resolution as well as contact sheets. Automated text/bounds checks supplement visual review. Commit synchronized source/book/PDF/manifest/checksum only after that review. No 2.0 release may reuse 1.x artifacts as if generated from current sources.

## GitHub Pages

The site is the existing showcase project. Build the validated source/trace data with node scripts/build-showcase-data.mjs, then npm run build --prefix showcase. Test all seven views, source selection, copy/download links, theme persistence, keyboard controls and narrow layouts. Preview and inspect the concrete design before publication. Honor existing deployment authorization and explicit holds without asking for per-change approval. GitHub Pages remains a dispatched workflow; a source push alone must not publish it. The Release workflow dispatches it after it creates a release, or it is dispatched by hand.

## Archived checks

The original scripts/test-publication-archive.py, scripts/check-spec-pdf.py and scripts/rebuild-archived-pdf.py retain historical responsibilities. They do not assert a 2.0 PDF exists or validate the new language. Their source pin and archived assets must remain unchanged unless a separately reviewed historical correction is explicitly requested.

## Frozen publications

node scripts/check-frozen-publications.mjs runs in npm run check and source CI (test/ci/frozen-publications.test.mjs). It pins the SHA-256 of the PDF, .manifest.json and .sha256 file of every published edition under output/pdf (0.1.0, 1.0.0, 1.1.0, 1.1.1, 1.2.0, 1.2.1, 1.3.0, 1.3.1, 2.0.0, 2.1, 2.2, 3.0, 3.1, 3.2 and 0.4), so a rebuilt or edited publication fails even when its manifest and checksum agree with it. Source CI fetches the release tags, and the test compares the pins with the files at each release tag (the 1.2.0 tag for 0.1.0 to 1.1.1, which that release rebuilt; [scripts/release-tags.json](../scripts/release-tags.json) names the tags), so a pin cannot be edited silently; without tags that comparison is skipped with a notice.

The check also requires each frozen workspace copy to equal the hash its edition's manifest records: for 0.4 the reference book, the 0.4.0 release notes, the 0.4 and 3.0 migration guides, every file under docs/figures/0.4, docs/notation/0.4 and examples/simulation/0.4 and the 0.4 publication scripts, with the release numbers page and the shared builders as maintained exceptions; for 3.2, 3.1 and 3.0 the reference book, the release notes and the 3.0 migration guide, every file under the edition's docs/figures, docs/notation and examples/simulation directories and the edition's publication scripts, except the shared notation, figure and reference builders, which stay maintained tooling; for 2.2 the reference book, RELEASE_2_2.md, every file under docs/figures/2.2, docs/notation/2.2 and examples/simulation/2.2, and every script the 2.2 PDF embeds (its builder, checker, source inventory, archive verifier, publication test, requirements and the version script) except the shared notation, figure and reference builders, which became 3.0 tools and named exceptions when the 3.0 candidate was allocated; for 2.1 the reference book, RELEASE_2_1.md, examples/simulation/hello-trace.json, every file under docs/figures/2.0 and docs/notation/2.0 and the 2.1 publication scripts; for 2.0.0 the frozen reference under history/2.0.0 and pdf-requirements.txt; for 1.x the reference books and release and migration notes. A file added to a frozen directory fails as well. Every companion or script that a manifest lists and that changed after its release is a named exception in the script, with the commit that changed it. PDF, PNG and TTF files are compared byte for byte, every other file after CRLF is normalized to LF, as the builders hashed them. Maintained sources (docs/spec, the guides, src, examples and inventories) are not frozen. A new edition adds its pins when it is published; a later edition that needs to change a frozen script adds a new X.Y file, or moves the entry from the edition's files to its exceptions with the commit and reason and lowers its count, in a reviewed change.

## 0.4 commands

The 0.4 publication tooling, which built the 0.4 PDF on 10 December 2026: `scripts/build-spec-pdf-0.4.py`, `scripts/check-spec-pdf-0.4.py`, `scripts/publication_0_4_sources.py` and `scripts/test-publication-0-4.py` are the 3.2 tools with the 0.4 identifiers (release, revision and language 0.4, profile `swaml-reference/0.4`, implementation 0.4.0 from package.json) and the release number 0.4.0, whose tag `v0.4.0` the manifest records (`releaseNumber`, `tag`) and every repository link of the book names. The source inventory holds the 0.4.0 release notes, the 0.4 migration guide, the 3.0 migration guide (swaml migrate still rewrites 2.2 machines), ADR 0029 and the release numbers, which replace the MAJOR.MINOR rules of VERSIONING.md from 0.4.0 (VERSIONING.md stays the 3.2 policy). The checker's required sources and text fragments name the 0.4 edition (ADR 0029, the RST-, KWR- and INL- rules, SW2024, SW2025, `swaml migrate` from 3.2) and it rejects the 3.2, 3.1 and 3.0 publication files. The commands, on the release commit, with the pinned packages:

```sh
python -m pip install -r scripts/ci-pdf-requirements.txt
python scripts/build-graphical-examples.py --check
python scripts/build-modeling-overview.py --check
python scripts/build-notation.py --check
npm run docs:build
python scripts/build-spec-pdf-0.4.py
python scripts/check-spec-pdf-0.4.py
python scripts/test-publication-0-4.py
```

Every page was rendered and inspected; the 0.4 PDF, manifest and checksum are pinned in `scripts/check-frozen-publications.mjs`, and the Publication and compatibility workflow runs the 0.4 publication test and the strict 0.4 check. Once the v0.4.0 tag exists, the 0.4 tools are frozen with the PDF that embeds them, and the strict check becomes an archive check when maintained sources move on.

## 3.2 commands

```sh
python scripts/check-spec-pdf-3.2.py --archive
python scripts/test-publication-3-2.py
```

scripts/build-spec-pdf-3.2.py is the historical release builder of the published edition. Do not run it. The maintained sources moved on with the keyword help added to `spec/keywords.json` after the release, so the Publication and compatibility workflow checks 3.2 in archive mode.

The 3.2 publication tooling, which built the 3.2 PDF on 28 November 2026: `scripts/build-spec-pdf-3.2.py`, `scripts/check-spec-pdf-3.2.py`, `scripts/publication_3_2_sources.py` and `scripts/test-publication-3-2.py` are the 3.1 tools with the 3.2 identifiers (release, revision and language 3.2, profile `swaml-reference/3.2`, implementation from package.json), a source inventory whose release notes are those of 3.2, which keeps the 3.0 migration guide and adds ADR 0028, and a checker whose required sources and text fragments name the 3.2 edition (ADR 0028, examples 62 to 65, the ADD-* and UNR-D01 rules, SW2022 and SW2023) and which rejects the 3.1 and 3.0 publication files. It was built on its release commit with the strict current-source check; every page was rendered and inspected, and its PDF, manifest and checksum are pinned in `scripts/check-frozen-publications.mjs`.

## 3.1 commands

```sh
python scripts/check-spec-pdf-3.1.py --archive
python scripts/test-publication-3-1.py
```

scripts/build-spec-pdf-3.1.py is the historical release builder of the published edition. Do not run it. The maintained sources moved on with 3.2, so the Publication and compatibility workflow checks 3.1 in archive mode.

The 3.1 publication tooling, which built the 3.1 PDF on 28 November 2026: `scripts/build-spec-pdf-3.1.py`, `scripts/check-spec-pdf-3.1.py`, `scripts/publication_3_1_sources.py` and `scripts/test-publication-3-1.py` are the 3.0 tools with the 3.1 identifiers (release, revision and language 3.1, profile `swaml-reference/3.1`, implementation from package.json), a source inventory whose release notes are those of 3.1, which keeps the 3.0 migration guide and adds ADR 0027, and a checker whose required sources and text fragments name the 3.1 edition and which rejects the 3.0 publication files. It was built on its release commit with the strict current-source check; every page was rendered and inspected, and its PDF, manifest and checksum are pinned in `scripts/check-frozen-publications.mjs`.

## 3.0 commands

```sh
python scripts/check-spec-pdf-3.0.py --archive
python scripts/test-publication-3-0.py
```

scripts/build-spec-pdf-3.0.py is the historical release builder of the published edition. Do not run it. The maintained sources moved on with 3.1, so the Publication and compatibility workflow checks 3.0 in archive mode.

The 3.0 publication tooling, which built the 3.0 PDF on 19 November 2026: `scripts/build-spec-pdf-3.0.py`, `scripts/check-spec-pdf-3.0.py`, `scripts/publication_3_0_sources.py` and `scripts/test-publication-3-0.py` are the 2.2 tools with the 3.0 identifiers (release, revision and language 3.0, profile `swaml-reference/3.0`, implementation from package.json), a source inventory that adds the 3.0 release notes, the migration guide and ADRs 0022, 0024, 0025 and 0026, and a checker whose required sources and text fragments name the 3.0 edition. It was built on its release commit with the strict current-source check; every page was rendered and inspected, and its PDF, manifest and checksum are pinned in `scripts/check-frozen-publications.mjs`.

## 2.2 commands

```sh
python scripts/check-spec-pdf-2.2.py --archive
python scripts/test-publication-2-2.py
```

scripts/build-spec-pdf-2.2.py is the historical release builder of the published edition. Do not run it: it would regenerate the PDF, manifest and checksum from the current sources, which the frozen-publication check rejects.

The 2.2 edition is published, and maintained sources it embeds (package.json and files under src among them) changed after v2.2. The Publication and compatibility workflow therefore runs check-spec-pdf-2.2.py --archive, as it does for 2.1. Archive mode verifies the PDF bytes against the manifest and the .sha256 file, every embedded source and figure against its recorded hash, the complete source bundle hash, the recorded versions, bookmarks, links, release-note content, page bounds and text size, without comparing the embedded sources with the workspace. The frozen-publication check compares the edition-specific workspace copies. Do not rebuild or edit the published 2.2 PDF, manifest or checksum.

Without --archive the 2.2 checker keeps its strict current-source behavior: every attached source must match the current workspace, including ADRs 0020/0021, examples 30/31, the 2.2 trace and edition-specific figure assets. That mode was the gate for releasing 2.2 and no longer passes on main; the next edition's own strict checker is its release gate. Run the Publication and compatibility workflow after the same checks pass locally. Render and inspect every new PDF page before publication. Preserve the published 2.1 and 2.2 builders, checkers and assets, and check them in archive mode.

## 2.1 commands

```sh
python scripts/check-spec-pdf-2.1.py --archive
python scripts/test-publication-2-1.py
```

scripts/build-spec-pdf-2.1.py is the historical release builder of the published edition. Do not run it.

The 2.1 builder refuses a workspace whose spec/standard.json or edition module selects another standard. Its manifest records release, specificationRevision and languageVersion 2.1, the simulation profile, the separate implementationRevision of the reference implementation package and the publicationDate. It embeds the current maintained sources, including SWAML-2.1-Reference.md, as exact canonical attachments. Unsupported Markdown tokens, comment markers parsed as emphasis, backslash escapes in prose outside code spans, unresolved section links and broken repository links fail the build. The checker verifies the source bundle, both versions, the edition module, bookmarks for every keyword and notation concept, internal link destinations, release-tag repository links, release-note content, page bounds and a minimum text size.

Without --archive the 2.1 checker retains its historical strict current-source behavior. The Publication and compatibility workflow runs check-spec-pdf-2.1.py --archive, which verifies the published PDF against its own manifest and attachments after the maintained sources move on.

## 2.0 commands

Install maintained validation dependencies from `scripts/ci-pdf-requirements.txt`.
The original `scripts/pdf-requirements.txt` is preserved as a publication input;
its old versions have known security advisories and are no longer installed in CI.
Reconstructing an archived edition with its original toolchain is a separate,
isolated manual task on trusted pinned sources, not a PR test.

Run the `Publication and compatibility` workflow before a new edition release.
It checks current and archived PDF integrity with maintained dependencies and
runs the Node 24 and Windows compatibility checks. Routine language CI keeps the
semantic tests and production website build; it does not rebuild a frozen 1.x book.

```sh
python scripts/check-spec-pdf-2.0.py --archive
```

scripts/build-spec-pdf-2.0.py is the historical release builder of the published 2.0.0 edition. Do not run it.

The new builder embeds exact canonical repository LF text and binary assets, records their hashes and a bundle hash, identifies the source base commit and dependency versions, and uses the bundled DejaVu fonts. PNG reproducibility checks compare pixel bytes independently of platform compression, while SVG and scene JSON remain byte-exact.

## Preserving the published 2.0.0 book

The current swa.ml branding updates maintained chapters without replacing the published 2.0.0 PDF, source manifest or checksum. The original complete reference is frozen under history/2.0.0/docs/. CI uses check-spec-pdf-2.0.py --archive to verify every embedded source hash, the complete bundle, the frozen reference, navigation and page bounds. Inventories are read from the verified publication attachments.

Without --archive, the checker still requires every current workspace source to match the PDF. That strict mode remains the gate when preparing a new edition. Branding changes are not a new PDF release and do not claim a synchronized new manuscript.
