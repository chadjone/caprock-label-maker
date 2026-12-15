import { parseCardList, parseUnitList } from '../shared/batch';
import { binSize, binSvg, cardSize, COLOR_NAME } from './bins';
import type { Api, HubStatus, LabelRequest, PhotoCheckResult, PrinterSettings, PrintJob, TapeColor, UpdateStatus } from '../shared/types';
import { addPhoto, beginDesign, blankTemplate, copyOf, currentDraft, designing, draftIsNew, endDesign, finishedDraft, initDesigner, layoutOverlay, setFonts } from './designer';
import { HELP, helpText, searchHelp } from './help';
import { inkMargins, loadAssets, loadPhotos, renderAlignmentTest, renderJob, renderLabel, toBitmap } from './render';
import { sheetLayout } from '../shared/sheet';
import { labelSize, TEMPLATES, type BinColor, type Template } from '../shared/templates';

declare global {
  interface Window {
    caprock: Api;
    caprockSelftest: { shot(n: string): Promise<void>; save(n: string, d: Uint8Array | string): Promise<void>; done(): Promise<void>; hub(): Promise<unknown> };
    caprockPhoto: { toJpeg(f: File): Promise<Uint8Array | null> };
  }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const TAPE_HEX: Record<TapeColor, [number, number, number]> = { white: [250, 250, 247], yellow: [255, 205, 0] };
const PREVIEW_MAX_PX = 1800;

let settings: PrinterSettings;
let template: Template = TEMPLATES[0];
let tape: TapeColor = template.tape;
let reversed = template.inverted;
const values: Record<string, string> = {};
let busy = false;
let custom: Template[] = [];
const allTemplates = () => [...TEMPLATES, ...custom];
const isCustom = (t: Template) => custom.some((c) => c.id === t.id);
/** sample values so a label with a unit number never previews empty while designing */
const SAMPLE = { unit: '100355' };

function currentRender(vals: Record<string, string> = values, dpi = settings.dpi) {
  if (designing()) return renderLabel(currentDraft(), { values: SAMPLE, border: currentDraft().border, reversed, dpi });
  return renderLabel(template, { values: vals, border: $<HTMLInputElement>('border').checked, reversed, dpi });
}

// ---------- bin cards: one card, or a full page of them ----------
let cardMode: 'one' | 'page' = 'one';
/** the words of every spot on the page, top left first, across then down */
let slots: Record<string, string>[] = [];
let slot = 0;
const pageOn = () => !!template.paper && cardMode === 'page';
const pageLayout = () => sheetLayout(template.paper!.widthIn, template.paper!.heightIn);
const fieldVals = () => Object.fromEntries(template.fields.map((f) => [f.key, values[f.key] ?? '']));
const slotReady = (v: Record<string, string> | undefined) => !!v && template.fields.every((f) => f.optional || (v[f.key] ?? '').trim() !== '');
const slotEmpty = (v: Record<string, string> | undefined) => !v || template.fields.every((f) => (v[f.key] ?? '').trim() === '');
const readySlots = () => slots.map((v, i) => ({ v, i })).filter((x) => slotReady(x.v));

/** Build the picture of the sheet: one clickable spot for every card that fits. */
function buildSheet() {
  const view = $('sheet-view');
  const lay = pageLayout();
  const { widthIn: w, heightIn: h } = template.paper!;
  view.innerHTML = '';
  view.dataset.ratio = String(lay.pageW / lay.pageH);
  for (let i = 0; i < lay.perPage; i++) {
    const b = document.createElement('button');
    b.className = 'spot empty';
    b.style.left = `${((lay.x0 + (i % lay.cols) * (w + lay.gap)) / lay.pageW) * 100}%`;
    b.style.top = `${((lay.y0 + Math.floor(i / lay.cols) * (h + lay.gap)) / lay.pageH) * 100}%`;
    b.style.width = `${(w / lay.pageW) * 100}%`;
    b.style.height = `${(h / lay.pageH) * 100}%`;
    b.setAttribute('aria-label', `Card ${i + 1} of ${lay.perPage}`);
    const hint = document.createElement('span');
    hint.textContent = `Card ${i + 1} · click to fill`;
    b.append(document.createElement('canvas'), hint);
    b.addEventListener('click', () => selectSlot(i));
    view.append(b);
  }
  const foot = document.createElement('div');
  foot.className = 'foot';
  foot.textContent = 'The 2 inch check line prints here';
  view.append(foot);
  for (let i = 0; i < lay.perPage; i++) drawSlot(i);
}

function drawSlot(i: number) {
  const b = $('sheet-view').children[i] as HTMLElement | undefined;
  if (!b) return;
  const empty = slotEmpty(slots[i]);
  b.classList.toggle('empty', empty);
  b.setAttribute('aria-pressed', String(i === slot));
  if (empty) return;
  const full = renderLabel(template, { values: slots[i], border: false, reversed: false, dpi: 150 });
  const c = b.querySelector('canvas')!;
  c.width = full.width; c.height = full.height;
  c.getContext('2d')!.drawImage(full, 0, 0);
}

function fitSheet() {
  const view = $('sheet-view');
  const wrap = view.parentElement!;
  const cs = getComputedStyle(wrap);
  const availW = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const ratio = Number(view.dataset.ratio) || 0.77;
  if (availW <= 0 || availH <= 0) return;
  const hgt = Math.min(availH, availW / ratio);
  view.style.height = `${Math.floor(hgt)}px`;
  view.style.width = `${Math.floor(hgt * ratio)}px`;
}

/** Click a card on the page: the boxes on the right now hold that card's words. */
function selectSlot(i: number) {
  const was = slot;
  slot = i;
  for (const f of template.fields) {
    values[f.key] = slots[i]?.[f.key] ?? '';
    const input = document.getElementById(`f-${f.key}`) as HTMLInputElement | null;
    if (input) input.value = values[f.key];
  }
  drawSlot(was);
  refresh();
  (document.querySelector('#fields input') as HTMLInputElement | null)?.focus();
}

/** Show the one-card preview or the page of cards, whichever is chosen for this label. */
function applyCardMode() {
  const paper = !!template.paper;
  const page = pageOn();
  $('card-mode').hidden = !paper;
  $('card-mode-hint').hidden = !paper;
  document.querySelectorAll<HTMLButtonElement>('#card-mode button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === cardMode)));
  $('tape').hidden = page;
  $('sheet-view').hidden = !page;
  $('page-tools').hidden = !page;
  $('copies-row').hidden = page;
  $('print').textContent = 'Print';
  if (!paper) return;
  const per = pageLayout().perPage;
  $('card-mode-hint').textContent = page
    ? `${per} cards fit on one sheet. Click a card on the page, then type its words here. Empty spots print blank.`
    : 'One card prints in the middle of the sheet. More copies fill the sheet.';
  $('print-title').textContent = page ? `Card ${slot + 1} of ${per}` : 'Print one';
  $('stage-hint').textContent = page ? 'This is the sheet as it will print. Cards share their edges, so one cut separates two cards.' : 'The card at its real shape. The blank strip around the words is on purpose: the lip of the holder covers the edges.';
  if (page) {
    if (slots.length !== per) {
      slots = Array.from({ length: per }, (_, i) => slots[i] ?? {});
      if (slot >= per) slot = 0;
      // start the page with whatever was already typed
      if (slots.every(slotEmpty) && !slotEmpty(fieldVals())) slots[slot] = fieldVals();
    }
    buildSheet();
  }
}

function refresh(quick = false) {
  if (pageOn()) {
    slots[slot] = fieldVals();
    drawSlot(slot);
    fitSheet();
    const n = readySlots().length;
    $('print-title').textContent = `Card ${slot + 1} of ${slots.length}`;
    $('print').textContent = n ? `Print ${n} card${n === 1 ? '' : 's'}` : 'Print page';
    $('print').toggleAttribute('disabled', busy || n === 0);
    $<HTMLButtonElement>('page-fill').disabled = !slotReady(slots[slot]) || !slots.some((v, i) => i !== slot && slotEmpty(v));
    $<HTMLButtonElement>('page-clear').disabled = slotEmpty(slots[slot]);
    updateBatch();
    return;
  }
  const full = currentRender(values, quick ? 100 : settings.dpi);
  const preview = $<HTMLCanvasElement>('preview');
  const scale = Math.min(1, PREVIEW_MAX_PX / full.width);
  preview.width = Math.round(full.width * scale);
  preview.height = Math.round(full.height * scale);
  const ctx = preview.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, preview.width, preview.height);
  // show unprinted dots in the tape color
  const [r, g, b] = TAPE_HEX[tape];
  const img = ctx.getImageData(0, 0, preview.width, preview.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = d[i] / 255;
    d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k;
  }
  ctx.putImageData(img, 0, 0);
  fitPreview();
  if (designing()) {
    layoutOverlay();
    return;
  }
  $('print').toggleAttribute('disabled', busy || !fieldsFilled());
  updateBatch();
}

/** Size the preview so the whole label always fits inside its area, whatever its shape. */
function fitPreview() {
  if (pageOn()) { fitSheet(); return; }
  const preview = $<HTMLCanvasElement>('preview');
  const wrap = $('tape').parentElement!;
  const cs = getComputedStyle(wrap);
  const availW = wrap.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const availH = wrap.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (availW <= 0 || availH <= 0 || !preview.width || !preview.height) return;
  const s = Math.min(availW / preview.width, availH / preview.height);
  preview.style.width = `${Math.floor(preview.width * s)}px`;
  preview.style.height = `${Math.floor(preview.height * s)}px`;
}

const fieldsFilled = () => template.fields.every((f) => f.optional || (values[f.key] ?? '').trim() !== '');
const STAGE_HINT = 'This preview is the exact image sent to the printer, dot for dot.';

/** For a bin card: the picture of the bin it fits, its size and the colors it comes in. */
function showBin(t: Template, color?: BinColor) {
  const card = $('bin-card');
  card.hidden = !t.bin;
  if (!t.bin) return;
  const bin = t.bin;
  const shown = color ?? bin.colors[0];
  $('bin-title').textContent = `${bin.size} bin`;
  $('bin-pic').innerHTML = binSvg(bin, shown, true);
  const colors = $('bin-colors');
  colors.innerHTML = '';
  const lead = document.createElement('span');
  lead.className = 'hint';
  lead.textContent = bin.colors.length > 1 ? 'Comes in' : 'Color';
  colors.append(lead);
  for (const c of bin.colors) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.setAttribute('aria-pressed', String(c === shown));
    const dot = document.createElement('i');
    dot.style.background = c === 'red' ? '#d3232a' : c === 'yellow' ? '#ffcd00' : '#2b2d31';
    b.append(dot, COLOR_NAME[c]);
    b.addEventListener('click', () => showBin(t, c));
    colors.append(b);
  }
  $('bin-size').textContent = `The bin is ${binSize(bin)}. Its card is ${cardSize(t)}. The same card fits this size of bin in any color.`;
}

