# swa.ml 0.6.0

swa.ml 0.6 uses the model syntax, validation rules, saved views and execution semantics of 0.5. Existing 0.5 source and diagrams need no conversion.

The reference interpreter reports `swaml-reference/0.6`. Hosts that pass an explicit parser version use `0.6`. The built-in library identities, binding format, transport observations and saved view schema are unchanged.

The release removes 2.2 state machine conversion, the 3.2 rewrite, edition-dependent source spelling, the historical compatibility runners and their stored examples. The supported import is limited to extracting 0.4 views. See [opening older models](MIGRATION_0_6.md).

The new regression check compares model diagnostics, saved selections and reference runs with the released 0.5.0 implementation, including ordered traces, final stores and case verdicts. The release archives remain available.
