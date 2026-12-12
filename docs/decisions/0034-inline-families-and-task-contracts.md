# ADR 0034 — Inline families, replacement and Task scheduling

Accepted for swa.ml 0.7 on 12 December 2026. This resolves issues #80 and #72 and updates the [definition audit](0029-inline-parts-and-definitions.md) and [scheduling decision](0031-what-runs-between-two-statements.md).

## Structure

An inline part already has an occurrence identity. A literal count expands it with the same indices, independent stores, per-occurrence schedules and connection rules as a typed part. A family needs no separate definition. A root remains singular because a case subject and each end of a deployment name a single top-level occurrence. A definition or part has no unique execution context across roots. Open nested occurrences through their root and use indices for individual elements. Definition lists and exports keep inline parts under their owner.

An untyped declaration with an inherited name adds members. It inherits the count when omitted and may repeat it exactly. A near miss retains the existing SW2025 warning. Explicit `redefines` replaces the whole inherited inline part, including additions and schedules. The replacement supplies a body or a named definition and retains the exact multiplicity so that indexed references keep their meaning. Validate all inherited connections against the result. A typed base retains the named type contract and may only be replaced using that type or a specialization.

The remaining decisions of ADR 0029 stand. Named data types and enums give values a shared identity. Explicit member and variable types let the validator check values against their context. Stored attributes and locals need initial values to have a defined first read. Data fields describe shape, and a port attribute default opts into sampling. A named QoS policy gives connections and member overrides an identifiable, reusable contract. Reusable declarations keep `def`. Existing keyword removals and the corresponding historical migration instructions remain in the 0.4 guide. Neither feature introduces a keyword.

## Execution

Use the declarations of `Swaml::Os::Task` in the standard library. The running Task's `preemptive` flag permits a higher-priority ordinary Task on its Core to interrupt between steps. A higher-priority ISR on that Core can do so even when the flag is false. Both obey the component lock. The step rule also applies inside states and to parallel branches. A Task's period constrains the schedule grid. A positive response bound is checked against deadlines and contributes no simulated time.

Different Cores and unplaced operations follow the admissible orders in chapter 6. The reference simulator records one deterministic order, with bounded order-dependence reporting. Passing one run does not establish independence across orders. Priorities, ISR placement and actual releases are illustrated in the [door deployment](../../examples/52-door-deployment.swaml).
