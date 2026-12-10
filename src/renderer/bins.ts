import { fraction, type BinColor, type BinInfo, type Template } from '../shared/templates';

/**
 * A drawing of each storage bin, so people can match the bin in their hands
 * to the card that fits it. Drawn from the bin's real proportions.
 */
const PAINT: Record<BinColor, { base: string; side: string; in1: string; in2: string; floor: string; line: string }> = {
  red: { base: '#d3232a', side: '#b01c22', in1: '#8f151b', in2: '#a2191f', floor: '#7d1217', line: '#5f0d11' },
  yellow: { base: '#ffcd00', side: '#e0b000', in1: '#c79a00', in2: '#d6a800', floor: '#b88e00', line: '#8a6a00' },
  black: { base: '#3a3d42', side: '#2b2d31', in1: '#1c1e21', in2: '#232528', floor: '#17181a', line: '#000000' },
};
export const COLOR_NAME: Record<BinColor, string> = { red: 'Red', yellow: 'Yellow', black: 'Black' };

/** An SVG picture of the bin in one of its colors, with its measurements when asked. */
export function binSvg(bin: BinInfo, color: BinColor, dims: boolean): string {
  const { widthIn: W, heightIn: H, depthIn: D } = bin;
  const c = PAINT[color];
  // looking from the front, a little to the right and above: far points sit right and up
  const P = (x: number, y: number, z: number): [number, number] => [x + z * 0.42, -y - z * 0.3];
  const all: [number, number][] = [];
  const poly = (pts: [number, number, number][], fill: string, extra = '') => {
    const q = pts.map((p) => P(...p));
    all.push(...q);
    return `<polygon points="${q.map((p) => p.map((v) => v.toFixed(2)).join(',')).join(' ')}" fill="${fill}" stroke="${c.line}" stroke-width="${(H * 0.012).toFixed(3)}" stroke-linejoin="round" ${extra}/>`;
  };
  const parts: string[] = [];
  const hopper = bin.shape === 'hopper';
  // side wall outline, front to back: (z, y)
  const lip = hopper ? 0.42 * H : H;
  const prof: [number, number][] = hopper ? [[0, 0], [0, lip], [0.34 * D, H], [D, H], [D, 0]] : [[0, 0], [0, H], [D, H], [D, 0]];
  parts.push(poly([[0, 0, D], [W, 0, D], [W, H, D], [0, H, D]], c.in1)); // inside of the back wall
  parts.push(poly(prof.map(([z, y]) => [0, y, z] as [number, number, number]), c.in2)); // inside of the left wall
  parts.push(poly([[0, 0, 0], [W, 0, 0], [W, 0, D], [0, 0, D]], c.floor)); // floor
  parts.push(poly(prof.map(([z, y]) => [W, y, z] as [number, number, number]), c.side)); // right wall
  if (!hopper) for (const k of [0.25, 0.5, 0.75]) { // ribs on the crate's side
    const [a, b] = [P(W, 0, D * k), P(W, H * 0.92, D * k)];
    parts.push(`<line x1="${a[0].toFixed(2)}" y1="${a[1].toFixed(2)}" x2="${b[0].toFixed(2)}" y2="${b[1].toFixed(2)}" stroke="${c.line}" stroke-opacity="0.45" stroke-width="${(H * 0.012).toFixed(3)}"/>`);
  }
  // front: a low lip on the hopper bins, a full wall with a scoop cut out of the top on the crate
  parts.push(hopper
    ? poly([[0, 0, 0], [W, 0, 0], [W, lip, 0], [0, lip, 0]], c.base)
    : poly([[0, 0, 0], [W, 0, 0], [W, H, 0], [0.86 * W, H, 0], [0.8 * W, 0.56 * H, 0], [0.2 * W, 0.56 * H, 0], [0.14 * W, H, 0], [0, H, 0]], c.base));
  // the card in its holder on the front
  const cw = hopper ? Math.min(4, W * 0.62) : 4.4;
  const ch = hopper ? Math.min(1.9, lip * 0.62) : 2;
  const cy = hopper ? (lip - ch) / 2 : 0.56 * H * 0.5 - ch / 2;
  const [cx0, cy0] = P((W - cw) / 2, cy + ch, 0);
  parts.push(`<rect x="${cx0.toFixed(2)}" y="${cy0.toFixed(2)}" width="${cw}" height="${ch}" rx="${(ch * 0.06).toFixed(2)}" fill="#fff" stroke="${c.line}" stroke-width="${(H * 0.014).toFixed(3)}"/>`);
  for (const [f, w, t] of [[0.3, 0.6, 0.16], [0.56, 0.4, 0.09], [0.76, 0.3, 0.09]]) {
    parts.push(`<rect x="${(cx0 + cw * (1 - w) / 2).toFixed(2)}" y="${(cy0 + ch * f - ch * t / 2).toFixed(2)}" width="${(cw * w).toFixed(2)}" height="${(ch * t).toFixed(2)}" fill="#222"/>`);
  }
  if (dims) {
    const fs = Math.max(W, H) * 0.11;
    const text = (p: [number, number], s: string, anchor: string) => `<text x="${p[0].toFixed(2)}" y="${p[1].toFixed(2)}" font-size="${fs.toFixed(2)}" font-family="Montserrat, sans-serif" font-weight="700" fill="currentColor" text-anchor="${anchor}">${s}</text>`;
    const below = P(W / 2, 0, 0); below[1] += fs * 1.25;
    parts.push(text(below, `${W}&quot; wide`, 'middle'));
    const left = P(0, H / 2, 0); left[0] -= fs * 0.5; left[1] += fs * 0.35;
    parts.push(text(left, `${H}&quot; tall`, 'end'));
    const deep = P(W, 0, D / 2); deep[0] += fs * 0.6; deep[1] += fs * 0.9;
    parts.push(text(deep, `${D}&quot; deep`, 'start'));
    all.push([below[0], below[1] + fs * 0.3], [left[0] - fs * 4.2, left[1]], [deep[0] + fs * 4.6, deep[1]]);
  }
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const m = H * 0.04;
  const box = [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) - Math.min(...xs) + 2 * m, Math.max(...ys) - Math.min(...ys) + 2 * m];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map((v) => v.toFixed(2)).join(' ')}" role="img" aria-label="${COLOR_NAME[color]} ${bin.size.toLowerCase()} bin">${parts.join('')}</svg>`;
}

/** "8" wide x 7" tall x 14" deep" */
export const binSize = (b: BinInfo) => `${b.widthIn}" wide x ${b.heightIn}" tall x ${b.depthIn}" deep`;
export const cardSize = (t: Template) => (t.paper ? `${fraction(t.paper.widthIn)}" x ${fraction(t.paper.heightIn)}"` : '');
