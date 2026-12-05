// Devnet setup and demo data. Every real figure cites its file in the Keane & Keith pack (CC BY 4.0, Alfrd).
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from '@solana/spl-token';
import fs from 'fs';
import path from 'path';
import { conn, keypair, readJson, writeJson, signInvoice, ROOT, DECIMALS } from './lib.js';

for (const n of ['payer', 'sam', 'dan', 'vault', 'scammer']) {
  const f = path.join(ROOT, 'keys', `${n}.json`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(Array.from(Keypair.generate().secretKey)), { mode: 0o600 });
}
const [payer, sam, dan, vault, scammer] = ['payer', 'sam', 'dan', 'vault', 'scammer'].map(keypair);

writeJson('data/subcontractors.json', {
  'Sam Hughes (Hughes Build & Renovate)': {
    utr: '9001234587', key: sam.publicKey.toBase58(), payTo: sam.publicKey.toBase58(), registered: '2026-03-02 (key confirmed by phone)',
    verification: { number: 'V9012345001', rate: 20, source: 'HMRC letter 14 Mar 2022 (clients/hughes/PROFILE.md); same number on Brixmoor CIS statements, clients/hughes/cis/Brixmoor_CIS_2026-10-05.pdf' },
    largestPaymentPence: 160000, largestSource: 'HB-0425, clients/hughes/sales-invoices/HB-0425.pdf',
  },
  'Dan Okafor (Okafor Plastering)': {
    utr: '9001877612', key: dan.publicKey.toBase58(), payTo: dan.publicKey.toBase58(), registered: '2026-12-01 (staged)',
    verification: null, largestPaymentPence: 150000, largestSource: 'staged',
  },
});

// Sam's real contractor payments, Sep to Nov 2026. Labour and materials from his invoice PDFs; money received from his bank files.
const S = 'Sam Hughes (Hughes Build & Renovate)';
writeJson('data/replay.json', [
  { invoiceId: 'HB-0412', contractor: 'Brixmoor', labourPence: 135000, materialsPence: 0, grossPence: 135000, receivedPence: 108000, verifiedRate: 20, bank: 'clients/hughes/bank/transactions-2026-09.json, row 9' },
  { invoiceId: 'HB-0416', contractor: 'Brixmoor', labourPence: 145000, materialsPence: 12000, grossPence: 157000, receivedPence: 128000, verifiedRate: 20, bank: 'clients/hughes/bank/transactions-2026-09.json, row 41' },
  { invoiceId: 'HB-0414', contractor: 'Calloway & Pike', labourPence: 185000, materialsPence: 68000, grossPence: 253000, receivedPence: 202400, verifiedRate: 20, bank: 'clients/hughes/bank/transactions-2026-09.json, row 51 (£2,530.00 received includes £506.00 VAT, per clients/hughes/cis/Calloway_Pike_CIS_2026-10-05.pdf)' },
  { invoiceId: 'HB-0420', contractor: 'Brixmoor', labourPence: 140000, materialsPence: 0, grossPence: 140000, receivedPence: 112000, verifiedRate: 20, bank: 'this-week/hughes/bank/Statement_2026-09-01_2026-11-30.csv, row 13' },
  { invoiceId: 'HB-0425', contractor: 'Brixmoor', labourPence: 150000, materialsPence: 10000, grossPence: 160000, receivedPence: 115000, verifiedRate: 20, bank: 'this-week/hughes/bank/Statement_2026-09-01_2026-11-30.csv, row 17' },
  { invoiceId: 'HB-0430', contractor: 'Brixmoor', labourPence: 142000, materialsPence: 0, grossPence: 142000, receivedPence: 99400, verifiedRate: 20, bank: 'this-week/hughes/bank/Statement_2026-09-01_2026-11-30.csv, row 23' },
  { invoiceId: 'HB-0435', contractor: 'Brixmoor', labourPence: 148000, materialsPence: 8000, grossPence: 156000, receivedPence: 111600, verifiedRate: 20, bank: 'this-week/hughes/bank/Statement_2026-09-01_2026-11-30.csv, row 30' },
  { invoiceId: 'HB-0440', contractor: 'Brixmoor', labourPence: 138000, materialsPence: 0, grossPence: 138000, receivedPence: 96600, verifiedRate: 20, bank: 'this-week/hughes/bank/Statement_2026-09-01_2026-11-30.csv, row 35' },
]);

