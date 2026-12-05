import {
  Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction,
} from '@solana/spl-token';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const conn = new Connection(process.env.RPC_URL || 'https://api.devnet.solana.com', 'confirmed');
export const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
export const DECIMALS = 2;
export const explorer = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
const p = (...x) => path.join(ROOT, ...x);
export const readJson = (f, d) => (fs.existsSync(p(f)) ? JSON.parse(fs.readFileSync(p(f), 'utf8')) : d);
export const writeJson = (f, v) => fs.writeFileSync(p(f), JSON.stringify(v, null, 2));
export const keypair = (n) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p('keys', `${n}.json`), 'utf8'))));
export const gbp = (pence) => `£${(Number(pence) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const short = (k) => (k && k.length > 12 ? `${k.slice(0, 4)}…${k.slice(-4)}` : k);

// CIS: tax is taken from labour only, never from materials, at the rate HMRC verified for this subcontractor.
// Integer pence only. Rates in whole percent (0, 20 or 30).
export function cisSplit(labourPence, materialsPence, ratePct) {
  const tax = Math.round((Number(labourPence) * ratePct) / 100);
  const gross = Number(labourPence) + Number(materialsPence);
  return { gross, tax, net: gross - tax };
}

const SIGNED = ['invoiceId', 'subcontractor', 'contractor', 'description', 'labourPence', 'materialsPence', 'issued', 'payTo'];
export const canonical = (inv) => JSON.stringify(SIGNED.map((k) => [k, inv[k] ?? null]));
export const invoiceHash = (inv) => crypto.createHash('sha256').update(canonical(inv)).digest('hex');
export function signInvoice(inv, kp) {
  return { ...inv, signer: kp.publicKey.toBase58(), signature: bs58.encode(nacl.sign.detached(Buffer.from(canonical(inv)), kp.secretKey)) };
}
const sigValid = (inv) => {
  try { return nacl.sign.detached.verify(Buffer.from(canonical(inv)), bs58.decode(inv.signature), new PublicKey(inv.signer).toBytes()); }
  catch { return false; }
};
export const memoFor = (inv, s, rate) =>
  `TAXSPLIT v1 ${inv.invoiceId} UTR ${inv.utr} labour ${s.labour} materials ${s.materials} CIS ${rate}% tax ${s.tax} net ${s.net} h ${invoiceHash(inv).slice(0, 12)}`;

// Every check carries its evidence. Payment runs only when all pass.
export async function checkPayment(item, { checkChain = true, secondApproval = null } = {}) {
  const inv = item.invoice;
  const subs = readJson('data/subcontractors.json', {});
  const sub = subs[inv.subcontractor];
  const checks = [];
  const add = (id, ok, label, detail, extra = {}) => checks.push({ id, ok, label, detail, ...extra });

  add('signature', !!inv.signature && sigValid(inv), 'Invoice signed and unchanged',
    !inv.signature ? 'Invoice is not signed.' : sigValid(inv) ? 'Labour, materials and pay-to address are exactly what the subcontractor signed.'
      : 'Signature does not match: something was changed after signing.');

  add('signer', !!sub && inv.signer === sub.key, "Signed by the subcontractor's own key",
    !sub ? `${inv.subcontractor} is not on file.` : inv.signer === sub.key ? `Signed by ${inv.subcontractor}'s registered key ${short(sub.key)}.`
      : `Signed by ${short(inv.signer)}, not ${inv.subcontractor}'s key ${short(sub.key)}. Whoever sent this does not hold ${inv.subcontractor}'s key.`);

  add('pay-to', !!sub && inv.payTo === sub.payTo, 'Net pay goes to the address on file',
    !sub ? 'No address on file.' : inv.payTo === sub.payTo ? `Pays ${short(inv.payTo)}, registered ${sub.registered}.`
      : `Asks for payment to ${short(inv.payTo)}, but ${inv.subcontractor}'s address on file is ${short(sub.payTo)}.`);

  const verified = sub?.verification;
  add('verified', !!verified?.number, 'Subcontractor verified with HMRC',
    verified?.number ? `${verified.number}: ${verified.rate}% (${verified.source}).`
      : `No HMRC verification on file. The law then requires 30%, which over-deducts if they are really registered at 20%. Verify before paying.`,
    verified?.number ? {} : { ask: `Verify ${inv.subcontractor} (UTR ${inv.utr}) with HMRC before paying.` });

  const rate = verified?.number ? verified.rate : 30;
  const s = cisSplit(inv.labourPence, inv.materialsPence, rate);
  const proposed = item.contractorRatePct;
  if (proposed !== undefined && proposed !== null) {
    const theirs = cisSplit(inv.labourPence, inv.materialsPence, proposed);
    add('rate', proposed === rate, "Contractor's payroll rate matches HMRC",
      proposed === rate ? `Payroll and HMRC agree: ${rate}%.`
        : `Payroll is set to ${proposed}%, but HMRC verified ${rate}% (${verified?.number}). Paying now would take ${gbp(theirs.tax - s.tax)} too much tax from ${inv.subcontractor}.`,
      proposed === rate ? {} : { ask: `Correct ${inv.subcontractor}'s rate in payroll to ${rate}%, or re-verify with HMRC if their status changed.` });
  }

  const basis = item.contractorBasis || 'labour';
  const onGross = cisSplit(Number(inv.labourPence) + Number(inv.materialsPence), 0, rate);
  add('materials', basis === 'labour', 'Tax on labour only, not materials',
    basis === 'labour' ? `CIS ${rate}% on labour ${gbp(inv.labourPence)} = ${gbp(s.tax)}. Materials ${gbp(inv.materialsPence)} carry no CIS.`
      : `Payroll would tax the whole ${gbp(Number(inv.labourPence) + Number(inv.materialsPence))}, including ${gbp(inv.materialsPence)} of materials: ${gbp(onGross.tax - s.tax)} too much. CIS applies to labour only.`,
    basis === 'labour' ? {} : { ask: 'Set payroll to deduct CIS from labour only.' });

  const largest = sub?.largestPaymentPence;
  if (largest) {
    const within = s.gross <= largest;
    add('limit', within || !!secondApproval, 'Within the usual amount',
      within ? `${gbp(s.gross)} is within the largest past payment to ${inv.subcontractor}, ${gbp(largest)} (${sub.largestSource}).`
        : secondApproval ? `${gbp(s.gross)} is above the usual maximum (${gbp(largest)}). Second approval: ${secondApproval}.`
          : `${gbp(s.gross)} is above the largest payment ever made to ${inv.subcontractor} (${gbp(largest)}, ${sub.largestSource}). Needs a second approver.`,
      within || secondApproval ? {} : { needsSecond: true });
  }

  if (checkChain) {
    try {
      const prior = await findPrior(inv);
      add('not-paid', !prior, 'Not already paid', prior ? `Already paid on devnet: ${prior.signature}` : 'No earlier payment found in the available history.',
        prior ? { explorer: explorer(prior.signature) } : {});
    } catch (error) {
      add('history', false, 'Payment history unavailable', error.message);
    }
  }
  const split = { ...s, labour: Number(inv.labourPence), materials: Number(inv.materialsPence), rate };
  return { ok: checks.every((c) => c.ok), checks, split, memo: memoFor(inv, split, rate) };
}

