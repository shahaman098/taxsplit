import {
  Connection, Keypair, PublicKey, Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from '@solana/spl-token';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));
export const RPC = process.env.RPC_URL || 'https://api.devnet.solana.com';
export const conn = new Connection(RPC, 'confirmed');
export const MEMO_PROGRAM = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
export const DECIMALS = 2;
export const explorer = (sig) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

const p = (...x) => path.join(ROOT, ...x);
export const readJson = (f, d) => (fs.existsSync(p(f)) ? JSON.parse(fs.readFileSync(p(f), 'utf8')) : d);
export const writeJson = (f, v) => fs.writeFileSync(p(f), JSON.stringify(v, null, 2));
export const keypair = (name) =>
  Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p('keys', `${name}.json`), 'utf8'))));

// Fields the supplier signs. Order is fixed so the same invoice always gives the same bytes.
const SIGNED_FIELDS = ['invoiceId', 'supplier', 'customer', 'description', 'netPence', 'vatPence', 'totalPence', 'currency', 'issued', 'due', 'payTo'];
export const canonical = (inv) => JSON.stringify(SIGNED_FIELDS.map((k) => [k, inv[k] ?? null]));
export const invoiceHash = (inv) => crypto.createHash('sha256').update(canonical(inv)).digest('hex');
export const paymentRef = (inv) => `SIGNEDPAY v1 ${inv.invoiceId} ${invoiceHash(inv).slice(0, 16)}`;

export function signInvoice(inv, signerKp) {
  const sig = nacl.sign.detached(Buffer.from(canonical(inv)), signerKp.secretKey);
  return { ...inv, signer: signerKp.publicKey.toBase58(), signature: bs58.encode(sig) };
}

export function signRotation(rot, signerKp) {
  const msg = JSON.stringify(['ROTATE', rot.supplier, rot.newPayTo, rot.effective]);
  return { ...rot, signer: signerKp.publicKey.toBase58(), signature: bs58.encode(nacl.sign.detached(Buffer.from(msg), signerKp.secretKey)) };
}

const sigValid = (msg, signature, signer) => {
  try {
    return nacl.sign.detached.verify(Buffer.from(msg), bs58.decode(signature), new PublicKey(signer).toBytes());
  } catch { return false; }
};

const gbp = (pence) => `£${(Number(pence) / 100).toFixed(2)}`;