function selectTemplate(t: Template) {
  template = t;
  tape = t.tape;
  reversed = t.inverted;
  $<HTMLInputElement>('border').checked = t.border;
  $('tpl-name').textContent = t.name;
  $('tpl-desc').textContent = t.description;
  $('edit-label').textContent = isCustom(t) ? 'Edit this label' : 'Make my own version';
  // a paper card has no tape color, no border and no tape to check or trim
  const paper = !!t.paper;
  $('edit-label').hidden = paper;
  document.querySelector<HTMLElement>('.segs')!.style.visibility = paper ? 'hidden' : '';
  $('border-row').hidden = paper;
  $<HTMLButtonElement>('open-check').disabled = paper;
  $('stage-hint').textContent = paper ? 'The card at its real shape. The blank strip around the words is on purpose: the lip of the holder covers the edges.' : STAGE_HINT;
  $('batch-hint').textContent = paper ? `One card per line: ${t.fields.map((f) => f.label.toLowerCase()).join(', ')}. Put a comma between them, or paste the columns from a sheet.` : `One ${(t.fields[0]?.label ?? 'unit number').toLowerCase()} per line, or paste from a sheet.`;
  $<HTMLTextAreaElement>('batch').placeholder = paper ? 'PADLOCK, MASTER LOCK, 141DLF, A1\nGROMMET 1/2", GENERAL TOOLS, 1261-2, A2' : t.fields[0] && t.fields[0].key !== 'unit' ? 'A\nB\nC' : '100355\n100455\n100555';
  $<HTMLTextAreaElement>('batch').value = '';
  batchArmed = false;
  showBin(t);
  $('export-label').hidden = !isCustom(t);
  $('delete-label').hidden = !isCustom(t);
  deleteArmed = false;
  $('delete-label').textContent = 'Delete';
  document.querySelectorAll<HTMLButtonElement>('.tpl').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === t.id)));
  const host = $('fields');
  host.innerHTML = '';
  for (const f of t.fields) {
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const label = document.createElement('label');
    label.textContent = f.label;
    label.htmlFor = `f-${f.key}`;
    const input = document.createElement('input');
    input.type = 'text';
    input.id = `f-${f.key}`;
    input.className = t.fields.length > 1 ? '' : 'unit';
    input.placeholder = f.placeholder;
    input.value = values[f.key] ?? '';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.addEventListener('input', () => { values[f.key] = input.value.toUpperCase(); refresh(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('print').click(); });
    wrap.append(label, input);
    host.append(wrap);
  }
  $('batch-card').style.display = t.fields.length ? '' : 'none';
  $('print-title').textContent = t.fields.length ? 'Print one' : 'Print';
  // a different size of card has a different page, so its spots start over
  slots = [];
  slot = 0;
  applyCardMode();
  syncTape();
  refresh();
  (host.querySelector('input') as HTMLInputElement | null)?.focus();
}

