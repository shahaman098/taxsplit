# Security

TaxSplit is a devnet prototype, not a production payment service. It uses test
tokens and local demo keys. Do not put real funds or customer data into it.

## Reporting

Open a private security advisory on the repository, or contact the maintainer
listed in the repository profile. Do not include secrets, private keys or live
payment data in an issue.

## Known limits

- The Express API binds to `127.0.0.1`; it has no user authentication or CSRF
  protection. Do not expose it to a network.
- Signing keys are local JSON files with mode `0600`. Production requires a KMS
  or hardware-backed signer, rotation, and separation of duties.
- Payment intents and human approvals are JSON files. Production requires a
  durable database with unique constraints and an append-only audit log.
- HMRC verification and the second approver are simulated in the demo. The tax
  vault is a devnet wallet, not HMRC.
- The invoice signature is verified off-chain before signing. A production
  deployment needs an enforcement point the payer cannot bypass.
