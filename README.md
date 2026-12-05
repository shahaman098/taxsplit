# TaxSplit

**Team:** _team name_ · **Track:** Solana × Superteam UK, "Money That Moves" · **Demo video:** _link_

Every contractor payment is split in one all-or-nothing Solana transaction: **net pay to the subcontractor, CIS tax to a
separate tax wallet, and a receipt on chain.** Before any money can move, TaxSplit checks the rate HMRC verified (not the one
typed into payroll), takes tax from labour only, and refuses invoices that weren't signed by the subcontractor.

**Two protections in one payment:** the subcontractor signs the invoice and the pay-to address, and TaxSplit then
enforces the CIS rate and splits net + tax + receipt in one transaction. The signature stops the redirect; the rule stops the
over-deduction.

## The problem, from the organisers' own data
UK construction runs on the Construction Industry Scheme (CIS): the contractor deducts tax from a subcontractor's **labour**
(20% if registered, 30% if not, never on materials) and pays it to HMRC. The rate is set by hand in payroll, and the
subcontractor only sees what was taken weeks later, on a paper statement.

Sam Hughes, a builder in the organisers' Keane & Keith pack (synthetic data), is registered at **20%**. Replaying his payments:

| Invoice | Contractor | Labour | Tax taken | Rate | Correct | Over |
|---|---|---|---|---|---|---|
| HB-0425 | Brixmoor | £1,500.00 | £450.00 | 30% | £300.00 | £150.00 |
| HB-0430 | Brixmoor | £1,420.00 | £426.00 | 30% | £284.00 | £142.00 |
| HB-0435 | Brixmoor | £1,480.00 | £444.00 | 30% | £296.00 | £148.00 |
| HB-0440 | Brixmoor | £1,380.00 | £414.00 | 30% | £276.00 | £138.00 |
| HB-0414 | Calloway & Pike | £1,850.00 + £680 materials | £506.00 | 20% on everything | £370.00 | £136.00 |

**£714.00 taken that shouldn't have been.** HMRC credits it back at Self Assessment, so it isn't lost, but it is Sam's cash, held for
months. Labour and materials come from his invoice PDFs (`clients/hughes/sales-invoices/`), and the money received from his bank
files (`clients/hughes/bank/`, `this-week/hughes/bank/`), with the row on screen for each.

## What it does
1. **The subcontractor signs each invoice** (ed25519, the same key type as a Solana wallet): labour, materials and pay-to address.
2. **Checks, each with its evidence:**
   - signed and unchanged; signed by the subcontractor's own key; net pay goes to the address on file
   - **verified with HMRC** (verification number and rate). Not verified → **stops and asks** to verify first, instead of over-deducting at 30%
   - **payroll rate matches HMRC**. Sam's December invoice arrives with payroll still at 30%: it stops, shows the £145 difference, and asks
   - **tax on labour only**, never materials
   - **within the usual amount** for that subcontractor, otherwise a second approver
   - **not already paid** (memo search on chain, plus a local intent log)
3. **One transaction:** net → subcontractor, tax → CIS vault and a memo receipt (token accounts are created in it if missing)
   (`TAXSPLIT v1 HB-0445 UTR … labour … materials … CIS 20% tax … net …`). Solana runs all of it or none.
4. **Status shown honestly**: approved → submitted → confirmed → finalized, with an explorer link.
5. **Check the whole run** in one click, with time taken and the amount held for a person.
6. **▶ Run Autopilot** walks the screen through the replay and every payment's checks, then stops. It never pays: a person
   approves each payment.

## Hear a payment split
Select an invoice and open **Hear this split or read the transcript**. Its transcript uses the same proposed amounts as the payment review.
**Read with device voice** uses the browser's speech synthesizer where available. Neither reading option approves a payment.
For ElevenLabs playback, configure a server-side `ELEVENLABS_API_KEY` with Text to Speech permission and `VOICE_ENABLED=1`
in `.env` (see `.env.example`), then restart. If the provider refuses the request, the transcript and device option remain available.

