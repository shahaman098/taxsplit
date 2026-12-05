import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { conn, readJson, ROOT, verifyReceipt } from './lib.js';
import { readJson as readSupplierData } from './modules/signed-pay/lib.js';
import { answerWalletQuestion } from './modules/signed-pay/wallet.js';
import { matchWalletQuestion, QUESTION_LIMIT } from './modules/signed-pay/wallet-questions.js';

const walletFiles = path.join(ROOT, 'modules', 'signed-pay', 'public');
const walletStandard = fileURLToPath(new URL('./wallets.js', import.meta.resolve('@wallet-standard/app')));
const publishedSplit = {
  invoiceId: 'HB-0445',
  signature: 'hvC3pwyHJQCUBChoPFju8BEr9zfsJpAgX78SKWo1m3kTe7SCiTwzVkxaGKzYnHjkdzspPARxWhxydoK4WWQze8A',
  accounts: {
    payer: '9LjocPWN78ZkgTZNnL5XegVPiKU6VqAdZm25eVLBTXhV',
    vault: 'CagPdVBmZDtrYoJ9X5MkpAeehRhHiQQSU7fveQ4h3Mfw',
    mint: '6LSHPsMDxvHafLg7ubaCiHe7iwuUiaCfA8LjJaHbwSt',
  },
};
const supplierMint = '7AwJT2yXNFEnNDxermQ41Nwhmf1tebwH98PLtKUw21eZ';
const amount = pence => `${(pence / 100).toFixed(2)} tGBP`;

export async function answerWorkspaceQuestion(question) {
  const suppliers = readSupplierData('data/inbox.json', []).map(({ invoice }) => ({ ...invoice, kind: 'supplier' }));
  const contractors = [...new Map(readJson('data/run.json', []).map(({ invoice }) => [invoice.invoiceId, {
    invoiceId: invoice.invoiceId, supplier: invoice.subcontractor, kind: 'contractor',
  }])).values()];
  const query = matchWalletQuestion(question, [...suppliers, ...contractors]);
  if (!query) return { answer: 'Ask about a supplier, a contractor, an invoice such as HB-0445 or BE-4371, or the latest payment.', payments: [] };

  const intents = readJson('data/intents.json', {});
  const splitCandidates = query.matches.filter(record => record.kind === 'contractor').flatMap(record => {
    const current = intents[record.invoiceId];
    if (current?.signature && current.status !== 'failed') return [{ ...record, signature: current.signature }];
    if (record.invoiceId === publishedSplit.invoiceId) return [{ ...record, ...publishedSplit }];
    return [];
  });
  const supplierCandidates = query.matches.filter(record => record.kind === 'supplier');
  const supplierPayments = supplierCandidates.length ? answerWalletQuestion(question, {
    invoices: supplierCandidates,
    mint: readSupplierData('data/config.json', null)?.mint ?? supplierMint,
  }) : { payments: [] };
  const splitPayments = Promise.all(splitCandidates.map(async ({ signature, accounts, supplier, invoiceId }) => {
    const verified = await verifyReceipt(signature, accounts);
    const { value: [status] } = await conn.getSignatureStatuses([signature], { searchTransactionHistory: true });
    console.log('DEBUG verify', JSON.stringify({ ok: verified.ok, failed: verified.checks.filter(c => !c.ok), receipt: verified.receipt?.invoiceId, invoiceId, status }));
    if (!verified.ok || verified.receipt.invoiceId !== invoiceId) return null;
    if (!status || status.err || !['confirmed', 'finalized'].includes(status.confirmationStatus)) return null;
    const { memo, split } = verified.receipt;
    return { invoiceId, supplier, memo, amountPence: split.gross, netPence: split.net, taxPence: split.tax,
      blockTime: verified.blockTime, status: status.confirmationStatus, explorer: verified.explorer };
  }));
  const [supplierResult, splitResult] = await Promise.all([supplierPayments, splitPayments]);
  console.log('DEBUG receipts', JSON.stringify({ matches: query.matches, splitCandidates, splitResult }));
  const payments = [...supplierResult.payments, ...splitResult.filter(Boolean)]
    .sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
  if (!payments.length) return { answer: 'No verified Solana devnet payment matches that question.', payments };
  if (!query.latest && payments.length > 1) {
    return { answer: `Found ${payments.length} verified payments across supplier invoices and contractor payouts.`, payments };
  }
  const [payment] = payments;
  const splitText = payment.netPence == null ? `${amount(payment.amountPence)} to ${payment.supplier}`
    : `${amount(payment.netPence)} to ${payment.supplier} and ${amount(payment.taxPence)} to the CIS vault`;
  return { answer: `${query.latest ? 'Latest payment. ' : ''}${payment.invoiceId} settled on Solana devnet. ${splitText}.`, payments: [payment] };
}

export const receipts = express.Router();
receipts.get('/', (_req, res) => res.sendFile(path.join(walletFiles, 'wallet.html')));
receipts.get('/wallet-assets/wallet-standard.js', (_req, res) => res.sendFile(walletStandard));
receipts.use('/wallet-assets', express.static(path.join(walletFiles, 'wallet-assets')));
receipts.get('/api/wallet/ask', async (req, res) => {
  const question = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!question || question.length > QUESTION_LIMIT) return res.status(400).json({ error: `Enter a payment question of 1 to ${QUESTION_LIMIT} characters.` });
  res.set('Cache-Control', 'no-store');
  try { res.json(await answerWorkspaceQuestion(question)); }
  catch (error) {
    console.error('Workspace receipt check failed:', error.message);
    res.status(503).json({ error: 'Could not verify receipts on Solana devnet. Try again in a moment.' });
  }
});
