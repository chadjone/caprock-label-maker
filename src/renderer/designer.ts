import { DEFAULT_BORDER_IN, FONT_CAPROCK, FONT_UNIT, type Box, type Element, type ImageName, type Template } from '../shared/templates';
import { MAX_PHOTO_CHARS } from '../shared/validate';
import { loadPhotos, safeArea } from './render';

/**
 * The label designer. A design is an ordinary template, so anything made here
 * prints exactly like the built-in labels. The designer only edits the list of
 * elements and their boxes; drawing stays in render.ts.
 */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

const PICTURES: { src: ImageName; name: string; ratio: number }[] = [
  { src: 'logo', name: 'Caprock Rentals logo, one line', ratio: 5.6 },
  { src: 'logo-stacked', name: 'Caprock Rentals logo, stacked', ratio: 2.53 },
  { src: 'logo-large', name: 'Caprock Rentals logo, tall', ratio: 0.5 },
  { src: 'logo-mark', name: 'Caprock mark only', ratio: 0.41 },
  { src: 'logo-surveillance', name: 'Caprock logo, Mobile Surveillance Systems', ratio: 4.79 },
  { src: 'logo-vms', name: 'Caprock VMS logo', ratio: 4.35 },
  { src: 'electric', name: 'Electrical hazard', ratio: 1.1 },
  { src: 'powerlines', name: 'Power lines', ratio: 0.9 },
  { src: 'level', name: 'Level', ratio: 1 },
  { src: 'nutbolt', name: 'Nut and bolt', ratio: 1 },
  { src: 'south', name: 'South arrow', ratio: 0.4 },
];

export interface DesignerHost {
  /** redraw the preview; quick = lower detail while something is being dragged */
  redraw(quick: boolean): void;
  dpi(): number;
}

let draft: Template | null = null;
let selected = -1;
let host: DesignerHost;
let isNew = false;

export const designing = () => draft !== null;
export const currentDraft = () => draft!;
export const draftIsNew = () => isNew;

export function blankTemplate(): Template {
  return {
    id: `custom-${Date.now().toString(36)}`,
    name: 'My label',
    group: 'My labels',
    description: '',
    tapeIn: 4,
    lengthIn: 12,
    tape: 'white',
    inverted: false,
    border: true,
    fields: [],
    elements: [
      { type: 'text', text: 'YOUR TEXT', weight: 900, box: { x: 0.1, y: 0.15, w: 0.8, h: 0.4 }, letterSpacingEm: 0.03 },
      { type: 'image', src: 'logo', box: { x: 0.3, y: 0.7, w: 0.4, h: 0.2 } },
    ],
  };
}

/** A copy of any label, ready to be changed and saved as one of "My labels". */
export function copyOf(t: Template): Template {
  const c: Template = JSON.parse(JSON.stringify(t));
  c.id = `custom-${Date.now().toString(36)}`;
  c.name = `${t.name} (my copy)`;
  c.group = 'My labels';
  return c;
}

export function beginDesign(t: Template, fresh: boolean, h: DesignerHost) {
  draft = JSON.parse(JSON.stringify(t)) as Template;
  isNew = fresh;
  host = h;
  selected = draft.elements.length ? 0 : -1;
  $<HTMLInputElement>('d-name').value = draft.name;
  $<HTMLInputElement>('d-length').value = String(draft.lengthIn);
  $<HTMLSelectElement>('d-orient').value = draft.portrait ? 'tall' : 'wide';
  $<HTMLInputElement>('d-border').checked = draft.border;
  const bw = $<HTMLSelectElement>('d-border-w');
  const thick = draft.borderIn ?? DEFAULT_BORDER_IN;
  bw.value = [...bw.options].map((o) => o.value).reduce((best, v) => (Math.abs(Number(v) - thick) < Math.abs(Number(best) - thick) ? v : best));
  syncSize();
  syncProps();
}

export function endDesign(): Template | null {
  const t = draft;
  draft = null;
  selected = -1;
  $('overlay').innerHTML = '';
  $('overlay').style.display = 'none';
  $('guides').style.display = 'none';
  return t;
}

/** The design as it should be saved. */
export function finishedDraft(): Template {
  const t = currentDraft();
  t.name = $<HTMLInputElement>('d-name').value.trim() || 'My label';
  const usesUnit = t.elements.some((e) => e.type === 'text' && e.text.includes('{{unit}}'));
  t.fields = usesUnit ? [{ key: 'unit', label: 'Unit number', placeholder: '100355' }] : [];
  t.description = `${t.tapeIn}" x ${t.lengthIn}"${t.portrait ? ' tall' : ''}`;
  return t;
}

