import type { LabelBitmap, PrinterSettings, PrintJob } from '../shared/types';
import type { Box, ImageName, Template } from '../shared/templates';

export interface RenderOptions {
  values: Record<string, string>;
  border: boolean;
  /** black background with tape-colored lettering */
  reversed: boolean;
  dpi: number;
}

const images: Partial<Record<ImageName, HTMLImageElement>> = {};
const IMAGE_FILES: Record<ImageName, string> = {
  logo: 'logo.png', electric: 'icon-electric.png', powerlines: 'icon-powerlines.png',
  level: 'icon-level.png', nutbolt: 'icon-nutbolt.png', south: 'icon-south.png',
};

/** Load the bundled fonts and logo once, before the first render. */
export async function loadAssets(): Promise<void> {
  await Promise.all([600, 700, 800, 900].map((w) => document.fonts.load(`${w} 40px Montserrat`, '0123456789 CAPROCK')));
  await Promise.all((Object.keys(IMAGE_FILES) as ImageName[]).map((name) => new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => { images[name] = img; resolve(); };
    img.onerror = () => reject(new Error(`Could not load ${IMAGE_FILES[name]}`));
    img.src = IMAGE_FILES[name];
  })));
}

const fill = (t: string, values: Record<string, string>) => t.replace(/\{\{(\w+)\}\}/g, (_m, k) => values[k] ?? '');

/** Draw text so its inked area exactly fills the box (keeping proportions), centered. */
function fitText(ctx: CanvasRenderingContext2D, text: string, weight: number, box: { x: number; y: number; w: number; h: number }, spacingEm = 0) {
  if (!text) return;
  const ref = 400;
  ctx.font = `${weight} ${ref}px Montserrat`;
  ctx.letterSpacing = `${spacingEm * ref}px`;
  const m = ctx.measureText(text);
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  if (inkW <= 0 || inkH <= 0) return;
  const scale = Math.min(box.w / inkW, box.h / inkH);
  const size = ref * scale;
  ctx.font = `${weight} ${size}px Montserrat`;
  ctx.letterSpacing = `${spacingEm * size}px`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const x = box.x + (box.w - inkW * scale) / 2 + m.actualBoundingBoxLeft * scale;
  const y = box.y + (box.h - inkH * scale) / 2 + m.actualBoundingBoxAscent * scale;
  ctx.fillText(text, x, y);
}

/** Draw centered lines, scaled together so the block fills the box. */
function fitLines(ctx: CanvasRenderingContext2D, lines: string[], weight: number, box: { x: number; y: number; w: number; h: number }, spacingEm: number, lineHeight: number) {
  const ref = 200;
  ctx.font = `${weight} ${ref}px Montserrat`;
  ctx.letterSpacing = `${spacingEm * ref}px`;
  const widths = lines.map((l) => ctx.measureText(l).width - spacingEm * ref);
  const cap = ctx.measureText('H').actualBoundingBoxAscent;
  const desc = ctx.measureText('gjpqy').actualBoundingBoxDescent;
  const hasDesc = /[gjpqy,]/.test(lines[lines.length - 1]);
  const blockH = (lines.length - 1) * ref * lineHeight + cap + (hasDesc ? desc : 0);
  const scale = Math.min(box.w / Math.max(...widths), box.h / blockH);
  const size = ref * scale;
  ctx.font = `${weight} ${size}px Montserrat`;
  ctx.letterSpacing = `${spacingEm * size}px`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const top = box.y + (box.h - blockH * scale) / 2;
  lines.forEach((l, i) => {
    const w = widths[i] * scale;
    ctx.fillText(l, box.x + (box.w - w) / 2, top + cap * scale + i * size * lineHeight);
  });
}

function drawCameras(ctx: CanvasRenderingContext2D, b: { x: number; y: number; w: number; h: number }, numbers: number[], ink: string, ground: string) {
  const s = Math.min(b.w, b.h);
  const ox = b.x + (b.w - s) / 2;
  const oy = b.y + (b.h - s) / 2;
  const r = 0.14 * s;
  const pts = [[r, r], [s - r, r], [s - r, s - r], [r, s - r]].map(([x, y]) => [ox + x, oy + y]);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.105 * s;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.moveTo(pts[1][0], pts[1][1]); ctx.lineTo(pts[3][0], pts[3][1]);
  ctx.stroke();
  pts.forEach(([x, y], i) => {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ground;
    fitText(ctx, String(numbers[i]), 900, { x: x - r, y: y - 0.36 * r, w: 2 * r, h: 0.72 * r }, 0);
  });
}

