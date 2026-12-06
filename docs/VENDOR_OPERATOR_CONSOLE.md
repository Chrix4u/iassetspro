# Private vendor operator console

The standalone browser interface lists registered customer installations and displays current vendor authorization, company licensing, activation, validity and review status for each module. It is read-only: no customer creation, licensing or activation mutation routes. The approved manifest workflow remains the separate vendor mutation mechanism.

## Deployment boundary

The console is separate from the customer Next.js application. Do not add public DNS, CDN, reverse proxy or customer-app routes to it. Run only as a dedicated non-root operator account on an authorized host from a reviewed source revision. The account must have no production write credentials, no sudo rights and no access to customer operational tables. The server listens only on IPv4 loopback. Access requires an authenticated private connection and independent console authentication. The initial implementation supports one trusted operator group, not a multi-user vendor identity platform.

The deployment operator must provision a private canonical directory, a verified registry, least-privilege read-only database connections and a randomly generated 256-bit console credential using the organization's approved secret management process. None of these live files or credentials belong in Git, public web roots or logs. The directory and files must be owned by the dedicated account and inaccessible to other users.

Run the service from the dedicated account using the documented script and private directory argument. The browser provides a responsive installation table and per-company module status view. Unknown installations, invalid credentials, foreign host headers, forwarded requests and all non-GET methods are refused. The UI uses no external assets, no scripts, no customer-controlled markup and no browser caching. Only one inspection runs at a time. Backend errors are displayed without connection details.

## Acceptance and remaining work

The HTTP handler has real local socket tests for authentication, host and proxy checks, customer lookup, escaping, read-only methods, response headers and redacted errors. Existing inspection tests verify the PostgreSQL boundary. Deployment still requires an approved dedicated service account, private registry, read-only database roles, credential provisioning, private access policy and witnessed browser acceptance. No production console is installed or publicly reachable by this candidate. A centrally authenticated multi-user vendor console with role-based permissions, individual audit identities, approval workflows, automated onboarding and license mutations remains outstanding.
