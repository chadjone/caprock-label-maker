import { app, BrowserWindow, clipboard, ipcMain, session } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sheetHtml, type SheetCard } from '../shared/sheet';
import { TEMPLATES } from '../shared/templates';
import { buildBatch, buildTrim } from '../shared/tspl';
import { adminChangePin, adminLock, adminStatus, adminUnlock, isUnlocked } from './admin';
import { askHelp, checkPhoto } from './ai';
import type { HubSettings, LabelRequest, PaperLabel, PhotoCheckRequest, PrinterSettings, PrintJob, PrintResult, SystemPrinter } from '../shared/types';
import { exportTemplate, importTemplate, loadCustom, saveCustom } from './custom';
import { applyHub, hubStatus, loadHub, newKey, saveHub } from './hub';
import { sendJobs, testConnection } from './printer';
import { loadSettings, saveSettings } from './settings';
import { check, initUpdates, installNow, updateStatus } from './updates';

const selftestDir = process.env.CAPROCK_SELFTEST;
// the self-test keeps its settings in its own folder, never the real ones
if (selftestDir) app.setPath('userData', path.join(selftestDir, 'userdata'));
let mainWindow: BrowserWindow | null = null;

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1100,
    minHeight: 700,
    title: 'Caprock Label Maker',
    backgroundColor: '#14171c',
    show: !selftestDir,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'index.html'), selftestDir ? { query: { selftest: '1' } } : undefined);
  // the app never opens web pages inside itself
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  mainWindow = win;
  return win;
}

// ---------- printing ----------
let queue: Promise<unknown> = Promise.resolve();
/** the tape end has been trimmed since the app opened */
let trimmed = false;
/** Print jobs one batch at a time, whoever asked. */
function printJobs(jobs: PrintJob[]): Promise<PrintResult> {
  const run = async (): Promise<PrintResult> => {
    const settings = loadSettings();
    const fixed = jobs.map((j) => ({ ...j, label: { ...j.label, data: new Uint8Array(j.label.data) } }));
    let buffers: Buffer[];
    try {
      buffers = buildBatch(fixed, settings);
      // the first label after the app opens would otherwise come out with extra blank tape on its leading end
      if (!trimmed && settings.trimFirst && settings.cut !== 'off' && settings.continuous && fixed.length) buffers.unshift(buildTrim(fixed[0].label.widthIn, settings));
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
    if (selftestDir) {
      const n = fs.readdirSync(selftestDir).filter((f) => f.endsWith('.tspl')).length;
      buffers.forEach((b, i) => fs.writeFileSync(path.join(selftestDir, `job-${n + i}.tspl`), b));
      trimmed = true;
      return { ok: true, message: `selftest wrote ${buffers.length} job(s)` };
    }
    const r = await sendJobs(settings, buffers);
    if (r.ok) trimmed = true;
    return r;
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

// ---------- Hub connection ----------
let renderSeq = 0;
const waiting = new Map<number, (r: PrintJob[] | string) => void>();
ipcMain.on('hub:rendered', (_e, id: number, result: PrintJob[] | string) => { waiting.get(id)?.(result); waiting.delete(id); });

/** The window draws the labels (it has the fonts and artwork); this process sends them. */
async function printFromHub(labels: LabelRequest[], source: string): Promise<PrintResult> {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return { ok: false, message: 'The Label Maker window is not open.' };
  const id = ++renderSeq;
  const rendered = await new Promise<PrintJob[] | string>((resolve) => {
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve('The Label Maker took too long to draw the labels.'); }, 30000);
    win.webContents.send('hub:render', id, labels);
  });
  if (typeof rendered === 'string') return { ok: false, message: rendered };
  const r = await printJobs(rendered);
  win.webContents.send('hub:printed', { ok: r.ok, message: r.ok ? `Printed from Cavvy: ${source}.` : `Cavvy print failed: ${r.message}` });
  return r;
}

const hubContext = {
  get version() { return app.getVersion(); },
  templates: () => [...TEMPLATES, ...loadCustom()],
  printerTest: () => testConnection(loadSettings()),
  print: printFromHub,
};

ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:save', (_e, s: PrinterSettings) => saveSettings(s));
ipcMain.handle('printer:test', (_e, s: PrinterSettings) => testConnection(s));
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('printer:print', (_e, jobs: PrintJob[]) => printJobs(jobs));

/** Trim the tape end on request. */
function trimNow(tapeIn: number): Promise<PrintResult> {
  const run = async (): Promise<PrintResult> => {
    const settings = loadSettings();
    const buf = buildTrim(tapeIn === 2 ? 2 : 4, settings);
    if (selftestDir) { fs.writeFileSync(path.join(selftestDir, 'trim.tspl'), buf); return { ok: true, message: 'selftest wrote trim' }; }
    const r = await sendJobs(settings, [buf]);
    if (r.ok) trimmed = true;
    return r.ok ? { ok: true, message: 'Trimmed the tape end.' } : r;
  };
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}
ipcMain.handle('printer:trim', (_e, tapeIn: number) => trimNow(tapeIn));

// ---------- paper printers ----------
ipcMain.handle('printer:list', async (e): Promise<SystemPrinter[]> => {
  try {
    const list = await e.sender.getPrintersAsync();
    return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault }));
  } catch {
    return [];
  }
});

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/**
 * Print labels on an ordinary printer, on letter paper, at their real size.
 * A label too long for the page is shrunk to fit and says so underneath.
 */