function syncTape() {
  document.querySelectorAll<HTMLButtonElement>('#tape-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tape === tape)));
  const [dark, light] = [...document.querySelectorAll<HTMLButtonElement>('#style-seg button')];
  dark.textContent = 'Black lettering';
  light.textContent = `${tape === 'yellow' ? 'Yellow' : 'White'} lettering on black`;
  dark.setAttribute('aria-pressed', String(!reversed));
  light.setAttribute('aria-pressed', String(reversed));
}

function toast(msg: string, kind: 'ok' | 'bad' | '' = '') {
  const t = $('toast');
  t.textContent = msg;
  t.className = `toast ${kind}`;
}

function setStatus(ok: boolean | null, msg: string) {
  const s = $('status');
  s.textContent = msg;
  s.className = `pill ${ok === null ? '' : ok ? 'ok' : 'bad'}`;
}

const LABELTAC = 'LabelTac';
/** printing goes to an ordinary printer on paper, not the label printer */
const onPaper = () => !!settings.target;
/** Show how the last LabelTac job went, unless a paper printer is chosen. */
function labelTacStatus(ok: boolean) {
  if (onPaper()) return;
  setStatus(ok, ok ? `${LABELTAC} ready · ${settings.host}` : `${LABELTAC} not reachable`);
}

async function checkPrinter() {
  $<HTMLButtonElement>('trim-tape').disabled = onPaper();
  if (onPaper()) {
    setStatus(null, `${settings.target} · paper`);
    return { ok: true, message: `Printing goes to ${settings.target}, on paper.` };
  }
  setStatus(null, `${LABELTAC}: checking…`);
  const r = await window.caprock.testConnection(settings);
  labelTacStatus(r.ok);
  return r;
}

function jobFor(vals: Record<string, string>, copies: number): PrintJob {
  return renderJob(template, { values: vals, border: $<HTMLInputElement>('border').checked, reversed }, copies, settings);
}

/** Draw labels asked for by the Hub. Uses each label's own defaults, not what is on screen. */
function jobsForHub(labels: LabelRequest[]): PrintJob[] | string {
  const jobs: PrintJob[] = [];
  for (const l of labels) {
    const t = allTemplates().find((x) => x.id === l.template);
    if (!t) return `There is no label called "${l.template}".`;
    if (t.paper) return `"${t.name}" prints on a regular printer, not the label printer.`;
    jobs.push(renderJob(t, { values: l.values ?? {}, border: l.border ?? t.border, reversed: l.reversed ?? t.inverted }, l.copies ?? 1, settings));
  }
  return jobs;
}

/** Print the label on screen once for each set of values, on whichever printer is chosen. */
async function send(list: { vals: Record<string, string>; copies: number; slot?: number; center?: boolean }[], what: string) {
  if (busy) return;
  if (template.paper && !onPaper()) {
    toast(`${template.name}s print on a regular printer, on cardstock. Click the printer button at the top (it says ${LABELTAC}) and pick the paper printer, then print again.`, 'bad');
    return;
  }
  busy = true;
  refresh();
  toast(`Sending ${what}${onPaper() ? ` to ${settings.target}` : ''}…`);
  try {
    let r;
    if (onPaper()) {
      const border = $<HTMLInputElement>('border').checked;
      const { widthIn, heightIn } = labelSize(template);
      const cut = !!template.paper;
      r = await window.caprock.printPaper(settings.target, list.map((l) => ({
        png: renderLabel(template, { values: l.vals, border, reversed, dpi: 300 }).toDataURL('image/png'),
        widthIn, heightIn, copies: l.copies, cut, ...(l.slot === undefined ? {} : { slot: l.slot }), ...(l.center ? { center: true } : {}),
        caption: cut ? `${template.name} · ${cardSize(template)} · PRINT ON CARDSTOCK · cut on the lines` : `${template.name}${l.vals[template.fields[0]?.key ?? 'unit'] ? ` ${l.vals[template.fields[0]?.key ?? 'unit']}` : ''}`,
      })));
      toast(r.ok ? `Printed ${what} on ${settings.target}.${cut ? ' Cut on the lines.' : ''}` : r.message, r.ok ? 'ok' : 'bad');
    } else {
      r = await window.caprock.print(list.map((l) => jobFor(l.vals, l.copies)));
      toast(r.ok ? `Printed ${what}.` : r.message, r.ok ? 'ok' : 'bad');
      labelTacStatus(r.ok);
    }
  } catch (e) {
    toast(`Something went wrong: ${(e as Error).message}`, 'bad');
  } finally {
    busy = false;
    refresh();
  }
}

const copies = () => Math.max(1, Math.min(99, Math.round(Number($<HTMLInputElement>('copies').value) || 1)));
const feet = (labels: number) => {
  if (template.paper) {
    const sheets = Math.ceil(labels / sheetLayout(template.paper.widthIn, template.paper.heightIn).perPage);
    return `${sheets} sheet${sheets === 1 ? '' : 's'} of cardstock`;
  }
  const inches = labels * template.lengthIn;
  return inches >= 24 ? `${(inches / 12).toFixed(1)} ft of tape` : `${inches}" of tape`;
};

// ---------- batch ----------
let batchArmed = false;
/** what the batch box holds: one set of values per label */
const batchList = (): Record<string, string>[] => {
  const text = $<HTMLTextAreaElement>('batch').value;
  return template.paper ? parseCardList(text, template.fields.map((f) => f.key)) : parseUnitList(text).map((v) => ({ [template.fields[0]?.key ?? 'unit']: v.toUpperCase() }));
};

function updateBatch() {
  const list = batchList();
  const n = list.length * copies();
  const btn = $<HTMLButtonElement>('print-batch');
  $('batch-count').textContent = list.length ? `${list.length} ${template.paper ? 'card' : template.fields[0]?.key === 'unit' ? 'number' : 'label'}${list.length === 1 ? '' : 's'} · ${feet(n)}` : '';
  btn.disabled = busy || list.length === 0;
  btn.textContent = batchArmed && list.length ? `Yes, print ${n} label${n === 1 ? '' : 's'}` : list.length ? `Print batch (${n} label${n === 1 ? '' : 's'})` : 'Print batch';
  btn.classList.toggle('confirm', batchArmed && list.length > 0);
}

// ---------- settings dialog ----------
function fillSettingsForm(s: PrinterSettings) {
  $<HTMLInputElement>('s-host').value = s.host;
  $<HTMLInputElement>('s-port').value = String(s.port);
  $<HTMLSelectElement>('s-dpi').value = String(s.dpi);
  $<HTMLSelectElement>('s-cut').value = s.cut;
  $<HTMLInputElement>('s-density').value = s.density === null ? '' : String(s.density);
  $<HTMLInputElement>('s-speed').value = s.speed === null ? '' : String(s.speed);
  $<HTMLInputElement>('s-ox').value = String(s.offsetXIn);
  $<HTMLInputElement>('s-oy').value = String(s.offsetYIn);
  $<HTMLSelectElement>('s-cont').value = s.continuous ? '1' : '0';
  $<HTMLInputElement>('s-gap').value = String(s.gapIn);
  $<HTMLInputElement>('s-trim').checked = s.trimFirst;
  $<HTMLInputElement>('s-trim-in').value = String(s.trimIn);
  const n = Object.keys(s.calibration ?? {}).length;
  $('s-cal').textContent = n ? `${n} label${n === 1 ? ' has' : 's have'} a correction from a photo check.` : 'No labels have a photo correction.';
  $('s-cal-clear').hidden = n === 0;
}

function readSettingsForm(): PrinterSettings {
  const n = (id: string, fallback: number) => {
    const v = Number($<HTMLInputElement>(id).value);
    return Number.isFinite(v) ? v : fallback;
  };
  const opt = (id: string) => ($<HTMLInputElement>(id).value.trim() === '' ? null : n(id, 0));
  return {
    host: $<HTMLInputElement>('s-host').value.trim() || settings.host,
    port: Math.round(n('s-port', settings.port)) || settings.port,
    dpi: Number($<HTMLSelectElement>('s-dpi').value),
    cut: $<HTMLSelectElement>('s-cut').value as PrinterSettings['cut'],
    density: opt('s-density'),
    speed: opt('s-speed'),
    offsetXIn: n('s-ox', 0),
    offsetYIn: n('s-oy', 0),
    continuous: $<HTMLSelectElement>('s-cont').value === '1',
    gapIn: n('s-gap', settings.gapIn),
    trimFirst: $<HTMLInputElement>('s-trim').checked,
    trimIn: Math.min(2, Math.max(0.25, n('s-trim-in', settings.trimIn))),
    calibration: settings.calibration ?? {},
    target: settings.target ?? '',
  };
}

async function printAlignment(tapeIn: number) {
  settings = await window.caprock.saveSettings(readSettingsForm());
  const canvas = renderAlignmentTest(tapeIn, 6, settings.dpi);
  const label = toBitmap(canvas, tapeIn, 6, Math.round(settings.offsetXIn * settings.dpi), Math.round(settings.offsetYIn * settings.dpi));
  $('s-msg').textContent = 'Sending alignment test…';
  const r = await window.caprock.print([{ label, copies: 1 }]);
  $('s-msg').textContent = r.ok ? `Alignment test sent for ${tapeIn}" tape (uses 6" of tape).` : r.message;
}

// ---------- label list ----------
let deleteArmed = false;

/** groups the person has rolled up; remembered on this computer */
const closedGroups = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('closedGroups') ?? '[]') as string[]; } catch { return []; } })());

function buildList() {
  const list = $('template-list');
  list.innerHTML = '';
  const groups = new Map<string, Template[]>();
  for (const t of allTemplates()) groups.set(t.group, [...(groups.get(t.group) ?? []), t]);
  for (const [group, items] of groups) {
    const head = document.createElement('button');
    head.className = 'group-title';
    const body = document.createElement('div');
    body.className = 'group-body';
    const sync = () => {
      const open = !closedGroups.has(group);
      head.setAttribute('aria-expanded', String(open));
      body.hidden = !open;
    };
    head.append(group);
    const count = document.createElement('span');
    count.className = 'count';
    count.textContent = String(items.length);
    head.append(count);
    head.addEventListener('click', () => {
      if (closedGroups.has(group)) closedGroups.delete(group); else closedGroups.add(group);
      localStorage.setItem('closedGroups', JSON.stringify([...closedGroups]));
      sync();
    });
    sync();
    for (const t of items) {
      const b = document.createElement('button');
      b.className = 'tpl';
      b.dataset.id = t.id;
      b.setAttribute('aria-pressed', String(t.id === template.id));
      const name = document.createElement('strong');
      name.textContent = t.name;
      const desc = document.createElement('span');
      desc.textContent = t.description;
      if (t.bin) { b.classList.add('has-pic'); b.innerHTML = binSvg(t.bin, t.bin.colors[0], false); }
      b.append(name, desc);
      b.addEventListener('click', () => { if (!designing()) selectTemplate(t); });
      body.append(b);
    }
    list.append(head, body);
  }
}

