import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { conn, DECIMALS, explorer, MEMO_PROGRAM, paymentRef, readJson } from './lib.js';
import { describeWalletPayments, matchWalletQuestion, WALLET_HELP } from './wallet-questions.js';

export const DEMO_WALLET = new PublicKey('AvR5JV5ePqiGro8Vdv8NmVGXjHtg65E2kS7bp2daVsmF');
export const HISTORY_LIMIT = 50;

const walletAddress = DEMO_WALLET.toBase58();

function memoText(instruction) {
  if (!instruction.programId.equals(MEMO_PROGRAM)) return null;
  if (typeof instruction.parsed === 'string') return instruction.parsed;
  if (typeof instruction.data === 'string') return Buffer.from(bs58.decode(instruction.data)).toString('utf8');
  return null;
}

function matchesTransfer(instruction, invoice, expectedMint) {
  if (!instruction.programId.equals(TOKEN_PROGRAM_ID) || instruction.parsed?.type !== 'transferChecked') return false;
  const { authority, source, destination, mint, tokenAmount } = instruction.parsed.info;
  if (authority !== walletAddress || (expectedMint && mint !== expectedMint) ||
      tokenAmount?.amount !== String(invoice.totalPence) || tokenAmount?.decimals !== DECIMALS) return false;

  const token = new PublicKey(mint);
  const payerAccount = getAssociatedTokenAddressSync(token, DEMO_WALLET).toBase58();
  const supplierAccount = getAssociatedTokenAddressSync(token, new PublicKey(invoice.payTo)).toBase58();
  return source === payerAccount && destination === supplierAccount;
}

function confirmedPayment(signature, transaction, invoicesByMemo, expectedMint) {
  if (transaction?.meta?.err !== null || transaction.transaction.signatures[0] !== signature.signature) return null;
  const { accountKeys, instructions } = transaction.transaction.message;
  const payer = accountKeys[0];
  if (!payer?.signer || !payer.pubkey.equals(DEMO_WALLET)) return null;

  const invoice = instructions.map((instruction) => invoicesByMemo.get(memoText(instruction))).find(Boolean);
  if (!invoice || !instructions.some((instruction) => matchesTransfer(instruction, invoice, expectedMint))) return null;

  return {
    invoiceId: invoice.invoiceId,
    supplier: invoice.supplier,
    amountPence: Number(invoice.totalPence),
    status: signature.confirmationStatus === 'finalized' ? 'finalized' : 'confirmed',
    blockTime: transaction.blockTime ?? signature.blockTime ?? null,
    memo: paymentRef(invoice),
    explorer: explorer(signature.signature),
  };
}

export async function verifyFinalizedReceipt({ signature, invoice, mint }) {
  const transaction = await conn.getParsedTransaction(signature, {
    commitment: 'finalized', maxSupportedTransactionVersion: 0,
  });
  const invoicesByMemo = new Map([[paymentRef(invoice), invoice]]);
  return confirmedPayment({ signature, confirmationStatus: 'finalized' }, transaction, invoicesByMemo, mint);
}

export async function answerWalletQuestion(question, {
  rpc = conn,
  invoices = readJson('data/inbox.json', []).map(({ invoice }) => invoice),
  mint = readJson('data/config.json', null)?.mint,
} = {}) {
  const query = matchWalletQuestion(question, invoices);
  if (!query) return WALLET_HELP;

  const invoicesByMemo = new Map(query.matches.map((invoice) => [paymentRef(invoice), invoice]));
  const references = [...invoicesByMemo.keys()];
  const recent = await rpc.getSignaturesForAddress(DEMO_WALLET, { limit: HISTORY_LIMIT }, 'confirmed');
  const candidates = recent.filter(({ err, memo }) => !err && memo && references.some((reference) => memo.includes(reference)));
  const transactions = candidates.length ? await rpc.getParsedTransactions(candidates.map(({ signature }) => signature), {
    commitment: 'confirmed', maxSupportedTransactionVersion: 0,
  }) : [];
  if (transactions.some((transaction) => !transaction)) throw new Error('Devnet returned incomplete transaction details');

  const matches = candidates.map((signature, index) => confirmedPayment(signature, transactions[index], invoicesByMemo, mint)).filter(Boolean);
  return describeWalletPayments(matches, query, 'the demo wallet’s recent history');
}