const samBase = { subcontractor: S, utr: '9001234587', contractor: 'Brixmoor Developments Ltd', payTo: sam.publicKey.toBase58() };
const hb0445 = signInvoice({ ...samBase, invoiceId: 'HB-0445', description: 'Purley Way conversion, Plot 6 second-fix carpentry', labourPence: 145000, materialsPence: 9000, issued: '2026-12-04' }, sam);
const hb0446 = signInvoice({ ...samBase, invoiceId: 'HB-0446', description: 'Purley Way conversion, communal stair rebuild', labourPence: 360000, materialsPence: 30000, issued: '2026-12-04' }, sam);
const scam = signInvoice({ ...samBase, invoiceId: 'HB-0445', description: 'Purley Way conversion, Plot 6 second-fix carpentry', labourPence: 145000, materialsPence: 9000, issued: '2026-12-04', payTo: scammer.publicKey.toBase58() }, scammer);
const dan1 = signInvoice({ subcontractor: 'Dan Okafor (Okafor Plastering)', utr: '9001877612', contractor: 'Brixmoor Developments Ltd', payTo: dan.publicKey.toBase58(), invoiceId: 'OP-0107', description: 'Plot 6 skim and plaster', labourPence: 98000, materialsPence: 14000, issued: '2026-12-03' }, dan);

writeJson('data/run.json', [
  { id: 'sam', title: 'Sam Hughes · HB-0445', note: "Brixmoor's payroll still has Sam on 30%, as on his Oct–Nov payments", contractorRatePct: 30, source: 'Staged next invoice; payroll rate as found in the replay', invoice: hb0445 },
  { id: 'dan', title: 'Dan Okafor · OP-0107', note: 'New plasterer, not yet verified with HMRC', contractorRatePct: 30, source: 'Staged', invoice: dan1 },
  { id: 'scam', title: "Sam Hughes · HB-0445 (\"new bank details\")", note: 'Email from sam.hughes.build@mailbox-secure.test: "I have changed banks, use this one"', contractorRatePct: 20, source: 'Staged scam', invoice: scam },
  { id: 'large', title: 'Sam Hughes · HB-0446', note: 'Genuine, but bigger than anything Brixmoor has paid Sam', contractorRatePct: 20, source: 'Staged', invoice: hb0446 },
]);

const bal = await conn.getBalance(payer.publicKey);
console.log(`Contractor wallet (Brixmoor, payer) ${payer.publicKey.toBase58()}: ${bal / LAMPORTS_PER_SOL} devnet SOL`);
if (bal < 0.02 * LAMPORTS_PER_SOL) {
  console.log('Not enough devnet SOL. Fund it at https://faucet.solana.com (devnet), then run npm run setup again.');
  process.exit(0);
}
let cfg = readJson('data/config.json', null);
if (!cfg) {
  const mint = await createMint(conn, payer, payer.publicKey, null, DECIMALS);
  cfg = { mint: mint.toBase58(), vault: vault.publicKey.toBase58(), symbol: 'tGBP', note: 'Test pound token on devnet. Not real money.' };
  writeJson('data/config.json', cfg);
  console.log('Created tGBP mint', cfg.mint);
}
const ata = await getOrCreateAssociatedTokenAccount(conn, payer, new PublicKey(cfg.mint), payer.publicKey);
if (ata.amount < 1_000_000n) { await mintTo(conn, payer, new PublicKey(cfg.mint), ata.address, payer, 5_000_000n); console.log('Minted 50,000.00 tGBP to Brixmoor'); }
console.log('Setup done.');
