# swa.ml 0.3.3 release

1 December 2026. A patch release of the swa.ml 3.2 language ([release numbers](RELEASE_NUMBERS.md)).

## What is new

Every keyword has editor help. The entries of `spec/keywords.json` gain `summary` (one plain sentence for a hover), `usage` (a short swa.ml example) and, where it helps, `where` (the place the keyword is written). The texts live in `spec/keyword-help.json`, and a test checks every example inside a small model. Editors can show them.

## What stays the same

The language is the one published as swa.ml 3.2: the same grammar, validation, diagnostics, runs and traces. A host still selects 3.2 (`--language-version 3.2`, profile `swaml-reference/3.2`) and reports `swa.ml 3.2`; it accepts and rejects exactly the sources the 3.2 host does. The [3.2 reference](SWAML-3.2-Reference.md), [release notes](RELEASE_3_2.md) and the 3.2 PDF, manifest and checksum keep their bytes and stay the current reference. This release has no new reference and no PDF; the 3.2 PDF stays at https://github.com/voidaliot/swaml/releases/download/v0.3.2/SWAML-3.2-Specification.pdf.

## Version numbers

The implementation package is now 0.3.3, the release number, instead of 4.2.0. The language server reports it as its version, and run evidence records it. The implementation status chapter is part of the 3.2 book and keeps its bytes, so it still names 4.2.0. The edition number in `spec/standard.json`, the language version and the profile stay 3.2 until 0.4.0.
