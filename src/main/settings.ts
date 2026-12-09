import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_SETTINGS, type PrinterSettings } from '../shared/types';

const file = () => path.join(app.getPath('userData'), 'settings.json');

export function loadSettings(): PrinterSettings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(file(), 'utf8')) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: PrinterSettings): PrinterSettings {
  const clean: PrinterSettings = { ...DEFAULT_SETTINGS, ...s };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(clean, null, 2));
  return clean;
}