// ---------- designer ----------
function setDesignMode(on: boolean) {
  $('design-panel').hidden = !on;
  $('print-panel').hidden = on;
  $('template-list').classList.toggle('locked', on);
  for (const id of ['new-label', 'import-label']) $<HTMLButtonElement>(id).disabled = on;
  $('edit-label').hidden = on;
  if (on) { $('export-label').hidden = true; $('delete-label').hidden = true; }
  $('stage-hint').textContent = on
    ? 'Drag a piece to move it. Drag its red corner to resize it. The sample number 100355 stands in for the unit number.'
    : 'This preview is the exact image sent to the printer, dot for dot.';
}

let fontsLoaded = false;
/** The fonts installed on this computer, for the designer's font list. */
async function loadFonts() {
  if (fontsLoaded) return;
  fontsLoaded = true;
  let names: string[] = [];
  try {
    const q = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts;
    if (q) names = [...new Set((await q.call(window)).map((f) => f.family))];
  } catch { /* not allowed or not there: fall back to the well-known list */ }
  if (!names.length) {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const probe = 'mmmmmmmmmmlli WQ 0123456789';
    const width = (font: string) => { ctx.font = `72px ${font}`; return ctx.measureText(probe).width; };
    const bases = ['monospace', 'serif'].map((b) => [b, width(b)] as const);
    names = COMMON_FONTS.filter((f) => bases.some(([b, w]) => width(`"${f}", ${b}`) !== w));
  }
  setFonts(names.filter((f) => f && !f.startsWith('.') && f !== 'Montserrat').sort((x, y) => x.localeCompare(y)).slice(0, 400));
}
const COMMON_FONTS = ['Arial', 'Arial Black', 'Arial Narrow', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Courier New', 'Franklin Gothic Medium', 'Futura', 'Garamond', 'Georgia', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Impact', 'Lucida Sans Unicode', 'Optima', 'Palatino', 'Rockwell', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Avenir', 'Avenir Next', 'Avenir Next Condensed', 'DIN Alternate', 'DIN Condensed', 'Copperplate', 'American Typewriter', 'Menlo', 'Stencil'];

function openDesigner(t: Template, fresh: boolean) {
  void loadFonts();
  beginDesign(t, fresh, { redraw: (quick) => refresh(quick), dpi: () => settings.dpi });
  tape = t.tape;
  reversed = t.inverted;
  $('tpl-name').textContent = fresh ? 'New label' : `Editing: ${t.name}`;
  $('tpl-desc').textContent = 'Changes are only kept when you press Save label.';
  $('d-toast').textContent = '';
  setDesignMode(true);
  syncTape();
  refresh();
}

async function closeDesigner(save: boolean) {
  if (!save) {
    endDesign();
    setDesignMode(false);
    selectTemplate(template);
    return;
  }
  const t = finishedDraft();
  t.tape = tape;
  t.inverted = reversed;
  const next = draftIsNew() ? [...custom, t] : custom.map((c) => (c.id === t.id ? t : c));
  custom = await window.caprock.saveCustom(next);
  await loadPhotos(custom);
  endDesign();
  setDesignMode(false);
  const saved = custom.find((c) => c.id === t.id) ?? TEMPLATES[0];
  template = saved;
  buildList();
  selectTemplate(saved);
  toast(`Saved "${saved.name}". It is under My labels.`, 'ok');
}

// ---------- hub connection ----------
function fillHub(h: HubStatus) {
  const s = h.settings;
  $<HTMLInputElement>('h-enabled').checked = s.enabled;
  $<HTMLInputElement>('h-key').value = s.key || '(made when you turn this on and save)';
  $<HTMLInputElement>('h-port').value = String(s.port);
  $<HTMLInputElement>('h-url').value = `http://127.0.0.1:${s.port}`;
  $<HTMLTextAreaElement>('h-origins').value = s.origins.join('\n');
  $('h-state').textContent = h.error ? h.error : !s.enabled ? 'Off.' : h.running ? `On. Listening on this computer, port ${s.port}.` : 'Turned on, but not running yet. Press Save.';
  $('h-state').className = `hint ${h.error ? 'bad-text' : h.running ? 'ok-text' : ''}`;
  $('h-sample').textContent = [
    `// Print every label for a unit (the app picks the set from the unit number)`,
    `fetch("http://127.0.0.1:${s.port}/v1/print", {`,
    `  method: "POST",`,
    `  headers: { "Content-Type": "application/json", "Authorization": "Bearer ${s.key || 'YOUR-KEY'}" },`,
    `  body: JSON.stringify({ unit: "100120", copies: 1 })`,
    `}).then(r => r.json()).then(console.log);`,
    ``,
    `// Or name the labels yourself`,
    `// body: JSON.stringify({ unit: "100120", labels: [`,
    `//   { template: "unit-4x12", copies: 2 },`,
    `//   { template: "warning-electrical" } ] })`,
    ``,
    `// GET /v1/ping (no key)   GET /v1/status   GET /v1/templates   GET /v1/label-set?unit=100120`,
  ].join('\n');
}

function fillAdmin() {
  $<HTMLInputElement>('pin-new').value = '';
}

// ---------- check a print ----------
type Margins = { left: number; right: number; top: number; bottom: number };
let checkPlan: { xIn: number; yIn: number } | null = null;

const inches = (v: number) => `${Math.abs(v).toFixed(2)}"`;

/** What the blank space on each side should be for the label on screen, and a description for Claude. */
function expectedFor(): { margins: Margins; widthIn: number; heightIn: number; description: string } {
  const border = $<HTMLInputElement>('border').checked;
  const canvas = renderLabel(template, { values: fieldsFilled() ? values : SAMPLE, border, reversed, dpi: 100 });
  const m = reversed ? { left: 0, right: 0, top: 0, bottom: 0 } : inkMargins(canvas, 100, false) ?? { left: 0, right: 0, top: 0, bottom: 0 };
  const widthIn = template.portrait ? template.tapeIn : template.lengthIn;
  const heightIn = template.portrait ? template.lengthIn : template.tapeIn;
  const description = [
    template.description,
    reversed
      ? `It is printed as a solid black background with ${tape} lettering, and the black is meant to reach every edge. Measure any unprinted ${tape} strip between each edge and where the black starts (0 when the black reaches the edge).`
      : `Black printing on ${tape} tape.${border ? ' It has a thin border line all the way around, about 1/8 inch in from each edge.' : ''}`,
    template.group === 'Rack labels' ? 'It shows one large letter (or two) in the middle and nothing else.' : template.fields.length ? 'It shows a large unit number, a line of contact details and the Caprock Rentals logo.' : '',
  ].filter(Boolean).join(' ');
  return { margins: m, widthIn, heightIn, description };
}

async function photoToJpeg(file: File): Promise<{ base64: string; url: string } | string> {
  let source: Blob = file;
  let bmp: ImageBitmap | null = null;
  try { bmp = await createImageBitmap(source); } catch { /* maybe an iPhone HEIC photo */ }
  if (!bmp) {
    const converted = await window.caprockPhoto.toJpeg(file).catch(() => null);
    if (converted) {
      source = new Blob([converted as BlobPart], { type: 'image/jpeg' });
      try { bmp = await createImageBitmap(source); } catch { /* fall through */ }
    }
  }
  if (!bmp) return 'This computer could not open that photo. Save it as a JPG and try again.';
  const s = Math.min(1, 2200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s);
  c.height = Math.round(bmp.height * s);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.88);
  return { base64: url.slice(url.indexOf(',') + 1), url };
}