async function printPaper(printer: unknown, labels: unknown): Promise<PrintResult> {
  if (typeof printer !== 'string' || !printer) return { ok: false, message: 'Choose a printer first.' };
  const list = (Array.isArray(labels) ? labels : []).filter((l): l is PaperLabel =>
    !!l && typeof l.png === 'string' && l.png.startsWith('data:image/png;base64,') && l.widthIn > 0 && l.heightIn > 0).slice(0, 400);
  if (!list.length) return { ok: false, message: 'Nothing to print.' };
  if (list.every((l) => l.cut === true)) return printCards(printer, list);
  const landscape = list.some((l) => l.widthIn > 7.5);
  const maxW = landscape ? 10 : 7.5;
  const maxH = landscape ? 7 : 9.5;
  const blocks: string[] = [];
  for (const l of list) {
    const scale = Math.min(1, maxW / l.widthIn, maxH / l.heightIn);
    const note = `${esc(String(l.caption).slice(0, 80))} · ${l.widthIn}" x ${l.heightIn}"${scale < 1 ? ` · shown at ${Math.round(scale * 100)}% to fit the page` : ' · actual size'}`;
    for (let i = 0; i < Math.max(1, Math.min(99, Math.round(l.copies))); i++) {
      blocks.push(`<div class="l"><img src="${l.png}" style="width:${(l.widthIn * scale).toFixed(3)}in;height:${(l.heightIn * scale).toFixed(3)}in" /><p>${note}</p></div>`);
    }
  }
  const html = `<!doctype html><meta charset="utf-8"><style>@page{size:letter ${landscape ? 'landscape' : 'portrait'};margin:0.4in}body{margin:0;font:9pt Helvetica,Arial,sans-serif;color:#000}.l{break-inside:avoid;margin:0 0 0.25in}.l img{display:block;outline:0.5pt dashed #999}.l p{margin:3pt 0 0;color:#444}</style>${blocks.join('')}`;
  return sendPage(printer, html, landscape, 'paper.html', `${blocks.length} label${blocks.length === 1 ? '' : 's'}`);
}

