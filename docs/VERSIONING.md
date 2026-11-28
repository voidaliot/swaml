# Standard and implementation version policy

The swa.ml standard uses **MAJOR.MINOR only**. The current release edition is **3.1**, dated **28 November 2026**; the previous edition is **3.0**, dated 19 November 2026, and before it **2.2**, dated 10 November 2026. Publication is established by the immutable `v3.1` (and `v3.0`, `v2.2`) tag and its verified reference/PDF/manifest/checksum, not by a local build or merge. The reference implementation, consuming tools and websites have separate release lifecycles. Read this before changing versions, changelog entries, published references or release workflows.

On 10 November 2026, the owner selected explicitly associated component access for tests using unchanged syntax. This is a normative addition, so it allocates draft standard 2.2, implementation 3.1.0 and selected host/profile 2.2 / `swaml-reference/2.2`. Remote tags/releases contained no 2.2 or 3.1.0 allocation. The complete 2.1 reference, PDF, manifests, checksums, release notes, tag and figure paths remain unchanged. New draft references and figures use 2.2 paths; no new PDF, release tag or publication is authorized by this work.

The owner subsequently selected primary-subject operation calls from both use cases and tests, including the subject's own messages and waits, without extending use-case private access. This continues the same unpublished 2.2 / 3.1.0 candidate under ADR 0021; it does not allocate a version per commit or alter any published artifact. Consumers pin the exact reviewed implementation commit, since execution observations can change within this draft profile.

The owner then explicitly authorized a fresh adversarial release review, correction of findings, release-preparation PRs and publication of swa.ml 2.2 and the consuming extension. This supersedes the earlier implementation-only hold. The standard remains 2.2 and implementation 3.1.0; no upstream npm package is published from this private workspace root. Every published artifact remains immutable.

On 18 November 2026, following the approved release draft (now [the 3.0 implementation record](design/3.0-release-plan.md)) and ADRs 0022 to 0025, work package WP1a allocated the unreleased **2.3 candidate**: `spec/standard.json` 2.3, selected parser/host semantics 2.3 and profile `swaml-reference/2.3`, and implementation 4.0.0, a major implementation version because later work packages widen existing AST properties. Remote tags and releases contained no 2.3 or 4.0.0 allocation. WP1a changed no language rule, and the three compatibility gates compare the candidate with fixtures recorded from 3.1.0. The published 2.2 reference, PDF, manifest, checksum, release notes, figures, notation and trace keep their bytes.

On 19 November 2026 the candidate was renamed **3.0** before any publication. States in the flow replace the 2.2 state-machine syntax and remove the `when` keyword, an incompatible syntax change, which by the rule below takes the next major standard version. The owner had asked for one final edition, either 2.3 or 3.0 if that made sense; the repository's rule decides it. Standard, parser/host semantics and profile became 3.0 and `swaml-reference/3.0`; the 2.3 paths of the unreleased draft reference, figures, notation, Hello trace and library document were renamed to 3.0 once. Implementation 4.0.0 is unchanged: the npm package version is independent of the standard version, and no 3.0 or 3.1.0 tag exists, so standard 3.0 and the 3.1.0 implementation of 2.2 are not confused. The 3.0 reference, figures, notation and trace are unreleased artifacts under 3.0 paths. No 3.0 PDF, tag or publication is authorized by this work.

On 28 November 2026 the owner approved `parallel` ([ADR 0027](decisions/0027-parallel.md)), a compatible normative addition: one contextual word, so every 3.0 source keeps its meaning. By the rule below it takes the next minor standard version, **3.1**, an unreleased candidate: `spec/standard.json` 3.1, parser and host semantics 3.1, profile `swaml-reference/3.1`, and implementation 4.1.0, a minor implementation version for the new AST node and observations. Remote tags and releases contained no 3.1 or 4.1.0 allocation. The published 3.0 reference, PDF, manifest, checksum, release notes, figures, notation and Hello trace keep their bytes; the generated 3.1 reference (marked unreleased), figures, notation, Hello trace, inventories and site data are new 3.1 files. No 3.1 PDF, tag or publication is authorized by this work.

On 28 November 2026 the owner explicitly approved publishing 3.1. The release preparation dated the edition, moved the changelog notes to `## 3.1 — 2026-11-28`, built the 3.1 PDF, manifest and checksum with the 3.1 publication tools and pinned them as frozen; the `v3.1` tag and its GitHub release establish the publication. The 3.0 publication keeps its bytes, and its strict check became an archive check because the maintained sources moved on.

## Standard versions

[spec/standard.json](../spec/standard.json) owns the standard version. Use two nonnegative integers with no leading zeroes, patch component or prerelease suffix: 2.0, 2.1, 2.2, 3.0. Draft status belongs in prose or separate status metadata, never in a version such as 2.2.0 or 2.2-beta.

