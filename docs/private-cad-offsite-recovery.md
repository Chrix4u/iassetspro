# Authorized off-host CAD recovery

This is an operator-controlled recovery kit, not an activated replication service. No customer CAD has been sent elsewhere. Use an existing owner-approved SFTP host/account or approved independent backup storage; no new paid service is required by this script.

## Authorization and prerequisites

- Confirm the SFTP storage is physically separate from the Lightworld VPS, approved for customer intellectual property, with appropriate residency, access restrictions, retention and capacity. A separate restic repository ID does not prove physical offsite location.
- Configure SSH authentication with a dedicated least-privilege key/account and verify the remote host key out of band. Keep strict host-key checking enabled. Never put passwords in command lines or GitHub.
- Have the authorized administrator initialize a dedicated encrypted restic repository using an independently generated strong password and verified SSH connection. Do not initialize or reuse an unrelated existing repository.
- Store the restic destination string in a private owner-only file, e.g. /etc/lightworld/iassetspro-cad/offsite-repository. The supported form is sftp:user@authorized-host:/absolute/repository. Store its independent encryption password in a different owner-only file, e.g. /etc/lightworld/iassetspro-cad/offsite-password. Both must be 0600; do not include secrets in either the public repository or chat. Securely escrow a recovery copy of the key/password off the source VPS.
- Provision a dedicated 0700 restore scratch directory outside runtime releases, live CAD and backup repository. Ensure adequate temporary disk space.
- The operator must select the exact full snapshot ID from the existing dedicated local CAD restic repository. Start with the existing nonempty synthetic CAD restore drill snapshot, not actual customer bytes.

## Preflight (no remote connection or transfer)

~~~bash
node scripts/smart-anatomy/replicate-private-cad-offsite.mjs \
  --mode drill --snapshot FULL_SYNTHETIC_DRILL_SNAPSHOT_ID \
  --destination-repository-file /etc/lightworld/iassetspro-cad/offsite-repository \
  --destination-password-file /etc/lightworld/iassetspro-cad/offsite-password \
  --restore-scratch /var/lib/iassetspro/offsite-restore-drills
~~~

Preflight validates the private configuration, source snapshot scope/metadata, nonempty bounded restore size and scratch capacity. It does not connect to the destination.

## Authorized transfer and actual restore check

Only after destination, security and transfer authorization, repeat the command with --apply. The script checks that the remote repository ID differs, copies only the selected encrypted snapshot, verifies matching snapshot identity/tree/path/time/tags, compares restore size/file count, restores to a new restricted scratch directory using restic restore --verify and removes only that temporary restored copy. It does not initialize, prune, forget, delete source snapshots or use a public repository. Record the successful drill and independently verify host physical separation.

After the nonempty synthetic drill succeeds, explicitly select an actual dedicated CAD snapshot and --mode cad, using --apply only for the authorized destination. Empty CAD snapshots are not accepted as evidence of restored customer data. The default restore size limit is 256 MiB; the operator may explicitly raise it using --max-restore-bytes after checking capacity (maximum 25 GiB per drill). Do not run unbounded restores on the shared VPS. The script does not automatically schedule transfers or enroll future storage.

## Database and source consistency

The CAD archive protects the GLB files; separately replicate the corresponding database backup and retained original engineering source using approved backup policies, and rehearse coordinated restoration of metadata, mappings, review history, access controls and geometry. A successful CAD byte restore alone is not proof that the database and CAD are mutually consistent. The existing daily encrypted local backup remains active; offsite status is unverified until a real authorized remote restore passes.
