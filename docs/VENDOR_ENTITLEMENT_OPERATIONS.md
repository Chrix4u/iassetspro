# Vendor entitlement administration — operator foundation

Status: candidate implementation, not a central web portal. This tool is designed for Lightworld deployment operators who administer separate customer databases. It does not create customer tenants or grant a customer web administrator vendor privileges. Existing company licensing and activation remain in Settings → Modules. No production entitlements should be changed during acceptance.

## Authority and target verification

Run from a reviewed GitHub revision in an authorized root-owned operator workspace, with generated Prisma client and dependencies. Select the correct installation's trusted database environment explicitly; do not reuse a copied environment file. Confirm the intended customer, database host, database name and company profile ID against the deployment inventory, particularly where a staging clone may share a company ID. The database must contain exactly one CompanyProfile and an existing active vendor audit identity. Vendor identity provisioning is an independent, authorized deployment process; never change a customer user's vendor flag to satisfy the tool. Do not expose this tool or database credentials to the web application, customer administrators or public repository. Fixed-profile installations are refused.

Create a root-owned regular manifest file with mode 0600, outside the repository. The following is an illustrative manifest, not an authorization to change a live installation:

```json
{
  "database": "customer_fixture",
  "companyId": "verified-company-id",
  "actorId": "verified-vendor-audit-id",
  "reference": "approved-contract-reference",
  "changes": [
    {"code":"pm_schedules","action":"grant","validFrom":"2026-12-06T00:00:00.000Z","validUntil":"2027-12-06T00:00:00.000Z"}
  ]
}
```

Use `{ "code": "pm_schedules", "action": "revoke" }` for an approved revocation. Do not include activation instructions. Dates must be exact UTC timestamps. Unknown, duplicate, core, expired and ambiguous/foreign-record targets are rejected. Granting never activates a previously unavailable module. A currently valid uninterrupted renewal preserves existing company state; a revoked, expired or future-starting license requires an owner grant and separate company activation. Existing operational data is not removed. Vendor revocation deactivates the module even if a company activation lock exists.

## Review and apply

1. Take a verified recovery point and check ongoing module work. Deactivation is not a substitute for a controlled drain of in-flight operations.
2. In the explicitly verified environment, run `bun scripts/vendor-entitlements.ts /root/private/approved-manifest.json --preview`. Preview is read-only and emits the before/after proposal with a SHA-256 digest. Keep this evidence private.
3. Review the target, dates, contract reference, before state and reset consequences. Apply only the exact approved digest: `bun scripts/vendor-entitlements.ts /root/private/approved-manifest.json --apply REVIEWED_SHA256_DIGEST`.
4. The transaction serializes with company module mutations and checks the database identity, company, active vendor actor and current state again. A changed plan is rejected. Every changed vendor module receives a transactional audit record. Never retry blindly after a conflict; preview again.
5. Verify the effective state through the company module catalog, direct API denial and authorized role UI. Only the owner grants or revokes company licenses. Company admins separately activate or deactivate licensed modules. Never test this by altering an existing production company's entitlements.

## Acceptance limitations

The pure plan and mocked transaction tests cover target/actor checks, renewal, revocation, expiry, digest verification and no implicit activation. The required Repairs UAT pipeline now includes an isolated PostgreSQL transaction rehearsal after the standalone browser case, covering preview, wrong target and actor rejection, stale digest denial, renewal, revocation, regrant and audit evidence. Its exact-revision result must pass before acceptance. A central vendor customer registry, authenticated vendor web console, authorization/approval integration and per-company deployment canaries remain outstanding. This operator foundation is not a production-certified centralized licensing portal and must not be represented as one.

For private operator inventory and explicit installation inspection, see [Vendor customer registry](VENDOR_CUSTOMER_REGISTRY.md). The read-only registry foundation is distinct from a deployed centralized web portal.

## Commissioning the vendor audit identity

After the isolated company has completed first-administrator setup and saved its company profile, use the reviewed `scripts/vendor-audit-identity.ts` operator workflow. The private manifest contains only `database`, `companyId`, `operatorId` and `reference`. The named operator must already be authorized by Lightworld outside the customer application. Preview the exact target, then apply the reviewed digest. The operation refuses a wrong database, incomplete profile, missing active customer admin and an existing username/email. It creates a separate non-interactive attribution record and transactional audit entry; it does not elevate an existing user or create a web administrator. Customer login, session creation, password recovery, customer-directory listing and customer administrative mutation reject vendor audit identities. Use the returned actor ID in a separately approved entitlement manifest. Do not create a production identity before the exact release and isolated database verification pass.

