import { parseUnitList } from '../shared/batch';
import type { Api, HubStatus, LabelRequest, PrinterSettings, PrintJob, TapeColor, UpdateStatus } from '../shared/types';
import { beginDesign, blankTemplate, copyOf, currentDraft, designing, draftIsNew, endDesign, finishedDraft, initDesigner, layoutOverlay } from './designer';
import { loadAssets, renderAlignmentTest, renderJob, renderLabel, toBitmap } from './render';
import { TEMPLATES, type Template } from '../shared/templates';

declare global {
  interface Window {
    caprock: Api;
    caprockSelftest: { shot(n: string): Promise<void>; save(n: string, d: Uint8Array | string): Promise<void>; done(): Promise<void>; hub(): Promise<unknown> };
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

function refresh(quick = false) {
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

const fieldsFilled = () => template.fields.every((f) => (values[f.key] ?? '').trim() !== '');

function selectTemplate(t: Template) {
  template = t;
  tape = t.tape;
  reversed = t.inverted;
  $<HTMLInputElement>('border').checked = t.border;
  $('tpl-name').textContent = t.name;
  $('tpl-desc').textContent = t.description;
  $('edit-label').textContent = isCustom(t) ? 'Edit this label' : 'Make my own version';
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
    input.className = 'unit';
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

async function checkPrinter() {
  setStatus(null, 'Printer: checking…');
  const r = await window.caprock.testConnection(settings);
  setStatus(r.ok, r.ok ? `Printer ready · ${settings.host}` : 'Printer not reachable');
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
    jobs.push(renderJob(t, { values: l.values ?? {}, border: l.border ?? t.border, reversed: l.reversed ?? t.inverted }, l.copies ?? 1, settings));
  }
  return jobs;
}

async function send(jobs: PrintJob[], what: string) {
  if (busy) return;
  busy = true;
  refresh();
  toast(`Sending ${what}…`);
  try {
    const r = await window.caprock.print(jobs);
    toast(r.ok ? `Printed ${what}.` : r.message, r.ok ? 'ok' : 'bad');
    setStatus(r.ok, r.ok ? `Printer ready · ${settings.host}` : 'Printer not reachable');
  } catch (e) {
    toast(`Something went wrong: ${(e as Error).message}`, 'bad');
  } finally {
    busy = false;
    refresh();
  }
}

const copies = () => Math.max(1, Math.min(99, Math.round(Number($<HTMLInputElement>('copies').value) || 1)));
const feet = (labels: number) => {
  const inches = labels * template.lengthIn;
  return inches >= 24 ? `${(inches / 12).toFixed(1)} ft of tape` : `${inches}" of tape`;
};

// ---------- batch ----------
let batchArmed = false;
const batchList = () => parseUnitList($<HTMLTextAreaElement>('batch').value);

function updateBatch() {
  const list = batchList();
  const n = list.length * copies();
  const btn = $<HTMLButtonElement>('print-batch');
  $('batch-count').textContent = list.length ? `${list.length} number${list.length === 1 ? '' : 's'} · ${feet(n)}` : '';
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

function buildList() {
  const list = $('template-list');
  list.innerHTML = '';
  let group = '';
  for (const t of allTemplates()) {
    if (t.group !== group) {
      group = t.group;
      const g = document.createElement('div');
      g.className = 'group-title';
      g.textContent = group;
      list.append(g);
    }
    const b = document.createElement('button');
    b.className = 'tpl';
    b.dataset.id = t.id;
    b.setAttribute('aria-pressed', String(t.id === template.id));
    const name = document.createElement('strong');
    name.textContent = t.name;
    const desc = document.createElement('span');
    desc.textContent = t.description;
    b.append(name, desc);
    b.addEventListener('click', () => { if (!designing()) selectTemplate(t); });
    list.append(b);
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

function openDesigner(t: Template, fresh: boolean) {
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
  const pill = $('open-hub');
  pill.classList.toggle('on', s.enabled && h.running);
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
  $('status').addEventListener('click', async () => { const r = await checkPrinter(); toast(r.message, r.ok ? 'ok' : 'bad'); });

  $('print').addEventListener('click', () => {
    if (!fieldsFilled()) return;
    const n = copies();
    void send([jobFor(values, n)], `${template.fields.length ? values.unit : template.name}${n > 1 ? ` × ${n}` : ''}`);
  });

  $('batch').addEventListener('input', () => { batchArmed = false; updateBatch(); });
  $('import-csv').addEventListener('click', () => $<HTMLInputElement>('csv-file').click());
  $('csv-file').addEventListener('change', async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    const found = parseUnitList(await f.text());
    $<HTMLTextAreaElement>('batch').value = found.join('\n');
    (e.target as HTMLInputElement).value = '';
    batchArmed = false;
    updateBatch();
    toast(found.length ? `Loaded ${found.length} unit numbers from ${f.name}.` : `No unit numbers found in ${f.name}.`, found.length ? 'ok' : 'bad');
  });
  $('print-batch').addEventListener('click', () => {
    const units = batchList();
    if (!units.length) return;
    if (!batchArmed) { batchArmed = true; updateBatch(); return; }
    batchArmed = false;
    const n = copies();
    void send(units.map((u) => jobFor({ ...values, unit: u }, n)), `${units.length * n} labels`);
  });

  const dlg = $<HTMLDialogElement>('settings');
  $('open-settings').addEventListener('click', () => { fillSettingsForm(settings); $('s-msg').textContent = ''; dlg.showModal(); });
  $('s-cancel').addEventListener('click', () => dlg.close());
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
  $('open-hub').addEventListener('click', async () => { hubNow = await window.caprock.getHub(); fillHub(hubNow); $('h-msg').textContent = ''; hub.showModal(); });
  $('h-cancel').addEventListener('click', () => hub.close());
  $('h-save').addEventListener('click', async () => { hubNow = await window.caprock.saveHub(readHub(hubNow)); fillHub(hubNow); $('h-msg').textContent = hubNow.error ? '' : 'Saved.'; });
  $('h-copy').addEventListener('click', async () => { if (hubNow.settings.key) { await window.caprock.copy(hubNow.settings.key); $('h-msg').textContent = 'Key copied.'; } });
  $('h-copy-sample').addEventListener('click', async () => { await window.caprock.copy($('h-sample').textContent ?? ''); $('h-msg').textContent = 'Copied.'; });
  let keyArmed = false;
  $('h-newkey').addEventListener('click', async () => {
    if (hubNow.settings.key && !keyArmed) { keyArmed = true; $('h-msg').textContent = 'A new key stops the old one working in the Hub. Click New key again to go ahead.'; return; }
    keyArmed = false;
    hubNow = await window.caprock.newHubKey();
    fillHub(hubNow);
    $('h-msg').textContent = 'New key made. Paste it into the Hub.';
  });
  window.caprock.onHubRender((id, labels) => {
    let out: PrintJob[] | string;
    try { out = jobsForHub(labels); } catch (e) { out = `Could not draw the labels: ${(e as Error).message}`; }
    window.caprock.hubRendered(id, out);
  });
  window.caprock.onHubPrinted((r) => { toast(r.message, r.ok ? 'ok' : 'bad'); setStatus(r.ok, r.ok ? `Printer ready · ${settings.host}` : 'Printer not reachable'); });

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
  const units = batchList();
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
  await wait(200);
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
  $('open-hub').click();
  await wait(300);
  await st.shot('screen-hub.png');
  await st.done();
}

start().catch((e) => { document.body.insertAdjacentHTML('beforeend', `<pre style="color:#ff6b5e;padding:20px">${String(e)}</pre>`); });
