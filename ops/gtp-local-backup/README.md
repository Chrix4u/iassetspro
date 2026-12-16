# GTP recurring local database backup
Dedicated operational maintenance utility for the existing GTP installation. Uses its already authorized local Unix-socket peer identity, a shared deployment lock, PostgreSQL custom dump and catalog inspection. No password, service restart, entitlement change, customer data write or remote transfer. Daily at 03:30 UTC, with missed-run catch-up. Each complete snapshot is atomically published with exact release and SHA-256 receipt. Incomplete snapshots remain private and are not counted as verified. A maximum 30 records, 2 GiB aggregate, 256 MiB dump cap and 10 GiB disk reserve fail closed; review retention before limits are reached. No automatic deletion. This is not full restoration evidence, not a backup of nonempty attachments or configuration, and not off-site recovery. Local catalog verification is distinct from the prior isolated database restore. Independent destination and regular actual restore drills remain necessary.

## Independent verification

The separate `verify.py` service runs daily at 04:00 UTC. It checks the latest
complete record under the shared deployment lock, rejects incomplete records,
validates exact receipt identity, bounds and freshness (maximum 30 hours), checks
both SHA-256 digests and uses pg_restore to decode the full custom archive to
/dev/null without connecting to a database. The backup directory is read-only
under its systemd service; the deployment lock is the only writable path.
A nonzero result requires investigation. It never deletes records or claims an
independent database restoration or off-host replication. Install the verifier
and units alongside the already commissioned capture utility after review.
