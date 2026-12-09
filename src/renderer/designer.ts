import type { Box, Element, ImageName, Template } from '../shared/templates';
import { safeArea } from './render';

/**
 * The label designer. A design is an ordinary template, so anything made here
 * prints exactly like the built-in labels. The designer only edits the list of
 * elements and their boxes; drawing stays in render.ts.
 */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

const PICTURES: { src: ImageName; name: string; ratio: number }[] = [
  { src: 'logo', name: 'Caprock logo', ratio: 5.6 },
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
  syncSize();
  syncProps();
}

export function endDesign(): Template | null {
  const t = draft;
  draft = null;
  selected = -1;
  $('overlay').innerHTML = '';
  $('overlay').style.display = 'none';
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
  if (e.type === 'bar') return 'Black bar';
  return 'Camera diagram';
};

/** Lay the draggable boxes over the preview. Called after every redraw. */
export function layoutOverlay() {
  if (!draft) return;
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
  $('d-weight-row').style.display = isText ? '' : 'none';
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
    if (drag.mode === 'move') {
      b.x = round(clamp(drag.box.x + dx, 0, 1 - b.w));
      b.y = round(clamp(drag.box.y + dy, 0, 1 - b.h));
    } else {
      b.w = round(clamp(drag.box.w + dx, 0.02, 1 - b.x));
      b.h = round(clamp(drag.box.h + dy, 0.02, 1 - b.y));
    }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; host.redraw(true); });
  });
  const stop = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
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
