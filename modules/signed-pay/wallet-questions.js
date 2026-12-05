export const QUESTION_LIMIT = 160;
export const WALLET_HELP = { answer: 'Ask about recent payments, a supplier, or an invoice such as BE-4371.', payments: [] };

const words = (text) => ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
const tgbp = (pence) => `${(pence / 100).toFixed(2)} tGBP`;

export function matchWalletQuestion(question, records) {
  const query = words(question);
  const invoiceIds = new Set(records.filter(({ invoiceId }) => query.includes(words(invoiceId))).map(({ invoiceId }) => invoiceId));
  const suppliers = new Set(records.filter(({ supplier }) => query.includes(words(supplier.split(' ')[0]))).map(({ supplier }) => supplier));
  const aboutPayments = /\b(payments?|paid|pay|receipts?|transactions?|transfers?|sent|spend|spent|history)\b/i.test(question);
  const unsupported = /\bwhy\b|\b(?:this|last|past|previous) (?:week|month|year)\b/i.test(question);
  if (unsupported || (!invoiceIds.size && /\b[a-z]{2,}(?:-\d+)+\b/i.test(question))) return null;
  if (!invoiceIds.size && !suppliers.size && !aboutPayments) return null;

  return {
    matches: records.filter(({ invoiceId, supplier }) =>
      (!invoiceIds.size || invoiceIds.has(invoiceId)) && (!suppliers.size || suppliers.has(supplier))),
    latest: /\b(latest|most recent|last)\b/i.test(question),
  };
}

export function describeWalletPayments(payments, { latest }, emptyScope) {
  if (!payments.length) return { answer: `No confirmed Signed Pay payment found in ${emptyScope} for that question.`, payments: [] };

  const [first] = payments;
  if (latest) {
    return { answer: `Latest payment: ${tgbp(first.amountPence)} to ${first.supplier} for ${first.invoiceId}.`, payments: [first] };
  }

  const total = payments.reduce((sum, payment) => sum + payment.amountPence, 0);
  const answer = payments.length === 1
    ? `${first.invoiceId} was paid on Solana devnet. The demo wallet sent ${tgbp(total)} to ${first.supplier}.`
    : `Found ${payments.length} confirmed payments, totaling ${tgbp(total)}.`;
  return { answer, payments };
}