/** The part of the label that elements are laid out in, in dots, plus the full size. */
export function safeArea(t: Template, border: boolean, dpi: number) {
  const W = Math.round((t.portrait ? t.tapeIn : t.lengthIn) * dpi);
  const H = Math.round((t.portrait ? t.lengthIn : t.tapeIn) * dpi);
  const pad = border ? Math.round(0.125 * dpi) + Math.max(2, Math.round(0.035 * dpi)) : 0;
  return { x: pad, y: pad, w: W - 2 * pad, h: H - 2 * pad, W, H };
}

/** Draw one label and turn it into a print job, nudged by the printer's alignment settings. */
export function renderJob(t: Template, o: Omit<RenderOptions, 'dpi'>, copies: number, s: PrinterSettings): PrintJob {
  const canvas = renderLabel(t, { ...o, dpi: s.dpi });
  const label = toBitmap(canvas, t.tapeIn, t.lengthIn, Math.round(s.offsetXIn * s.dpi), Math.round(s.offsetYIn * s.dpi), t.portrait);
  return { label, copies };
}

/**
 * Draw the label the way you read it (long side horizontal) at printer
 * resolution. Returns a canvas that is pure black and white.
 */
export function renderLabel(t: Template, o: RenderOptions): HTMLCanvasElement {
  const W = Math.round((t.portrait ? t.tapeIn : t.lengthIn) * o.dpi);
  const H = Math.round((t.portrait ? t.lengthIn : t.tapeIn) * o.dpi);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const ground = o.reversed ? '#000' : '#fff';
  const ink = o.reversed ? '#fff' : '#000';
  ctx.fillStyle = o.reversed ? '#000' : '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = ink;

  // Everything is laid out inside a safe area so nothing touches the border.
  const inset = o.border ? Math.round(0.125 * o.dpi) : 0;
  const thick = Math.max(2, Math.round(0.035 * o.dpi));
  if (inset) {
    ctx.fillRect(inset, inset, W - 2 * inset, thick);
    ctx.fillRect(inset, H - inset - thick, W - 2 * inset, thick);
    ctx.fillRect(inset, inset, thick, H - 2 * inset);
    ctx.fillRect(W - inset - thick, inset, thick, H - 2 * inset);
  }
  const area = safeArea(t, o.border, o.dpi);
  const px = (b: Box) => ({ x: area.x + b.x * area.w, y: area.y + b.y * area.h, w: b.w * area.w, h: b.h * area.h });

  for (const el of t.elements) {
    const b = px(el.box);
    ctx.fillStyle = ink;
    if (el.type === 'text') {
      if (el.knockout) ctx.fillStyle = ground;
      fitText(ctx, fill(el.text, o.values).trim(), el.weight, b, el.letterSpacingEm ?? 0);
    } else if (el.type === 'lines') {
      fitLines(ctx, el.lines, el.weight, b, el.letterSpacingEm ?? 0, el.lineHeight);
    } else if (el.type === 'bar') {
      ctx.fillRect(Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h));
    } else if (el.type === 'cameras') {
      drawCameras(ctx, b, el.numbers, ink, ground);
    } else if (el.type === 'image') {
      const img = images[el.src];
      if (!img) continue;
      const s = Math.min(b.w / img.width, b.h / img.height);
      const w = img.width * s;
      const h = img.height * s;
      const x = b.x + (b.w - w) / 2;
      const y = b.y + (b.h - h) / 2;
      if (o.reversed) {
        // artwork is black; paint it in the tape color through a mask
        const tmp = document.createElement('canvas');
        tmp.width = Math.ceil(w);
        tmp.height = Math.ceil(h);
        const tc = tmp.getContext('2d')!;
        tc.drawImage(img, 0, 0, w, h);
        tc.globalCompositeOperation = 'source-in';
        tc.fillStyle = '#fff';
        tc.fillRect(0, 0, tmp.width, tmp.height);
        ctx.drawImage(tmp, x, y);
      } else {
        ctx.drawImage(img, x, y, w, h);
      }
    }
  }

  // Force pure black / white so the preview is exactly what the printer gets.
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 128 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Turn the rendered label into printer rows. The label is rotated a quarter
 * turn so its long side runs along the tape, then nudged by the alignment
 * offsets. Rows run across the tape; bit set = black.
 */
