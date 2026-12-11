# Commission Super Admin MFA and recovery

This candidate adds an opt-in MFA generation to each explicitly reviewed vendor operator. Accounts with a generation cannot use Basic authentication or password-only browser authentication. Legacy accounts remain unchanged until separately commissioned. No customer access or commercial permissions are granted by MFA.

## Private enrollment

Prepare an owner-controlled canonical mode-0700 directory with a reviewed 32-byte random binary master key at mfa-master.key (mode 0600). Use the same key as the intended private console MFA store; never pass its bytes through shell arguments, log output or Git. Run the reviewed source utility:

`bun --no-env-file scripts/stage-vendor-owner-mfa.ts PRIVATE_DIRECTORY REVIEWED_OPERATOR_ID`

It exclusively creates state.json (AES-256-GCM encrypted, bound to operator and generation) and enrollment-delivery.json (plaintext setup secret and ten high-entropy single-use recovery codes; private custody only). It prints only operator identity and generation. Repeated invocation cannot overwrite the staged package. A partial staging outcome requires review, not retry. Deliver the enrollment bundle securely to the named authorized operator. No real production account is changed by the staging command.

The infrastructure operator must separately approve an MFA commissioning window, independently verify recovery custody, and configure the dedicated console service. Under the existing deployment lock with the service stopped, install the reviewed state as mfa/<operator-id>.json (0600) in the dedicated owner-private mfa directory (0700), install the master key as mfa-master.key (0600), and set the reviewed operator's mfaGeneration to the exact 32-character generation. Keep the existing username, password hash, role scopes and other operator records unchanged. The private service identity must own the required files. The updated unit template permits writes only to the existing request register and the dedicated MFA directory; the key and registry remain read-only to the running service. Do not enable a generation using an older binary. Check the updated unit, run the existing private --check, and restart only after all required state is present. Never automatically downgrade to password-only authentication after enabling MFA. Back up the key and state under independently controlled encrypted custody; a restored older state can replay consumed codes, so invalidate and re-enroll the affected generation after any rollback of MFA state.

## Browser enrollment and sign-in

Open /mfa-enrollment from the HTTPS login page. Add the privately delivered setup key to an authenticator app (SHA1, six digits, 30 seconds). Enter the existing username/password plus the current authenticator code to prove possession and activate the staged generation. The browser never displays or retrieves the setup secret. Pending state denies ordinary login and recovery. Once active, regular sign-in requires password plus authenticator code; an accepted counter is committed before a session is issued. A prior password-only session is invalidated by the generation change. Login errors are generic and share the existing bounded sign-in attempt limiter. Account Security displays active status and remaining recovery code count.

## Account access recovery

Use /recover-account with the existing username/password plus one unused privately delivered recovery code. The code is consumed durably before issuing the session; previous sessions for that operator are revoked. Codes are not redisplayed, and another operator's sessions remain unaffected. This is lost-authenticator access recovery, not self-service forgotten-password reset. If the password is lost or recovery codes are exhausted, a separately authorized identity verification and offline credential rotation/re-enrollment procedure is required. Never reset replay counters or reissue consumed codes from an old backup. Recovery does not remove MFA or authorize entitlement/payment changes.

## Operational limitations

The encrypted store is tested with actual disposable private files, atomic per-account lock directories and fsynced replacement; a crash may leave a lock requiring operator review. An uncertain write denies authentication. Do not remove a lock until the authorized operator has verified no writer is running and reconciled the exact state. The current deployment is single-instance; multiple independent service hosts require shared durable replay and session revocation coordination. The existing process-local rate limiter is not an independent distributed rate limit. Browser recovery is intentionally limited to an existing password plus recovery code. No production operator has been enrolled during development. Hosted certification, isolated service-sandbox acceptance and authorized enrollment remain necessary.
