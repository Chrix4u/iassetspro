# Backup and recovery integrity boundary

The web application previously described its partial JSON export as a complete backup and exposed a non-atomic legacy restore routine. That format omits operational ledgers, private geometry, authentication material, and other tables. It must not be imported into the live installation.

- The JSON export is now installation-wide administrator-only, under explicit all-plant scope. It is a single PostgreSQL repeatable-read, read-only snapshot of selected records. Raw audit payloads are excluded; all exports still contain confidential data and must be secured. Export history is not proof of recovery.
- JSON inspection checks supported format, date, row shape, file size, record counts and known table names. It makes no database writes and does not assert matching unique keys or complete recoverability. Confirmed live import requests are rejected.
- The obsolete in-process SQLite backup and restore-test simulation is not an operational PostgreSQL backup adapter. Its backup, verification, schedule and retention controls are unavailable through the web interface; status explicitly says operator-managed evidence is not connected. Existing operator backup jobs and artifacts are untouched.
- Actual disaster recovery uses the existing verified PostgreSQL release backup procedure and matching private CAD/source storage backups. Rehearse in an isolated instance, verify schema, record counts, custody, access boundaries and geometry, document RTO/RPO from observed measurements, and obtain explicit authorization before a live restore. See docs/private-cad-offsite-recovery.md for the authorized separate-storage drill. No destination or restore is fabricated.

The API and UI regression coverage uses only synthetic fixtures and performs no live restoration.
