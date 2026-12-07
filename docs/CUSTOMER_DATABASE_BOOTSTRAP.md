# Dedicated customer database bootstrap

This candidate initializes a separately allocated empty PostgreSQL customer database using the reviewed release migration history and constants-only reference seed. It does not create a database server, PostgreSQL role, application service, DNS entry, cache instance, storage directory, backup destination or actual company record.

## Preconditions

Use an authorized, root-controlled, clean Git checkout of the reviewed revision with dependencies installed. The infrastructure operator must first allocate an empty local PostgreSQL database and dedicated owner with identical names beginning `iassetspro_customer_`. The role must not be a superuser, role creator, database creator, replication role, bypass-RLS role or member of another role. Enforce isolation and restrict other database access at the infrastructure level. Never copy or reuse another customer's database connection. No application workers or other clients may connect during commissioning. A cooperative advisory lock prevents another bootstrap running simultaneously; it is not a substitute for infrastructure-level ingress isolation.

The root-owned private manifest contains `database`, `owner`, `host`, `port` and the full 40-character reviewed `release` commit. Only local TCP endpoints are currently supported. Keep the manifest and the verified database connection environment outside Git. The operator must independently verify the cluster, owner and exact empty database, deployment host and contract.

From the reviewed operator checkout, invoke `scripts/bootstrap-customer-database.ts` with the private manifest and `--preview`. Review the returned digest and target, then invoke the same script with the manifest, `--apply` and that exact digest. The service rechecks the actual database/owner, privilege flags, schema objects and other connections while holding its advisory lock. A stale digest, incorrect target, preexisting schema objects, shared database or unexpected role privileges cause refusal before migration. The apply path runs the release migrations and clean constants seed. If any step fails, stop and inspect the partially initialized database; it is intentionally not an automatic retry or cleanup tool. Do not delete databases to make this operation pass.

After initialization, require the clean-install core-only checks, then use the actual first-administrator setup, company profile, approved vendor grant and separate company licensing/activation. For standalone Repairs, the optional modules are `repairs`, `maintenance_requests` and `work_orders`. No existing customer should be used as a test target.

## Acceptance boundary

Five focused safety tests cover manifest/connection validation, stable review digest, rejection of existing production targets, privilege and ownership checks, nonempty and shared targets. The dedicated non-privileged PostgreSQL bootstrap fixture passed in CI 47723170716 and subsequent integrated CI 47727416326. The fresh-company CI case also tests migration, reference seed and first-admin licensing workflow. Automatic creation of isolated customer infrastructure, backups, web access and actual customer onboarding remain separate work.

### Integrated acceptance candidate

The hosted CI fresh-installation scenario now provisions its disposable database with a dedicated non-privileged owner, then uses the actual guarded bootstrap wrapper to verify preview, rejection of an incorrect digest, initialization and refusal to initialize the database again. The existing core-only verification and first-administrator/Repairs licensing browser scenario follow. This verifies initialization of an already allocated database, not automated production database allocation or DNS/service provisioning. The integrated isolated acceptance passed; actual customer infrastructure allocation and commissioning remain outstanding.