// Returns every check with its evidence. Payment is allowed only when all pass.
export async function verifyInvoice(inv, { checkChain = true, from, secondApproval = null } = {}) {
  const registry = readJson('data/registry.json', {});
  const rotations = readJson('data/rotations.json', []);
  const checks = [];
  const add = (id, ok, label, detail) => checks.push({ id, ok, label, detail });

  const known = registry[inv.supplier];
  add('known-supplier', !!known, 'Supplier is on file',
    known ? `${inv.supplier} registered ${known.registered}: key ${short(known.key)} (${known.howVerified})`
          : `No key on file for "${inv.supplier}". Confirm by phone before paying.`);

  const hasSig = !!(inv.signature && inv.signer);
  const sigOk = hasSig && sigValid(canonical(inv), inv.signature, inv.signer);
  add('signature', sigOk, 'Signature matches the invoice',
    !hasSig ? 'Invoice is not signed.' : sigOk ? 'Every signed field is unchanged since the supplier signed it.'
      : 'Signature does not match: a signed field (amount, bank details or reference) was changed after signing.');

  const signerOk = !!known && inv.signer === known.key;
  add('signer', signerOk, "Signed by the supplier's own key",
    !known ? 'No key on file to compare.' : signerOk ? `Signer ${short(inv.signer)} is ${inv.supplier}'s registered key.`
      : `Signed by ${short(inv.signer || 'nobody')}, not ${inv.supplier}'s key ${short(known.key)}. Whoever sent this does not hold ${inv.supplier}'s key.`);

  let payToOk = false; let payToDetail = '';
  if (known) {
    const current = currentPayTo(inv.supplier, known, rotations);
    payToOk = inv.payTo === current.address;
    payToDetail = payToOk ? `Pays to ${short(inv.payTo)}, the address ${current.why}.`
      : `Asks for payment to ${short(inv.payTo)}, but ${inv.supplier}'s address on file is ${short(current.address)}. A change of payment details needs a rotation signed by the old key, and there is none.`;
  } else payToDetail = 'No address on file to compare.';
  add('pay-to', payToOk, 'Payment address is the one on file', payToDetail);

  add('arithmetic', Number(inv.netPence) + Number(inv.vatPence) === Number(inv.totalPence), 'Net + VAT = total',
    `${gbp(inv.netPence)} + ${gbp(inv.vatPence)} = ${gbp(Number(inv.netPence) + Number(inv.vatPence))} (invoice says ${gbp(inv.totalPence)})`);

  // Sender check (the ChainMix idea): the email must come from the supplier's known domain.
  if (from !== undefined) {
    const domain = String(from).split('@')[1]?.toLowerCase() || '';
    const want = known?.emailDomain || '';
    const squash = (d) => d.replace(/[^a-z0-9]/g, '');
    const lookAlike = !!want && domain !== want && squash(domain) === squash(want);
    add('sender', !!want && domain === want, 'Sent from the supplier\'s usual email domain',
      !want ? 'No email domain on file.' : domain === want ? `${domain} matches ${known.emailSource}.`
        : lookAlike ? `${domain} is a look-alike of ${want}, the domain on Brewline's genuine emails (${known.emailSource}).`
          : `${domain} is not ${want}, the domain on file (${known.emailSource}).`);
  }

  // Payment history from the client's own bank files (Keane & Keith pack), with file and row.
  const history = readJson('data/history.json', {})[inv.supplier] || [];
  const paidByBank = history.find((h) => h.description.includes(inv.invoiceId));
  add('not-paid-bank', !paidByBank, 'Not already paid by bank transfer',
    paidByBank ? `${inv.invoiceId} was already paid ${gbp(Math.round(-paidByBank.amount * 100))} on ${paidByBank.date}: ${paidByBank.file}, row ${paidByBank.row}. A second request for a paid invoice is a classic scam sign.`
      : `No bank payment referencing ${inv.invoiceId} in ${history.length} past payments to ${inv.supplier}.`);

  // Hard limit (the Mastercard idea): anything above the largest amount ever paid this supplier needs a second person.
  if (history.length) {
    const largest = history.reduce((a, h) => (-h.amount > -a.amount ? h : a));
    const limitPence = Math.round(-largest.amount * 100);
    const within = Number(inv.totalPence) <= limitPence;
    add('limit', within || secondApproval, 'Within the usual amount for this supplier',
      within ? `${gbp(inv.totalPence)} is within the largest past payment, ${gbp(limitPence)} on ${largest.date} (${largest.file}, row ${largest.row}).`
        : secondApproval ? `${gbp(inv.totalPence)} is above the largest past payment (${gbp(limitPence)}). Second approval recorded: ${secondApproval}.`
          : `${gbp(inv.totalPence)} is above the largest amount ever paid to ${inv.supplier} (${gbp(limitPence)} on ${largest.date}, ${largest.file} row ${largest.row}). Needs a second approver.`);
    if (!within && !secondApproval) checks.at(-1).needsSecond = true;
  }

  if (checkChain) {
    const prior = await findPriorPayment(inv);
    add('not-paid', !prior, 'Not already paid on Solana',
      prior ? `Already paid on devnet: ${prior.signature}` : 'No earlier payment with this reference found on devnet or in the local log.');
    if (prior) checks.at(-1).explorer = explorer(prior.signature);
  }
  return { ok: checks.every((c) => c.ok), checks, ref: paymentRef(inv), hash: invoiceHash(inv) };
}