export async function findPrior(inv) {
  const local = readJson('data/intents.json', {})[inv.invoiceId];
  if (local?.signature && local.status !== 'failed' && (!local.payTo || local.payTo === inv.payTo)) return local;
  // A confirmed demo receipt is committed so a fresh clone shows the proof button without the payer's local history.
  const demo = readJson('data/demo-receipt.json', {})[inv.invoiceId];
  if (demo?.signature && (!demo.payTo || demo.payTo === inv.payTo)) return demo;
  const cfg = readJson('data/config.json', null);
  const sub = readJson('data/subcontractors.json', {})[inv.subcontractor];
  if (!cfg || !sub) return null;
  try {
    // Setup can create a new demo mint. The payer's history still contains the earlier receipt.
    const payer = keypair('payer').publicKey;
    const sigs = await conn.getSignaturesForAddress(payer, { limit: 100 });
    for (const hit of sigs.filter(x => !x.err && x.memo?.includes(`TAXSPLIT v1 ${inv.invoiceId} `))) {
      const receipt = await conn.getParsedTransaction(hit.signature, { maxSupportedTransactionVersion: 0 });
      if (!receipt?.meta) throw new Error('Receipt unavailable');
      if (!receipt.meta.err && receipt.transaction.message.accountKeys[0].pubkey.equals(payer)) {
        return { signature: hit.signature, status: hit.confirmationStatus };
      }
    }
    if (sigs.length === 100) throw new Error('Incomplete payer history');
    return null;
  } catch { throw new Error('Cannot verify earlier payments on devnet. Payment is on hold.'); }
}