function syncSize() {
  if (!draft) return;
  document.querySelectorAll<HTMLButtonElement>('#d-tape-seg button').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.in) === draft!.tapeIn)));
}

const label = (e: Element) => {
  if (e.type === 'text') return e.text.includes('{{unit}}') ? 'Unit number' : e.text || 'Text';
  if (e.type === 'lines') return e.lines[0] || 'Paragraph';
  if (e.type === 'image') return PICTURES.find((p) => p.src === e.src)?.name ?? 'Picture';
  if (e.type === 'photo') return 'Your picture';
  if (e.type === 'bar') return 'Black bar';
  return 'Camera diagram';
};

/** Lay the draggable boxes over the preview. Called after every redraw. */
export function layoutOverlay() {
  if (!draft) return;
  if ($('guides').style.display !== 'block') showGuides(null, null);
  const ov = $('overlay');
  const a = safeArea(draft, draft.border, 100);
  ov.style.display = 'block';
  ov.style.left = `${(a.x / a.W) * 100}%`;
  ov.style.top = `${(a.y / a.H) * 100}%`;
  ov.style.width = `${(a.w / a.W) * 100}%`;
  ov.style.height = `${(a.h / a.H) * 100}%`;
  // reuse the nodes while dragging so the pointer keeps its grip
  while (ov.children.length > draft.elements.length) ov.lastElementChild!.remove();
  draft.elements.forEach((e, i) => {
    let d = ov.children[i] as HTMLDivElement | undefined;
    if (!d) {
      d = document.createElement('div');
      d.className = 'el';
      const grip = document.createElement('span');
      grip.className = 'grip';
      d.append(grip);
      ov.append(d);
    }
    d.dataset.i = String(i);
    d.title = label(e);
    d.classList.toggle('sel', i === selected);
    d.style.left = `${e.box.x * 100}%`;
    d.style.top = `${e.box.y * 100}%`;
    d.style.width = `${e.box.w * 100}%`;
    d.style.height = `${e.box.h * 100}%`;
  });
}

/**
 * The center lines of the label, always shown while designing, plus the line a
 * dragged piece has just snapped to (drawn bright). Positions are fractions of
 * the area pieces are laid out in.
 */
function showGuides(hitX: number | null, hitY: number | null) {
  if (!draft) return;
  const g = $('guides');
  const a = safeArea(draft, draft.border, 100);
  g.style.display = 'block';
  g.innerHTML = '';
  const line = (dir: 'v' | 'h', at: number, cls: string) => {
    const d = document.createElement('div');
    d.className = `g ${dir} ${cls}`;
    if (dir === 'v') d.style.left = `${((a.x + at * a.w) / a.W) * 100}%`;
    else d.style.top = `${((a.y + at * a.h) / a.H) * 100}%`;
    g.append(d);
  };
  const near = (v: number | null, at: number) => v !== null && Math.abs(v - at) < 0.0005;
  line('v', 0.5, `center${near(hitX, 0.5) ? ' hit' : ''}`);
  line('h', 0.5, `center${near(hitY, 0.5) ? ' hit' : ''}`);
  if (hitX !== null && !near(hitX, 0.5)) line('v', hitX, 'hit');
  if (hitY !== null && !near(hitY, 0.5)) line('h', hitY, 'hit');
}

/** Turn any picture into solid black artwork on a clear background, small enough to keep inside a design. */
async function inkPicture(file: Blob): Promise<{ data: string; ratio: number } | string> {
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return 'That file is not a picture the app can open. Use a PNG or JPG.'; }
  for (const max of [1400, 1000, 700, 450]) {
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const dark = d[i + 3] > 128 && d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 150;
      d[i] = d[i + 1] = d[i + 2] = 0;
      d[i + 3] = dark ? 255 : 0;
    }
    ctx.putImageData(img, 0, 0);
    const data = c.toDataURL('image/png');
    if (data.length <= MAX_PHOTO_CHARS) return { data, ratio: c.width / c.height };
  }
  return 'That picture is too detailed to keep in a label. Try a simpler one.';
}

/** Put a picture from the computer on the label being designed. Returns a message when it could not. */
export async function addPhoto(file: Blob): Promise<string> {
  if (!draft) return '';
  const r = await inkPicture(file);
  if (typeof r === 'string') return r;
  const el: Element = { type: 'photo', data: r.data, box: pictureBox(r.ratio) };
  await loadPhotos([{ ...draft, elements: [el] }]);
  add(el);
  return '';
}