function showCheck(r: PhotoCheckResult, want: Margins) {
  $('c-result').hidden = false;
  $('c-notes').textContent = r.notes;
  const rows: [string, number | null, number][] = [['Left', r.left, want.left], ['Right', r.right, want.right], ['Top', r.top, want.top], ['Bottom', r.bottom, want.bottom]];
  const table = $('c-table');
  table.innerHTML = '<tr><td></td><td class="n">On your print</td><td class="n">Should be</td></tr>';
  for (const [name, got, exp] of rows) {
    const tr = document.createElement('tr');
    const off = got !== null && Math.abs(got - exp) >= 0.03;
    tr.innerHTML = `<td>${name} blank space</td><td class="n ${off ? 'off' : ''}">${got === null ? 'could not tell' : inches(got)}</td><td class="n">${inches(exp)}</td>`;
    table.append(tr);
  }
  // how far the print sits from where it should, + = too far right / too far down
  const drift = (a: number | null, ea: number, b: number | null, eb: number) =>
    a !== null && b !== null ? ((a - ea) - (b - eb)) / 2 : a !== null ? a - ea : b !== null ? -(b - eb) : 0;
  const clampFix = (v: number) => (Math.abs(v) < 0.02 ? 0 : Math.max(-0.5, Math.min(0.5, Math.round(v * 100) / 100)));
  const dx = clampFix(drift(r.left, want.left, r.right, want.right));
  const dy = clampFix(drift(r.top, want.top, r.bottom, want.bottom));
  const plan = $('c-plan');
  if (!r.usable) {
    checkPlan = null;
    plan.textContent = 'Claude could not measure this photo. Try again with the whole label in the picture, flat, with a ruler next to it.';
  } else if (!dx && !dy) {
    checkPlan = null;
    plan.textContent = 'This label is printing where it should. Nothing to fix.';
  } else {
    checkPlan = { xIn: -dx, yIn: -dy };
    const parts = [dx ? `${inches(dx)} to the ${dx > 0 ? 'left' : 'right'}` : '', dy ? `${inches(dy)} ${dy > 0 ? 'up' : 'down'}` : ''].filter(Boolean);
    plan.textContent = `Fix: move the print ${parts.join(' and ')}.${r.confidence === 'low' ? ' Claude was not very sure about this photo, so print one to check after.' : ''}`;
  }
  $('c-apply').hidden = !checkPlan;
}

async function runCheck(file: File) {
  const state = $('c-state');
  $('c-result').hidden = true;
  $('c-apply').hidden = true;
  checkPlan = null;
  state.textContent = 'Getting the photo ready…';
  const jpg = await photoToJpeg(file);
  if (typeof jpg === 'string') { state.textContent = jpg; return; }
  $<HTMLImageElement>('c-thumb').src = jpg.url;
  state.textContent = 'Claude is measuring the photo. This takes up to a minute…';
  const want = expectedFor();
  const r = await window.caprock.checkPhoto({ imageBase64: jpg.base64, labelName: template.name, widthIn: want.widthIn, heightIn: want.heightIn, description: want.description });
  if (typeof r === 'string') { state.textContent = r; return; }
  state.textContent = '';
  showCheck(r, want.margins);
}

function showUpdate(u: UpdateStatus) {
  $('update-msg').textContent = u.message;
  $('update-check').hidden = u.state === 'off' || u.state === 'ready';
  $<HTMLButtonElement>('update-check').disabled = u.state === 'checking' || u.state === 'downloading';
  $('update-install').hidden = u.state !== 'ready';
}