// Read a confirmed payment back from devnet and recompute the split from the signed invoice.
// This is the proof a bookkeeper or judge can check without trusting the app that sent it.
const RECEIPT_RE = /^TAXSPLIT v1 (\S+) UTR (\S+) labour (\d+) materials (\d+) CIS (\d+)% tax (\d+) net (\d+) h ([0-9a-f]+)$/;

export async function verifyReceipt(signature, expectedAccounts) {
  const checks = [];
  const add = (id, ok, label, detail, extra = {}) => checks.push({ id, ok, label, detail, ...extra });
  let tx;
  try {
    tx = await conn.getParsedTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
  } catch (e) {
    throw new Error(`Could not read the transaction from devnet: ${e.message}`);
  }
  add('found', !!tx, 'Transaction found on devnet', tx ? 'The signature exists on devnet.' : 'No transaction found for that signature.');
  if (!tx) return { ok: false, checks, signature, explorer: explorer(signature) };
  add('success', !tx.meta?.err, 'Transaction succeeded', tx.meta?.err ? `On-chain error: ${JSON.stringify(tx.meta.err)}` : 'No on-chain error.');

  const memos = (tx.transaction.message.instructions || [])
    .filter((i) => i.program === 'spl-memo' || i.programId?.toBase58?.() === MEMO_PROGRAM.toBase58())
    .map((i) => (typeof i.parsed === 'string' ? i.parsed : i.parsed?.info))
    .filter((m) => typeof m === 'string');
  const memo = memos.find((m) => m.startsWith('TAXSPLIT v1 '));
  add('memo', !!memo, 'TaxSplit receipt is in the transaction', memo || 'No TaxSplit memo found.');
  if (!memo) return { ok: false, checks, signature, explorer: explorer(signature) };

  const m = memo.match(RECEIPT_RE);
  add('memo-format', !!m, 'Receipt fields are readable', m ? 'Invoice, split, and hash are present.' : 'Memo does not match the TaxSplit v1 format.');
  if (!m) return { ok: false, checks, signature, explorer: explorer(signature) };
  const [, invoiceId, utr, labour, materials, rate, tax, net, hash] = m;
  const item = readJson('data/run.json', []).find((x) => x.invoice?.invoiceId === invoiceId);
  add('invoice', !!item, 'Invoice is in the local record', item ? `Found ${invoiceId}.` : `No local invoice ${invoiceId}.`);
  if (!item) return { ok: false, checks, signature, explorer: explorer(signature) };

  const inv = item.invoice;
  const expected = cisSplit(inv.labourPence, inv.materialsPence, Number(rate));
  add('labour', Number(labour) === Number(inv.labourPence), 'Labour matches the signed invoice', `${gbp(labour)} on chain vs ${gbp(inv.labourPence)} on the invoice.`);
  add('materials', Number(materials) === Number(inv.materialsPence), 'Materials match the signed invoice', `${gbp(materials)} on chain vs ${gbp(inv.materialsPence)} on the invoice.`);
  add('tax', Number(tax) === expected.tax, 'CIS tax recomputes exactly', `${gbp(tax)} on chain vs ${gbp(expected.tax)} from ${rate}% of labour.`);
  add('net', Number(net) === expected.net, 'Net pay recomputes exactly', `${gbp(net)} on chain vs ${gbp(expected.net)} after tax.`);
  add('hash', invoiceHash(inv).startsWith(hash), 'Invoice hash matches the memo', `Memo hash ${hash} vs ${invoiceHash(inv).slice(0, 12)} from the signed invoice.`);

  const sub = readJson('data/subcontractors.json', {})[inv.subcontractor];
  const cfg = expectedAccounts ?? readJson('data/config.json', null);
  add('utr', utr === inv.utr, 'UTR matches the invoice', utr === inv.utr ? `UTR ${utr}.` : `Memo UTR ${utr} vs invoice ${inv.utr}.`);
  add('rate', Number(rate) === Number(sub?.verification?.rate), 'CIS rate matches the HMRC verification', `${rate}% in the memo vs ${sub?.verification?.rate ?? 'no verified rate'}% on file.`);
  add('address', inv.payTo === sub?.payTo, 'Payee is the address on file', inv.payTo === sub?.payTo ? `Pays ${short(inv.payTo)}.` : `Invoice asks for ${short(inv.payTo)}; file has ${short(sub?.payTo)}.`);

  const pre = tx.meta?.preTokenBalances || [];
  const post = tx.meta?.postTokenBalances || [];
  const deltas = post.map((p) => {
    const before = pre.find((x) => x.accountIndex === p.accountIndex);
    const delta = BigInt(p.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount || '0');
    return { mint: p.mint, owner: p.owner, delta };
  }).filter((x) => x.delta !== 0n);
  const mintDeltas = deltas.filter((d) => !cfg?.mint || d.mint === cfg.mint);
  if (expectedAccounts) console.log('DEBUG receipt', String(cfg.mint), String(sub?.payTo), deltas.map((d) => `${d.mint}:${d.owner}:${d.delta}`).join('|'), mintDeltas.length);
  const netLeg = mintDeltas.find((d) => d.owner === sub?.payTo && d.delta === BigInt(expected.net));
  const taxLeg = mintDeltas.find((d) => d.owner === cfg?.vault && d.delta === BigInt(expected.tax));
  if (expectedAccounts?.payer) {
    const payer = tx.transaction.message.accountKeys[0];
    add('payer', payer?.signer && payer.pubkey.toBase58() === expectedAccounts.payer, 'Expected payer signed the transaction', `The expected payer is ${short(expectedAccounts.payer)}.`);
  }
  add('net-leg', !!netLeg, 'Net pay reached the subcontractor', netLeg ? `${gbp(expected.net)} to ${short(netLeg.owner)}.` : `No +${gbp(expected.net)} transfer to ${short(sub?.payTo)}.`);
  add('tax-leg', !!taxLeg, 'CIS tax reached the tax vault', taxLeg ? `${gbp(expected.tax)} to ${short(taxLeg.owner)}.` : `No +${gbp(expected.tax)} transfer to ${short(cfg?.vault)}.`);

  return {
    ok: checks.every((c) => c.ok),
    checks,
    signature,
    explorer: explorer(signature),
    blockTime: tx.blockTime,
    receipt: {
      invoiceId,
      utr,
      memo,
      mint: post[0]?.mint || netLeg?.mint || null,
      split: expected,
      transfers: deltas.map((d) => ({ owner: d.owner, mint: d.mint, direction: d.delta < 0n ? 'out' : 'in', amount: gbp(d.delta < 0n ? -d.delta : d.delta) })),
    },
  };
}

