import express from 'express';
import path from 'path';
import { ROOT, readJson, verifyInvoice, payInvoice, txStatus, keypair, conn, explorer, invoiceHash } from './lib.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';

const app = express();
app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));

const find = (id) => readJson('data/inbox.json', []).find((m) => m.id === id);

app.get('/api/inbox', (_req, res) => {
  const intents = readJson('data/intents.json', {});
  res.json(readJson('data/inbox.json', []).map((m) => ({ ...m, hash: invoiceHash(m.invoice), paid: intents[m.invoice.invoiceId] || null })));
});

app.get('/api/wallet', async (_req, res) => {
  const cfg = readJson('data/config.json', null);
  const payer = keypair('payer').publicKey;
  const out = { payer: payer.toBase58(), sol: (await conn.getBalance(payer)) / 1e9, mint: cfg?.mint || null, tgbp: null };
  if (cfg) {
    try { out.tgbp = (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(cfg.mint), payer))).value.uiAmountString; } catch {}
  }
  res.json(out);
});

app.post('/api/verify/:id', async (req, res) => {
  const m = find(req.params.id);
  if (!m) return res.status(404).json({ error: 'No such message' });
  res.json(await verifyInvoice(m.invoice, { from: m.from, secondApproval: approvals[m.id] || null }));
});

// Check every invoice in the inbox and time it: the "minutes, not hours" number for the demo.
app.post('/api/check-all', async (_req, res) => {
  const t0 = performance.now();
  const results = [];
  for (const m of readJson('data/inbox.json', [])) {
    const v = await verifyInvoice(m.invoice, { from: m.from, secondApproval: approvals[m.id] || null });
    results.push({ id: m.id, ok: v.ok, totalPence: m.invoice.totalPence, failed: v.checks.filter((c) => !c.ok).map((c) => c.label) });
  }
  res.json({ ms: Math.max(1, Math.round(performance.now() - t0)), results });
});

// Second approver (demo: same browser, labelled). Recorded before any payment can use it.
const approvals = {};
app.post('/api/second-approval/:id', (req, res) => {
  const who = String(req.body?.approver || '').trim();
  if (!who) return res.status(400).json({ error: 'Name the second approver.' });
  approvals[req.params.id] = `${who}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  res.json({ approval: approvals[req.params.id] });
});

// State-changing: the browser must send approve:true from an explicit click.
app.post('/api/pay/:id', async (req, res) => {
  const m = find(req.params.id);
  if (!m) return res.status(404).json({ error: 'No such message' });
  if (req.body?.approve !== true) return res.status(400).json({ error: 'Payment needs explicit approval.' });
  try {
    res.json(await payInvoice(m.invoice, { from: m.from, secondApproval: approvals[m.id] || null }));
  } catch (e) {
    res.status(409).json({ error: e.message, verification: e.verification || null });
  }
});

app.get('/api/status/:sig', async (req, res) => {
  res.json({ status: await txStatus(req.params.sig), explorer: explorer(req.params.sig) });
});

const port = Number(process.env.PORT || 4321);
app.listen(port, () => console.log(`Signed Pay on http://localhost:${port}`));
