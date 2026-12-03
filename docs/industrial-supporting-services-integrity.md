# Supporting industrial service integrity

This correction addresses concrete implementation and compiler failures, not a new prediction model.

- Time-series source lists select a recorded latest timestamp and value in one PostgreSQL statement, with bounded result count, deterministic timestamp ties and cache invalidation after writes/retention. No change to source-access authorization contracts; callers must authorize sources.
- Knowledge graphs respect the supplied plant scope across assets, components, failure records, users, inventory, telemetry and instructions. They use the schema's telemetry data-source delegate, omit links to unavailable nodes, and reject failed graph construction rather than cache partial success. Results are still bounded samples; a graph is not a full physical equipment inventory. Caller authorization remains required.
- Predictive health uses FailureRecord.detectedAt. Failed failure queries do not create a fictitious healthy-history factor. The existing scores and probability estimates remain uncalibrated heuristics, not safety decisions or certified failure probabilities.
- Backlog uses the actual oldest unassigned order, and reliability failure counts are filtered to the supplied plant. Existing reliability and OEE proxy formulas, confidence calibration, user-facing evidence labels, and owner workbook parity require separate verification.
- Structured error logging accepts unknown thrown values safely; non-object primitive exceptions are represented by type instead of emitting arbitrary thrown strings.

Regression tests exercise these service contracts using synthetic fixtures. No live sensor, inventory, or production record was changed.

The cross-domain path and entity APIs now require a system administrator and honor the selected plant. Ordinary asset/work-order readers cannot enumerate the combined employee, stock and telemetry graph. A future role-specific graph must explicitly project permitted domains; no general operational role is granted this aggregate access by implication.
