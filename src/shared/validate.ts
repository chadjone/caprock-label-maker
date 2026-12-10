import { IMAGE_NAMES, type Box, type Element, type Template } from './templates';

const IMAGES: string[] = IMAGE_NAMES;
/** biggest dropped-in picture kept in a design, as text */
export const MAX_PHOTO_CHARS = 1_500_000;
const cleanFont = (v: unknown) => {
  const f = (typeof v === 'string' ? v : '').replace(/[^\w .,&'()+-]/g, '').trim().slice(0, 80);
  return f && f !== 'unit' ? f : undefined;
};
const WEIGHTS = [600, 700, 800, 900];
const num = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};
const str = (v: unknown, max: number) => (typeof v === 'string' ? v : '').slice(0, max);

function cleanBox(b: any): Box {
  const w = num(b?.w, 0.01, 1, 0.3);
  const h = num(b?.h, 0.01, 1, 0.3);
  return { x: num(b?.x, 0, 1 - w, 0), y: num(b?.y, 0, 1 - h, 0), w, h };
}

function cleanElement(e: any): Element | null {
  const box = cleanBox(e?.box);
  const weight = (WEIGHTS.includes(e?.weight) ? e.weight : 800) as 600 | 700 | 800 | 900;
  const letterSpacingEm = num(e?.letterSpacingEm, 0, 0.5, 0);
  switch (e?.type) {
    case 'text':
      return { type: 'text', text: str(e.text, 200), weight, box, letterSpacingEm, knockout: !!e.knockout, ...(cleanFont(e.font) ? { font: cleanFont(e.font) } : {}) };
    case 'lines':
      return {
        type: 'lines', weight, box, letterSpacingEm, lineHeight: num(e.lineHeight, 0.7, 3, 1.3), ...(cleanFont(e.font) ? { font: cleanFont(e.font) } : {}),
        lines: (Array.isArray(e.lines) ? e.lines : []).slice(0, 40).map((l: unknown) => str(l, 200)),
      };
    case 'image':
      return IMAGES.includes(e.src) ? { type: 'image', src: e.src, box } : null;
    case 'photo':
      return typeof e.data === 'string' && e.data.startsWith('data:image/png;base64,') && e.data.length <= MAX_PHOTO_CHARS ? { type: 'photo', data: e.data, box } : null;
    case 'bar':
      return { type: 'bar', box };
    case 'cameras': {
      const n = Array.isArray(e.numbers) && e.numbers.length === 4 ? e.numbers.map((x: unknown) => num(x, 0, 99, 1)) : [1, 2, 3, 4];
      return { type: 'cameras', box, numbers: n as [number, number, number, number] };
    }
    default:
      return null;
  }
}

/**
 * Check and tidy a label design that came from a file or from disk, so a
 * damaged or hand-edited file can never break the app. Returns null when
 * it is not a label design at all.
 */
export function cleanTemplate(t: any): Template | null {
  if (!t || typeof t !== 'object' || !Array.isArray(t.elements)) return null;
  const elements = t.elements.slice(0, 60).map(cleanElement).filter((e: Element | null): e is Element => e !== null);
  const usesUnit = elements.some((e: Element) => e.type === 'text' && e.text.includes('{{unit}}'));
  const tapeIn = Number(t.tapeIn) === 2 ? 2 : 4;
  const lengthIn = Math.round(num(t.lengthIn, 1, 48, 6) * 4) / 4;
  const id = /^custom-[a-z0-9-]{1,40}$/.test(t.id) ? t.id : `custom-${Date.now().toString(36)}`;
  const name = str(t.name, 60).trim() || 'My label';
  return {
    id,
    name,
    group: 'My labels',
    description: `${tapeIn}" x ${lengthIn}"${t.portrait ? ' tall' : ''}`,
    tapeIn,
    lengthIn,
    portrait: !!t.portrait,
    tape: t.tape === 'yellow' ? 'yellow' : 'white',
    inverted: !!t.inverted,
    border: !!t.border,
    borderIn: Math.round(num(t.borderIn, 0.01, 0.5, 0.035) * 1000) / 1000,
    fields: usesUnit ? [{ key: 'unit', label: 'Unit number', placeholder: '100355' }] : [],
    elements,
  };
}

export function cleanTemplateList(list: unknown): Template[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: Template[] = [];
  for (const raw of list.slice(0, 200)) {
    const t = cleanTemplate(raw);
    if (!t) continue;
    while (seen.has(t.id)) t.id = `custom-${Math.random().toString(36).slice(2, 10)}`;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}
