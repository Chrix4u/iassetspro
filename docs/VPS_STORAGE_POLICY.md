# iAssetsPro VPS storage policy

## Ownership and boundaries
Canonical GitHub source: Chrix4u/iassetspro. Preserve repository visibility.
Production uses the immutable runtime symlink under /home/lightworld/webapps/iassetspro.
Releases are under /home/lightworld/releases, limited to the exact iassetspro release naming convention. Staging/UAT environments are separate; a UAT database, private CAD, runtime uploads, configuration, backup, shared storage, audit history or another product is never a routine deletion candidate.

GitHub-hosted Actions performs compilation, tests, packaging and release publication. Production consumes the exact successful main CI runtime. Every new deploy publishes a permanent runtime-<40-character-commit> GitHub Release containing the original sanitized tar.gz and sha256 manifest, verifies a downloaded copy and never overwrites a conflicting asset. The obsolete SQLite directory is excluded from the PostgreSQL runtime bundle; the package gate rejects database, credential, and operational storage paths. Never construct a public release from a VPS runtime directory. CI artifact retention alone is not durable recovery. Historical CI bundles containing unexpected database files remain unpublishable until a verified data-free recovery build is available.

## Retention and maintenance
Keep current and immediate verified prior production runtime, separately for each active environment. The deployer records the known-good pair only after local/public health and cutover. The maintenance procedure defaults to dry run; --apply requires root and project/shared deployment locks (or the already-held verified deploy descriptor). Never infer rollback from timestamps. Before deleting a superseded release, verify its exact name and embedded SHA, no active processes/file references, mounts, PM2 definitions or service/config links, download the permanent GitHub release/checksum, validate contents, compare its files with the local runtime, and preserve the private .env in restricted storage only if recoverable against a retained configuration. Any unknown file, missing artifact, changed runtime, access failure or ambiguous dependency blocks deletion. Retention exceptions are deliberate and recorded in a root-only audit; a healthy runtime is not rolled back because old storage must be preserved. No production database backup is expired by this procedure.

The post-deploy cleanup removes only the exact consumed artifact and checksum. Incomplete/unknown inbox directories and unrelated temporary files require review; do not recursively purge them. Rotated application logs older than 14 days may be compressed only after content checksum and inactivity validation; never truncate active logs or erase database audit trails. Keep the existing project development-cache timer and central lightworld-storage-watch advisory monitor; do not create conflicting server-wide jobs. Operator manual audits use both locks. Dirty worktrees, divergent branches, shared Git common directories, protected ignored files and unclassified archives remain until reviewed; use git worktree remove without force for clean recoverable checkouts. Source and release backups never contain customer or private operational data on GitHub.

## Thresholds
- below 65% healthy
- 65 to below 75% monitor
- 75 to below 85% warning and proactive cleanup
- 85 to below 90% mandatory verified cleanup
- at or above 90% critical; defer discretionary VPS builds. Never sacrifice protected data.

## Installation and verification
After exact candidate CI passes and merge is confirmed, install the reviewed root-owned deployment core using the existing privileged attestation procedure, under the project deployment lock. Do not weaken hash attestation. The maintenance and archive-verification Python scripts are included in the verified runtime package. After cutover, confirm both runtime health endpoints and PostgreSQL/Redis, PM2 workers and schedules, anonymous authentication boundary, protected media paths, latest CI acceptance, backup job and exact retained rollback release. An operational recovery drill must independently verify database and matching private-file restoration; do not equate a checksum or a local backup with independent recovery. Keep sensitive inventories and cleanup reports in restricted operator storage, not this public repository.
