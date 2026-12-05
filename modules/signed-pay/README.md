# Signed Pay

*A module in the TaxSplit repository. Team, track and demo video are in the [root README](../../README.md).*

A small business pays a supplier only if the invoice is **signed by the supplier's own key**, and only to the address that key
signed. A "we've changed our bank details" email can't fake that, because the scammer has the supplier's email, not the key.

## The problem
Authorised push payment fraud cost UK victims **£576.4m in 2025, up 19%** (UK Finance, Annual Fraud Report 2026). A classic
case is the redirected invoice: a look-alike email says the supplier's bank details have changed, and the business pays the
scammer. Banks' Confirmation of Payee checks that the **name** roughly matches the account. A scammer who opens an account in a
similar name gets through.

**User:** the person who pays supplier invoices at a small business, or the bookkeeper doing it for them (here, Larkhall Coffee
Roasters from the Keane & Keith pack). **Moment:** an invoice or a "new bank details" email lands and someone has to decide
whether to pay.

## What it does
1. **The supplier signs each invoice** (ed25519, the same key type as a Solana wallet) over its ID, amounts, dates and pay-to address.
2. **Before the Pay button appears, every check runs, each with its evidence:**
   - supplier on file; signature valid; signed by that supplier's registered key; pay-to address is the one on file; net + VAT = total
   - **sent from the supplier's usual email domain**, which catches look-alikes such as `brewline-equipment.test` vs `brewlineequipment.test`
   - **not already paid by bank transfer**, checked against Larkhall's real bank history in the pack, with file and row
   - **within the usual amount**: anything above the largest past payment to that supplier needs a second approver
   - not already paid on Solana (memo search in the payee's on-chain history)
   One click on **Check every invoice** runs all of this across the inbox and says how much was held back.
3. **Changing payment details needs a rotation signed by the supplier's current key.** An email alone changes nothing.
4. **Payment is one devnet transaction**: a tGBP token transfer plus a memo `SIGNEDPAY v1 <invoice> <hash>`. The memo is derived
   from the signed invoice, so the transaction itself proves which invoice it paid.
5. **Paying twice is blocked.** Before sending, it checks a local intent log and then the payee's on-chain history for that memo.
   If a send fails with an unknown outcome, it looks for the memo on chain before allowing a retry.
6. **Status is shown honestly**: approved → submitted → confirmed → finalized, with an explorer link.

## Market and prior art (researched 5 Dec 2026)
- **UK:** APP fraud £576.4m in 2025 (+19%); invoice and mandate fraud £41.3m, 68% of it on business accounts
  ([UK Finance Annual Fraud Report 2026](https://www.ukfinance.org.uk/system/files/2026-06/UK%20Finance%20Fraud%20Report%202026.pdf)).
- **US:** business email compromise $3.05bn across 24,768 complaints in 2025, up 10%; 86% moved by wire or ACH
  ([FBI IC3 2025](https://www.ic3.gov/)).

| Control | What it verifies | What it misses |
|---|---|---|
| Confirmation of Payee | the account name at the sort code and account number | who asked for the money, the invoice, or the supplier's intent |
| Trustpair / nsKnox / Eftsure | account ownership against banking data and master-file history | a first-time supplier, or an account opened in the right name |
| Peppol / eIDAS e-invoices | the document with a qualified signature | the pay-to address, and SME adoption |
| Request Finance / crypto invoices | a wallet address printed on an invoice | a supplier signature binding that address to that invoice |
| **Signed Pay** | the supplier's Ed25519 signature over the invoice, amount and pay-to address | key onboarding; keys are simulated in this demo |

Every existing control answers *"is this account real, and does it belong to this company?"* None answers
*"did this supplier intend this address for this invoice?"* — the question a redirected invoice turns on.
Signed Pay answers it with the supplier's own key, then binds the answer to the payment with an on-chain memo.

## Verify it yourself
- Genuine Brewline payment BE-4371: [confirmed devnet transaction](https://explorer.solana.com/tx/4f7dbJTgp1PZzpm498JXsnfdqTTGzkEPcTBXiqtAevSDvaTRxdVub655vNMmesCQhQJnS2kYioiiqf7NURyBnWNF?cluster=devnet) · token tGBP (mint `7AwJT2yXNFEnNDxermQ41Nwhmf1tebwH98PLtKUw21eZ`) · amount 228.00 · memo `SIGNEDPAY v1 BE-4371 …`
- Payer wallet: `AvR5JV5ePqiGro8Vdv8NmVGXjHtg65E2kS7bp2daVsmF` (devnet)

## What's real, staged and mocked
| Part | Status |
|---|---|
| Devnet transfers, memos, explorer links, duplicate check against chain history | **Real** (Solana devnet) |
| Signing and verification | **Real** (tweetnacl ed25519) |
| Brewline invoice BE-4289, £265.00 + £53.00 VAT = £318.00 | **From the pack** (`firm/inbox/20261116-1405-184-supplier-copy.eml`). Already paid by bank on 27 Nov (`clients/larkhall/bank/2026-11.csv`, row 62) |
| Payment history to Brewline and Pressmark | **From the pack** (`starter/data/bank_lines.jsonl`, each row cites its bank file and row) |
| Brewline's email domain | **From the pack**: its genuine emails come from `brewlineequipment.test` |
| BE-4371 (£228 service), BE-4402 (£6,480 drum), PM-2026-1201 (£1,092) | **Staged**, matched to amounts in the real bank history |
| The redirect email and the tampered copy | **Staged** to show the attacks |
| Second approver | **Simulated** in the same browser, and labelled |
| tGBP | **Test token** minted by this demo on devnet. Not real money, not a real stablecoin |
| Supplier key registry | **Local JSON**. In production: set once when the supplier is confirmed by phone, or anchored on chain |
| Suppliers holding keys | **Simulated**: the demo holds all keys locally. In production each supplier signs in its own invoicing tool |

## Run it
```bash
npm install
npm run setup     # creates test wallets and invoices; fund the payer with devnet SOL, then run again to mint tGBP
npm test          # offline: the six inbox items get the expected verdicts
npm start         # http://localhost:4321
```
Keys stay in `keys/` (git-ignored). Use devnet only.

## Live run (one command)
The payer is `AvR5JV5ePqiGro8Vdv8NmVGXjHtg65E2kS7bp2daVsmF`. Send it **0.05 devnet SOL** (faucet.solana.com,
or a Superteam UK mentor on the floor), then:

```bash
npm run live
```

It creates the tGBP mint, pays BE-4371, prints the explorer link, proves the duplicate and the
tampered/redirected copies are blocked, and writes the real link and mint into this README.

## Why this wins the Solana rubric
- **Real-world importance:** invoice redirection is £41.3m a year in the UK alone, 68% on business accounts; BEC is $3.05bn in the US.
- **Quality of prototype:** one live devnet payment with a memo, plus two real refusals (tampered address, duplicate retry) and a second-approver path.
- **Originality:** the supplier's own key signs the pay-to address; a bank name check cannot do that, and neither can an account database.
- **Technical depth:** Ed25519 over canonical invoice fields, SHA-256 reference in the SPL Memo, on-chain duplicate search, integer pence, explicit
  processing/confirmed/finalized states.
- **Commercial:** sell to the bookkeeping practice that already pays for its clients; the supplier adopts because signing unlocks same-day settlement.

## Judge questions, answered
- **"Why would a supplier hold a key?"** They already need a wallet to be paid in stablecoin. Signing is one click in the tool they use; registration is
  one phone call; a change of address needs a rotation signed by the old key.
- **"Isn't this just Confirmation of Payee?"** CoP compares the name on the account. A mule account opened in the supplier's name passes. CoP never sees
  the invoice, the amount or who asked for the money. This binds all three to the supplier's key.
- **"What if the key is stolen?"** The payer's registry pins the key it confirmed out of band. A stolen key cannot re-register silently; recovery is a
  signed rotation plus a phone call, and suspicious amounts still need a second approver.
- **"Why Solana?"** The supplier is already paid in stablecoin; the memo makes the payment prove which invoice it settled; fees are fractions of a cent
  and settlement is seconds, which is the reason a supplier will sign in the first place.
- **"What is mocked?"** Supplier keys and the registry are local; tGBP is a test token; the second approver is the same browser. The transfers, memo,
  signatures and duplicate check are real devnet.

## First customer and first test
A bookkeeping practice that pays suppliers for its small-business clients. First test before real money: can a supplier sign
invoices from the tool it already uses (Xero, QuickBooks, a PDF generator) without knowing what a wallet is?

## What we borrowed from past winners
| Winner | Idea we used |
|---|---|
| ChainMix (Odyssey 2019, fake-invoice fraud) | Check the invoice against independent data: the supplier's real email domain and payment history |
| Mastercard Agentic Finance Challenge 2026 | A hard limit the system can't break: above the usual amount, a second person must approve |
| DTCC AI Hackathon 2025 (winner saved measurable time) | One click checks the whole inbox and reports the time and money held back |
| Paynetics internal hackathon (risk-triggered review won) | Only risky items reach a person; routine ones pass with evidence |

## Engineering decisions
- **The signature covers the pay-to address.** Changing where money goes breaks the signature (the "tampered" case).
- **Key rotation, not email, changes bank details.** Same idea as how a wallet proves who it is.
- **Idempotency from the invoice itself.** The memo reference is a hash of the signed fields, so a resubmitted copy maps to the same payment.
- **Unknown is not failed.** A send that errors is checked against chain history before a retry is offered.

## Credits and reuse
- Data: Keane & Keith data pack by Alfrd, CC BY 4.0.
- Libraries: `@solana/web3.js`, `@solana/spl-token`, `tweetnacl`, `bs58`, `express`.
- The Alfrd Solana Kit was read for its rules (idempotency, status states). Its SDP code is not used here.
- Fraud figures: UK Finance Annual Fraud Report 2026.

## Team contributions
- _Name_: _what they built, checked or designed_
- _Name_: …
- _Name_: …

## Devin
_What we asked Devin to do and how we checked it, or "We did not use Devin."_
