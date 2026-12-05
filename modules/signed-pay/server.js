import express from 'express';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { ROOT, readJson, verifyInvoice, payInvoice, txStatus, keypair, conn, explorer, invoiceHash, paymentRef } from './lib.js';
import { getAssociatedTokenAddressSync } from '@solana/spl-token';
import { PublicKey } from '@solana/web3.js';
import { answerWalletQuestion } from './wallet.js';
import { QUESTION_LIMIT } from './wallet-questions.js';
import { speakReview, transcribeQuestion, voiceReview } from './voice.js';

const app = express();
const walletOnly = process.argv.includes('--wallet-only');
const showWallet = (_req, res) => res.sendFile(path.join(ROOT, 'public', 'wallet.html'));
const walletStandard = fileURLToPath(new URL('./wallets.js', import.meta.resolve('@wallet-standard/app')));

app.get('/workspace.css', (_req, res) => res.sendFile(path.resolve(ROOT, '..', '..', 'public', 'workspace.css')));
app.get('/wallet', showWallet);
app.get('/wallet-assets/wallet-standard.js', (_req, res) => res.sendFile(walletStandard));
app.use('/wallet-assets', express.static(path.join(ROOT, 'public', 'wallet-assets')));
app.get('/api/wallet/ask', async (req, res) => {
  const question = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!question || question.length > QUESTION_LIMIT) {
    return res.status(400).json({ error: `Enter a payment question of 1 to ${QUESTION_LIMIT} characters.` });
  }

  res.set('Cache-Control', 'no-store');
  try {
    res.json(await answerWalletQuestion(question));
  } catch (error) {
    console.error('Could not read demo wallet payments:', error.message);
    res.status(503).json({ error: 'Could not verify payments on Solana devnet right now. Try again in a moment.' });
  }
});

const payables = express.Router();
payables.use(express.json());
payables.use(express.static(path.join(ROOT, 'public')));

const find = (id) => readJson('data/inbox.json', []).find((m) => m.id === id);

payables.post('/api/voice-review/:id', express.raw({ type: 'audio/*', limit: '1mb' }), async (req, res) => {
  const message = find(req.params.id);
  if (!message) return res.status(404).json({ error: 'No such invoice.' });
  const intent = req.query.intent;
  if (!['review', 'evidence', 'question'].includes(intent)) {
    return res.status(400).json({ error: 'Choose a payment review or ask for evidence.' });
  }
  res.set('Cache-Control', 'no-store');
  try {
    const type = (req.get('content-type') || '').split(';')[0];
    const question = intent === 'question' ? await transcribeQuestion(req.body, type) : undefined;
    if (intent === 'question' && !question) return res.status(400).json({ error: 'No question was heard. Try again or choose a prompt.' });
    const verdict = await verifyInvoice(message.invoice, { from: message.from, secondApproval: approvals[message.id] || null });
    const review = voiceReview(message.invoice, verdict, intent, question);
    try {
      res.json({ ...review, question, audio: await speakReview(review.text) });
    } catch (error) {
      console.warn('Invoice voice playback unavailable:', error.message);
      res.json({ ...review, question, audio: null });
    }
  } catch (error) {
    console.warn('Invoice voice review unavailable:', error.message);
    res.status(503).json({ error: 'Voice review is unavailable. Try again, or use the on-screen checks.' });
  }
});

payables.get('/api/inbox', (_req, res) => {
  const intents = readJson('data/intents.json', {});
  res.json(readJson('data/inbox.json', []).map((m) => {
    const intent = intents[m.invoice.invoiceId];
    // A tampered copy of a paid invoice has the same ID but a different hash. It must not show as paid.
    const sameInvoice = !intent?.ref || intent.ref === paymentRef(m.invoice);
    return { ...m, hash: invoiceHash(m.invoice), paid: sameInvoice ? intent || null : null };
  }));
});

payables.get('/api/wallet', async (_req, res) => {
  const cfg = readJson('data/config.json', null);
  const payer = keypair('payer').publicKey;
  const out = { payer: payer.toBase58(), sol: (await conn.getBalance(payer)) / 1e9, mint: cfg?.mint || null, tgbp: null };
  if (cfg) {
    try { out.tgbp = (await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(cfg.mint), payer))).value.uiAmountString; } catch {}
  }
  res.json(out);
});

payables.post('/api/verify/:id', async (req, res) => {
  const m = find(req.params.id);
  if (!m) return res.status(404).json({ error: 'No such message' });
  res.json(await verifyInvoice(m.invoice, { from: m.from, secondApproval: approvals[m.id] || null }));
});

// Check every invoice in the inbox and time it: the "minutes, not hours" number for the demo.
payables.post('/api/check-all', async (_req, res) => {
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
payables.post('/api/second-approval/:id', (req, res) => {
  const who = String(req.body?.approver || '').trim();
  if (!who) return res.status(400).json({ error: 'Name the second approver.' });
  approvals[req.params.id] = `${who}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  res.json({ approval: approvals[req.params.id] });
});

// State-changing: the browser must send approve:true from an explicit click.
payables.post('/api/pay/:id', async (req, res) => {
  const m = find(req.params.id);
  if (!m) return res.status(404).json({ error: 'No such message' });
  if (req.body?.approve !== true) return res.status(400).json({ error: 'Payment needs explicit approval.' });
  try {
    res.json(await payInvoice(m.invoice, { from: m.from, secondApproval: approvals[m.id] || null }));
  } catch (e) {
    res.status(409).json({ error: e.message, verification: e.verification || null });
  }
});

payables.get('/api/status/:sig', async (req, res) => {
  res.json({ status: await txStatus(req.params.sig), explorer: explorer(req.params.sig) });
});

if (walletOnly) app.get('/', showWallet);
else app.use(payables);

export default app;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || (walletOnly ? 4323 : 4321));
  app.listen(port, '127.0.0.1', () => console.log(`Signed Pay${walletOnly ? ' wallet' : ''} on http://localhost:${port}`));
}