/** Offer these fonts in the designer: the two Caprock ones first, then what is installed. */
export function setFonts(installed: string[]) {
  const sel = $<HTMLSelectElement>('d-font');
  const keep = sel.value;
  sel.innerHTML = '';
  const caprock = document.createElement('optgroup');
  caprock.label = 'Caprock';
  caprock.append(new Option('Caprock Rentals unit number font', FONT_UNIT), new Option('Caprock font (logo lettering)', FONT_CAPROCK));
  sel.append(caprock);
  if (installed.length) {
    const more = document.createElement('optgroup');
    more.label = 'On this computer';
    for (const f of installed) more.append(new Option(f, f));
    sel.append(more);
  }
  if (keep) sel.value = keep;
}

function syncProps() {
  const none = $('d-none');
  const props = $('d-props');
  const e = draft?.elements[selected];
  none.style.display = e ? 'none' : '';
  props.style.display = e ? '' : 'none';
  if (!e) return;
  $('d-kind').textContent = label(e).slice(0, 40);
  const isText = e.type === 'text' || e.type === 'lines';
  const isUnit = e.type === 'text' && e.text.includes('{{unit}}');
  $('d-text-row').style.display = isText && !isUnit ? '' : 'none';
  $('d-weight-row').style.display = isText && (e.font ?? FONT_UNIT) !== FONT_CAPROCK ? '' : 'none';
  $('d-font-row').style.display = isText ? '' : 'none';
  if (e.type === 'text' || e.type === 'lines') {
    const sel = $<HTMLSelectElement>('d-font');
    const want = e.font ?? FONT_UNIT;
    if (![...sel.options].some((o) => o.value === want)) sel.add(new Option(want, want));
    sel.value = want;
  }
  $('d-knock-row').style.display = e.type === 'text' ? '' : 'none';
  $('d-unit-note').style.display = isUnit ? '' : 'none';
  const ta = $<HTMLTextAreaElement>('d-text');
  if (e.type === 'text') { ta.value = e.text; ta.rows = 1; }
  if (e.type === 'lines') { ta.value = e.lines.join('\n'); ta.rows = Math.min(8, Math.max(3, e.lines.length)); }
  if (e.type === 'text' || e.type === 'lines') $<HTMLSelectElement>('d-weight').value = String(e.weight);
  if (e.type === 'text') $<HTMLInputElement>('d-knock').checked = !!e.knockout;
}

function select(i: number) {
  selected = i;
  syncProps();
  layoutOverlay();
}

function add(e: Element) {
  if (!draft) return;
  if (draft.elements.length >= 60) return;
  draft.elements.push(e);
  select(draft.elements.length - 1);
  host.redraw(false);
}

/** A box for a picture that keeps the picture's shape on this label. */
function pictureBox(ratio: number): Box {
  const a = safeArea(draft!, draft!.border, 100);
  let h = 0.4;
  let w = (h * a.h * ratio) / a.w;
  if (w > 0.6) { w = 0.6; h = (w * a.w) / ratio / a.h; }
  return { x: round((1 - w) / 2), y: round((1 - h) / 2), w: round(w), h: round(Math.min(1, h)) };
}

