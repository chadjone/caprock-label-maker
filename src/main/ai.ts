import Anthropic from '@anthropic-ai/sdk';
import type { PhotoCheckRequest, PhotoCheckResult } from '../shared/types';
import { aiKey } from './admin';

const MODEL = 'claude-opus-5-5';
const NO_KEY = 'Claude is not set up on this computer yet. An admin can add the key under the three-dot menu, Cavvy connection.';

function friendly(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'Claude did not accept the key saved on this computer. An admin should check it.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'The Claude key on this computer is not allowed to do this.';
  if (e instanceof Anthropic.RateLimitError) return 'Claude is busy right now. Try again in a minute.';
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Claude. Check this computer is on the internet.';
  if (e instanceof Anthropic.APIError) return `Claude could not answer (${e.status ?? 'error'}).`;
  return `Something went wrong asking Claude: ${(e as Error).message}`;
}

const textOf = (m: Anthropic.Message) => m.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();

const MEASURE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['usable', 'left', 'right', 'top', 'bottom', 'measuredWidthIn', 'measuredHeightIn', 'confidence', 'notes'],
  properties: {
    usable: { type: 'boolean' },
    left: { type: ['number', 'null'] },
    right: { type: ['number', 'null'] },
    top: { type: ['number', 'null'] },
    bottom: { type: ['number', 'null'] },
    measuredWidthIn: { type: ['number', 'null'] },
    measuredHeightIn: { type: ['number', 'null'] },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    notes: { type: 'string' },
  },
} as const;

/** Have Claude measure the blank margins on a photo of a printed label lying next to a ruler. */
export async function checkPhoto(req: PhotoCheckRequest): Promise<PhotoCheckResult | string> {
  const key = aiKey();
  if (!key) return NO_KEY;
  if (typeof req?.imageBase64 !== 'string' || req.imageBase64.length < 1000 || req.imageBase64.length > 8_000_000) return 'That picture could not be used. Try a normal photo.';
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 120_000 });
  const prompt = [
    'This photo shows one printed adhesive label from a thermal label printer, lying flat, usually next to a ruler or tape measure.',
    `The label is "${String(req.labelName).slice(0, 80)}". As a person reads it, it should be ${req.widthIn} inches wide and ${req.heightIn} inches tall.`,
    `What is printed on it: ${String(req.description).slice(0, 600)}`,
    '',
    'Measure, in inches, the blank tape between each cut edge of the label and the nearest printing (a border line counts as printing), with the label turned the way a person reads it: left, right, top, bottom.',
    'Also measure the full width and height of the piece of tape itself.',
    'Use the ruler in the photo for scale when there is one. With no ruler, use the tape width for scale: the short side of the tape is exactly 2 or 4 inches, whichever fits this label.',
    'Give numbers to the nearest 0.01 inch. Use null for anything you cannot see well enough to measure.',
    'Set usable to false when the photo does not show this label clearly enough to measure, and say why in notes.',
    'notes: one or two plain sentences for a non-technical person about what you saw (for example which side has more blank space). No technical terms.',
  ].join('\n');
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 4000,
      output_config: { effort: 'high', format: { type: 'json_schema', schema: MEASURE_SCHEMA } },
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: req.imageBase64 } },
          { type: 'text', text: prompt },
        ],
      }],
    } as Anthropic.MessageCreateParamsNonStreaming);
    if (res.stop_reason === 'refusal') return 'Claude would not look at that picture. Try another photo of just the label and a ruler.';
    if (res.stop_reason === 'max_tokens') return 'Claude ran out of room answering. Try again.';
    const raw = JSON.parse(textOf(res)) as Record<string, unknown>;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 60 ? Math.round(v * 1000) / 1000 : null);
    return {
      usable: raw.usable === true,
      left: n(raw.left), right: n(raw.right), top: n(raw.top), bottom: n(raw.bottom),
      measuredWidthIn: n(raw.measuredWidthIn), measuredHeightIn: n(raw.measuredHeightIn),
      confidence: raw.confidence === 'high' || raw.confidence === 'medium' ? raw.confidence : 'low',
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 600) : '',
    };
  } catch (e) {
    if (e instanceof SyntaxError) return 'Claude answered in a way the app could not read. Try again.';
    return friendly(e);
  }
}

/** Answer a how-do-I question about the app, using the built-in help as the source. */
export async function askHelp(question: unknown, helpText: unknown): Promise<string> {
  const key = aiKey();
  if (!key) return NO_KEY;
  const q = typeof question === 'string' ? question.trim().slice(0, 600) : '';
  if (!q) return 'Type a question first.';
  const client = new Anthropic({ apiKey: key, maxRetries: 1, timeout: 60_000 });
  try {
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      output_config: { effort: 'low' },
      system: [
        'You answer questions from staff at Caprock Rentals about the Caprock Label Maker desktop app, which prints equipment and safety labels on a LabelTac Pro X printer.',
        'Answer only from the help text below. If the help text does not cover it, say so and suggest asking Chad.',
        'Write for someone who is not technical: short plain sentences, numbered steps when there are steps, the exact names of buttons. No markdown symbols. At most 120 words.',
        '',
        'HELP TEXT',
        String(helpText).slice(0, 20000),
      ].join('\n'),
      messages: [{ role: 'user', content: q }],
    } as Anthropic.MessageCreateParamsNonStreaming);
    if (res.stop_reason === 'refusal') return 'Claude could not answer that one. Try asking it another way.';
    return textOf(res) || 'Claude did not have an answer. Try asking it another way.';
  } catch (e) {
    return friendly(e);
  }
}
