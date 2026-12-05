// Live proof, separate from the offline suite: read the README's confirmed devnet
// payment back from chain and recompute the split from the signed invoice.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { verifyReceipt } from './lib.js';

const signature = fs.readFileSync('README.md', 'utf8').match(/explorer\.solana\.com\/tx\/(\w+)/)?.[1];
assert.ok(signature, 'README has no confirmed devnet transaction');
const result = await verifyReceipt(signature);
assert.ok(result.ok, result.checks.filter((c) => !c.ok).map((c) => c.label).join('; '));
assert.equal(result.receipt.split.net, 125000);
assert.equal(result.receipt.split.tax, 29000);
assert.ok(result.receipt.memo.includes('TAXSPLIT v1 HB-0445'));
console.log(`PASS receipt ${signature.slice(0, 8)}…: net ${result.receipt.split.net / 100}, tax ${result.receipt.split.tax / 100}, memo verified`);