export function initDesigner() {
  const ov = $('overlay');
  let drag: { i: number; mode: 'move' | 'size'; px: number; py: number; box: Box; moved: boolean } | null = null;
  let raf = 0;

  ov.addEventListener('pointerdown', (ev) => {
    if (!draft) return;
    const target = (ev.target as HTMLElement).closest('.el') as HTMLElement | null;
    if (!target) { select(-1); return; }
    const i = Number(target.dataset.i);
    select(i);
    drag = { i, mode: (ev.target as HTMLElement).classList.contains('grip') ? 'size' : 'move', px: ev.clientX, py: ev.clientY, box: { ...draft.elements[i].box }, moved: false };
    ov.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  ov.addEventListener('pointermove', (ev) => {
    if (!drag || !draft) return;
    const r = ov.getBoundingClientRect();
    const dx = (ev.clientX - drag.px) / r.width;
    const dy = (ev.clientY - drag.py) / r.height;
    if (!drag.moved && Math.abs(ev.clientX - drag.px) + Math.abs(ev.clientY - drag.py) < 3) return;
    drag.moved = true;
    const b = draft.elements[drag.i].box;
    // lines worth lining up with: the label's center and edges, and every other piece's edges and center
    const xs = [0, 0.5, 1];
    const ys = [0, 0.5, 1];
    draft.elements.forEach((o, k) => {
      if (k === drag!.i) return;
      xs.push(o.box.x, o.box.x + o.box.w / 2, o.box.x + o.box.w);
      ys.push(o.box.y, o.box.y + o.box.h / 2, o.box.y + o.box.h);
    });
    const tx = ev.altKey ? 0 : 7 / r.width;
    const ty = ev.altKey ? 0 : 7 / r.height;
    /** the nearest line to any of these points, as [how far to move, the line] */
    const nearest = (points: number[], lines: number[], tol: number): [number, number] | null => {
      let best: [number, number] | null = null;
      for (const pnt of points) for (const l of lines) {
        const d = l - pnt;
        if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best[0]))) best = [d, l];
      }
      return best;
    };
    let hitX: number | null = null;
    let hitY: number | null = null;
    if (drag.mode === 'move') {
      let x = clamp(drag.box.x + dx, 0, 1 - b.w);
      let y = clamp(drag.box.y + dy, 0, 1 - b.h);
      const sx = nearest([x, x + b.w / 2, x + b.w], xs, tx);
      const sy = nearest([y, y + b.h / 2, y + b.h], ys, ty);
      if (sx && x + sx[0] >= 0 && x + sx[0] + b.w <= 1.0005) { x += sx[0]; hitX = sx[1]; }
      if (sy && y + sy[0] >= 0 && y + sy[0] + b.h <= 1.0005) { y += sy[0]; hitY = sy[1]; }
      b.x = round(clamp(x, 0, 1 - b.w));
      b.y = round(clamp(y, 0, 1 - b.h));
    } else {
      let w = clamp(drag.box.w + dx, 0.02, 1 - b.x);
      let h = clamp(drag.box.h + dy, 0.02, 1 - b.y);
      const sx = nearest([b.x + w], xs, tx);
      const sy = nearest([b.y + h], ys, ty);
      if (sx && w + sx[0] >= 0.02) { w += sx[0]; hitX = sx[1]; }
      if (sy && h + sy[0] >= 0.02) { h += sy[0]; hitY = sy[1]; }
      b.w = round(clamp(w, 0.02, 1 - b.x));
      b.h = round(clamp(h, 0.02, 1 - b.y));
    }
    showGuides(hitX, hitY);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; host.redraw(true); });
  });
  const stop = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    showGuides(null, null);
    if (moved) host.redraw(false);
  };
  ov.addEventListener('pointerup', stop);
  ov.addEventListener('pointercancel', stop);

  // arrow keys nudge the selected box; Delete removes it
  document.addEventListener('keydown', (ev) => {
    if (!draft || selected < 0) return;
    const tag = (ev.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const b = draft.elements[selected].box;
    const step = ev.shiftKey ? 0.02 : 0.004;
    if (ev.key === 'ArrowLeft') b.x = round(clamp(b.x - step, 0, 1 - b.w));
    else if (ev.key === 'ArrowRight') b.x = round(clamp(b.x + step, 0, 1 - b.w));
    else if (ev.key === 'ArrowUp') b.y = round(clamp(b.y - step, 0, 1 - b.h));
    else if (ev.key === 'ArrowDown') b.y = round(clamp(b.y + step, 0, 1 - b.h));
    else if (ev.key === 'Delete' || ev.key === 'Backspace') { $('d-delete').click(); ev.preventDefault(); return; }
    else return;
    ev.preventDefault();
    host.redraw(false);
  });

  $('d-add-text').addEventListener('click', () => add({ type: 'text', text: 'NEW TEXT', weight: 800, box: { x: 0.25, y: 0.4, w: 0.5, h: 0.2 }, letterSpacingEm: 0.03 }));
  $('d-add-unit').addEventListener('click', () => add({ type: 'text', text: '{{unit}}', weight: 900, box: { x: 0.1, y: 0.15, w: 0.8, h: 0.45 }, letterSpacingEm: 0.045 }));
  $('d-add-lines').addEventListener('click', () => add({ type: 'lines', lines: ['First line of the paragraph', 'Second line'], weight: 800, lineHeight: 1.3, letterSpacingEm: 0.04, box: { x: 0.15, y: 0.3, w: 0.7, h: 0.4 } }));
  $('d-add-bar').addEventListener('click', () => add({ type: 'bar', box: { x: 0.1, y: 0.1, w: 0.8, h: 0.25 } }));
  const pic = $<HTMLSelectElement>('d-add-pic');
  for (const p of PICTURES) pic.add(new Option(p.name, p.src));
  pic.addEventListener('change', () => {
    const p = PICTURES.find((x) => x.src === pic.value);
    pic.value = '';
    if (p) add({ type: 'image', src: p.src, box: pictureBox(p.ratio) });
  });

  $('d-text').addEventListener('input', () => {
    const e = draft?.elements[selected];
    const v = $<HTMLTextAreaElement>('d-text').value;
    if (e?.type === 'text') e.text = v.replace(/\n/g, ' ').slice(0, 200);
    else if (e?.type === 'lines') e.lines = v.split('\n').slice(0, 40).map((l) => l.slice(0, 200));
    else return;
    host.redraw(false);
  });
  $('d-font').addEventListener('change', () => {
    const e = draft?.elements[selected];
    if (e?.type !== 'text' && e?.type !== 'lines') return;
    const v = $<HTMLSelectElement>('d-font').value;
    if (v === FONT_UNIT) delete e.font; else e.font = v;
    syncProps();
    // a font that has not been used yet needs a moment to load before it can be drawn
    void document.fonts.load(`900 40px "${v}"`).catch(() => undefined).then(() => host.redraw(false));
  });
  $('d-add-photo').addEventListener('click', () => $<HTMLInputElement>('d-photo-file').click());
  $('d-photo-file').addEventListener('change', async (ev) => {
    const f = (ev.target as HTMLInputElement).files?.[0];
    (ev.target as HTMLInputElement).value = '';
    if (f) $('d-toast').textContent = await addPhoto(f);
  });
  $('d-middle').addEventListener('click', () => {
    const e = draft?.elements[selected];
    if (!e) return;
    e.box.y = round((1 - e.box.h) / 2);
    host.redraw(false);
  });
  $('d-border-w').addEventListener('change', () => {
    if (!draft) return;
    draft.borderIn = Number($<HTMLSelectElement>('d-border-w').value) || DEFAULT_BORDER_IN;
    host.redraw(false);
  });
  $('d-weight').addEventListener('change', () => {
    const e = draft?.elements[selected];
    if (e?.type === 'text' || e?.type === 'lines') { e.weight = Number($<HTMLSelectElement>('d-weight').value) as 600 | 700 | 800 | 900; host.redraw(false); }
  });
  $('d-knock').addEventListener('change', () => {
    const e = draft?.elements[selected];
    if (e?.type === 'text') { e.knockout = $<HTMLInputElement>('d-knock').checked; host.redraw(false); }
  });
  $('d-delete').addEventListener('click', () => {
    if (!draft || selected < 0) return;
    draft.elements.splice(selected, 1);
    select(Math.min(selected, draft.elements.length - 1));
    host.redraw(false);
  });
  $('d-dup').addEventListener('click', () => {
    const e = draft?.elements[selected];
    if (!e) return;
    const c: Element = JSON.parse(JSON.stringify(e));
    c.box.x = round(clamp(c.box.x + 0.03, 0, 1 - c.box.w));
    c.box.y = round(clamp(c.box.y + 0.05, 0, 1 - c.box.h));
    add(c);
  });
  const reorder = (to: 'front' | 'back') => {
    if (!draft || selected < 0) return;
    const [e] = draft.elements.splice(selected, 1);
    if (to === 'front') draft.elements.push(e); else draft.elements.unshift(e);
    select(to === 'front' ? draft.elements.length - 1 : 0);
    host.redraw(false);
  };
  $('d-front').addEventListener('click', () => reorder('front'));
  $('d-back').addEventListener('click', () => reorder('back'));
  $('d-center').addEventListener('click', () => {
    const e = draft?.elements[selected];
    if (!e) return;
    e.box.x = round((1 - e.box.w) / 2);
    host.redraw(false);
  });

  document.querySelectorAll<HTMLButtonElement>('#d-tape-seg button').forEach((b) => b.addEventListener('click', () => {
    if (!draft) return;
    draft.tapeIn = Number(b.dataset.in) === 2 ? 2 : 4;
    syncSize();
    host.redraw(false);
  }));
  $('d-length').addEventListener('change', () => {
    if (!draft) return;
    const v = Number($<HTMLInputElement>('d-length').value);
    draft.lengthIn = Math.round(clamp(Number.isFinite(v) ? v : 6, 1, 48) * 4) / 4;
    $<HTMLInputElement>('d-length').value = String(draft.lengthIn);
    host.redraw(false);
  });
  $('d-orient').addEventListener('change', () => {
    if (!draft) return;
    draft.portrait = $<HTMLSelectElement>('d-orient').value === 'tall';
    host.redraw(false);
  });
  $('d-border').addEventListener('change', () => {
    if (!draft) return;
    draft.border = $<HTMLInputElement>('d-border').checked;
    host.redraw(false);
  });
}
