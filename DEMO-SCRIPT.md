# 2-minute demo script (a teammate narrates, no AI voice)

**0:00–0:20 · The problem, on real data**
"Sam is a builder, registered for 20% tax. His contractors take the tax off his pay by hand — the rule lives in a payroll setting,
not in the payment." Click **Replay with TaxSplit**.
"From October, Brixmoor took 30%. Calloway taxed his materials. £714 of Sam's money, held back for months. Every row is his real
bank statement."

**0:20–0:45 · It stops the mistake before it happens**
Click **Sam Hughes · HB-0445**. "December's invoice. Brixmoor's payroll still says 30%. TaxSplit checks HMRC's verified rate,
20%, and stops: you're about to take £145 too much." Click **Re-verify and correct** (simulated).

**0:45–1:10 · One transaction, split three ways**
"£1,250 to Sam, £290 to the tax vault, and the receipt." **Approve and pay** → confirmed. Open the **explorer link**: "One transaction,
two transfers and the receipt. All or nothing. Sam can check it the second he's paid."

**1:10–1:35 · What it refuses**
- "New bank details" email: **Blocked**, not signed by Sam's key.
- Dan Okafor: **Needs you**, not verified with HMRC. Verify first instead of over-deducting at 30%.
- HB-0446, £3,900: **needs a second approver**.
- Click Pay again on HB-0445: **already paid, here's the transaction.**

**1:35–2:00 · Real, mocked, next**
"Real devnet payments and signatures, on the organisers' own data. HMRC verification and tGBP are simulated. First customer: a small
contractor paying 5 to 20 subcontractors a month. First test: will their accountant accept the on-chain receipt as the CIS record?"
