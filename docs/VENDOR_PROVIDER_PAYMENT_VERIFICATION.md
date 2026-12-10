# Reviewed gateway payment verification

A root-only read-only lookup against an existing, reviewed commercial invoice. No checkout is created, no webhook is accepted, no money is moved, no event is appended, and no license is changed.

Run `bun --no-env-file scripts/verify-vendor-provider-payment.ts PRIVATE_OWNER_DIRECTORY` after independently reviewing an invoice, mapping its unique provider reference, and provisioning private credential inputs. Requires existing registry.json and commercial-journal.json. gateway-verification-policy.json has exactly version (1), provider (hubtel/paystack/flutterwave), environment (test/live), customerId, invoiceId, reference, currency (GHS/USD/EUR/GBP), amountMinor (positive integer, up to outstanding), approvalReference. References use the canonical journal identifier convention. Already-recorded payment or refund references are refused. This is for a proposed payment, not a repeat lookup of recorded settlements.

gateway-verification-credentials.json has exactly provider and secret for Paystack; provider, secret and positive numeric accountId for Flutterwave; provider, apiId, apiKey and numeric-string accountNumber for Hubtel (GHS only). Protect owner files at mode 0600 under a root-private 0700 directory. Never put real keys in Git, shell arguments, browser storage or logs. Each request is fixed to the documented provider host, read-only GET, no redirects or retry, with an eight-second deadline and 128 KiB response limit. Raw provider response and credentials are never printed.

The lookup validates status, exact merchant reference, amount in minor units and currency, plus Paystack environment or Flutterwave account ID. Hubtel's merchant account is in the request path; a null currencyCode is refused, not silently assumed. Flutterwave and Hubtel environment evidence is operator-supplied configuration, not independently demonstrated by the response. Review actual provider account and environment before use. A matching response does not prove bank settlement or independently authorize a commercial ledger append. Exit codes: 0 matching provider response, 2 unconfirmed/unavailable, 1 refused invocation. The report binds exact owner ledger bytes and reviewed expectation. Provider secrets, live calls, payment initiation, webhook signature/replay protection, bank settlement, refund automation and reviewed corrective event acceptance remain separate requirements.

Official endpoint contracts reviewed on 2026-12-10:
- https://paystack.com/docs/api/transaction/#verify
- https://developer.flutterwave.com/api/transactions/verify-transaction-with-tx-ref (v3)
- https://developers.hubtel.com/docs/api/v1/transaction-status/get-transaction-status
- https://code.hubtel.com/docs/api/v1/transaction-status

No real provider credentials or transactions are included. Tests use mocked transport and fictitious isolated fixtures.
