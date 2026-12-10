import { equipmentFor, EQUIPMENT_TYPES, labelSetFor } from './labelsets';
import type { Template } from './templates';
import type { HubSettings, LabelRequest, PrintResult } from './types';

/**
 * The Hub connection, as plain request-in / answer-out logic with no network
 * code, so it can be tested on its own. `main/hub.ts` wraps it in a web server
 * that only listens on this computer.
 *
 *   GET  /v1/ping                 is the app running (no key needed)
 *   GET  /v1/status               printer reachable, app version
 *   GET  /v1/templates            every label the app can print
 *   GET  /v1/label-set?unit=N     what would print for a unit
 *   POST /v1/print                print labels
 */
export interface HubRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body: string;
}

export interface HubResponse {
  status: number;
  headers: Record<string, string>;
  json: unknown;
}

export interface HubContext {
  settings: HubSettings;
  version: string;
  templates(): Template[];
  printerTest(): Promise<PrintResult>;
  print(labels: LabelRequest[], source: string): Promise<PrintResult>;
}

export const MAX_BODY = 64 * 1024;
const MAX_LABELS = 60;
const MAX_COPIES = 99;
/** the most stickers one request may print, so a mistake or a bad request cannot run a whole roll */
export const MAX_TOTAL = 600;
const UNIT_RE = /^[A-Za-z0-9][A-Za-z0-9 ._\-/#]{0,23}$/;

function sameKey(a: string, b: string): boolean {
  // compare every character so timing does not reveal how much matched
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

function corsHeaders(origin: string | undefined, allowed: boolean): Record<string, string> {
  if (!origin || !allowed) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Api-Key',
    'Access-Control-Allow-Private-Network': 'true',
    'Access-Control-Max-Age': '600',
  };
}

/** Cavvy prints on the label printer only: cards made for a paper printer are not offered to it. */
const tapeLabels = (list: Template[]) => list.filter((t) => !t.paper);

const describe = (t: Template) => ({
  id: t.id,
  name: t.name,
  group: t.group,
  tapeInches: t.tapeIn,
  lengthInches: t.lengthIn,
  tape: t.tape,
  fields: t.fields.map((f) => f.key),
});

function cleanCopies(v: unknown, fallback = 1): number | null {
  if (v === undefined || v === null) return fallback;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_COPIES ? n : null;
}

/** Turn the body of a print request into a checked list of labels, or an error message. */
export function parsePrintRequest(body: any, templates: Template[]): { labels: LabelRequest[]; unit: string } | { error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'Send a JSON object.' };
  const unit = body.unit === undefined || body.unit === null ? '' : String(body.unit).trim().toUpperCase();
  if (unit && !UNIT_RE.test(unit)) return { error: 'That unit number has characters a label cannot use.' };
  const copies = cleanCopies(body.copies);
  if (copies === null) return { error: `copies must be a whole number from 1 to ${MAX_COPIES}.` };

  let labels: LabelRequest[];
  if (body.labels === undefined) {
    if (!unit) return { error: 'Send a unit number, a list of labels, or both.' };
    labels = labelSetFor(unit, copies);
  } else {
    if (!Array.isArray(body.labels) || body.labels.length === 0) return { error: 'labels must be a list with at least one label.' };
    if (body.labels.length > MAX_LABELS) return { error: `At most ${MAX_LABELS} labels per request.` };
    labels = [];
    for (const raw of body.labels) {
      const item = typeof raw === 'string' ? { template: raw } : raw;
      if (!item || typeof item !== 'object' || typeof item.template !== 'string') return { error: 'Each label needs a template id.' };
      const own = cleanCopies(item.copies);
      if (own === null) return { error: `copies must be a whole number from 1 to ${MAX_COPIES}.` };
      const values: Record<string, string> = {};
      if (unit) values.unit = unit;
      if (item.values && typeof item.values === 'object') {
        for (const [k, v] of Object.entries(item.values)) {
          if (!/^\w{1,20}$/.test(k)) continue;
          const s = String(v).trim().toUpperCase();
          if (s && !UNIT_RE.test(s)) return { error: `The value for "${k}" has characters a label cannot use.` };
          values[k] = s;
        }
      }
      labels.push({
        template: item.template,
        values,
        copies: Math.min(MAX_COPIES, own * copies),
        ...(typeof item.reversed === 'boolean' ? { reversed: item.reversed } : {}),
        ...(typeof item.border === 'boolean' ? { border: item.border } : {}),
      });
    }
  }
  for (const l of labels) {
    const t = templates.find((x) => x.id === l.template);
    if (!t) return { error: `There is no label called "${l.template}". GET /v1/templates lists them.` };
    for (const f of t.fields) {
      if (!(l.values?.[f.key] ?? '').trim()) return { error: `"${t.name}" needs a ${f.label.toLowerCase()}.` };
    }
  }
  return { labels, unit };
}

