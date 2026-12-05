# TaxSplit

## One product, two modules
This repository is one product: **payments with rules built in**.
- **TaxSplit (root):** the CIS rule, the HMRC rate check, and the atomic split of net pay + tax + receipt.
- **`modules/signed-pay/`:** the invoice signature layer. The supplier signs the invoice and pay-to address; a redirect or a tampered amount breaks the signature. It is the same check the TaxSplit payment run uses, packaged as its own surface.

The demo runs the root app. The module is the proof that the authority behind the invoice is cryptographic, not an email.

**Team:** _team name_ · **Track:** Solana × Superteam UK, "Money That Moves" · **Demo video:** _link_

Every contractor payment is split in one all-or-nothing Solana transaction: **net pay to the subcontractor, CIS tax to a
separate tax wallet, and a receipt on chain.** Before any money can move, TaxSplit checks the rate HMRC verified (not the one
typed into payroll), takes tax from labour only, and refuses invoices that weren't signed by the subcontractor.

**The merge:** this is Signed Pay plus the tax rule. The supplier signs the invoice and the pay-to address; TaxSplit then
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
3. **One transaction, three instructions:** net → subcontractor, tax → CIS vault, memo receipt
   (`TAXSPLIT v1 HB-0445 UTR … labour … materials … CIS 20% tax … net …`). Solana runs all three or none.
4. **Status shown honestly**: approved → submitted → confirmed → finalized, with an explorer link.
5. **Check the whole run** in one click, with time taken and the amount held for a person.

## Verify it yourself
- Split payment for HB-0445: _devnet explorer link_ (two transfers, 1,250.00 and 290.00 tGBP, plus the memo)
- Contractor (Brixmoor) wallet: `AvR5JV5ePqiGro8Vdv8NmVGXjHtg65E2kS7bp2daVsmF` · CIS vault: _address_ · tGBP mint: _address_

## What's real, staged and mocked
| Part | Status |
|---|---|
| Devnet transfers, memo, explorer links, duplicate search on chain | **Real** (Solana devnet) |
| Signing and verification | **Real** (tweetnacl ed25519) |
| Sam's invoices, bank receipts, CIS statements, verification number V9012345001, 20% registration | **From the pack** |
| The £714 replay | **Computed** from those files; values transcribed from the invoice PDFs, each row cites its bank file and row |
| December invoices HB-0445, HB-0446, Dan Okafor, the "new bank details" email | **Staged** |
| HMRC re-verification and the second approver | **Simulated** in the UI, and labelled |
| tGBP | **Test token** minted by this demo on devnet. Not real money |
| CIS vault | A devnet wallet standing in for the contractor's CIS holding account, paid to HMRC by the 22nd |

## What we borrowed from past winners
| Winner | Idea we used |
|---|---|
| CargoBill (Solana Breakout 2025, 1st) | A real B2B payment workflow with stablecoin-style settlement, not a toy |
| ChainMix (Odyssey 2019, fake-invoice fraud) | Check payment details against independent data: the subcontractor's signed key and address |
| Mastercard Agentic Finance Challenge 2026 | A hard rule the system can't break: unusual amounts need a second person |
| Paynetics hackathon (risk-triggered review won) | Only risky payments reach a person, each with the reason |
| DTCC AI Hackathon 2025 (measurable time saved) | One click checks the whole run, and the replay shows the money effect on real data |
| Airwallex agentic banking hackathon | Rules and maths are deterministic code; nothing financial is decided by a model |

## Run it
```bash
npm install
npm run setup   # wallets and demo data; fund the payer with devnet SOL, then run again to mint tGBP
npm test        # offline: split maths, £714 replay total, every run verdict
npm start       # http://localhost:4322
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
- _Name_: _what they built, checked or designed_
- _Name_: …
- _Name_: …

## Devin
_What we asked Devin to do and how we checked it, or "We did not use Devin."_
