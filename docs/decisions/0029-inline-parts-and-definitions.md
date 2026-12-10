# ADR 0029: Inline parts, and where a definition is required

Status: accepted for the edition 0.4, 10 December 2026, for release 0.4.0. Issue [#80](https://github.com/voidaliot/swaml/issues/80). The owner decided in #80 that 0.4 (then called 4.0) allows a new part to be declared inline inside a component. The owner was not available on 10 December 2026; the rest of this record (the misspelling warning, no count on an inline part, and the cases kept) follows the 0.4.0 release plan, whose scope the release approval accepted on that day. The normative rules are chapter [1.2](../spec/01-structure-and-types.md#inline-parts-04) (INL-S01 to INL-S04) and [4.4](../spec/04-systems-and-conformance.md) (diagnostics INL-D01 to INL-D03).

## Context

`component root { }` at package level is valid without a definition: the package-level occurrence is its own structure. The same text one level down was SW2003 `A child usage requires a component definition.` Since 3.2 a part written without a definition is valid when its name is inherited, as an addition (ADD-S01, [ADR 0028](0028-additive-usages.md)), so the syntax and the machinery for a part whose body is its structure already existed. No reference or ADR records a reason for the remaining restriction. The diagram editor followed it: Type was required for a part inside a component and optional at package level.

Issue #80 asks to audit every place where the language requires a definition, a type or a named element in one position and lets it be omitted in another, to record each decision with its reason, and to remove the restrictions that have none, starting with inline parts.

## Decision

1. **Inline parts (INL-S01).** Inside a component definition, an occurrence, a part or an addition, `component x { … }` written without `redefines` and without a definition is a new part when the owner's base has no part named `x`, and an addition to that part when it has (3.2, unchanged). An inline part's body is its structure, as for a package-level occurrence written inline: every occurrence of its owner has one occurrence of it with its own store, and it may hold every component member (attributes, ports, operations with states and `parallel`, parts, connects and one schedule) under the rules of any occurrence. Its owner connects its ports as it connects a typed part's. It has no definition identity: `partDefinition` is undefined, and the projection names it by its own identity.
2. **Misspelled additions warn (INL-D01).** A mistyped addition would silently make a new part. An inline part whose name is close to the name of a part of its owner's base, which the owner does not add to, gets the warning SW2025 with the inherited name as quick fix (`data.suggestedEdits`, `data.inherited`). Close means an edit distance (insert, delete, replace, or swap two neighbours, without case) within a limit that grows with the shorter name: none below four letters, one from four, two from eight, and a difference only in case from two letters. Below four letters almost every pair of names is one or two edits apart, so a fixed limit of two would warn for every short new part beside a short inherited one. A warning rather than a keyword: a keyword for "new part" would be a second spelling of the same declaration, and the owner keeps one spelling for each form.
3. **No count on an inline part (INL-S02, INL-D02).** The grammar takes a multiplicity only after a definition. `component cells[2] { … }` is a syntax error at the count, which says to write a `component def` and `component cells: Def[2];`. A family of inline parts would be well defined (each element its own store), but issue #80 left the count to decide; leaving it out breaks nothing and can be added later.
4. **A part needs a definition or a body (INL-S03, INL-D03).** `component x;` with neither is still SW2003, now `Component x needs a definition or a body: write component x: Def; or component x { … } (INL-D03).`, at package level too.

## The audit

| Place | 3.2 | 0.4 | Reason |
| --- | --- | --- | --- |
| Component without a definition, at package level | valid, an occurrence written inline | unchanged | |
| Component without a definition, inside a component | SW2003 unless an addition | an inline part (INL-S01) | No recorded reason; the machinery existed |
| Count on an inline part | not in the grammar | not in the grammar, with INL-D02 | Left open by #80; can be added without breaking a source |
| Count on a package-level occurrence | SW2003 | unchanged | An occurrence is a named root that runs, cases and deployments select; a root family would need an index in every root path, case subject and deployment. Open for 0.5.0 with port counts (#84) |
| `component x;` without type or body | SW2003 | SW2003 with INL-D03 | Nothing to instantiate |
| Port without a definition, inside a component | valid, `port p { … }` | unchanged | |
| `port def`, `qos def`, `datatype`, `enum` inside a component | not in the grammar | unchanged | Port definitions and data types are named from other packages and port definitions; records and enums are nominal, so a type must have a package-qualified name |
| Operation at package level | must be `operation def` (SW2006) | unchanged | A package has no occurrence to run an operation in, so a package operation can only be a definition, and `def` marks every reusable definition (owner, #80) |
| `operation def` inside a component | SW2006 | unchanged | Definitions are package members; a component writes an operation inline or uses a package `operation def` |
| Use case or test subject | a top-level occurrence | unchanged | A case runs a closed occurrence. A part is not closed (its owner connects its ports) and a definition has no store. Running a case from a definition's diagram is an editor question, open for 0.5.0 |
| Cases, requirements and views inside a component | not in the grammar | unchanged | They are package members (ADR 0019) |

The keyword review of #80 is decided there and implemented in 0.4 as chapter 2 to 4 rules: `record`, `void`, `publish`, `on call`, `times`, `idempotent` and `interruptible` are removed (KWR-G01, `swaml migrate` rewrites them); `until`, `in` as a parameter direction, `associate`, `concurrent`, `def` on every reusable definition and both meanings of `exit` are kept; the view words move with views to an editor side file in 0.5.0 (#79).

## What changes for 3.2 sources

None: every inline part was an error in 3.2, and the misspelling warning is given only for inline parts, never for a typed new part, which 3.2 accepted. The message of `component x;` changes; its code does not.

## Consequences

Editors may create a part inside a component without a type, as they do at package level. The core exports `isInlinePart`, `misspelledPart`, `nameDistance` and `misspellingLimit` from `@swaml/language/semantic` for tools that want to warn before writing. The KerML mapping of a part without a definition is a part usage whose features are its own, as for a package-level occurrence written inline.
