# 2-minute demo script (a teammate narrates, no AI voice)

## Order of work: do not run `npm run live` before recording
It pays HB-0445, the invoice you pay on camera, and a paid invoice cannot be un-paid.

1. When devnet SOL arrives: `npm run setup` (creates the tGBP token and mints it).
2. Rehearse: click through everything. On **Approve and pay**, press **Cancel** in the confirm box.
3. **Restart the server** (`npm start`) so the rate fix and approval reset. Reload the page. Don't restart again while recording.
4. Record. The one real payment happens on camera.
5. After recording: `npm run live`. It finds that payment, proves the duplicate is blocked and puts the link in the README.

## Script (stop at 1:55; judges stop watching at 2:00)

**0:00–0:15 · Who and when** (replay panel on screen)
"Brixmoor is a building contractor. Each time it pays Sam, a subcontractor, it must take tax off his labour: 20% for him.
That rate is typed into payroll by hand."

**0:15–0:35 · What went wrong** → click **Replay with TaxSplit**
"In the organisers' data, from October Brixmoor took 30%, and another contractor taxed his materials. £714 of Sam's cash held
back. Every row traces to an invoice and a bank file."

**0:35–0:55 · Stop before money moves** → click **Sam Hughes · HB-0445**
"December's invoice, still set to 30%. TaxSplit stops: that's £145 too much." → **Re-verify and correct**.
"The HMRC lookup is simulated."

**0:55–1:20 · One payment on devnet** → **Approve and pay** → OK → open the **explorer link**
"£1,250 to Sam, £290 to the tax wallet, and the receipt, in one transaction. All of it happens or none of it. No paying Sam
and forgetting the tax, and Sam can check it himself."

**1:20–1:40 · Retry and refusals**
→ click **HB-0445** again: "Already paid, and Pay is locked. We look for this invoice on chain before any retry."
→ click **Check the whole run**, then the **new bank details** row: "A new-bank-details email: blocked, not signed by Sam's
key — a bank's name check would pass it; the signature doesn't. An unverified plasterer and an unusually large invoice wait for a person."

**1:40–1:55 · Real, mocked, next**
"Devnet payment, signatures and checks are real. HMRC, the second approver, December's invoices and the pound token are
simulated. First customer: a contractor paying 5 to 20 subcontractors. First test: will their accountant accept this receipt?"

## If there is still no devnet SOL at 14:10, record anyway
- Skip steps 1 and 5 above.
- At 0:55 show the three amounts and the receipt text, and **do not click pay**. Say: "We could not fund our devnet wallet in
  time, so this recording has no live payment."
- Skip "Already paid".
- At 1:40 say: "Signatures and checks run. The devnet payment has not been sent."
- In the README change the "Real" devnet row to "Built, not yet sent" and delete the explorer link line.

## Say and don't say
- Say "one transaction, all or nothing". Don't quote a speed.
- The data pack is **synthetic**: don't call Sam, his invoices or his bank rows real.
- The tax wallet is a separate wallet, **not locked**. The checks run in our app before signing, not in an on-chain program.
