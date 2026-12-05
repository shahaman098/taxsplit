import express from 'express';
import path from 'path';
import fs from 'fs';
import { createHash } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { ROOT, readJson, writeJson, checkPayment, pay, txStatus, replay, keypair, conn, explorer, verifyReceipt } from './lib.js';
import supplierInvoices from './modules/signed-pay/server.js';
import { receipts } from './workspace-receipts.js';

const app = express();
app.use(express.json());
app.use(express.static(path.join(ROOT, 'public')));
// Both payment flows run inside the same workspace. The supplier router keeps its own wallet and approvals.
app.get(/^\/(?:invoices|receipts)$/, (req, res) => res.redirect(308, `${req.path}/`));
app.use('/invoices', supplierInvoices);
app.use('/receipts', receipts);

// Human decisions made in the UI. Persisted locally so a restart does not lose an approval.
// In production this belongs in an append-only database with the actor and reason.
const saved = readJson('data/decisions.json', {});
const corrections = saved.corrections || {}; // id -> { rate, by, at }
const approvals = saved.approvals || {}; // id -> "name, time"
const saveDecisions = () => writeJson('data/decisions.json', { corrections, approvals });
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
    const bal = async (owner) => { try { return (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(cfg.mint), new PublicKey(owner)))).value.uiAmountString; } catch { return null; } };
    out.tgbp = await bal(payer.toBase58()); out.vaultBal = await bal(cfg.vault);
  }
  res.json(out);
}));
app.post('/api/check/:id', wrap(async (req, res) => {
  const it = item(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found' });
  const result = await checkPayment(it, opts(req.params.id));
  res.json({ ...result, narration: narration(it.invoice.invoiceId, result.split) });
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
  saveDecisions();
  res.json(corrections[req.params.id]);
});
app.post('/api/second/:id', (req, res) => {
  const who = String(req.body?.approver || '').trim();
  if (!who) return res.status(400).json({ error: 'Name the second approver.' });
  approvals[req.params.id] = `${who}, ${now()}`;
  saveDecisions();
  res.json({ approval: approvals[req.params.id] });
});
app.post('/api/pay/:id', async (req, res) => {
  const it = item(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found' });
  if (req.body?.approve !== true) return res.status(400).json({ error: 'Payment needs explicit approval.' });
  try { res.json(await pay(it, opts(req.params.id))); } catch (e) { res.status(409).json({ error: e.message }); }
});
app.get('/api/status/:sig', wrap(async (req, res) => res.json({ status: await txStatus(req.params.sig), explorer: explorer(req.params.sig) })));
app.get('/api/receipt/:sig', wrap(async (req, res) => {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(req.params.sig)) return res.status(400).json({ error: 'Not a Solana signature.' });
  res.json(await verifyReceipt(req.params.sig));
}));
app.get('/api/health', (_req, res) => res.json({
  ok: true,
  service: 'taxsplit',
  network: 'devnet',
  payer: keypair('payer').publicKey.toBase58(),
  at: new Date().toISOString(),
}));

// The voice button only appears when switched on, so the demo never shows a button that cannot work.
const voiceEnabled = () => process.env.VOICE_ENABLED === '1' && !!process.env.ELEVENLABS_API_KEY;
app.get('/api/features', (_req, res) => res.json({ voice: voiceEnabled() }));
function narration(id, s) {
  // Written to be heard: whole pounds are spoken without ".00".
  const pounds = p => `${(p / 100).toLocaleString('en-GB', { maximumFractionDigits: 2 })} pounds`;
  return `Here is the split for invoice ${id}. Tax is ${s.rate} percent, on ${pounds(s.labour)} of labour only: ${pounds(s.tax)}, to the tax wallet. The subcontractor receives ${pounds(s.net)}. Materials are not taxed. Nothing moves until you approve.`;
}
// Money Talks: the payment explained out loud, using the same numbers on screen.
// The key stays server-side; the browser only receives audio.
app.get('/api/voice/:id', wrap(async (req, res) => {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!voiceEnabled()) return res.status(503).json({ error: 'ElevenLabs is switched off.' });
  const it = item(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found' });
  const v = await checkPayment(it, { checkChain: false });
  const text = narration(it.invoice.invoiceId, v.split);
  const voice = process.env.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
  const dir = path.join(ROOT, 'data', 'audio');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, createHash('sha256').update(JSON.stringify([voice, text, 'eleven_multilingual_v2'])).digest('hex') + '.mp3');
  if (fs.existsSync(file)) return res.type('audio/mpeg').sendFile(file);
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}`, {
    method: 'POST',
    signal: AbortSignal.timeout(12000),
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.4, similarity_boost: 0.75 } }),
  });
  if (!r.ok) {
    const denied = (await r.text()).includes('text_to_speech');
    return res.status(502).json({ error: denied ? 'The ElevenLabs key needs Text to Speech permission.' : 'ElevenLabs is unavailable.' });
  }
  if (!r.headers.get('content-type')?.startsWith('audio/')) return res.status(502).json({ error: 'No audio received.' });
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(file, buf);
  res.type('audio/mpeg').send(buf);
}));

const port = Number(process.env.PORT || 4322);
// Local only: the pay endpoint must not be reachable from other machines on the network.
app.listen(port, '127.0.0.1', () => console.log(`TaxSplit on http://localhost:${port}`));
