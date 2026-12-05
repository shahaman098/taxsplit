import express from 'express';
import path from 'path';
import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { ROOT, readJson, checkPayment, pay, txStatus, replay, keypair, conn, explorer } from './lib.js';

const app = express();
app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));

// Human decisions made in the UI. Kept in memory for the demo and labelled as simulated.
const corrections = {}; // id -> { rate, by, at }
const approvals = {}; // id -> "name, time"
const now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const item = (id) => {
  const it = readJson('data/run.json', []).find((x) => x.id === id);
  if (!it) return null;
  return corrections[id] ? { ...it, contractorRatePct: corrections[id].rate, correction: corrections[id] } : it;
};
const opts = (id) => ({ secondApproval: approvals[id] || null });
// Express 4 does not catch rejected promises from async handlers. Fail the request,
// never leave the demo hanging, if an RPC or verification call throws.
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e.message);
  if (!res.headersSent) res.status(500).json({ error: e.message });
});

app.get('/api/run', (_req, res) => {
  const intents = readJson('data/intents.json', {});
  res.json(readJson('data/run.json', []).map((x) => {
    const i = intents[x.invoice.invoiceId];
    return { ...item(x.id), paid: i && i.payTo === x.invoice.payTo ? i : null };
  }));
});
app.get('/api/replay', (_req, res) => res.json(replay()));
app.get('/api/wallet', wrap(async (_req, res) => {
  const cfg = readJson('data/config.json', null);
  const payer = keypair('payer').publicKey;
  const out = { payer: payer.toBase58(), sol: (await conn.getBalance(payer)) / 1e9, tgbp: null, vault: cfg?.vault || null, vaultBal: null };
  if (cfg) {
    const bal = async (owner) => { try { return (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(cfg.mint), new PublicKey(owner)))).value.uiAmountString; } catch { return '0'; } };
    out.tgbp = await bal(payer.toBase58()); out.vaultBal = await bal(cfg.vault);
  }
  res.json(out);
}));
app.post('/api/check/:id', wrap(async (req, res) => {
  const it = item(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found' });
  res.json(await checkPayment(it, opts(req.params.id)));
}));
app.post('/api/check-all', wrap(async (_req, res) => {
  const t0 = performance.now(); const results = [];
  for (const x of readJson('data/run.json', [])) {
    const v = await checkPayment(item(x.id), opts(x.id));
    const bad = v.checks.filter((c) => !c.ok);
    results.push({ id: x.id, ok: v.ok, gross: v.split.gross, ask: bad.length > 0 && bad.every((c) => c.ask || c.needsSecond) });
  }
  res.json({ ms: Math.max(1, Math.round(performance.now() - t0)), results });
}));
// Re-verification result entered by the payroll clerk (simulated HMRC response, labelled in the UI).
app.post('/api/fix-rate/:id', (req, res) => {
  const subs = readJson('data/subcontractors.json', {});
  const it = item(req.params.id);
  const v = subs[it?.invoice.subcontractor]?.verification;
  if (!v) return res.status(400).json({ error: 'No verified rate on file. Verify with HMRC first.' });
  corrections[req.params.id] = { rate: v.rate, by: 'Payroll, after re-verifying with HMRC (simulated)', at: now() };
  res.json(corrections[req.params.id]);
});
app.post('/api/second/:id', (req, res) => {
  const who = String(req.body?.approver || '').trim();
  if (!who) return res.status(400).json({ error: 'Name the second approver.' });
  approvals[req.params.id] = `${who}, ${now()}`;
  res.json({ approval: approvals[req.params.id] });
});
app.post('/api/pay/:id', async (req, res) => {
  const it = item(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found' });
  if (req.body?.approve !== true) return res.status(400).json({ error: 'Payment needs explicit approval.' });
  try { res.json(await pay(it, opts(req.params.id))); } catch (e) { res.status(409).json({ error: e.message }); }
});
app.get('/api/status/:sig', wrap(async (req, res) => res.json({ status: await txStatus(req.params.sig), explorer: explorer(req.params.sig) })));

const port = Number(process.env.PORT || 4322);
app.listen(port, () => console.log(`TaxSplit on http://localhost:${port}`));
