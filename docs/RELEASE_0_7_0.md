# swa.ml 0.7.0

The clock returns elapsed time as a `duration`. Write `now() >= 10ms` and `now() - start`. The standard Task exposes `period` and `responseBound` with the same type. The [migration guide](MIGRATION_0_7.md) shows how to update 0.6 models. Nanosecond fields in exported traces retain their units.

Nested components can declare indexed families inline. An explicit `redefines` can replace an inherited inline part with the same count. An addition keeps its inherited members. Top-level occurrences stay singular.

The reference interpreter reports `swaml-reference/0.7` and hosts select `0.7`. The [standard library](../libraries/README.md) explains how to allocate operations to Tasks and how preemption works. The engine indexes endpoints during connection resolution to reduce repeated work on dense models.
