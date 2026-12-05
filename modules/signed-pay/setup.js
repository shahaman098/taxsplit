// One-off devnet setup: creates a test pound token (tGBP), funds the payer, registers suppliers,
// and writes the demo inbox of invoices. Needs devnet SOL on the payer wallet for fees.
import { LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token';
import { Keypair } from '@solana/web3.js';
import fs from 'fs';
import path from 'path';
import { conn, keypair, readJson, writeJson, signInvoice, ROOT, DECIMALS } from './lib.js';

fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'keys'), { recursive: true });
for (const n of ['payer', 'brewline', 'pressmark', 'scammer']) {
  const f = path.join(ROOT, 'keys', `${n}.json`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
}
const payer = keypair('payer');
const brewline = keypair('brewline');
const pressmark = keypair('pressmark');
const scammer = keypair('scammer');

// Suppliers are registered once, when their key is confirmed out of band (a phone call to a known number).
// Email domains come from the supplier's genuine emails in the Keane & Keith pack.
writeJson('data/registry.json', {
  'Brewline Equipment Ltd': { key: brewline.publicKey.toBase58(), payTo: brewline.publicKey.toBase58(), registered: '2026-03-02', howVerified: 'key confirmed by phone, 020 7946 0455',
    emailDomain: 'brewlineequipment.test', emailSource: 'clients/larkhall/email/2026-11-16_1405_brewline_be4289.eml' },
  'Pressmark Packaging Ltd': { key: pressmark.publicKey.toBase58(), payTo: pressmark.publicKey.toBase58(), registered: '2026-01-14', howVerified: 'key confirmed by phone, 020 7946 0318',
    emailDomain: 'pressmark.test', emailSource: 'staged (no Pressmark email in the pack)' },
});
if (!fs.existsSync(path.join(ROOT, 'data/rotations.json'))) writeJson('data/rotations.json', []);

// Larkhall's real payment history to each supplier, from the pack's parsed bank lines (file and row kept).
const PACK_LINES = path.join(ROOT, '..', 'data', 'pack', 'starter', 'data', 'bank_lines.jsonl');
let history = {};
if (fs.existsSync(PACK_LINES)) {
  for (const line of fs.readFileSync(PACK_LINES, 'utf8').split('\n').filter(Boolean)) {
    const r = JSON.parse(line);
    if (r.client !== 'larkhall' || !['Brewline Equipment Ltd', 'Pressmark Packaging Ltd'].includes(r.counterparty) || r.amount >= 0) continue;
    (history[r.counterparty] ||= []).push({ date: r.date, amount: r.amount, description: r.description, file: r.source.file, row: r.source.row, id: r.id });
  }
  writeJson('data/history.json', history);
} else {
  history = readJson('data/history.json', {});
  console.log('Keane & Keith pack not found; using the committed data/history.json.');
}

const base = { supplier: 'Brewline Equipment Ltd', customer: 'Larkhall Coffee Roasters Ltd', currency: 'tGBP', payTo: brewline.publicKey.toBase58() };
// December's routine service visit: same £228 as BE-3961, BE-3971 and BE-3981 in the bank history. Staged, not in the pack.
const be4371 = signInvoice({ ...base, invoiceId: 'BE-4371', description: 'Monthly roaster and grinder service (December)', netPence: 19000, vatPence: 3800, totalPence: 22800, issued: '2026-12-01', due: '2026-12-15' }, brewline);
// BE-4289 is the real invoice in the pack (firm/inbox/20261116-1405-184-supplier-copy.eml), already paid by bank on 27 Nov.
const be4289 = { ...base, invoiceId: 'BE-4289', description: 'Roastery grinder burr alignment and cafe espresso machine call-out', netPence: 26500, vatPence: 5300, totalPence: 31800, issued: '2026-11-16', due: '2026-11-30' };
const be4289genuine = signInvoice(be4289, brewline);
const redirected = signInvoice({ ...be4289, payTo: scammer.publicKey.toBase58() }, scammer);
const tampered = { ...be4371, payTo: scammer.publicKey.toBase58() };
// A genuine but unusually large invoice: above the largest payment ever made to Brewline (£4,800, BE-4102).
const be4402 = signInvoice({ ...base, invoiceId: 'BE-4402', description: 'Replacement roaster drum and burner assembly, fitted', netPence: 540000, vatPence: 108000, totalPence: 648000, issued: '2026-12-03', due: '2026-12-31' }, brewline);
// Pressmark: same £1,092.00 as its regular invoices in the bank history (e.g. PM-2026-0912).
const pm = signInvoice({ supplier: 'Pressmark Packaging Ltd', customer: 'Larkhall Coffee Roasters Ltd', currency: 'tGBP', payTo: pressmark.publicKey.toBase58(),
  invoiceId: 'PM-2026-1201', description: '1kg one-way valve bags, kraft, 5,000 units', netPence: 91000, vatPence: 18200, totalPence: 109200, issued: '2026-12-01', due: '2026-12-31' }, pressmark);

writeJson('data/inbox.json', [
  { id: 'genuine', from: 'service@brewlineequipment.test', subject: 'Invoice BE-4371 - December service visit', received: '2026-12-01 09:30', source: 'Staged: matches the £228 monthly service in the bank history', invoice: be4371 },
  { id: 'redirected', from: 'accounts@brewline-equipment.test', subject: 'URGENT: Updated bank details - Invoice BE-4289', received: '2026-12-02 09:12', body: 'Please note our bank details have changed. Kindly settle BE-4289 to our new account today to avoid a late fee.', source: 'Staged scam about the real invoice BE-4289', bankCheck: "Confirmation of Payee would return a match, because the account is held in Brewline's name. It checks the name on the account, not the invoice, the signature, or who asked for the money.", invoice: redirected },
  { id: 'tampered', from: 'service@brewlineequipment.test', subject: 'Fwd: Invoice BE-4371 (corrected)', received: '2026-12-02 16:40', body: 'Corrected copy attached.', source: "Staged: Brewline's real signature, payment address edited in transit", invoice: tampered },
  { id: 'paid-already', from: 'service@brewlineequipment.test', subject: 'Reminder: Invoice BE-4289', received: '2026-12-03 10:05', source: 'Keane & Keith pack: firm/inbox/20261116-1405-184-supplier-copy.eml (resent as a reminder)', invoice: be4289genuine },
  { id: 'large', from: 'service@brewlineequipment.test', subject: 'Invoice BE-4402 - roaster drum replacement', received: '2026-12-03 14:20', source: 'Staged: genuine supplier, unusually large amount', invoice: be4402 },
  { id: 'pressmark', from: 'billing@pressmark.test', subject: 'Invoice PM-2026-1201 valve bags', received: '2026-12-01 11:02', source: 'Staged: matches the £1,092 Pressmark payments in the bank history', invoice: pm },
]);

const bal = await conn.getBalance(payer.publicKey);
console.log(`Payer ${payer.publicKey.toBase58()} has ${bal / LAMPORTS_PER_SOL} devnet SOL`);
if (bal < 0.02 * LAMPORTS_PER_SOL) {
  console.log('Not enough devnet SOL for fees. Fund the payer at https://faucet.solana.com (devnet), then run npm run setup again.');
  process.exit(0);
}

let cfg = readJson('data/config.json', null);
if (!cfg) {
  const mint = await createMint(conn, payer, payer.publicKey, null, DECIMALS);
  cfg = { mint: mint.toBase58(), symbol: 'tGBP', note: 'Test pound token on devnet, minted by this demo. Not real money.' };
  writeJson('data/config.json', cfg);
  console.log('Created tGBP mint', cfg.mint);
}
const { PublicKey } = await import('@solana/web3.js');
const ata = await getOrCreateAssociatedTokenAccount(conn, payer, new PublicKey(cfg.mint), payer.publicKey);
if (ata.amount < 100000n) {
  await mintTo(conn, payer, new PublicKey(cfg.mint), ata.address, payer, 1_000_000n);
  console.log('Minted 10,000.00 tGBP to the payer');
}
console.log('Setup done.');
