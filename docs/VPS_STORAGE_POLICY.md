# iAssetsPro VPS storage policy

## Ownership and boundaries

- Canonical source, commit history, CI, and versioned runtime releases live in the existing GitHub repository. Repository visibility is unchanged.
- Production uses a stable application pointer to immutable, versioned release directories. Staging and UAT workspaces are separately scoped and are not production-release cleanup candidates.
- The VPS receives verified, ready-to-run artifacts. GitHub-hosted CI performs compilation, type checking, automated tests, security checks, and production packaging wherever supported.
- A runtime release contains application code and required runtime dependencies only. It must exclude databases, customer or financial records, credentials, environment files, private engineering files, uploaded media, and backups.
- Every release archive must pass the runtime allowlist verifier and SHA-256 manifest check. A temporary CI artifact alone is not a recovery copy.

## Release publication and retention

- Each successful production deployment publishes an immutable `runtime-<full-commit-sha>` Git tag and a permanent GitHub Release containing the runtime archive and its SHA-256 manifest. Historical recovery publications also attach a sanitization report when an obsolete build payload must be removed.
- The deployer verifies the exact commit provenance, immutable tag, release assets, GitHub asset digests, independent download, checksum, and runtime archive before deployment.
- Retain the currently deployed and immediately previous known-good release for each active deployment environment. Keep an additional release only for a documented active migration, compatibility dependency, or investigation.
- The private known-good marker records the current and previous release SHAs only after final local and public health checks succeed.
- Never delete a release merely because it is old or has a familiar name. The cleanup process verifies the canonical release directory, embedded full SHA, permanent GitHub recovery asset, archive checksum, sanitization report when present, and every runtime file against that asset. A legacy `db/custom.db` file is tolerated only when the report records its exact CI-artifact SHA-256 and size, the local file matches both, and it is the only entry in the root `db` directory; every other database or extra file is held.
- Before removal, check running processes, open files, PM2 definitions, mounts, service and scheduled-task definitions, web-server configuration, symlinks, and other dependencies. Preserve a release if any check is inconclusive.
- Preserve each retired environment configuration in a root-owned, mode-0600 recovery file under the mode-0700 project operations directory, and verify the byte digest even when the configuration is unique. Never publish it to GitHub. The only additional historical differences that may be reconciled are the specifically recognized Jiti configuration cache, host Prisma schema engine, Next.js route-cache files, historical bytecode for the exact runtime verifier module, the previously verified legacy SQLite payload, and the absence of the obsolete packaged Playwright report. All present local differences are preserved in a private, independently read-back-verified supplement; unknown or modified packaged files, links, or unexplained data still block retirement.

## Automated maintenance

The project maintenance procedure is `scripts/vps-storage-maintenance.py`, included in the verified runtime package.

- Dry-run is the default; `--dry-run` is explicit. Mutation requires root and both project/shared deployment coordination locks, or the already-held verified deployment lock descriptor. `--prepare-retired` verifies recoverability, archives unique local differences privately, and removes only group/world-write permission bits from inactive, root-owned release files and directories before a second full verification; it never deletes a release. The apply path performs the same preparation before retirement. Current and previous known-good releases are excluded throughout. New CI artifacts remove group/world-write bits at archive creation, and the deployment core sets umask 022. The root-owned core must be installed from the reviewed merged revision before deploying a release with a changed deployer hash.
- The deployer invokes maintenance only after the new release passes final health checks. A failed deployment does not advance the known-good marker or remove releases.
- Superseded releases are removed only after permanent GitHub recovery assets have been independently downloaded and verified against the exact runtime tree.
- Expired incoming deployment artifacts are eligible only after seven days, with no active references, exact expected contents, and byte-for-byte equality to a separately downloadable permanent GitHub release.
- Rotated application logs are compressed only after the retention age, content-integrity, and inactive-file checks pass. Existing log rotation remains authoritative.
- Keep the existing project-specific development-cache maintenance, encrypted private-engineering backup schedule, and central VPS storage monitoring. Do not create competing server-wide cleanup timers or prune shared dependencies.



Historical recovery artifacts may contain the obsolete root-level `db/custom.db` file, even though the deployed application uses PostgreSQL. Do not weaken the runtime verifier or publish this file. The publish-only recovery workflow verifies the original CI artifact checksum, confirms the exact SQLite signature and path, removes only that file and its empty parent directory, and attaches a report containing the source/runtime digests plus the removed file's size and SHA-256. Retention may account for the local legacy file only after independently verifying that evidence against the exact release; any mismatch or unrecognized additional content blocks deletion. Exact legacy SQLite payloads are also preserved in the restricted local recovery supplement, not published.

## Storage utilization thresholds

| Filesystem use | Status | Required response |
|---|---|---|
| Below 65% | Healthy | Normal monitoring |
| 65% to below 75% | Monitor | Review growth trends |
| 75% to below 85% | Warning | Proactive, verified project cleanup |
| 85% to below 90% | Mandatory cleanup | Prioritize verified obsolete releases and regenerable caches |
| 90% and above | Critical | Treat as a storage incident and escalate |

These thresholds do not authorize deletion of protected data. Do not reduce database-backup retention to meet a utilization target.

## Protected resources

Never include the following in routine release cleanup:

- Production and staging databases, transaction history, customer data, financial records, audit trails, and backups
- Uploaded documents, images, videos, and generated media
- Private CAD/engineering source, required models, datasets, and encrypted backups
- Active application configuration, credentials, API keys, and SSL certificates
- Active dependencies, mounted volumes, shared package stores, and shared application resources
- Dirty worktrees, unpushed commits, untracked source, ignored evidence, and unique local development work
- Quarantine material and recovered-worktree evidence

Backups must not be expired or removed until integrity and recovery capability are established. Local backups on the same filesystem are not off-host disaster recovery.

## Bootstrap of permanent recovery releases — 2026-12-03

The current and previous known-good production commits have successful main-branch CI runs with unexpired `production-release` artifacts. Use the publish-only recovery workflow to convert those exact tested artifacts into permanent GitHub Releases without rebuilding or deploying old code:

- Current known-good: `ad30e4acd1d202d29b477ef0545a7099a3daf5dc`, CI run `47167150246`.
- Previous known-good: `7253e406a73ce00a355d0bed06f42c8b79140251`, CI run `47164088431`.

Do not remove either local release until its exact immutable tag, non-draft GitHub Release, archive, checksum manifest, asset digests, and independent read-back have all been verified. The first deployment using this policy must publish both retained recovery releases before applying the new two-release retention policy.
