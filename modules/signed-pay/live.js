// One funded command: set up devnet, pay the genuine invoice, prove the duplicate and the
// tampered/redirected copies are blocked, then write the real addresses and link into the README.
import { execFileSync } from 'child_process';
import fs from 'fs';
import { readJson, verifyInvoice, payInvoice, keypair, explorer, invoiceHash } from './lib.js';

execFileSync('node', ['setup.js'], { stdio: 'inherit' });
const cfg = readJson('data/config.json', null);
if (!cfg) {
  console.log('No devnet token yet: the payer needs devnet SOL first.');
  console.log('Fund', keypair('payer').publicKey.toBase58(), 'with 0.05 devnet SOL, then run npm run live again.');
  process.exit(1);
}

const inbox = readJson('data/inbox.json', []);
const byId = (id) => inbox.find((m) => m.id === id);
const genuine = byId('genuine');
const prior = readJson('data/intents.json', {})['BE-4371'];

let signature = prior?.signature;
let ref = prior?.ref;
if (!signature) {
  const r = await payInvoice(genuine.invoice, { from: genuine.from });
  signature = r.signature;
  ref = r.ref;
  console.log('PAID BE-4371', signature);
  console.log('Explorer:', explorer(signature));
} else {
  console.log('BE-4371 already paid:', explorer(signature));
}

// A second click must not send a second payment.
try {
  await payInvoice(genuine.invoice, { from: genuine.from });
  console.log('FAIL: a second payment went through');
  process.exitCode = 2;
} catch (e) {
  console.log('PASS duplicate blocked:', e.message.slice(0, 160));
}

// The tampered copy carries a real signature with an edited payment address.
const tampered = await verifyInvoice(byId('tampered').invoice, { from: byId('tampered').from });
console.log(tampered.ok ? 'FAIL: tampered invoice allowed' : 'PASS tampered blocked: ' + tampered.checks.filter((c) => !c.ok).map((c) => c.label).join('; '));

// The redirect email is a look-alike domain with the scammer's address and an already-paid invoice.
const redirected = await verifyInvoice(byId('redirected').invoice, { from: byId('redirected').from });
console.log(redirected.ok ? 'FAIL: redirected invoice allowed' : 'PASS redirect blocked: ' + redirected.checks.filter((c) => !c.ok).map((c) => c.label).join('; '));

const readme = fs.readFileSync('README.md', 'utf8')
  .replaceAll('_address_', cfg.mint)
  .replace('_devnet explorer link_', explorer(signature))
  .replace('`SIGNEDPAY v1 BE-4371 …`', '`' + ref + '`');
fs.writeFileSync('README.md', readme);
console.log('README updated with', explorer(signature));
console.log('Mint:', cfg.mint, '| payer:', keypair('payer').publicKey.toBase58());
