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
    const prior = await findPrior(inv);
    add('not-paid', !prior, 'Not already paid', prior ? `Already paid on devnet: ${prior.signature}` : 'No earlier payment for this invoice on devnet or in the local log.',
      prior ? { explorer: explorer(prior.signature) } : {});
  }
  const split = { ...s, labour: Number(inv.labourPence), materials: Number(inv.materialsPence), rate };
  return { ok: checks.every((c) => c.ok), checks, split, memo: memoFor(inv, split, rate) };
}

export async function findPrior(inv) {
  const local = readJson('data/intents.json', {})[inv.invoiceId];
  if (local?.signature && local.status !== 'failed' && (!local.payTo || local.payTo === inv.payTo)) return local;
  const cfg = readJson('data/config.json', null);
  const sub = readJson('data/subcontractors.json', {})[inv.subcontractor];
  if (!cfg || !sub) return null;
  try {
    const ata = getAssociatedTokenAddressSync(new PublicKey(cfg.mint), new PublicKey(sub.payTo));
    const sigs = await conn.getSignaturesForAddress(ata, { limit: 100 });
    const hit = sigs.find((x) => !x.err && x.memo && x.memo.includes(`TAXSPLIT v1 ${inv.invoiceId} `));
    return hit ? { signature: hit.signature, status: hit.confirmationStatus } : null;
  } catch { return null; }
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
