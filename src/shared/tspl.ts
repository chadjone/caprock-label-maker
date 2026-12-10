import type { LabelBitmap, PrinterSettings, PrintJob } from './types';

const enc = (s: string) => Buffer.from(s + '\r\n', 'ascii');
const num = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * Build the TSPL for one label. Size, gap, direction and cutter are sent on
 * every job so the printer always matches the label being printed.
 * `cutNow` says whether the cutter should fire after this job.
 */
export function buildJob(label: LabelBitmap, copies: number, s: PrinterSettings, cutNow: boolean): Buffer {
  const widthBytes = Math.ceil(label.widthDots / 8);
  if (label.data.length !== widthBytes * label.heightDots) {
    throw new Error(`Bitmap is ${label.data.length} bytes, expected ${widthBytes * label.heightDots}`);
  }
  // TSPL BITMAP: a 0 bit prints a dot, a 1 bit leaves the tape blank.
  const inverted = Buffer.alloc(label.data.length);
  for (let i = 0; i < label.data.length; i++) inverted[i] = ~label.data[i] & 0xff;
  // Padding bits past the label width must stay blank.
  const pad = widthBytes * 8 - label.widthDots;
  if (pad > 0) {
    const mask = (1 << pad) - 1;
    for (let r = 0; r < label.heightDots; r++) inverted[r * widthBytes + widthBytes - 1] |= mask;
  }

  const parts: Buffer[] = [
    enc(`SIZE ${num(label.widthIn)},${num(label.lengthIn)}`),
    enc(s.continuous ? 'GAP 0,0' : `GAP ${num(s.gapIn)},0`),
    enc('DIRECTION 1,0'),
    enc('REFERENCE 0,0'),
  ];
  if (s.density !== null) parts.push(enc(`DENSITY ${Math.max(0, Math.min(15, Math.round(s.density)))}`));
  if (s.speed !== null) parts.push(enc(`SPEED ${num(s.speed)}`));
  parts.push(enc(cutNow ? (copies > 1 && s.cut === 'each' ? 'SET CUTTER 1' : 'SET CUTTER BATCH') : 'SET CUTTER OFF'));
  parts.push(enc('CLS'));
  parts.push(Buffer.from(`BITMAP 0,0,${widthBytes},${label.heightDots},0,`, 'ascii'), inverted, Buffer.from('\r\n', 'ascii'));
  parts.push(enc(`PRINT 1,${Math.max(1, Math.round(copies))}`));
  return Buffer.concat(parts);
}

/** Build every job of a batch, deciding where the cutter fires. */
export function buildBatch(jobs: PrintJob[], s: PrinterSettings): Buffer[] {
  return jobs.map((j, i) => {
    const last = i === jobs.length - 1;
    const cutNow = s.cut === 'each' || (s.cut === 'batch' && last);
    return buildJob(j.label, j.copies, s, cutNow);
  });
}

/** Feed a short piece of blank tape and cut it off, so the next label starts at a clean edge. */
export function buildTrim(widthIn: number, s: PrinterSettings): Buffer {
  const len = Math.min(2, Math.max(0.25, s.trimIn || 0.5));
  return Buffer.concat([
    enc(`SIZE ${num(widthIn)},${num(len)}`),
    enc('GAP 0,0'),
    enc('DIRECTION 1,0'),
    enc('REFERENCE 0,0'),
    enc('SET CUTTER BATCH'),
    enc('CLS'),
    enc('PRINT 1,1'),
  ]);
}