// ---------- start ----------
async function start() {
  settings = await window.caprock.getSettings();
  await loadAssets();

  custom = await window.caprock.listCustom();
  await loadPhotos(custom);
  setFonts([]);
  buildList();
  $('version').textContent = `Version ${await window.caprock.version()}`;

  document.querySelectorAll<HTMLButtonElement>('#tape-seg button').forEach((b) =>
    b.addEventListener('click', () => { tape = b.dataset.tape as TapeColor; syncTape(); refresh(); }));
  document.querySelectorAll<HTMLButtonElement>('#style-seg button').forEach((b) =>
    b.addEventListener('click', () => { reversed = b.dataset.rev === '1'; syncTape(); refresh(); }));
  $('border').addEventListener('change', () => refresh());
  $('copies').addEventListener('input', () => refresh());
  $('copies-minus').addEventListener('click', () => { $<HTMLInputElement>('copies').value = String(Math.max(1, copies() - 1)); refresh(); });
  $('copies-plus').addEventListener('click', () => { $<HTMLInputElement>('copies').value = String(Math.min(99, copies() + 1)); refresh(); });
  // the printer pill opens the list of printers to print on
  const pmenu = $('printer-menu');
  const setPrinterMenu = (open: boolean) => { pmenu.hidden = !open; $('status').setAttribute('aria-expanded', String(open)); };
  const choosePrinter = async (target: string) => {
    setPrinterMenu(false);
    settings = await window.caprock.saveSettings({ ...settings, target });
    const r = await checkPrinter();
    toast(r.message, r.ok ? 'ok' : 'bad');
    refresh();
  };
  $('status').addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!pmenu.hidden) { setPrinterMenu(false); return; }
    const printers = await window.caprock.listPrinters();
    pmenu.innerHTML = '';
    const cap = (t: string) => { const c = document.createElement('div'); c.className = 'cap'; c.textContent = t; pmenu.append(c); };
    const item = (label: string, note: string, target: string | null, checked = false) => {
      const b = document.createElement('button');
      const span = document.createElement('span');
      span.textContent = label;
      if (note) { const s = document.createElement('small'); s.textContent = ` ${note}`; span.append(s); }
      b.append(span);
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(checked));
      b.addEventListener('click', () => (target === null ? void checkPrinter().then((r) => { setPrinterMenu(false); toast(r.message, r.ok ? 'ok' : 'bad'); }) : void choosePrinter(target)));
      pmenu.append(b);
    };
    cap('Label printer');
    item('LabelTac Pro X', `tape · ${settings.host}`, '', !onPaper());
    cap('Paper printers on this computer');
    if (!printers.length) { const n = document.createElement('div'); n.className = 'cap'; n.style.textTransform = 'none'; n.style.letterSpacing = '0'; n.textContent = 'None found. Add the printer to this computer first, then look here again.'; pmenu.append(n); }
    for (const p of printers) item(p.displayName, p.isDefault ? 'default' : '', p.name, settings.target === p.name);
    if (onPaper() && !printers.some((p) => p.name === settings.target)) item(settings.target, 'not found right now', settings.target, true);
    const sep = document.createElement('div'); sep.className = 'sep'; pmenu.append(sep);
    item('Check the printer again', '', null);
    setPrinterMenu(true);
  });
  document.addEventListener('click', (e) => { if (!pmenu.hidden && !pmenu.contains(e.target as Node)) setPrinterMenu(false); });
  $('trim-tape').addEventListener('click', async () => {
    toast('Trimming the tape end…');
    const r = await window.caprock.trimTape(template.tapeIn);
    toast(r.message, r.ok ? 'ok' : 'bad');
  });

  document.querySelectorAll<HTMLButtonElement>('#card-mode button').forEach((b) => b.addEventListener('click', () => {
    cardMode = b.dataset.mode === 'page' ? 'page' : 'one';
    applyCardMode();
    refresh();
  }));
  $('page-fill').addEventListener('click', () => {
    const v = fieldVals();
    slots = slots.map((s) => (slotEmpty(s) ? { ...v } : s));
    buildSheet();
    refresh();
  });
  $('page-clear').addEventListener('click', () => { slots[slot] = {}; selectSlot(slot); });
  $('print').addEventListener('click', () => {
    if (pageOn()) {
      const cards = readySlots();
      if (cards.length) void send(cards.map((c) => ({ vals: { ...c.v }, copies: 1, slot: c.i })), `${cards.length} card${cards.length === 1 ? '' : 's'} on one sheet`);
      return;
    }
    if (!fieldsFilled()) return;
    const n = copies();
    void send([{ vals: { ...values }, copies: n, center: !!template.paper && n === 1 }], `${template.fields.length ? values[template.fields[0].key] : template.name}${n > 1 ? ` × ${n}` : ''}`);
  });

  $('batch').addEventListener('input', () => { batchArmed = false; updateBatch(); });
  $('import-csv').addEventListener('click', () => $<HTMLInputElement>('csv-file').click());
  $('csv-file').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const text = await f.text();
    $<HTMLTextAreaElement>('batch').value = template.paper ? text.trim() : parseUnitList(text).join('\n');
    (e.target as HTMLInputElement).value = '';
    batchArmed = false;
    updateBatch();
    const found = batchList().length;
    const kind = template.paper ? 'cards' : 'unit numbers';
    toast(found ? `Loaded ${found} ${kind} from ${f.name}.` : `No ${kind} found in ${f.name}.`, found ? 'ok' : 'bad');
  });
  $('print-batch').addEventListener('click', () => {
    const units = batchList();
    if (!units.length) return;
    if (!batchArmed) { batchArmed = true; updateBatch(); return; }
    batchArmed = false;
    const n = copies();
    void send(units.map((u) => ({ vals: { ...values, ...u }, copies: n })), `${units.length * n} ${template.paper ? 'cards' : 'labels'}`);
  });

  const dlg = $<HTMLDialogElement>('settings');
  $('open-settings').addEventListener('click', () => { $('menu').hidden = true; fillSettingsForm(settings); $('s-msg').textContent = ''; dlg.showModal(); });
  $('s-cancel').addEventListener('click', () => dlg.close());
  $('s-cal-clear').addEventListener('click', async () => {
    settings = await window.caprock.saveSettings({ ...readSettingsForm(), calibration: {} });
    fillSettingsForm(settings);
    $('s-msg').textContent = 'Photo corrections cleared.';
  });
  $('s-save').addEventListener('click', async () => { settings = await window.caprock.saveSettings(readSettingsForm()); dlg.close(); refresh(); void checkPrinter(); });
  $('s-test').addEventListener('click', async () => {
    $('s-msg').textContent = 'Checking…';
    $('s-msg').textContent = (await window.caprock.testConnection(readSettingsForm())).message;
  });
  $('s-align4').addEventListener('click', () => void printAlignment(4));
  $('s-align2').addEventListener('click', () => void printAlignment(2));

  // designer
  initDesigner();
  $('new-label').addEventListener('click', () => openDesigner(blankTemplate(), true));
  $('edit-label').addEventListener('click', () => (isCustom(template) ? openDesigner(template, false) : openDesigner(copyOf(template), true)));
  $('d-cancel').addEventListener('click', () => void closeDesigner(false));
  $('d-save').addEventListener('click', () => void closeDesigner(true));
  $('export-label').addEventListener('click', async () => { const m = await window.caprock.exportTemplate(template); if (m) toast(m, 'ok'); });
  $('import-label').addEventListener('click', async () => {
    const r = await window.caprock.importTemplate();
    if (typeof r === 'string') { if (r) toast(r, 'bad'); return; }
    custom = await window.caprock.saveCustom([...custom, r]);
    await loadPhotos(custom);
    const added = custom.find((c) => c.id === r.id) ?? custom[custom.length - 1];
    buildList();
    selectTemplate(added);
    toast(`Added "${added.name}" to My labels.`, 'ok');
  });
  $('delete-label').addEventListener('click', async () => {
    if (!isCustom(template)) return;
    if (!deleteArmed) { deleteArmed = true; $('delete-label').textContent = 'Click again to delete this label'; return; }
    const name = template.name;
    custom = await window.caprock.saveCustom(custom.filter((c) => c.id !== template.id));
    template = TEMPLATES[0];
    buildList();
    selectTemplate(TEMPLATES[0]);
    toast(`Deleted "${name}".`, 'ok');
  });

  // hub connection
  const hub = $<HTMLDialogElement>('hub');
  const readHub = (h: HubStatus) => ({
    ...h.settings,
    enabled: $<HTMLInputElement>('h-enabled').checked,
    port: Math.round(Number($<HTMLInputElement>('h-port').value)) || h.settings.port,
    origins: $<HTMLTextAreaElement>('h-origins').value.split(/[\n,]+/).map((o) => o.trim()).filter(Boolean),
  });
  let hubNow = await window.caprock.getHub();
  fillHub(hubNow);

  // the three-dot menu
  const menu = $('menu');
  const setMenu = (open: boolean) => { menu.hidden = !open; $('open-menu').setAttribute('aria-expanded', String(open)); };
  $('open-menu').addEventListener('click', (e) => { e.stopPropagation(); setMenu(menu.hidden); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !menu.contains(e.target as Node)) setMenu(false); });

  // Cavvy connection sits behind the admin PIN
  const pinDlg = $<HTMLDialogElement>('pin');
  const openHub = async () => {
    hubNow = await window.caprock.getHub();
    fillHub(hubNow);
    fillAdmin();
    $('h-msg').textContent = '';
    hub.showModal();
  };
  $('open-hub').addEventListener('click', async () => {
    setMenu(false);
    const a = await window.caprock.adminStatus();
    $('pin-title').textContent = a.hasPin ? 'Admin PIN' : 'Create the admin PIN';
    $('pin-hint').textContent = a.hasPin
      ? 'Cavvy connection is for admins. Type the admin PIN to open it.'
      : 'Cavvy connection is for admins. Choose a PIN of 4 to 12 digits. Anyone who knows it can change these settings on this computer, so keep it to yourself.';
    $<HTMLInputElement>('pin-again').hidden = a.hasPin;
    $('pin-ok').textContent = a.hasPin ? 'Open' : 'Create PIN';
    $<HTMLInputElement>('pin-input').value = '';
    $<HTMLInputElement>('pin-again').value = '';
    $('pin-msg').textContent = '';
    pinDlg.showModal();
    $<HTMLInputElement>('pin-input').focus();
  });
  const submitPin = async () => {
    const pin = $<HTMLInputElement>('pin-input').value.trim();
    const again = $<HTMLInputElement>('pin-again');
    if (!again.hidden && again.value.trim() !== pin) { $('pin-msg').textContent = 'The two PINs do not match.'; return; }
    const r = await window.caprock.adminUnlock(pin);
    if (typeof r === 'string') { $('pin-msg').textContent = r; return; }
    pinDlg.close();
    await openHub();
  };
  $('pin-ok').addEventListener('click', () => void submitPin());
  $('pin-cancel').addEventListener('click', () => pinDlg.close());
  for (const id of ['pin-input', 'pin-again']) $(id).addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Enter') { e.preventDefault(); void submitPin(); } });
  hub.addEventListener('close', () => void window.caprock.adminLock());
  $('pin-change').addEventListener('click', async () => {
    const r = await window.caprock.adminChangePin($<HTMLInputElement>('pin-new').value.trim());
    $('h-msg').textContent = typeof r === 'string' ? r : 'Admin PIN changed.';
    if (typeof r !== 'string') fillAdmin();
  });
  $('h-cancel').addEventListener('click', () => hub.close());

  // check a print
  const check = $<HTMLDialogElement>('check');
  const syncCheck = () => { $('c-reset').hidden = !settings.calibration?.[template.id]; };
  $('open-check').addEventListener('click', () => {
    if (designing()) return;
    $('c-label').textContent = template.name;
    $('c-state').textContent = '';
    $('c-result').hidden = true;
    $('c-apply').hidden = true;
    checkPlan = null;
    syncCheck();
    check.showModal();
  });
  $('c-close').addEventListener('click', () => check.close());
  $('c-pick').addEventListener('click', () => $<HTMLInputElement>('c-file').click());
  $('c-file').addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (f) void runCheck(f);
  });
  check.addEventListener('dragover', (e) => e.preventDefault());
  check.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files?.[0]; if (f) void runCheck(f); });
  $('c-apply').addEventListener('click', async () => {
    if (!checkPlan) return;
    const was = settings.calibration?.[template.id] ?? { xIn: 0, yIn: 0 };
    const lim = (v: number) => Math.max(-0.75, Math.min(0.75, Math.round(v * 100) / 100));
    const next = { xIn: lim(was.xIn + checkPlan.xIn), yIn: lim(was.yIn + checkPlan.yIn) };
    settings = await window.caprock.saveSettings({ ...settings, calibration: { ...settings.calibration, [template.id]: next } });
    checkPlan = null;
    $('c-apply').hidden = true;
    $('c-plan').textContent = `Saved. "${template.name}" now prints with that fix. Print one to check.`;
    syncCheck();
  });
  $('c-reset').addEventListener('click', async () => {
    const rest = { ...settings.calibration };
    delete rest[template.id];
    settings = await window.caprock.saveSettings({ ...settings, calibration: rest });
    $('c-state').textContent = `Removed the correction for "${template.name}".`;
    syncCheck();
  });

  // help box
  const helpQ = $<HTMLInputElement>('help-q');
  const helpPanel = $('help-panel');
  const showHelp = () => {
    const found = searchHelp(helpQ.value);
    const host = $('help-results');
    host.innerHTML = '';
    if (!found.length) {
      const none = document.createElement('p');
      none.className = 'help-none';
      none.textContent = 'Nothing in the help matches that. Try other words, or ask Claude below.';
      host.append(none);
    }
    found.slice(0, helpQ.value.trim() ? 6 : HELP.length).forEach((t, i) => {
      const d = document.createElement('details');
      d.className = 'help-item';
      d.open = !!helpQ.value.trim() && i === 0;
      const s = document.createElement('summary');
      s.textContent = t.title;
      const b = document.createElement('p');
      b.textContent = t.body;
      d.append(s, b);
      host.append(d);
    });
    $('help-ask').hidden = helpQ.value.trim().length < 4;
    helpPanel.hidden = false;
  };
  helpQ.addEventListener('focus', showHelp);
  helpQ.addEventListener('input', () => { $('help-answer').textContent = ''; showHelp(); });
  helpQ.addEventListener('keydown', (e) => { if (e.key === 'Escape') { helpPanel.hidden = true; helpQ.blur(); } });
  document.addEventListener('click', (e) => { if (!helpPanel.hidden && !(e.target as HTMLElement).closest('.help-box')) helpPanel.hidden = true; });
  $('help-ask').addEventListener('click', async () => {
    const btn = $<HTMLButtonElement>('help-ask');
    btn.disabled = true;
    $('help-answer').textContent = 'Asking Claude…';
    $('help-answer').textContent = await window.caprock.askHelp(helpQ.value, helpText());
    btn.disabled = false;
  });
  $('menu-help').addEventListener('click', (e) => { e.stopPropagation(); setMenu(false); helpQ.value = ''; helpQ.focus(); showHelp(); });

  // drag a picture from the computer onto the label being designed
  const tapeEl = $('tape');
  const hasFiles = (e: DragEvent) => designing() && !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  tapeEl.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); $('drop-hint').hidden = false; });
  tapeEl.addEventListener('dragleave', () => { $('drop-hint').hidden = true; });
  tapeEl.addEventListener('drop', async (e) => {
    $('drop-hint').hidden = true;
    if (!hasFiles(e)) return;
    e.preventDefault();
    const f = e.dataTransfer!.files[0];
    if (f) $('d-toast').textContent = await addPhoto(f);
  });
  $('h-save').addEventListener('click', async () => { hubNow = await window.caprock.saveHub(readHub(hubNow)); fillHub(hubNow); $('h-msg').textContent = hubNow.error ? '' : 'Saved.'; });
  $('h-copy').addEventListener('click', async () => { if (hubNow.settings.key) { await window.caprock.copy(hubNow.settings.key); $('h-msg').textContent = 'Key copied.'; } });
  $('h-copy-sample').addEventListener('click', async () => { await window.caprock.copy($('h-sample').textContent ?? ''); $('h-msg').textContent = 'Copied.'; });
  let keyArmed = false;
  $('h-newkey').addEventListener('click', async () => {
    if (hubNow.settings.key && !keyArmed) { keyArmed = true; $('h-msg').textContent = 'A new key stops the old one working in Cavvy. Click New key again to go ahead.'; return; }
    keyArmed = false;
    hubNow = await window.caprock.newHubKey();
    fillHub(hubNow);
    $('h-msg').textContent = 'New key made. Paste it into Cavvy.';
  });
  window.caprock.onHubRender((id, labels) => {
    let out: PrintJob[] | string;
    try { out = jobsForHub(labels); } catch (e) { out = `Could not draw the labels: ${(e as Error).message}`; }
    window.caprock.hubRendered(id, out);
  });
  window.caprock.onHubPrinted((r) => { toast(r.message, r.ok ? 'ok' : 'bad'); labelTacStatus(r.ok); });

  // updates
  showUpdate(await window.caprock.getUpdate());
  window.caprock.onUpdate(showUpdate);
  $('update-check').addEventListener('click', async () => showUpdate(await window.caprock.checkUpdate()));
  $('update-install').addEventListener('click', () => void window.caprock.installUpdate());

  new ResizeObserver(() => fitPreview()).observe($('tape').parentElement!);

  values.unit = '';
  selectTemplate(TEMPLATES[0]);

  if (new URLSearchParams(location.search).has('selftest')) { await selftest(); return; }
  void checkPrinter();
}