// The split itself: both token accounts (created if missing), net, tax and the receipt memo.
export function splitTransaction(payer, mint, subOwner, vault, split, memo) {
  const from = getAssociatedTokenAddressSync(mint, payer);
  const toSub = getAssociatedTokenAddressSync(mint, subOwner);
  const toVault = getAssociatedTokenAddressSync(mint, vault);
  return new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer, toSub, subOwner, mint),
    createAssociatedTokenAccountIdempotentInstruction(payer, toVault, vault, mint),
    createTransferCheckedInstruction(from, mint, toSub, payer, BigInt(split.net), DECIMALS),
    createTransferCheckedInstruction(from, mint, toVault, payer, BigInt(split.tax), DECIMALS),
    new TransactionInstruction({ keys: [], programId: MEMO_PROGRAM, data: Buffer.from(memo) }),
  );
}

// One transaction: net to the subcontractor, tax to the CIS vault and a receipt memo (token accounts created if missing).
// Solana executes all of them or none of them.
export async function pay(item, opts = {}) {
  const cfg = readJson('data/config.json', null);
  if (!cfg) throw new Error('Run npm run setup first: no devnet token configured.');
  const v = await checkPayment(item, opts);
  if (!v.ok) { const e = new Error(`Blocked: ${v.checks.filter((c) => !c.ok).map((c) => c.label).join('; ')}`); e.check = v; throw e; }
  const intents = readJson('data/intents.json', {});
  const id = item.invoice.invoiceId;
  if (intents[id]?.status === 'sending') throw new Error('A payment for this invoice is already in flight. Check its status before retrying.');
  const payer = keypair('payer');
  const mint = new PublicKey(cfg.mint);
  const sub = readJson('data/subcontractors.json', {})[item.invoice.subcontractor];
  const vault = new PublicKey(cfg.vault);
  const tx = splitTransaction(payer.publicKey, mint, new PublicKey(sub.payTo), vault, v.split, v.memo);
  intents[id] = { status: 'sending', at: new Date().toISOString() };
  writeJson('data/intents.json', intents);
  try {
    const signature = await sendAndConfirmTransaction(conn, tx, [payer], { commitment: 'confirmed' });
    intents[id] = { status: 'confirmed', signature, payTo: item.invoice.payTo, split: v.split, at: new Date().toISOString() };
    writeJson('data/intents.json', intents);
    return { signature, explorer: explorer(signature), split: v.split, memo: v.memo };
  } catch (e) {
    // Unknown is not failed: look for the memo on chain before allowing a retry.
    const prior = await findPrior(item.invoice);
    intents[id] = prior?.signature ? { status: 'confirmed', signature: prior.signature, payTo: item.invoice.payTo, split: v.split, at: new Date().toISOString() }
      : { status: 'failed', error: e.message, at: new Date().toISOString() };
    writeJson('data/intents.json', intents);
    if (prior?.signature) return { signature: prior.signature, explorer: explorer(prior.signature), split: v.split, memo: v.memo };
    throw e;
  }
}