/** Print cut-out cards (bin cards): as many as fit on each letter page, with lines to cut on. */
function printCards(printer: string, list: PaperLabel[]): Promise<PrintResult> {
  // cards placed on chosen spots of one page keep their spots; otherwise they fill pages in order
  const placed = list.every((l) => Number.isInteger(l.slot) && l.slot! >= 0) && new Set(list.map((l) => l.slot)).size === list.length;
  const cards: SheetCard[] = [];
  for (const l of list) for (let i = 0; i < (placed ? 1 : Math.max(1, Math.min(99, Math.round(l.copies)))) && cards.length < 400; i++) cards.push({ png: l.png, widthIn: l.widthIn, heightIn: l.heightIn, ...(placed ? { slot: l.slot } : {}) });
  const first = cards[0];
  if (first.widthIn > 7.5 || first.heightIn > 7 || cards.some((c) => c.widthIn !== first.widthIn || c.heightIn !== first.heightIn)) return Promise.resolve({ ok: false, message: 'These cards cannot be laid out on one page size.' });
  const sheet = sheetHtml(cards, String(list[0].caption).slice(0, 120), { center: cards.length === 1 && list[0].center === true });
  return sendPage(printer, sheet.html, sheet.layout.landscape, 'cards.html', `${cards.length} card${cards.length === 1 ? '' : 's'} on ${sheet.pages} page${sheet.pages === 1 ? '' : 's'}`);
}

/** Hand a finished page to a printer installed on this computer. */
async function sendPage(printer: string, html: string, landscape: boolean, name: string, what: string): Promise<PrintResult> {
  const dir = selftestDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'caprock-paper-'));
  const file = path.join(dir, name);
  fs.writeFileSync(file, html);
  if (selftestDir) return { ok: true, message: `selftest wrote ${name} with ${what}` };
  const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await win.loadFile(file);
    return await new Promise<PrintResult>((resolve) => {
      win.webContents.print({ silent: true, deviceName: printer, printBackground: true, landscape, pageSize: 'Letter', margins: { marginType: 'none' } }, (ok, reason) => {
        resolve(ok ? { ok: true, message: `Sent ${what} to ${printer}.` } : { ok: false, message: `${printer} did not take the job (${reason || 'unknown reason'}). Check it is on and shows in this computer's printers.` });
      });
    });
  } catch (e) {
    return { ok: false, message: `Could not print: ${(e as Error).message}` };
  } finally {
    if (!win.isDestroyed()) win.destroy();
    fs.rm(dir, { recursive: true, force: true }, () => undefined);
  }
}
ipcMain.handle('printer:paper', (_e, printer: unknown, labels: unknown) => printPaper(printer, labels));

// The Cavvy key and settings are only handed out and changed while the admin area is open.
const hubForWindow = () => { const h = hubStatus(); return isUnlocked() ? h : { ...h, settings: { ...h.settings, key: '' } }; };
ipcMain.handle('hub:get', () => hubForWindow());
ipcMain.handle('hub:save', async (_e, s: HubSettings) => { if (!isUnlocked()) return hubForWindow(); saveHub({ ...s, key: loadHub().key }); await applyHub(hubContext); return hubForWindow(); });
ipcMain.handle('hub:newkey', () => { if (isUnlocked()) saveHub({ ...loadHub(), key: newKey() }); return hubForWindow(); });

ipcMain.handle('admin:status', () => adminStatus());
ipcMain.handle('admin:unlock', (_e, pin: unknown) => adminUnlock(pin));
ipcMain.handle('admin:lock', () => adminLock());
ipcMain.handle('admin:pin', (_e, pin: unknown) => adminChangePin(pin));
ipcMain.handle('photo:tojpeg', (_e, file: unknown) => new Promise<Uint8Array | null>((resolve) => {
  if (process.platform !== 'darwin' || typeof file !== 'string' || !file || !fs.existsSync(file) || fs.statSync(file).size > 60 * 1024 * 1024) { resolve(null); return; }
  const out = path.join(os.tmpdir(), `caprock-photo-${Date.now()}.jpg`);
  execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', file, '--out', out], { timeout: 30000 }, (err) => {
    let data: Uint8Array | null = null;
    try { if (!err) data = new Uint8Array(fs.readFileSync(out)); } catch { /* no result */ }
    fs.rm(out, { force: true }, () => undefined);
    resolve(data);
  });
}));
ipcMain.handle('ai:photo', (_e, req: PhotoCheckRequest) => checkPhoto(req));
ipcMain.handle('ai:ask', (_e, q: unknown, help: unknown) => askHelp(q, help));
ipcMain.handle('clipboard:copy', (_e, text: string) => { clipboard.writeText(String(text).slice(0, 4000)); });