The host operator remains the security authority for these private scripts. An audit identity is not proof of individual operator authentication in a centralized web portal. Individual vendor authentication, approval workflows and actual company infrastructure commissioning remain separate acceptance requirements.

## Independent signed approval handoff

The reviewed-operation entry point `scripts/vendor-apply-reviewed.ts` requires two separate Ed25519 signatures on the canonical approval payload from `approvalSigningBytes`. The root-owned authority registry contains only public keys (base64 DER SPKI), unique operator IDs, requester/approver roles and per-customer audit-identity mappings. The private signing keys remain with individual authorized operators; never store them in a customer installation, browser service or repository. A private root-owned directory contains `registry.json`, `approval-authorities.json` and the selected `<customer-id>.approval.json`. The authority registry schema is `{version:1, authorities:[{id,role,publicKey,customers:{customerId:actorId}}]}`. The approval envelope is `{payload,signatures:[{operatorId,signature}]}`. Payload fields are version 1, customerId, environment, hostname, databaseHost, databasePort, the original vendor manifest, exact preview `planDigest`, issuedAt and expiresAt (UTC timestamps, maximum 24 hours). The requester must map to the vendor audit identity used by the manifest. Both operators must be scoped to the customer, use distinct public keys and occupy distinct roles. The approved root operator runs the reviewed tool with the verified database connection environment and private directory/customer ID. It revalidates signatures, target, expiration and the transaction's actual state digest; transactional audit records include the approval fingerprint and operator identities. Any stale or mismatched request requires a new review. Existing root-only manifest operations remain available as a separate manual path; this is not an enforced organization-wide dual-approval policy. The browser console remains read-only, and signer enrollment, real key custody, approval UI and customer provisioning remain separate deployment requirements.

## Request-bound approval (version 2)

A version 2 approval binds the saved receipt ID, original normalized manifest, named requester, target and exact reviewed state digest to independent signatures. The privileged operator must retain and verify the corresponding receipt before applying. The transaction records request completion in the customer audit log and rejects further execution for that request, including a fresh approval. This protection depends on the preservation of the audit records and serializable transaction boundary. Version 1 remains available for manual operations without a saved request. The browser does not yet display independently verified execution outcomes. No browser write authority is introduced.

## Prepare a saved request for independent signing

The offline operator utility `scripts/vendor-prepare-reviewed.ts` constructs the exact version 2 unsigned payload from a saved receipt, a reviewed preview, and the private customer/endpoint registry. It does not connect to a database, hold private signing keys, sign, or apply changes. Keep all inputs and outputs private. From a reviewed root-controlled workspace, use a canonical root-owned directory (0700) containing root-owned regular files (0600): `registry.json`, `inspection-endpoints.json` (trusted database endpoint inventory), `<request-id>.receipt.json` and `<request-id>.preview.json`. The preview must be the original JSON output of `vendor-entitlements.ts --preview`, obtained from the independently verified registered database and exact receipt manifest. Export the receipt manifest as the separate private manifest for that preview. Never edit the preview or substitute another installation's output.

Run `bun --no-env-file scripts/vendor-prepare-reviewed.ts PRIVATE_DIRECTORY CUSTOMER_ID REQUEST_ID 60` to emit `{payload, signingFingerprint}`. The final argument is the approval lifetime in minutes (1–1440; default 60). The operator must review the actual before/after preview and target, then independently transmit the canonical payload to the two authorized signers. The fingerprint is SHA-256 of `approvalSigningBytes(payload)`, not a signature. The utility checks target, manifest, receipt identity, module changes and the recomputed preview digest. A matching digest alone does not prove origin: only trusted operator review and the live apply transaction can establish that the preview corresponds to the intended database and current state. Both signers use their own private keys offline. Assemble the existing approved envelope format and use the reviewed apply tool only after both independent signatures and the required operational authorization. No new browser write authority or customer entitlement is created by preparation.

## Owner-exclusive company licensing
The customer Modules page is activation-only. Customer PUT/PATCH accepts only isEnabled and rejects license fields even for customer admins and legacy modules.activate permission holders. Unlicensed modules are absent from the customer catalog, and no license key or vendor actor identifier is returned. The reviewed vendor grant creates or renews both levels of entitlement without implicitly activating a module; revocation clears both license and activation. Valid uninterrupted renewals preserve existing activation. A future grant stays unavailable until its validity begins. The reviewed plan digest includes companyLicense; old preview digests must be regenerated and independently reviewed. Existing valid licenses are preserved; no migration grants previously unlicensed modules. Fixed-profile installations keep their owner-managed lock.
