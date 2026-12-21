# Private vendor console deployment contract

The unit is a deployment template, not an installed or enabled service. It must run from a separate reviewed release containing the bundled console entry point, generated Prisma client and runtime dependencies from the reviewed locked dependency tree. Do not symlink its runtime to the live customer application, copy any customer environment file, or run a package manager as the service account. Verify the exact release revision and provenance. Keep the runtime root-owned and non-writable to the service account. Maintain an active release and one rollback release; do not retain historical runtime copies indefinitely.

Before commissioning, provision the dedicated non-login OS account and group `iassetspro-vendor`, with no sudo privileges or access to customer secret stores. Allocate `/opt/iassetspro-vendor-console/current` as the reviewed runtime and `/var/lib/iassetspro-vendor-console` as the account-owned private configuration directory (0700). Populate the authorized installation registry, inspection endpoint inventory, per-installation DSNs, operator hashes and requester/reviewer scopes through the approved private enrollment process described in `docs/VENDOR_OPERATOR_CONSOLE.md`. Create its private `requests` directory and enroll a restricted inspection login per actual installation, using only the three approved inspection projections. No production credentials or grants are included here.

Run the configuration check as the dedicated account before accepting the service. The unit repeats the check in `ExecStartPre`, disables automatic environment loading, removes common inherited application credentials and keeps customer home directories and shared secret storage inaccessible. The service can write only its private request directory in persistent application storage. It binds to IPv4 loopback port 8789. Do not configure a public DNS record or reverse proxy; use an approved authenticated private access path. The service has bounded startup, restart attempts, memory and process count. Confirm the selected runtime and actual filesystem permissions during commissioning; the static unit test does not prove runtime isolation or network policy.

After the integrated CI gate and actual configuration check succeed, install the reviewed unit and verify its service state, listen address, authorized and unauthorized browser access, request storage, journal retention and backup/restore. Enable automatic startup only after successful acceptance. The account, runtime, registry, access path, backup and real customer contract remain explicit commissioning inputs. Do not start a live service with fabricated credentials or a production owner's DSN.

The build workflow produces a separate `vendor-console-runtime` artifact with SHA-256 checksum and `RELEASE_SHA`. Only use an artifact from a successful reviewed main-branch build. The packaged `scripts/vendor-console.js` is the unit entry point; the existing CI subprocess acceptance now invokes that bundle outside the source checkout. Verify the artifact checksum and release identity before installing it. The package does not include a registry, credentials, customer application environment or database contents.

## GTP licensing in Super Admin

The opt-in configuration for GTP uses one normal HTTPS Super Admin session.
Prepare a change, review its current and proposed settings, and approve with
a fresh code from the same authenticator. A sign-in code cannot be reused.
Enrollment and account recovery sessions must sign in normally first.
The customer audit determines completion. Activation remains a separate
customer action. No local PC, archive download or second owner account is
part of the license change.

The trusted gateway on loopback port 8789 owns the Super Admin login,
enrollment, recovery, profile, security, review and confirmation routes.
It uses the existing portal enrollment under a dedicated service account.
The private console on loopback port 18789 receives a single-use signed
identity proof limited to the requested method and path. It cannot read
the gateway cookie, password verifier, MFA store or authorization key.
The gateway strips browser identity headers, rejects cross-origin forms,
restricts scripts to the reviewed enhancements, and prevents the delegated
console setting cookies. Treat all same-origin HTML as security sensitive.
Two distinct signing keys are loaded using systemd credentials. The gateway
can inspect the customer and preview a change but has no mutation credentials.
The worker reads an independently stored, root-owned policy and receipt,
checks the signature, current password and MFA generation, exact installation,
freshness, plan digest, and a current, integrity-checked local database archive.
It holds the deployment lock, claims each request durably and uses the
serializable entitlement transaction. The customer application remains online.
A local archive decode check does not attest to a restore or off-site custody.
Full disaster recovery exercises remain separate. The earlier independent
authorization path retains its own policy, outbox and recovery requirements.

The fixed GTP units require root-owned configuration in
`/etc/iassetspro-portal-owner/gtp` with registry, inspection endpoints and
policy JSON (mode 0640, read group iassetspro-portal-auth). Only enable the portal
flag after checking the issuer, worker, local backup, deployment lock, narrowly
scoped database grants, loopback access and the path watcher. Keep the web
drop-in installed and never supply worker credentials to the web process.
The trusted gateway and dispatch programs are separate entry points. A browser cannot
submit an authorization envelope. The dispatch program's `--check` mode
checks its DB identity and reads backup evidence without applying a change.

If a result stays unconfirmed, compare the exact request ID with the customer
completion event, systemd dispatch log and root execution claim. Do not retry
an uncertain write or delete its claim. For rollback stop new confirmations
and check outstanding deliveries before stopping the watcher. Stop the gateway, remove the enable flag and web drop-in, and transfer the
current owner password, MFA counters and profile back under the original
private account with the same strict modes. Never restore stale MFA counters.
Restore the prior console release and restart the console.
Return the worker role to NOLOGIN when idle. Retain receipts and claims.

### Automatic GTP executor control

Install the root-only `iassetspro-portal-executor.socket`, its instance
service, and the independent recovery service/timer from the verified
runtime. The role controller runs as the already commissioned GTP
PostgreSQL OS administrator and accepts only the fixed OPEN/CLOSE protocol
from a root peer. The dispatch process retains its original capabilities
and holds the deployment lock throughout the lease. Signed receipts are
checked before a dispatch opens the role, and again at execution. The
root dispatch state directory records a durable recovery obligation before
opening; the controller closes and checks the role and any sessions before
acknowledging CLOSE. A second controller lock prevents concurrent leases.
The recovery timer also closes an idle role independently of requests,
including after process death/reboot; it defers while dispatch or deployment
holds the lock. Inspect recovery/instance failures in the journal before
enabling the portal. The timer and socket must be enabled and verified
before enabling the path watcher. No administrator credentials or extra
capabilities are supplied to the web gateway or dispatch process.

### Retrying a deferred portal request

Provision the metadata-only directory as root (not writable by the gateway):
`install -d -m 2750 -o root -g iassetspro-portal-auth /var/lib/iassetspro-portal-retry`.
Keep the existing execution-attempt ledger root-only and unchanged. Install
and enable `iassetspro-portal-dispatch-gtp.timer` alongside the existing path watcher.
A deployment lock conflict defers dispatch; the timer retries only current,
unclaimed signed deliveries. The worker signs no new authorization and never
replays an expired one. Under the deployment lock it may publish a root-owned
metadata attestation for a cryptographically verified expired delivery with no
execution claim. The gateway still checks the authoritative customer audit and
requires a fresh preview and authenticator code before issuing another signed
authorization for the same receipt. Claimed or ambiguous outcomes remain
blocked. Preserve all original deliveries, audit records, and claims. After
every customer runtime cutover capture and independently decode-verify a new
rolling-local backup tied to the active release before licensing resumes.
