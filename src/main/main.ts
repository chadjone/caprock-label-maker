import { app, BrowserWindow, clipboard, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { TEMPLATES } from '../shared/templates';
import { buildBatch } from '../shared/tspl';
import type { HubSettings, LabelRequest, PrinterSettings, PrintJob, PrintResult } from '../shared/types';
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
/** Print jobs one batch at a time, whoever asked. */
function printJobs(jobs: PrintJob[]): Promise<PrintResult> {
  const run = async (): Promise<PrintResult> => {
    const settings = loadSettings();
    const fixed = jobs.map((j) => ({ ...j, label: { ...j.label, data: new Uint8Array(j.label.data) } }));
    let buffers: Buffer[];
    try {
      buffers = buildBatch(fixed, settings);
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
    if (selftestDir) {
      const n = fs.readdirSync(selftestDir).filter((f) => f.endsWith('.tspl')).length;
      buffers.forEach((b, i) => fs.writeFileSync(path.join(selftestDir, `job-${n + i}.tspl`), b));
      return { ok: true, message: `selftest wrote ${buffers.length} job(s)` };
    }
    return sendJobs(settings, buffers);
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

ipcMain.handle('hub:get', () => hubStatus());
ipcMain.handle('hub:save', (_e, s: HubSettings) => { saveHub({ ...s, key: loadHub().key }); return applyHub(hubContext); });
ipcMain.handle('hub:newkey', () => { saveHub({ ...loadHub(), key: newKey() }); return hubStatus(); });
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
    const win = createWindow();
    if (selftestDir) win.showInactive();
    void applyHub(hubContext);
    initUpdates(win);
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
