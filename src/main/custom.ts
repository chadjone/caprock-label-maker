import { app, dialog, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { Template } from '../shared/templates';
import { cleanTemplate, cleanTemplateList } from '../shared/validate';

const file = () => path.join(app.getPath('userData'), 'my-labels.json');

export function loadCustom(): Template[] {
  try {
    return cleanTemplateList(JSON.parse(fs.readFileSync(file(), 'utf8')));
  } catch {
    return [];
  }
}

export function saveCustom(list: unknown): Template[] {
  const clean = cleanTemplateList(list);
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(clean, null, 2));
  return clean;
}

export async function exportTemplate(win: BrowserWindow, raw: unknown): Promise<string> {
  const t = cleanTemplate(raw);
  if (!t) return 'Nothing to save.';
  const r = await dialog.showSaveDialog(win, {
    title: 'Save label design',
    defaultPath: `${t.name.replace(/[^\w\- ]+/g, '').trim() || 'label'}.caprocklabel.json`,
    filters: [{ name: 'Caprock label design', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return '';
  fs.writeFileSync(r.filePath, JSON.stringify({ caprockLabel: 1, template: t }, null, 2));
  return `Saved ${path.basename(r.filePath)}.`;
}

export async function importTemplate(win: BrowserWindow): Promise<Template | string> {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open label design',
    properties: ['openFile'],
    filters: [{ name: 'Caprock label design', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return '';
  try {
    if (fs.statSync(r.filePaths[0]).size > 12 * 1024 * 1024) return 'That file is too big to be a label design.';
    const raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    const t = cleanTemplate(raw?.template ?? raw);
    if (!t) return 'That file is not a label design.';
    t.id = `custom-${Date.now().toString(36)}`;
    return t;
  } catch {
    return 'That file could not be read as a label design.';
  }
}
