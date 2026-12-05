// Offline checks: no devnet needed. Each inbox item must get the expected verdict.
import { verifyInvoice, readJson } from './lib.js';
const want = {
  genuine: [true, []],
  pressmark: [true, []],
  redirected: [false, ['signer', 'pay-to', 'sender', 'not-paid-bank']],
  tampered: [false, ['signature', 'pay-to']],
  'paid-already': [false, ['not-paid-bank']],
  large: [false, ['limit']],
};
let fail = 0;
for (const m of readJson('data/inbox.json', [])) {
  const v = await verifyInvoice(m.invoice, { checkChain: false, from: m.from });
  const bad = v.checks.filter((c) => !c.ok).map((c) => c.id);
  const [ok, ids] = want[m.id];
  const pass = v.ok === ok && JSON.stringify(bad) === JSON.stringify(ids);
  if (!pass) fail++;
  console.log(pass ? 'PASS' : 'FAIL', m.id, v.ok ? 'ok' : 'blocked', bad.join(','));
}
process.exit(fail ? 1 : 0);
