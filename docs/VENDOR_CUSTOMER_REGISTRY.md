# Vendor customer registry — operator inventory

This is the private operator-side inventory foundation for the future centralized vendor console. It is intentionally not a customer web route, and it does not grant cross-company database access to a customer installation. It is a candidate until the full CI and isolated PostgreSQL acceptance pass. It does not create or configure new companies.

## Private registration

Maintain a canonical root-owned directory (mode 0700) outside the repository and all served web roots. Each registered installation has a unique ID, database name and hostname, explicit environment, company profile ID and deployment profile. Create the private `registry.json` file (mode 0600). Illustrative configuration only:

```json
{
  "version": 1,
  "customers": [
    {
      "id": "pilot-example",
      "companyId": "verified-company-profile-id",
      "database": "pilot_example_db",
      "hostname": "pilot.example.test",
      "environment": "staging",
      "profile": "full"
    }
  ]
}
```

For each installation, provision a separate least-privilege PostgreSQL read-only account that can select the company profile, system module and company module data. Store its connection URL in a private `<id>.dsn` file (mode 0600) in the registry directory. Do not store credentials in `registry.json`, in Git, in shell history, or in a customer web application. The operator must verify the real database host, installation profile, domain and company identity against the deployment inventory before registration; database names alone cannot distinguish clones. Do not reuse connection files between staging and production.

## Operations

From a reviewed revision in the authorized operator workspace:

```sh
bun scripts/vendor-customers.ts /root/private/vendor-registry --list
bun scripts/vendor-customers.ts /root/private/vendor-registry --inspect pilot-example
```

The list shows only registered metadata. Inspection opens a read-only consistent PostgreSQL transaction, validates the database and single company profile, then returns module authorization, licensing, activation, validity windows, and review flags. It does not return connection URLs, credentials, license keys, account lists or maintenance records. The installation profile is explicitly selected from the registry rather than inherited from the operator's local application environment. Ambiguous or foreign company module records are marked for review rather than classified as operational. The report is not an application health probe and does not prove live frontend or API acceptance. Keep output private.

## Remaining integration

The central console still needs an independently authenticated vendor control plane, secured customer registry persistence, per-company scoped connection management, verified operator identities, an approval and audit workflow, enrollment/provisioning automation, and production canaries. No web-based mutation interface or automatic tenant creation is included in this candidate. The separate entitlement operator is documented in [Vendor entitlement administration](VENDOR_ENTITLEMENT_OPERATIONS.md). Do not make production license changes during acceptance.

The private read-only browser interface is described in [Vendor operator console](VENDOR_OPERATOR_CONSOLE.md). It is distinct from the customer-facing web application.
