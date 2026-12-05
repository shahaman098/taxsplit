# 2-minute demo script (a teammate narrates, no AI voice)

## Before you press record
- Open the app (http://localhost:4322) and reload. It holds 50,000 test pounds and nothing is paid.
- Don't click **Re-verify** or **Approve** before recording. If someone has, stop the app, delete `data/decisions.json`, and restart so Sam is back at 30%.
- Don't run `npm run setup` or `npm run live` until the recording is done.

## Script (stop by 1:55; judges stop watching at 2:00)

**0:00–0:15 · Who and when** (top of the page)
"Brixmoor is a building contractor. Each time it pays Sam, a subcontractor, it must take tax off his labour: 20% for him.
That rate is typed into payroll by hand."

**0:15–0:40 · What went wrong, and today's run** → click **▶ Run Autopilot** (about 10 seconds; it checks, it never pays)
"In the organisers' data, Brixmoor took 30% from October and another contractor taxed his materials: £714 of Sam's cash held
back. Now December's run. A 'new bank details' email is blocked: not signed by Sam's key. An unverified plasterer, an
unusually large invoice and Sam's wrong rate each wait for a person."

**0:40–1:00 · The fix** (it stops on Sam) → scroll down → **Re-verify with HMRC**
"Payroll still says 30%: £145 too much. We re-verify, simulated here, and it's ready."

**1:00–1:25 · One payment on devnet** → **Approve and pay** → OK → wait for **Confirmed** → open the explorer link
"£1,250 to Sam, £290 to the tax wallet and the receipt, in one Solana transaction. All of it happens or none of it. Here it
is on the explorer: two transfers and a memo, with the token-account setup in the same transaction."

**1:25–1:38 · Verify the receipt** → back to the app → **Verify this receipt from devnet**
"Anyone can check it. We read the confirmed transaction, recompute 20% of labour, and compare the hash and both
transfers. Fifteen checks, all from chain — not from the app that sent it."

**1:38–1:47 · Pay twice?** → click **Sam Hughes · HB-0445** again
"Already paid, and Pay is locked. We look for this invoice on chain before any retry."

**1:47–1:55 · Real, mocked, next**
"Real: the devnet payment, signatures and checks. Simulated: HMRC, the second approver, December's invoices and the test
pound. First customer: a contractor paying 5 to 20 subcontractors. First test: will their accountant accept this receipt?"

## To film again after a payment has gone through
Delete `data/config.json`, `data/intents.json` and `data/decisions.json`, run `npm run setup` (new test token), restart the app.

## After recording, in this order
1. `npm run live`: finds the payment you filmed, checks a repeat is blocked, and puts its link in the README.
2. Fill the README blanks: team name, team contributions, Devin line, video link.
3. Commit and push. Open the repo and the video in a private window.
4. Submit on BuilderBase by 14:50.

## Say and don't say
- Say "one transaction, all or nothing". Don't quote a speed.
- The data pack is **synthetic**: don't call Sam, his invoices or his bank rows real.
- The tax wallet is a separate wallet, **not locked**. The checks run in our app before signing, not in an on-chain program.
- Autopilot only checks. Don't call it a robot that pays.