export async function handleHub(req: HubRequest, ctx: HubContext): Promise<HubResponse> {
  const origin = req.headers.origin;
  const originOk = !origin || ctx.settings.origins.includes(origin);
  const cors = corsHeaders(origin, originOk);
  const reply = (status: number, json: unknown): HubResponse => ({ status, headers: cors, json });
  const fail = (status: number, message: string) => reply(status, { ok: false, message });

  // Only answer when asked by this computer's own address (blocks DNS tricks).
  const host = (req.headers.host ?? '').toLowerCase();
  if (host !== `127.0.0.1:${ctx.settings.port}` && host !== `localhost:${ctx.settings.port}`) return fail(403, 'Wrong address.');
  if (!originOk) return fail(403, 'This website is not allowed to print. Add it in the Label Maker under Cavvy connection.');
  if (req.method === 'OPTIONS') return { status: 204, headers: cors, json: null };

  if (req.path === '/v1/ping' && req.method === 'GET') return reply(200, { ok: true, app: 'Caprock Label Maker', version: ctx.version });

  const auth = req.headers.authorization ?? '';
  const given = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : (req.headers['x-api-key'] ?? '');
  if (!ctx.settings.key || !given || !sameKey(given, ctx.settings.key)) return fail(401, 'Missing or wrong key.');

  if (req.method === 'GET' && req.path === '/v1/status') {
    const p = await ctx.printerTest();
    return reply(200, { ok: true, app: 'Caprock Label Maker', version: ctx.version, printer: { ready: p.ok, message: p.message } });
  }
  if (req.method === 'GET' && req.path === '/v1/templates') {
    return reply(200, { ok: true, templates: tapeLabels(ctx.templates()).map(describe), equipment: EQUIPMENT_TYPES });
  }
  if (req.method === 'GET' && req.path === '/v1/label-set') {
    const unit = (req.query.unit ?? '').trim().toUpperCase();
    if (!UNIT_RE.test(unit)) return fail(400, 'Add ?unit= with a unit number.');
    return reply(200, { ok: true, unit, equipment: equipmentFor(unit)?.name ?? null, labels: labelSetFor(unit) });
  }
  if (req.method === 'POST' && req.path === '/v1/print') {
    if (req.body.length > MAX_BODY) return fail(413, 'Request is too large.');
    let body: unknown;
    try {
      body = JSON.parse(req.body || '{}');
    } catch {
      return fail(400, 'The request is not valid JSON.');
    }
    const parsed = parsePrintRequest(body, tapeLabels(ctx.templates()));
    if ('error' in parsed) return fail(400, parsed.error);
    const total = parsed.labels.reduce((n, l) => n + (l.copies ?? 1), 0);
    if (total > MAX_TOTAL) return fail(400, `That is ${total} labels. One request can print at most ${MAX_TOTAL}.`);
    const r = await ctx.print(parsed.labels, parsed.unit ? `unit ${parsed.unit}` : `${total} label${total === 1 ? '' : 's'}`);
    return reply(r.ok ? 200 : 502, { ok: r.ok, message: r.message, printed: r.ok ? total : 0, labels: parsed.labels });
  }
  return fail(404, 'Not found.');
}