ipcMain.handle('custom:list', () => loadCustom());
ipcMain.handle('custom:save', (_e, list: unknown) => saveCustom(list));
ipcMain.handle('custom:export', (e, t: unknown) => exportTemplate(BrowserWindow.fromWebContents(e.sender)!, t));
ipcMain.handle('custom:import', (e) => importTemplate(BrowserWindow.fromWebContents(e.sender)!));

ipcMain.handle('update:get', () => updateStatus());
ipcMain.handle('update:check', () => check());
ipcMain.handle('update:install', () => installNow());

// Self-test hooks: let the automated check save screenshots and finish.
ipcMain.handle('selftest:shot', async (e, name: string) => {
  if (!selftestDir) return;
  const img = await BrowserWindow.fromWebContents(e.sender)!.webContents.capturePage();
  fs.writeFileSync(path.join(selftestDir, name), img.toPNG());
});
ipcMain.handle('selftest:save', (_e, name: string, data: Uint8Array | string) => {
  if (selftestDir) fs.writeFileSync(path.join(selftestDir, name), typeof data === 'string' ? data : Buffer.from(data));
});
ipcMain.handle('selftest:hub', async () => {
  if (!selftestDir) return null;
  const s = saveHub({ ...loadHub(), enabled: true, port: 47899 });
  const st = await applyHub(hubContext);
  const base = `http://127.0.0.1:${s.port}`;
  const call = async (path: string, init?: RequestInit) => {
    const r = await fetch(base + path, init);
    return { status: r.status, cors: r.headers.get('access-control-allow-origin'), body: r.status === 204 ? null : await r.json() };
  };
  const auth = { Authorization: `Bearer ${s.key}`, 'Content-Type': 'application/json' };
  return {
    running: st.running, error: st.error,
    ping: await call('/v1/ping'),
    noKey: await call('/v1/templates'),
    badOrigin: await call('/v1/ping', { headers: { Origin: 'https://evil.example' } }),
    preflight: await call('/v1/print', { method: 'OPTIONS', headers: { Origin: 'https://hub.caprock-rentals.com', 'Access-Control-Request-Method': 'POST' } }),
    set: await call('/v1/label-set?unit=100110', { headers: auth }),
    print: await call('/v1/print', { method: 'POST', headers: { ...auth, Origin: 'https://hub.caprock-rentals.com' }, body: JSON.stringify({ unit: '100120', copies: 2 }) }),
    explicit: await call('/v1/print', { method: 'POST', headers: auth, body: JSON.stringify({ unit: '100455', labels: [{ template: 'unit-2x6', copies: 2 }, 'warning-electrical'] }) }),
    bad: await call('/v1/print', { method: 'POST', headers: auth, body: JSON.stringify({ labels: [{ template: 'nope' }] }) }),
  };
});
ipcMain.handle('selftest:done', () => { if (selftestDir) app.quit(); });

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
  });
  app.whenReady().then(() => {
    // the font chooser lists the fonts installed on this computer; nothing else is allowed
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb((permission as string) === 'local-fonts'));
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => (permission as string) === 'local-fonts');
    const win = createWindow();
    if (selftestDir) win.showInactive();
    void applyHub(hubContext);
    initUpdates(win);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
