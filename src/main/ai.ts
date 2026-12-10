import type { PhotoCheckRequest, PhotoCheckResult } from '../shared/types';

/**
 * Claude is reached through Cavvy. Cavvy's server holds the Claude key, the
 * prompts and the limits; this app holds no key at all. The header value is a
 * plain name, not a secret.
 */
const CAVVY = 'https://hub.caprock-rentals.com/label-api';
const HEADERS = { 'Content-Type': 'application/json', 'X-Caprock-Label-Maker': 'caprock-label-maker' };

async function call(path: 'photo' | 'ask', body: unknown, timeoutMs: number): Promise<Record<string, unknown> | string> {
  let res: Response;
  try {
    res = await fetch(`${CAVVY}/${path}`, { method: 'POST', headers: HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    return (e as Error).name === 'TimeoutError'
      ? 'Claude took too long to answer. Try again.'
      : 'Could not reach Cavvy. Check this computer is on the internet.';
  }
  let data: Record<string, unknown> | null = null;
  try { data = (await res.json()) as Record<string, unknown>; } catch { /* empty or not JSON */ }
  if (data && typeof data.error === 'string' && data.error) return data.error.slice(0, 400);
  if (res.status === 404 || res.status === 405) return 'Claude is not switched on in Cavvy yet. Ask Chad.';
  if (!res.ok || !data) return `Cavvy could not answer (${res.status}). Try again in a minute.`;
  return data;
}

/** Have Claude measure the blank margins on a photo of a printed label lying next to a ruler. */
export async function checkPhoto(req: PhotoCheckRequest): Promise<PhotoCheckResult | string> {
  if (typeof req?.imageBase64 !== 'string' || req.imageBase64.length < 1000 || req.imageBase64.length > 8_000_000) return 'That picture could not be used. Try a normal photo.';
  const raw = await call('photo', {
    imageBase64: req.imageBase64,
    labelName: String(req.labelName).slice(0, 80),
    widthIn: Number(req.widthIn),
    heightIn: Number(req.heightIn),
    description: String(req.description).slice(0, 600),
  }, 130_000);
  if (typeof raw === 'string') return raw;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 60 ? Math.round(v * 1000) / 1000 : null);
  return {
    usable: raw.usable === true,
    left: n(raw.left), right: n(raw.right), top: n(raw.top), bottom: n(raw.bottom),
    measuredWidthIn: n(raw.measuredWidthIn), measuredHeightIn: n(raw.measuredHeightIn),
    confidence: raw.confidence === 'high' || raw.confidence === 'medium' ? raw.confidence : 'low',
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 600) : '',
  };
}
/** Answer a how-do-I question about the app. Cavvy answers from its own Label Maker page; the second argument is no longer sent. */
/** Answer a how-do-I question about the app, using the built-in help as the source. */
export async function askHelp(question: unknown, helpText: unknown): Promise<string> {
  const q = typeof question === 'string' ? question.trim().slice(0, 600) : '';
  if (!q) return 'Type a question first.';
  const raw = await call('ask', { question: q }, 70_000);
  if (typeof raw === 'string') return raw;
  return typeof raw.answer === 'string' && raw.answer.trim() ? raw.answer.trim().slice(0, 4000) : 'Claude did not have an answer. Try asking it another way.';
}
