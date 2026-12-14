/**
 * Lays cut-out cards on letter pages for a regular printer: as many as fit,
 * each at its real size with a thin line to cut on, and a note at the bottom
 * of every page. Pure, so it can be tested.
 */
export interface SheetCard { png: string; widthIn: number; heightIn: number; /** which spot on the page (0 = top left, across then down). Left out: the cards fill the page in order. */ slot?: number }

// Cards sit edge to edge, so one cut separates two cards. A quarter inch is
// left clear at the page edges, which an office printer can reach.
const MARGIN = 0.25;
const GAP = 0;
const FOOT = 0.5;

export interface SheetLayout { landscape: boolean; pageW: number; pageH: number; cols: number; rows: number; perPage: number; x0: number; y0: number; gap: number }

/** How cards of one size are arranged on a letter page. Picks the way round that fits more. */
export function sheetLayout(widthIn: number, heightIn: number): SheetLayout {
  const fit = (pageW: number, pageH: number, landscape: boolean): SheetLayout => {
    const cols = Math.max(1, Math.floor((pageW - 2 * MARGIN + GAP) / (widthIn + GAP)));
    const rows = Math.max(1, Math.floor((pageH - 2 * MARGIN - FOOT + GAP) / (heightIn + GAP)));
    const x0 = (pageW - cols * widthIn - (cols - 1) * GAP) / 2;
    return { landscape, pageW, pageH, cols, rows, perPage: cols * rows, x0, y0: MARGIN, gap: GAP };
  };
  const p = fit(8.5, 11, false);
  const l = fit(11, 8.5, true);
  return l.perPage > p.perPage ? l : p;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

/**
 * The pages as one HTML document. Every card must be the same size.
 * `center`: a single card alone in the middle of an upright page.
 * Cards that carry a `slot` go to that spot on one page; the other spots stay blank.
 */
export function sheetHtml(cards: SheetCard[], note: string, opts: { center?: boolean } = {}): { html: string; pages: number; layout: SheetLayout } {
  const first = cards[0];
  const center = !!opts.center && cards.length === 1;
  const lay: SheetLayout = center
    ? { landscape: false, pageW: 8.5, pageH: 11, cols: 1, rows: 1, perPage: 1, x0: (8.5 - first.widthIn) / 2, y0: (11 - first.heightIn) / 2, gap: 0 }
    : sheetLayout(first.widthIn, first.heightIn);
  const placed = !center && cards.every((c) => Number.isInteger(c.slot) && c.slot! >= 0 && c.slot! < lay.perPage);
  const list = placed ? cards : cards.map((c, i) => ({ ...c, slot: i % lay.perPage }));
  const pages: string[] = [];
  for (let i = 0; i < list.length; i += placed ? list.length : lay.perPage) {
    const imgs = list.slice(i, placed ? list.length : i + lay.perPage).filter((c) => PNG.test(c.png)).map((c) => {
      const n = c.slot!;
      const x = lay.x0 + (n % lay.cols) * (first.widthIn + lay.gap);
      const y = lay.y0 + Math.floor(n / lay.cols) * (first.heightIn + lay.gap);
      return `<img src="${c.png}" style="left:${x.toFixed(4)}in;top:${y.toFixed(4)}in;width:${first.widthIn}in;height:${first.heightIn}in" />`;
    });
    pages.push(`<div class="p">${imgs.join('')}<div class="f"><span class="r"></span><span>This line is exactly 2 inches. If it measures different, the printer is shrinking the page: print at 100%, not "fit to page".</span><b>${esc(note)}</b></div></div>`);
  }
  const html = `<!doctype html><meta charset="utf-8"><style>@page{size:letter ${lay.landscape ? 'landscape' : 'portrait'};margin:0}html,body{margin:0;padding:0}body{font:8pt Helvetica,Arial,sans-serif;color:#000}`
    + `.p{position:relative;width:${lay.pageW}in;height:${(lay.pageH - 0.01).toFixed(2)}in;overflow:hidden;page-break-after:always;break-after:page}.p:last-child{page-break-after:auto;break-after:auto}`
    + `.p img{position:absolute;display:block;outline:0.5pt solid #555}`
    + `.f{position:absolute;left:${MARGIN}in;right:${MARGIN}in;bottom:${MARGIN}in;display:flex;align-items:center;gap:0.12in;color:#333}.f .r{flex:none;width:2in;height:0.08in;border:solid #000;border-width:0 0.75pt 0.75pt 0.75pt;box-sizing:border-box}.f b{margin-left:auto;white-space:nowrap}`
    + `</style>${pages.join('')}`;
  return { html, pages: pages.length, layout: lay };
}
