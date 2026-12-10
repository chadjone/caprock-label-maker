/**
 * Turn pasted text or a CSV file into a list of unit numbers.
 * Accepts one per line, or separated by commas, semicolons or tabs.
 * For a CSV with several columns, the first column is used.
 * A header such as "Unit" or "Unit Number" is dropped.
 */
export function parseUnitList(text: string): string[] {
  const out: string[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const multiColumn = lines.filter((l) => l.trim()).length > 1 && lines.filter((l) => l.trim()).every((l) => /[,;\t]/.test(l));
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cells = line.split(/[,;\t]/).map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
    const picked = multiColumn ? [cells[0]] : cells;
    for (const c of picked) if (c) out.push(c);
  }
  if (out.length > 1 && /^(unit|unit\s*(number|no\.?|#)|number|id)$/i.test(out[0])) out.shift();
  return out;
}

/**
 * Turn pasted text or a CSV file into a list of cards: one card per line,
 * the columns in the order of the boxes on screen, separated by tabs (pasted
 * from a sheet) or commas. A header line that starts with a column name such
 * as "Description" is dropped. Lines with nothing in the first column are skipped.
 */
export function parseCardList(text: string, keys: string[]): Record<string, string>[] {
  const out: Record<string, string>[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  lines.forEach((line, i) => {
    const cells = (line.includes('\t') ? line.split('\t') : line.split(/[,;]/)).map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
    if (!cells[0]) return;
    if (i === 0 && /^(what|what it is|description|item|name)$/i.test(cells[0])) return;
    const card: Record<string, string> = {};
    keys.forEach((k, n) => { card[k] = (cells[n] ?? '').toUpperCase(); });
    out.push(card);
  });
  return out;
}
