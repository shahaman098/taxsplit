// Offline checks, no devnet: the split maths, the replay totals and each payment-run verdict.
import fs from 'fs';
import { cisSplit, replay, checkPayment, readJson, stampReadme } from './lib.js';
let fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); };

eq('HB-0425 split at 20%', cisSplit(150000, 10000, 20), { gross: 160000, tax: 30000, net: 130000 });
const r = replay();
eq('replay over-deducted total (pence)', r.reduce((a, x) => a + x.overPence, 0), 71400);
eq('HB-0425 actual rate on labour', r.find((x) => x.invoiceId === 'HB-0425').actualRateOnLabour, 30);
eq('HB-0414 over-deduction (materials)', r.find((x) => x.invoiceId === 'HB-0414').overPence, 13600);

const want = { sam: ['rate'], dan: ['verified'], scam: ['signer', 'pay-to'], large: ['limit'] };
for (const item of readJson('data/run.json', [])) {
  const v = await checkPayment(item, { checkChain: false });
  eq(`run ${item.id} failing checks`, v.checks.filter((c) => !c.ok).map((c) => c.id), want[item.id]);
}
const fixed = { ...readJson('data/run.json', [])[0], contractorRatePct: 20 };
const v = await checkPayment(fixed, { checkChain: false });
eq('sam after rate fix passes', v.ok, true);
eq('sam split after fix', [v.split.tax, v.split.net], [29000, 125000]);
const stamped = stampReadme(fs.readFileSync(new URL('./README.md', import.meta.url), 'utf8'), { url: 'https://example.test/tx', vault: 'Vau1t', mint: 'M1nt' });
eq('README takes a confirmed payment', ['https://example.test/tx', 'CIS vault: `Vau1t`', 'tGBP mint: `M1nt`', '**Real** (Solana devnet)'].every((x) => stamped.includes(x)), true);
process.exit(fail ? 1 : 0);
