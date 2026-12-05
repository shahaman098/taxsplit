import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const envPath = fileURLToPath(new URL('./.env', import.meta.url));
if (existsSync(envPath)) process.loadEnvFile(envPath);

const api = 'https://api.elevenlabs.io/v1';
const voiceId = 'JBFqnCBsd6RMkjVDRZzb';
const audioCache = new Map();

async function elevenLabs(path, body, headers = {}) {
  if (!process.env.ELEVENLABS_API_KEY) throw new Error('Voice is not configured.');
  const response = await fetch(`${api}/${path}`, {
    method: 'POST', body, signal: AbortSignal.timeout(15_000),
    headers: { ...headers, 'xi-api-key': process.env.ELEVENLABS_API_KEY },
  });
  if (!response.ok) throw new Error(`ElevenLabs returned HTTP ${response.status}.`);
  return response;
}

export async function transcribeQuestion(audio, type) {
  const extension = { 'audio/webm': 'webm', 'audio/mp4': 'mp4', 'audio/ogg': 'ogg', 'audio/wav': 'wav' }[type];
  if (!extension || !audio?.length) return null;
  const body = new FormData();
  body.set('model_id', 'scribe_v2');
  body.set('tag_audio_events', 'false');
  body.set('file', new Blob([audio], { type }), `question.${extension}`);
  const response = await elevenLabs('speech-to-text', body);
  const result = await response.json();
  return String(result.text || '').trim().slice(0, 250);
}

export async function speakReview(text) {
  if (!audioCache.has(text)) {
    if (audioCache.size >= 24) audioCache.delete(audioCache.keys().next().value);
    const request = elevenLabs(`text-to-speech/${voiceId}?output_format=mp3_44100_128`,
      JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }), { 'Content-Type': 'application/json' })
      .then(async response => Buffer.from(await response.arrayBuffer()).toString('base64'));
    audioCache.set(text, request);
    request.catch(() => { if (audioCache.get(text) === request) audioCache.delete(text); });
  }
  return audioCache.get(text);
}

export function voiceReview(invoice, verdict, intent, question) {
  const failed = id => verdict.checks.find(check => check.id === id && !check.ok);
  const bank = failed('not-paid-bank');
  const settled = failed('not-paid');
  const wrongAddress = failed('pay-to');
  const badSignature = failed('signature') || failed('signer');
  const needsSecond = failed('limit')?.needsSecond;
  const row = bank?.detail.match(/, row (\d+)\./)?.[1];
  const bankSource = row ? `The bank statement records it at row ${row}.` : 'The matching bank payment is in the checks on screen.';
  const suffix = invoice.payTo.slice(-4).split('').join(', ');
  const amount = `${(Number(invoice.totalPence) / 100).toFixed(2)} test pounds`;
  const subject = `${invoice.supplier}, invoice ${invoice.invoiceId}`;
  if (typeof question === 'string') {
    if (/\b(source|evidence|statement|prove|proof|row)\b/i.test(question)) intent = 'evidence';
    else if (/\b(safe|why|block\w*|paid|review|check|amount|wallet)\b/i.test(question)) intent = 'review';
    else return { text: 'Ask whether this invoice is safe to pay, or ask me to show the evidence. To approve a payment, review it on screen.', evidence: null };
  }

  const proof = bank || wrongAddress || badSignature || settled || failed('limit')
    || verdict.checks.find(check => !check.ok) || verdict.checks.find(check => check.id === 'pay-to');
  const evidence = proof ? { label: proof.label, detail: proof.detail, explorer: proof.explorer } : null;
  if (intent === 'evidence' && bank) {
    return { text: `${subject} was already paid by bank transfer. ${bankSource} Open the matching evidence in the payment checks before contacting the supplier.`, evidence };
  }
  if (wrongAddress || badSignature) {
    const explanation = wrongAddress ? 'The requested wallet differs from the registered supplier wallet.' : 'The supplier signature could not be verified.';
    return { text: `Payment blocked for ${subject}. ${explanation}${bank ? ` This invoice was already paid. ${bankSource}` : ''} Call the supplier using the number you already have on file.`, evidence };
  }
  if (bank || settled) {
    const where = bank ? `It was paid by bank transfer. ${bankSource}` : 'A payment is already recorded on Solana devnet. Open the receipt in the checks.';
    return { text: `Do not pay ${subject} again. ${where}`, evidence };
  }
  if (needsSecond && verdict.checks.filter(check => !check.ok).length === 1) {
    return { text: `Hold ${subject}. The ${amount} ask is above the largest past payment to this supplier. Ask a second person to review before paying.`, evidence };
  }
  if (!verdict.ok) {
    return { text: `Payment paused for ${subject}. A required check failed. Review the evidence shown on screen before trying again.`, evidence };
  }
  return { text: `${subject} passed the checks. The supplier signed ${amount} to the registered wallet ending in ${suffix}. Verify those details on screen before approving the payment.`, evidence };
}