/** Automated check used during development: renders, "prints" to files, takes screenshots. */
async function selftest() {
  const st = window.caprockSelftest;
  const png = async (c: HTMLCanvasElement) => new Uint8Array(await (await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'))).arrayBuffer());
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  for (const t of TEMPLATES) {
    selectTemplate(t);
    values.unit = '100355';
    const inp = $('fields').querySelector('input') as HTMLInputElement | null;
    if (inp) inp.value = '100355';
    if (t.group === 'Rack labels') { values.row = t.tapeIn === 2 ? 'A' : 'AA'; if (inp) inp.value = values.row; }
    if (t.paper) {
      Object.assign(values, { what: 'PADLOCK', make: 'MASTER LOCK', part: '141DLF', bin: 'A1' });
      $('fields').querySelectorAll('input').forEach((i, n) => { i.value = values[t.fields[n].key]; });
    }
    refresh();
    await wait(150);
    await st.shot(`screen-${t.id}.png`);
    await st.save(`label-${t.id}.png`, await png(currentRender()));
  }
  selectTemplate(TEMPLATES[0]);
  tape = 'yellow'; reversed = true; syncTape(); refresh();
  await wait(150);
  await st.shot('screen-yellow-reversed.png');
  selectTemplate(TEMPLATES[0]);
  $<HTMLTextAreaElement>('batch').value = 'Unit\n100120\n100220\n\n100320';
  updateBatch();
  const units = batchList().map((u) => u.unit);
  await window.caprock.print(units.map((u) => jobFor({ unit: u }, 2)));
  await st.save('batch.json', JSON.stringify({ units, count: $('batch-count').textContent, button: $('print-batch').textContent }));
  await st.shot('screen-batch.png');
  fillSettingsForm(settings);
  $<HTMLDialogElement>('settings').showModal();
  await wait(150);
  await st.shot('screen-settings.png');
  $<HTMLDialogElement>('settings').close();

  // designer: new label, add pieces, save, reopen
  $('new-label').click();
  $<HTMLInputElement>('d-name').value = 'Selftest label';
  $('d-add-unit').click();
  $('d-add-bar').click();
  $('d-add-lines').click();
  // a piece in the Caprock font, a logo from the new set, a thick border
  $('d-add-text').click();
  const fontSel = $<HTMLSelectElement>('d-font');
  fontSel.value = 'caprock';
  fontSel.dispatchEvent(new Event('change'));
  const picSel = $<HTMLSelectElement>('d-add-pic');
  picSel.value = 'logo-stacked';
  picSel.dispatchEvent(new Event('change'));
  const bw = $<HTMLSelectElement>('d-border-w');
  bw.value = '0.125';
  bw.dispatchEvent(new Event('change'));
  // a dropped-in picture
  const pic = document.createElement('canvas');
  pic.width = 300; pic.height = 200;
  const pc = pic.getContext('2d')!;
  pc.fillStyle = '#fff'; pc.fillRect(0, 0, 300, 200);
  pc.fillStyle = '#c00'; pc.beginPath(); pc.arc(150, 100, 80, 0, 7); pc.fill();
  const blob = await new Promise<Blob>((r) => pic.toBlob((b) => r(b!), 'image/png'));
  await st.save('photo-msg.txt', `[${await addPhoto(blob)}]`);
  // lay the pieces out so the screenshot is readable
  const spots = [[0.05, 0.05, 0.4, 0.2], [0.72, 0.72, 0.25, 0.22], [0.5, 0.05, 0.45, 0.2], [0.05, 0.3, 0.9, 0.08], [0.05, 0.42, 0.4, 0.2], [0.3, 0.68, 0.4, 0.26], [0.5, 0.42, 0.3, 0.22], [0.02, 0.68, 0.2, 0.28]];
  currentDraft().elements.forEach((e, i) => { const s = spots[i]; if (s) e.box = { x: s[0], y: s[1], w: s[2], h: s[3] }; });
  const capText = currentDraft().elements[5];
  if (capText.type === 'text') capText.text = 'CAPROCK FONT';
  refresh();
  await wait(400);
  await st.shot('screen-designer.png');
  $('d-save').click();
  await wait(400);
  await st.shot('screen-designer-saved.png');
  await st.save('custom.json', JSON.stringify(custom));
  $('edit-label').click();
  await wait(200);
  await st.shot('screen-designer-edit.png');
  $('d-cancel').click();

  // hub: turn it on and print through the real local address
  const hubResult = await st.hub();
  await st.save('hub.json', JSON.stringify(hubResult, null, 2));
  const locked = await window.caprock.getHub();
  $('open-menu').click();
  await wait(150);
  await st.shot('screen-menu.png');
  $('open-hub').click();
  await wait(300);
  await st.shot('screen-pin.png');
  $<HTMLInputElement>('pin-input').value = '2468';
  $<HTMLInputElement>('pin-again').value = '2468';
  $('pin-ok').click();
  await wait(500);
  await st.shot('screen-hub.png');
  const open = await window.caprock.getHub();
  $<HTMLDialogElement>('hub').close();
  await wait(100);
  const wrong = await window.caprock.adminUnlock('1111');
  const afterLock = await window.caprock.getHub();
  await st.save('admin.json', JSON.stringify({ lockedKey: locked.settings.key, openKeyLen: open.settings.key.length, wrong, afterLockKey: afterLock.settings.key, status: await window.caprock.adminStatus() }, null, 2));

  // photo check without a key, help, trim, rolled-up groups
  selectTemplate(TEMPLATES[0]);
  $('open-check').click();
  await wait(150);
  const noKey = await window.caprock.checkPhoto({ imageBase64: 'x'.repeat(2000), labelName: 't', widthIn: 12, heightIn: 4, description: 'd' });
  $('c-state').textContent = typeof noKey === 'string' ? noKey : 'unexpected';
  showCheck({ usable: true, left: 0.31, right: 0.19, top: 0.16, bottom: 0.16, measuredWidthIn: 12.4, measuredHeightIn: 4, confidence: 'medium', notes: 'There is more blank space on the left side than on the right.' }, expectedFor().margins);
  await wait(150);
  await st.shot('screen-check.png');
  await st.save('check.json', JSON.stringify({ noKey, plan: checkPlan, expected: expectedFor() }, null, 2));
  $<HTMLDialogElement>('check').close();
  const helpQ = $<HTMLInputElement>('help-q');
  helpQ.value = 'label is off center';
  helpQ.dispatchEvent(new Event('input'));
  await wait(150);
  await st.shot('screen-help.png');
  await st.save('help.json', JSON.stringify({ found: searchHelp('printer red not working').map((t) => t.title).slice(0, 3), ask: await window.caprock.askHelp('how do I print', helpText()) }));
  $('help-panel').hidden = true;
  await st.save('trim.json', JSON.stringify(await window.caprock.trimTape(4)));
  $('status').click();
  await wait(300);
  await st.shot('screen-printers.png');
  $('status').click();
  settings = await window.caprock.saveSettings({ ...settings, target: 'Test HP' });
  await checkPrinter();
  values.unit = '100355';
  $('print').click();
  await wait(1200);
  await st.shot('screen-paper.png');
  await st.save('paper.json', JSON.stringify({ toast: $('toast').textContent, status: $('status').textContent, printers: await window.caprock.listPrinters() }));
  // bin cards: refused on the label printer, laid out several to a sheet on a paper printer
  // rack row letters: a batch of letters, one per line
  selectTemplate(TEMPLATES.find((t) => t.id === 'rack-row-4')!);
  $<HTMLTextAreaElement>('batch').value = 'a\nB\nC\naa';
  updateBatch();
  await st.save('rack.json', JSON.stringify({ rows: batchList(), hint: $('batch-hint').textContent, button: $('print-batch').textContent }));
  const binT = TEMPLATES.find((t) => t.id === 'bin-small')!;
  selectTemplate(binT);
  $<HTMLTextAreaElement>('batch').value = 'What it is, Who makes it, Part number, Bin\nPadlock, Master Lock, 141DLF, A1\nGrommet kit 1/2", General Tools, 1261-2, A2\nZip ties 11", , , B1\nWire nuts, Ideal, 30-451, B2\nCamera mount bolt, , M8x25, C1\nFuse 15A, Bussmann, ATC-15, C2\nHeat shrink assorted, , , D1';
  updateBatch();
  const cards = batchList();
  const cardCount = $('batch-count').textContent;
  $('print-batch').click();
  $('print-batch').click();
  await wait(1500);
  await st.shot('screen-bin-batch.png');
  const sentCards = $('toast').textContent;
  // a full page: click spots on the sheet, type each card, print them where they sit
  (document.querySelector('#card-mode button[data-mode="page"]') as HTMLElement).click();
  const pgType = (key: string, text: string) => { const i = $<HTMLInputElement>(`f-${key}`); i.value = text; i.dispatchEvent(new Event('input')); };
  const pgSpots = () => [...document.querySelectorAll<HTMLElement>('#sheet-view .spot')];
  const spotCount = pgSpots().length;
  pgType('what', 'Padlock'); pgType('make', 'Master Lock'); pgType('part', '141DLF'); pgType('bin', 'A1');
  pgSpots()[3].click();
  pgType('what', 'Zip ties 11"'); pgType('bin', 'B1');
  pgSpots()[9].click();
  pgType('what', 'Camera mount bolt'); pgType('part', 'M8x25'); pgType('bin', 'C1');
  pgSpots()[4].click();
  pgType('what', 'Fuse 15A');
  $('page-fill').click();
  pgSpots()[5].click();
  $('page-clear').click();
  await wait(200);
  const pageButton = $('print').textContent;
  const pageTitle = $('print-title').textContent;
  await st.shot('screen-bin-page.png');
  $('page-tools').scrollIntoView({ block: 'center' });
  await wait(100);
  await st.shot('screen-bin-page-tools.png');
  $('print').click();
  await wait(1500);
  const sentPage = $('toast').textContent;
  (document.querySelector('#card-mode button[data-mode="one"]') as HTMLElement).click();
  await wait(100);
  await st.shot('screen-bin-one.png');
  settings = await window.caprock.saveSettings({ ...settings, target: '' });
  await checkPrinter();
  Object.assign(values, { what: 'PADLOCK' });
  refresh();
  $('print').click();
  await wait(300);
  await st.save('bins.json', JSON.stringify({ cards, cardCount, sentCards, spotCount, pageButton, pageTitle, sentPage, refused: $('toast').textContent, hub: jobsForHub([{ template: 'bin-small', values: { what: 'X' } }]) }, null, 2));
  selectTemplate(TEMPLATES[0]);
  (document.querySelectorAll('.group-title')[1] as HTMLElement).click();
  (document.querySelectorAll('.group-title')[2] as HTMLElement).click();
  await wait(150);
  await st.shot('screen-groups.png');
  await st.done();
}

start().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<pre style="color:#ff6b5e;padding:20px">${String(e)}</pre>`); });
