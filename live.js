// The funded path in one command: setup on devnet, pay HB-0445 split three ways, prove the duplicate is blocked,
// and write the real addresses and explorer link into the README.
import { execFileSync } from 'child_process';
import fs from 'fs';
import { readJson, checkPayment, pay, keypair, explorer, gbp } from './lib.js';

execFileSync('node', ['setup.js'], { stdio: 'inherit' });
const cfg = readJson('data/config.json', null);
if (!cfg) { console.log('No devnet token yet: the payer needs devnet SOL first.'); process.exit(1); }

const item = { ...readJson('data/run.json', []).find((x) => x.id === 'sam'), contractorRatePct: 20 }; // rate corrected after re-verification
let first = readJson('data/intents.json', {})['HB-0445'];
if (!first?.signature) {
  const r = await pay(item);
  console.log(`Paid HB-0445: ${gbp(r.split.net)} to Sam, ${gbp(r.split.tax)} to the CIS vault`);
  console.log('Explorer:', r.explorer);
  first = { signature: r.signature };
} else console.log('HB-0445 already paid:', explorer(first.signature));

const again = await checkPayment(item);
const dup = again.checks.find((c) => c.id === 'not-paid');
console.log(dup && !dup.ok ? 'PASS duplicate blocked: ' + dup.detail : 'FAIL duplicate not blocked');

const readme = fs.readFileSync('README.md', 'utf8')
  .replace('_devnet explorer link_', explorer(first.signature))
  .replace('CIS vault: _address_', `CIS vault: \`${cfg.vault}\``)
  .replace('tGBP mint: _address_', `tGBP mint: \`${cfg.mint}\``);
fs.writeFileSync('README.md', readme);
console.log('README updated. Contractor wallet:', keypair('payer').publicKey.toBase58());
