import assert from 'node:assert/strict';
import test from 'node:test';
import { Keypair, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import bs58 from 'bs58';
import { explorer, MEMO_PROGRAM, paymentRef, readJson } from './lib.js';
import { answerWalletQuestion, DEMO_WALLET, HISTORY_LIMIT } from './wallet.js';

const inbox = readJson('data/inbox.json', []);
const brewline = inbox.find(({ id }) => id === 'genuine').invoice;
const pressmark = inbox.find(({ id }) => id === 'pressmark').invoice;
const mint = Keypair.generate().publicKey;
const address = DEMO_WALLET.toBase58();

function fixture(invoice, seed, { payer = DEMO_WALLET, amount = invoice.totalPence, err = null, memo = paymentRef(invoice) } = {}) {
  const signature = bs58.encode(Buffer.alloc(64, seed));
  const memoInstruction = seed % 2
    ? { programId: MEMO_PROGRAM, parsed: memo }
    : { programId: MEMO_PROGRAM, data: bs58.encode(Buffer.from(memo)) };
  const transfer = {
    programId: TOKEN_PROGRAM_ID,
    parsed: { type: 'transferChecked', info: {
      authority: address,
      source: getAssociatedTokenAddressSync(mint, DEMO_WALLET).toBase58(),
      destination: getAssociatedTokenAddressSync(mint, new PublicKey(invoice.payTo)).toBase58(),
      mint: mint.toBase58(),
      tokenAmount: { amount: String(amount), decimals: 2 },
    } },
  };
  return {
    entry: { signature, memo: `[${memo.length}] ${memo}`, err: null, confirmationStatus: 'finalized' },
    transaction: {
      meta: { err }, blockTime: 1796475600,
      transaction: {
        signatures: [signature],
        message: { accountKeys: [{ pubkey: payer, signer: true }], instructions: [transfer, memoInstruction] },
      },
    },
  };
}

function rpcFor(...fixtures) {
  return {
    async getSignaturesForAddress(wallet, options, commitment) {
      assert.equal(wallet.toBase58(), address);
      assert.equal(options.limit, HISTORY_LIMIT);
      assert.equal(commitment, 'confirmed');
      return fixtures.map(({ entry }) => entry);
    },
    async getParsedTransactions(signatures, options) {
      assert.equal(options.commitment, 'confirmed');
      return signatures.map((signature) => fixtures.find(({ entry }) => entry.signature === signature).transaction);
    },
  };
}

test('answers invoice, supplier and latest-payment questions with on-chain receipts', async () => {
  const first = fixture(pressmark, 1);
  const second = fixture(brewline, 2);
  const rpc = rpcFor(first, second);
  const question = (q) => answerWalletQuestion(q, { rpc, mint: mint.toBase58() });

  const invoice = await question('Was be 4371 paid?');
  assert.match(invoice.answer, /228\.00 tGBP/);
  assert.deepEqual(invoice.payments.map(({ explorer: url, status }) => [url, status]), [[explorer(second.entry.signature), 'finalized']]);
  assert.deepEqual((await question('Show Brewline payments')).payments.map(({ invoiceId }) => invoiceId), ['BE-4371']);
  assert.deepEqual((await question('Latest payment')).payments.map(({ invoiceId }) => invoiceId), ['PM-2026-1201']);
});

test('never links a failed payment or a transfer with a mismatched payer, amount, or memo', async () => {
  const wrongPayer = fixture(brewline, 1, { payer: Keypair.generate().publicKey });
  const wrongAmount = fixture(brewline, 2, { amount: 1 });
  const failed = fixture(brewline, 3, { err: { InstructionError: [0, 'InvalidArgument'] } });
  const wrongMemo = fixture(brewline, 4, { memo: `${paymentRef(brewline)} extra` });
  const result = await answerWalletQuestion('Was BE-4371 paid?', { rpc: rpcFor(wrongPayer, wrongAmount, failed, wrongMemo) });
  assert.match(result.answer, /No confirmed/);
  assert.deepEqual(result.payments, []);
});

test('keeps an unavailable RPC response distinct from empty history', async () => {
  const first = fixture(brewline, 1);
  const rpc = rpcFor({ ...first, transaction: null });
  await assert.rejects(answerWalletQuestion('Latest payment', { rpc }), /incomplete transaction/);
  assert.deepEqual((await answerWalletQuestion('Latest payment', { rpc: rpcFor() })).payments, []);
  assert.match((await answerWalletQuestion('Why was BE-4371 blocked?', { rpc: {} })).answer, /Ask about recent payments/);
});