export function toBitmap(canvas: HTMLCanvasElement, tapeIn: number, lengthIn: number, offsetXDots = 0, offsetYDots = 0, portrait = false): LabelBitmap {
  if (portrait) {
    // already drawn with the tape running top to bottom: no turn needed
    const w = canvas.width;
    const h = canvas.height;
    const s = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
    const wb = Math.ceil(w / 8);
    const out = new Uint8Array(wb * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (s[(y * w + x) * 4] >= 128) continue;
        const px = x + offsetXDots;
        const py = y + offsetYDots;
        if (px < 0 || px >= w || py < 0 || py >= h) continue;
        out[py * wb + (px >> 3)] |= 0x80 >> (px & 7);
      }
    }
    return { widthDots: w, heightDots: h, widthIn: tapeIn, lengthIn, data: out };
  }
  const W = canvas.width; // along the tape
  const H = canvas.height; // across the tape
  const src = canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const widthBytes = Math.ceil(H / 8);
  const data = new Uint8Array(widthBytes * W);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (src[(y * W + x) * 4] >= 128) continue;
      // quarter turn clockwise: the left end of the label prints first
      const px = H - 1 - y + offsetXDots;
      const py = x + offsetYDots;
      if (px < 0 || px >= H || py < 0 || py >= W) continue;
      data[py * widthBytes + (px >> 3)] |= 0x80 >> (px & 7);
    }
  }
  return { widthDots: H, heightDots: W, widthIn: tapeIn, lengthIn, data };
}

/** Alignment test: border 1/8" in, centre cross, rulers. Drawn the same way labels are. */
export function renderAlignmentTest(tapeIn: number, lengthIn: number, dpi: number): HTMLCanvasElement {
  const W = Math.round(lengthIn * dpi);
  const H = Math.round(tapeIn * dpi);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#000';
  const t = Math.max(2, Math.round(0.01 * dpi));
  const inset = Math.round(0.125 * dpi);
  const T = Math.round(0.02 * dpi);
  ctx.fillRect(inset, inset, W - 2 * inset, T);
  ctx.fillRect(inset, H - inset - T, W - 2 * inset, T);
  ctx.fillRect(inset, inset, T, H - 2 * inset);
  ctx.fillRect(W - inset - T, inset, T, H - 2 * inset);
  ctx.fillRect(Math.round(W / 2 - t / 2), 0, t, H);
  ctx.fillRect(0, Math.round(H / 2 - t / 2), W, t);
  for (let k = 0; k <= Math.round(lengthIn * 10); k++) {
    const x = Math.min(W - t, Math.round((k * dpi) / 10));
    const len = Math.round((k % 10 === 0 ? 0.2 : k % 5 === 0 ? 0.14 : 0.07) * dpi);
    ctx.fillRect(x, inset + T, t, len);
  }
  for (let k = 0; k <= Math.round(tapeIn * 10); k++) {
    const y = Math.min(H - t, Math.round((k * dpi) / 10));
    const len = Math.round((k % 10 === 0 ? 0.2 : k % 5 === 0 ? 0.14 : 0.07) * dpi);
    ctx.fillRect(inset + T, y, len, t);
  }
  ctx.font = `700 ${Math.round(0.16 * dpi)}px Montserrat`;
  ctx.textAlign = 'center';
  ctx.fillText(`ALIGNMENT TEST  ${tapeIn}" x ${lengthIn}"  ${dpi} DPI`, W / 2, H * 0.36);
  ctx.font = `600 ${Math.round(0.1 * dpi)}px Montserrat`;
  ctx.fillText('BORDER IS 1/8" FROM EVERY EDGE  ·  CROSS MARKS THE CENTER', W / 2, H * 0.72);
  const img = ctx.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = img.data[i] < 128 ? 0 : 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