## Verify it yourself
- Split payment for HB-0445: [confirmed devnet transaction](https://explorer.solana.com/tx/hvC3pwyHJQCUBChoPFju8BEr9zfsJpAgX78SKWo1m3kTe7SCiTwzVkxaGKzYnHjkdzspPARxWhxydoK4WWQze8A?cluster=devnet) (two transfers, 1,250.00 and 290.00 tGBP, plus the memo)
- Payer (Brixmoor): `9LjocPWN78ZkgTZNnL5XegVPiKU6VqAdZm25eVLBTXhV` · Contractor (Sam Hughes): `HJgQ9J6eLv3xyuvYjRy2zFx5BjmjGKhviwA9Um3Asv2N`
- CIS vault: `CagPdVBmZDtrYoJ9X5MkpAeehRhHiQQSU7fveQ4h3Mfw` · tGBP mint: `6LSHPsMDxvHafLg7ubaCiHe7iwuUiaCfA8LjJaHbwSt`

### Verify the receipt from the chain
Open HB-0445 and press **Verify this receipt from devnet**. `GET /api/receipt/:sig` reads the confirmed transaction,
extracts the memo, recomputes the CIS split from the signed invoice, and checks the net and tax transfers. `npm run test:receipt`
runs the same proof against the README link. The repo includes `data/demo-receipt.json` so a fresh clone shows the same
proof button; it contains a public signature, not a key. This is evidence a bookkeeper can check without trusting the app that sent it.

## What's real, staged and mocked
| Part | Status |
|---|---|
| Devnet transfers, memo, explorer links, duplicate search on chain | **Real** (Solana devnet) |
| Receipt verification (`/api/receipt/:sig`, `npm run test:receipt`) | **Real**: reads the transaction, recomputes the split, checks both transfers |
| Signing and verification | **Real** (tweetnacl ed25519) |
| Sam's invoices, bank receipts, CIS statements, verification number V9012345001, 20% registration | **From the pack** |
| The £714 replay | **Computed** from those files; values transcribed from the invoice PDFs, each row cites its bank file and row |
| December invoices HB-0445, HB-0446, Dan Okafor, the "new bank details" email | **Staged** |
| HMRC re-verification and the second approver | **Simulated** in the UI, and labelled |
| tGBP | **Test token** minted by this demo on devnet. Not real money |
| ElevenLabs voice | **Built, not used**: the supplied key returned `401` (missing Text to Speech permission). Device voice is the working fallback; do not claim the side challenge |
| CIS vault | A devnet wallet standing in for the contractor's CIS holding account, paid to HMRC by the 22nd |

## Before real money
This is a devnet prototype. Before a live pound moves: integrate HMRC CIS verification, replace local JSON keys with a
KMS or multisig signer, add authenticated approval and an append-only audit log, move payment intents to a database with
unique constraints, and get legal/tax review of the tax-vault model. See `SECURITY.md`.

## Design choices
- **Deterministic money**: the split is integer pence and the rule is code; nothing financial is decided by a model.
- **A hard stop**: unusual amounts need a second person, and a repeated invoice is refused before signing.
- **Evidence next to the decision**: every check carries its source, and the confirmed receipt can be recomputed from chain.

## One workspace

- **Contractor payouts** runs the CIS checks, reads the split with the browser's device voice, and keeps payment approval on screen. ElevenLabs audio is optional and needs a key with Text to Speech permission.
- **Supplier invoices** brings the Signed Pay inbox into TaxSplit. It checks invoice signatures, registered wallet addresses, and payment history. The review text and evidence work without a model; voice input needs an ElevenLabs key with speech-to-text permission.
- **Wallet & receipts** searches verified Solana devnet receipts from both flows, including the net and CIS legs of contractor payouts. MetaMask can display a connected address. The app still verifies receipts against the demo transactions.

From the repository root, `npm start` serves all three views. For new local supplier test wallets, run `npm run setup --prefix modules/signed-pay`. Run the root setup separately for the contractor fixtures. The workflows use their own demo wallets and keep their approvals and payment histories separate.

## Run it
```bash
npm install
npm run setup   # wallets and demo data; fund the payer with devnet SOL, then run again to mint tGBP
npm test          # offline: split maths, £714 replay total, every run verdict
npm run test:receipt  # live: read the README receipt from devnet and recompute it
npm start         # http://localhost:4322
```
Keys stay in `keys/` (git-ignored). Devnet only.

## First customer and first test
A small main contractor paying 5–20 subcontractors a month, through its bookkeeper. To start they need each subcontractor's
HMRC verification and signing key, and a pound stablecoin to pay with. First test before real money: will its
accountant accept the on-chain receipt as the CIS payment record, and will subcontractors take payment to a wallet?

## Engineering decisions
- **Atomic split**: net and tax in one transaction, so tax can never be skipped or paid without the net.
- **Rate from verification, not from payroll**: payroll is the thing that went wrong for Sam.
- **Idempotency from the invoice**: the memo carries the invoice ID and a hash; we check the chain before any retry, and an unknown outcome is never treated as failed.
- **Integer pence only.** No floating point in amounts.

## Credits and reuse
**Built today:** the checks, invoice signing, three-way split transaction, duplicate search, interface and tests.
**Reused:** Keane & Keith synthetic data, Alfrd (CC BY 4.0). Libraries: `@solana/web3.js`, `@solana/spl-token`, `tweetnacl`, `bs58`, `express`.
The Alfrd Solana Kit was read for its payment-safety rules; its SDP code is not used.

## Team contributions
> **Required before submission.** Add one line per teammate with the screen, test or decision they owned.
> This block is intentionally not fabricated; the event requires at least three people.

- _Name_: _what they built, checked or designed_
- _Name_: …
- _Name_: …

## Devin
_What we asked Devin to do and how we checked it, or "We did not use Devin."_