function currentPayTo(supplier, known, rotations) {
  let address = known.payTo; let why = `registered on ${known.registered}`;
  for (const r of rotations.filter((x) => x.supplier === supplier)) {
    const msg = JSON.stringify(['ROTATE', r.supplier, r.newPayTo, r.effective]);
    if (r.signer === known.key && sigValid(msg, r.signature, r.signer)) {
      address = r.newPayTo; why = `changed on ${r.effective} by a request signed with ${supplier}'s key`;
    }
  }
  return { address, why };
}

export const short = (k) => (k && k.length > 12 ? `${k.slice(0, 4)}…${k.slice(-4)}` : k);

// Idempotency: the payment reference is derived from the signed invoice, so a retry or a
// resubmitted copy maps to the same reference. Check the local intent log, then the chain.
export async function findPriorPayment(inv) {
  const ref = paymentRef(inv);
  const intents = readJson('data/intents.json', {});
  const local = intents[inv.invoiceId];
  if (local?.signature && local.status !== 'failed') return local;
  const cfg = readJson('data/config.json', null);
  if (!cfg) return null;
  try {
    const payeeAta = getAssociatedTokenAddressSync(new PublicKey(cfg.mint), new PublicKey(inv.payTo));
    const sigs = await conn.getSignaturesForAddress(payeeAta, { limit: 100 });
    const hit = sigs.find((s) => !s.err && s.memo && s.memo.includes(`SIGNEDPAY v1 ${inv.invoiceId} `));
    return hit ? { signature: hit.signature, status: hit.confirmationStatus } : null;
  } catch { return null; }
}

export async function payInvoice(inv, opts = {}) {
  const cfg = readJson('data/config.json', null);
  if (!cfg) throw new Error('Run npm run setup first: no devnet mint configured.');
  const v = await verifyInvoice(inv, opts);
  if (!v.ok) {
    const failed = v.checks.filter((c) => !c.ok).map((c) => c.label).join('; ');
    const e = new Error(`Blocked: ${failed}`); e.verification = v; throw e;
  }
  const intents = readJson('data/intents.json', {});
  if (intents[inv.invoiceId]?.status === 'sending') {
    throw new Error('A payment for this invoice is already in flight. Check its status before retrying.');
  }
  const payer = keypair('payer');
  const mint = new PublicKey(cfg.mint);
  const payee = new PublicKey(inv.payTo);
  const fromAta = getAssociatedTokenAddressSync(mint, payer.publicKey);
  const toAta = getAssociatedTokenAddressSync(mint, payee);
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, toAta, payee, mint),
    createTransferCheckedInstruction(fromAta, mint, toAta, payer.publicKey, BigInt(inv.totalPence), DECIMALS),
    new TransactionInstruction({ keys: [], programId: MEMO_PROGRAM, data: Buffer.from(v.ref) }),
  );
  intents[inv.invoiceId] = { status: 'sending', ref: v.ref, at: new Date().toISOString() };
  writeJson('data/intents.json', intents);
  try {
    const signature = await sendAndConfirmTransaction(conn, tx, [payer], { commitment: 'confirmed' });
    intents[inv.invoiceId] = { status: 'confirmed', signature, ref: v.ref, at: new Date().toISOString() };
    writeJson('data/intents.json', intents);
    return { signature, explorer: explorer(signature), ref: v.ref };
  } catch (e) {
    // Outcome unknown is not the same as failed: look for the reference on chain before allowing a retry.
    const prior = await findPriorPayment({ ...inv });
    intents[inv.invoiceId] = prior?.signature
      ? { status: 'confirmed', signature: prior.signature, ref: v.ref, at: new Date().toISOString() }
      : { status: 'failed', error: e.message, ref: v.ref, at: new Date().toISOString() };
    writeJson('data/intents.json', intents);
    if (prior?.signature) return { signature: prior.signature, explorer: explorer(prior.signature), ref: v.ref };
    throw e;
  }
}

export async function txStatus(signature) {
  const { value } = await conn.getSignatureStatuses([signature], { searchTransactionHistory: true });
  return value[0]?.confirmationStatus || 'unknown';
}