export async function txStatus(sig) {
  const { value } = await conn.getSignatureStatuses([sig], { searchTransactionHistory: true });
  return value[0]?.confirmationStatus || 'unknown';
}

// Replay: what TaxSplit would have paid on Sam's real contractor payments, against what actually reached his bank.
export function replay() {
  return readJson('data/replay.json', []).map((r) => {
    const s = cisSplit(r.labourPence, r.materialsPence, r.verifiedRate);
    const actualTax = r.grossPence - r.receivedPence;
    return { ...r, correctTax: s.tax, correctNet: s.net, actualTax, overPence: actualTax - s.tax,
      actualRateOnLabour: Math.round((actualTax / r.labourPence) * 1000) / 10 };
  });
}

// Writes a confirmed payment into the README, whether it currently shows a placeholder or "not yet sent".
export function stampReadme(text, { url, vault, mint }) {
  return text
    .replace(/^- Split payment for HB-0445:.*$/m, `- Split payment for HB-0445: [confirmed devnet transaction](${url}) (two transfers, 1,250.00 and 290.00 tGBP, plus the memo)`)
    .replace(/CIS vault: (_address_|`\w+`)/, `CIS vault: \`${vault}\``)
    .replace(/tGBP mint: (_address_|not yet created|`\w+`)/, `tGBP mint: \`${mint}\``)
    .replace(/^\| Devnet transfers.*$/m, '| Devnet transfers, memo, explorer links, duplicate search on chain | **Real** (Solana devnet) |');
}
