# Ontology and views

swa.ml 0.5.

The semantic families are package, nominal values/types, component definition/usage, attribute/local/parameter, port/member, operation definition/declaration/usage, schedule/entry, connection/forwarding, state and leave, deployment, requirement, case and view. A nested operation has no closure capture; an operation body has no independent executable identity. An indexed occurrence is distinct from its shared definition.

Browser navigates ownership. There are seven view kinds: General, Interconnect, Case, Sequence, Grid, Flow and Timing. Up to 0.4 a view was a source declaration typed by a library definition; from 0.5 it is a saved view in the editor's diagram side file, which names its kind and changes nothing that runs (chapter 4.3). General and Grid can select named model identities; Interconnect selects components; Case selects packages, cases and components; Sequence also selects operations; Flow/Timing select operations, use cases and tests. General Box in box and Tree retain the same selected graph. Flow contains statements, loops, receives, states and parallels.

A saved view's `of` selects one subject. Its `include` selections, with `recursive` and `where`, select a stable union with Boolean name/kind/path predicates. Structural/executable kinds are component and operation. Filters do not call behavior. Timing declared mode shows schedules/deadlines/static waits; observed mode requires a run identity and preserves open intervals. Geometry/routing/camera live in sidecars. See [the view rules](spec/04-systems-and-conformance.md#43-views) and the [traceability example](../examples/16-requirements-and-views.swaml), whose two views are saved views in its side file.
