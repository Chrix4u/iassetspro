# Private vendor operator console

The standalone browser interface lists registered customer installations and displays current vendor authorization, company licensing, activation, validity and review status for each module. It is read-only: no customer creation, licensing or activation mutation routes. The approved manifest workflow remains the separate vendor mutation mechanism.

## Deployment boundary

The console is separate from the customer Next.js application. Do not add public DNS, CDN, reverse proxy or customer-app routes to it. Run only as a dedicated non-root operator account on an authorized host from a reviewed source revision. The account must have no production write credentials, no sudo rights and no access to customer operational tables. The server listens only on IPv4 loopback. Access requires an authenticated private connection and independent console authentication. Each operator has a distinct credential and explicit customer scope. This remains a private read-only console, not a public identity-provider integration.

The deployment operator must provision a private canonical directory, a verified registry, least-privilege read-only database connections and individual randomly generated 256-bit operator credentials using the organization's approved secret management process. None of these live files or credentials belong in Git, public web roots or logs. The directory and files must be owned by the dedicated account and inaccessible to other users.

Run the service from the dedicated account using the documented script and private directory argument. The browser provides a responsive installation table and per-company module status view. Unknown installations, invalid credentials, foreign host headers, forwarded requests and all non-GET methods are refused. The UI uses no external assets, no scripts, no customer-controlled markup and no browser caching. Only one inspection runs at a time. Backend errors are displayed without connection details.

## Acceptance and remaining work

The HTTP handler has real local socket tests for authentication, host and proxy checks, customer lookup, escaping, read-only methods, response headers and redacted errors. Existing inspection tests verify the PostgreSQL boundary. Deployment still requires an approved dedicated service account, private registry, read-only database roles, credential provisioning, private access policy and witnessed browser acceptance. No production console is installed or publicly reachable by this candidate. The centralized approval workflow, durable security-event retention, automated onboarding and browser-based license mutations remain outstanding.

## Individual operator configuration

The private `operators.json` registry uses version 1 and an `operators` array. Each entry contains an approved operator ID, SHA-256 digest of a unique high-entropy 256-bit credential, and `customers` (either an explicit list of registered installation IDs or `all` for an authorized vendor-wide operator). Use the approved secret-management process to issue and distribute individual credentials; never commit a real registry or credential to Git. Configuration is re-read for each request. Removing an operator or changing its credential invalidates access on the next request. The console enforces scope on both installation lists and direct detail URLs and logs operator ID, action, customer ID when applicable, and outcome to the private service log. Do not treat that log as a durable independent audit ledger until retention and access controls are configured. The console still has no write authority.
