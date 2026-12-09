import { app, type BrowserWindow } from 'electron';
import type { UpdateStatus } from '../shared/types';

let status: UpdateStatus = { state: 'off', message: '' };
let win: BrowserWindow | null = null;
let updater: typeof import('electron-updater').autoUpdater | null = null;

function set(next: UpdateStatus) {
  status = next;
  if (win && !win.isDestroyed()) win.webContents.send('update:status', status);
}

export const updateStatus = () => status;

/**
 * Automatic updates from the app's GitHub releases. Only runs in the
 * installed app. New versions download quietly and install on the next start,
 * or right away when the person clicks Restart.
 */
export function initUpdates(w: BrowserWindow) {
  win = w;
  if (!app.isPackaged || process.env.CAPROCK_SELFTEST) return;
  try {
    // loaded here so a missing or broken updater can never stop the app opening
    updater = (require('electron-updater') as typeof import('electron-updater')).autoUpdater;
  } catch {
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => set({ state: 'checking', message: 'Checking for updates…' }));
  updater.on('update-not-available', () => set({ state: 'current', message: 'You have the latest version.' }));
  updater.on('update-available', (i) => set({ state: 'downloading', message: `Downloading version ${i.version}…` }));
  updater.on('download-progress', (p) => set({ state: 'downloading', message: `Downloading update… ${Math.round(p.percent)}%` }));
  updater.on('update-downloaded', (i) => set({ state: 'ready', message: `Version ${i.version} is ready.` }));
  updater.on('error', (e) => set({ state: 'error', message: friendly(e) }));
  set({ state: 'idle', message: '' });
  void check();
  setInterval(() => void check(), 4 * 60 * 60 * 1000);
}

function friendly(e: Error): string {
  const m = e?.message ?? '';
  if (/code signature|not signed|Could not get code signature/i.test(m)) return 'Updates turn on once this copy of the app is signed.';
  if (/ENOTFOUND|ETIMEDOUT|ECONNREFUSED|net::|getaddrinfo/i.test(m)) return 'Could not check for updates (no internet connection).';
  if (/404|latest.*yml|No published versions/i.test(m)) return 'No update has been published yet.';
  return 'Could not check for updates right now.';
}

export async function check(): Promise<UpdateStatus> {
  if (!updater) return status;
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return status;
  try {
    await updater.checkForUpdates();
  } catch (e) {
    set({ state: 'error', message: friendly(e as Error) });
  }
  return status;
}

export function installNow() {
  if (updater && status.state === 'ready') updater.quitAndInstall(false, true);
}