Increment the major number for incompatible syntax or semantic changes and reset minor to zero. Increment minor for compatible normative additions or corrections that require a new standard edition. Editorial corrections, website changes and fixes that bring an implementation into conformance do not create a standard version. Record them under Unreleased with the exact implementation commit as needed. Never silently change a published edition's normative meaning.

Generated keyword/notation inventories, maintained reference headings and draft website edition metadata use the standard version. The selected parser/host semantics and execution profile are currently 3.1 and swaml-reference/3.1. Review these deliberately when standard semantics change; do not bump them for an implementation patch.

Future standard release titles, tags, changelog headings and new publication filenames use X.Y: for example, swa.ml 2.1, v2.1 and SWAML-2.1-Specification.pdf. Inspect existing tags, GitHub releases and manifests before allocating a version. Never move a release tag or reuse a published version for different bytes.

## Implementation packages

The root package.json owns the reference implementation's npm version. npm tooling uses three-part SemVer, currently 4.1.0 for 3.1 (4.0.0 implemented 3.0, 3.1.0 implemented 2.2); this is not the displayed standard version. Keep both root version entries in package-lock.json synchronized. Implementation packages may receive patch versions while continuing to implement the same standard edition. A consuming tool has its independent version. Do not choose version numbers merely to match other products.

When deliberately changing the implementation package version, use `npm version <X.Y.Z> --no-git-tag-version`, inspect both manifests, and run `npm run check`. Never run npm version merely to rename the standard. An exact source commit remains necessary for a host pin; unchanged package versions across documentation commits do not identify identical sources.

Do not bulk-bump consumers or vendored language packages. Follow each consumer's own version policy and update its source pin, checksums and bundled references only during an intentional integration.

## Preparing an edition

1. Record work under `## Unreleased` in CHANGELOG.md. Allocate a new standard version only for a reviewed normative change.
2. Update spec/standard.json and review grammar, validator, runtime, parser/profile identifiers, examples and affected normative chapters. Regenerate inventories with `node scripts/build-inventories.mjs`, the maintained reference with `npm run docs:build`, and site data with `node scripts/build-showcase-data.mjs`. Update remaining versioned source paths deliberately.
3. Run `npm run check` and the Publication and compatibility workflow. The standard-version gate rejects patch versions, mismatched generated metadata and unsynchronized implementation lockfiles.
4. Prepare new publication files under X.Y names. Pass strict current-source PDF checks and inspect every rendered page as required by [PDF_PUBLICATION.md](PDF_PUBLICATION.md).
5. Move the selected standard notes to `## X.Y — YYYY-MM-DD` using the intended publication date. Keep implementation-only changes identified separately. Prepare everything in a reviewable PR without creating a tag.
6. Publish only when authorized, then confirm the actual tag, assets, checksums and date. A local build, merge or website deployment does not publish a standard.

Several commits may belong to one unreleased version. Do not allocate a version per commit or label draft work as released.

## Existing publication history

Standard 2.0 was already published on 22 October 2026 under the legacy tag v2.0.0. This is the original publication of standard 2.0, not a separate patch-level standard. Preserve that tag, its release notes and all existing 1.x/2.0.0 artifacts and filenames. Do not create a duplicate v2.0 release or rename/rebuild its bytes merely to adopt the new numbering policy.

The frozen 2.0 reference remains under history/2.0.0/docs. Its PDF, embedded sources, manifest and checksum remain intact. The published docs/SWAML-2.1-Reference.md is frozen too. The published 2.2 reference docs/SWAML-2.2-Reference.md, its figures and simulation trace under edition-specific 2.2 paths are frozen as well. The 3.0 reference docs/SWAML-3.0-Reference.md, its figures, notation and trace under 3.0 paths and its PDF, manifest and checksum are the frozen 3.0 publication. The 3.1 reference docs/SWAML-3.1-Reference.md, its figures, notation and trace under 3.1 paths and its PDF, manifest and checksum are the 3.1 publication, frozen with the v3.1 tag. Published figure paths and examples/simulation/hello-trace.json retain their bytes. The former maintained path docs/SWAML-2.0.0-Reference.md remains a historical pointer. Archive validation checks frozen inputs; it cannot replace the strict current-source gate for a new edition.

Keep published changelog sections and their original terminology. Record later corrections under Unreleased. Maintained documentation identifies the **swa.ml 3.1** release edition and distinguishes it from the published 3.0 and 2.2 and the historical 2.1 artifacts; local website builds use the selected 3.1 edition metadata. A local build does not deploy a website or publish an edition. Link to actual existing publications; older pages and artifacts keep their original names. Preserve .swaml filenames and technical IDs.
