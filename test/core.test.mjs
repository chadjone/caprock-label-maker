import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJob, buildBatch } from '../dist/shared/tspl.mjs';
import { parseUnitList } from '../dist/shared/batch.mjs';

const S = { host: 'x', port: 9100, dpi: 300, density: null, speed: null, offsetXIn: 0, offsetYIn: 0, continuous: true, gapIn: 0.125, cut: 'each' };
const label = (w = 12, h = 2) => ({ widthDots: w, heightDots: h, widthIn: 2, lengthIn: 6, data: new Uint8Array(Math.ceil(w / 8) * h) });

test('job has size, gap, cutter, bitmap and print in order', () => {
  const l = label();
  l.data[0] = 0b10000000; // one black dot, top-left
  const b = buildJob(l, 3, S, true);
  const text = b.toString('latin1');
  assert.ok(text.startsWith('SIZE 2,6\r\nGAP 0,0\r\nDIRECTION 1,0\r\nREFERENCE 0,0\r\nSET CUTTER 1\r\nCLS\r\nBITMAP 0,0,2,2,0,'));
  assert.ok(text.endsWith('\r\nPRINT 1,3\r\n'));
  const at = b.indexOf('BITMAP 0,0,2,2,0,') + 'BITMAP 0,0,2,2,0,'.length;
  // black dot becomes a 0 bit; everything else, padding included, is 1
  assert.deepEqual([...b.subarray(at, at + 4)], [0x7f, 0xff, 0xff, 0xff]);
});

test('density, speed and die-cut gap are only sent when set', () => {
  const t = buildJob(label(), 1, { ...S, density: 10, speed: 3, continuous: false }, true).toString('latin1');
  assert.match(t, /GAP 0\.125,0\r\n/);
  assert.match(t, /DENSITY 10\r\nSPEED 3\r\n/);
  assert.doesNotMatch(buildJob(label(), 1, S, true).toString('latin1'), /DENSITY|SPEED/);
});

test('cut once at the end of a batch', () => {
  const jobs = [1, 2, 3].map(() => ({ label: label(), copies: 1 }));
  const out = buildBatch(jobs, { ...S, cut: 'batch' }).map((b) => b.toString('latin1'));
  assert.match(out[0], /SET CUTTER OFF/);
  assert.match(out[1], /SET CUTTER OFF/);
  assert.match(out[2], /SET CUTTER BATCH/);
  assert.ok(buildBatch(jobs, { ...S, cut: 'off' }).every((b) => b.toString('latin1').includes('SET CUTTER OFF')));
  assert.ok(buildBatch(jobs, S).every((b) => b.toString('latin1').includes('SET CUTTER BATCH')));
});

test('wrong bitmap size is rejected', () => {
  assert.throws(() => buildJob({ ...label(), data: new Uint8Array(3) }, 1, S, true));
});

test('unit lists: lines, commas, header, CSV first column', () => {
  assert.deepEqual(parseUnitList('100120\n100220\r\n\n 100320 '), ['100120', '100220', '100320']);
  assert.deepEqual(parseUnitList('100120, 100220;100320\t100420'), ['100120', '100220', '100320', '100420']);
  assert.deepEqual(parseUnitList('Unit Number\n100120\n100220'), ['100120', '100220']);
  assert.deepEqual(parseUnitList('Unit,Type\n100120,Trailer\n"100155",ESS'), ['100120', '100155']);
  assert.deepEqual(parseUnitList(''), []);
});

// ---------- Hub connection ----------
import { handleHub, parsePrintRequest } from '../dist/shared/hubapi.mjs';
import { labelSetFor, equipmentFor } from '../dist/shared/labelsets.mjs';
import { TEMPLATES } from '../dist/shared/templates.mjs';
import { cleanTemplate, cleanTemplateList } from '../dist/shared/validate.mjs';

const HUB = { enabled: true, port: 47801, key: 'cap_secret', origins: ['https://hub.caprock-rentals.com'] };
const printed = [];
const ctx = {
  settings: HUB, version: '9.9.9', templates: () => TEMPLATES,
  printerTest: async () => ({ ok: true, message: 'ok' }),
  print: async (labels, source) => { printed.push({ labels, source }); return { ok: true, message: 'sent' }; },
};
const req = (over = {}) => ({ method: 'GET', path: '/v1/ping', query: {}, body: '', ...over, headers: { host: '127.0.0.1:47801', ...(over.headers ?? {}) } });
const key = { authorization: 'Bearer cap_secret' };

test('hub: ping needs no key, everything else does', async () => {
  assert.equal((await handleHub(req(), ctx)).status, 200);
  assert.equal((await handleHub(req({ path: '/v1/templates' }), ctx)).status, 401);
  assert.equal((await handleHub(req({ path: '/v1/templates', headers: { authorization: 'Bearer wrong' } }), ctx)).status, 401);
  assert.equal((await handleHub(req({ path: '/v1/templates', headers: { 'x-api-key': 'cap_secret' } }), ctx)).status, 200);
  assert.equal((await handleHub(req({ path: '/v1/templates', headers: key }), { ...ctx, settings: { ...HUB, key: '' } })).status, 401);
});

test('hub: only the allowed website and this computer\'s own address', async () => {
  assert.equal((await handleHub(req({ headers: { origin: 'https://evil.example' } }), ctx)).status, 403);
  assert.equal((await handleHub(req({ headers: { host: 'evil.example:47801' } }), ctx)).status, 403);
  const pre = await handleHub(req({ method: 'OPTIONS', path: '/v1/print', headers: { origin: 'https://hub.caprock-rentals.com' } }), ctx);
  assert.equal(pre.status, 204);
  assert.equal(pre.headers['Access-Control-Allow-Origin'], 'https://hub.caprock-rentals.com');
  assert.equal(pre.headers['Access-Control-Allow-Private-Network'], 'true');
});

test('hub: print by unit number uses the label set for that kind of equipment', async () => {
  printed.length = 0;
  const r = await handleHub(req({ method: 'POST', path: '/v1/print', headers: key, body: JSON.stringify({ unit: '100110', copies: 3 }) }), ctx);
  assert.equal(r.status, 200);
  assert.equal(r.json.printed, 3);
  assert.deepEqual(printed[0].labels, [{ template: 'unit-2x6', values: { unit: '100110' }, copies: 3 }]);
  assert.equal(equipmentFor('100120').name, 'Surveillance trailer');
  assert.equal(labelSetFor('100120')[0].template, 'unit-4x12');
  assert.equal(labelSetFor('999999')[0].template, 'unit-4x12');
});

test('hub: explicit labels, and bad requests are refused before anything prints', async () => {
  printed.length = 0;
  const ok = parsePrintRequest({ unit: '100455', labels: [{ template: 'unit-2x6', copies: 2, reversed: false }, 'warning-electrical'] }, TEMPLATES);
  assert.deepEqual(ok.labels, [
    { template: 'unit-2x6', values: { unit: '100455' }, copies: 2, reversed: false },
    { template: 'warning-electrical', values: { unit: '100455' }, copies: 1 },
  ]);
  for (const body of [{}, { labels: [] }, { labels: [{ template: 'nope' }] }, { labels: ['unit-4x12'] }, { unit: '100120', copies: 0 }, { unit: '100120', copies: 500 }, { unit: '<script>' }, []]) {
    assert.ok('error' in parsePrintRequest(body, TEMPLATES), JSON.stringify(body));
  }
  const bad = await handleHub(req({ method: 'POST', path: '/v1/print', headers: key, body: '{not json' }), ctx);
  assert.equal(bad.status, 400);
  assert.equal(printed.length, 0);
  const down = await handleHub(req({ method: 'POST', path: '/v1/print', headers: key, body: '{"unit":"100120"}' }), { ...ctx, print: async () => ({ ok: false, message: 'no printer' }) });
  assert.equal(down.status, 502);
  assert.equal(down.json.printed, 0);
});

test('every label set points at a real template', () => {
  for (const u of ['100120', '100155', '100150', '100135', '100180', '100110', '100140', '1']) {
    for (const l of labelSetFor(u)) assert.ok(TEMPLATES.some((t) => t.id === l.template), l.template);
  }
});

test('saved designs are tidied and junk is dropped', () => {
  const t = cleanTemplate({ name: '  Gate  ', tapeIn: 3, lengthIn: 500, elements: [
    { type: 'text', text: '{{unit}}', weight: 123, box: { x: 5, y: -1, w: 0.5, h: 0.5 } },
    { type: 'image', src: '../../etc/passwd', box: {} },
    { type: 'weird' },
  ] });
  assert.equal(t.name, 'Gate');
  assert.equal(t.tapeIn, 4);
  assert.equal(t.lengthIn, 48);
  assert.equal(t.group, 'My labels');
  assert.equal(t.elements.length, 1);
  assert.deepEqual(t.elements[0].box, { x: 0.5, y: 0, w: 0.5, h: 0.5 });
  assert.equal(t.elements[0].weight, 800);
  assert.equal(t.fields.length, 1);
  assert.equal(cleanTemplate('x'), null);
  assert.equal(cleanTemplate({ elements: 'x' }), null);
  const list = cleanTemplateList([{ id: 'custom-a', elements: [] }, { id: 'custom-a', elements: [] }, 7]);
  assert.equal(list.length, 2);
  assert.notEqual(list[0].id, list[1].id);
});

// ---------- 0.6 ----------
import { buildTrim } from '../dist/shared/tspl.mjs';
test('trim job feeds a short blank piece and cuts', () => {
  const t = buildTrim(4, { trimIn: 0.5 }).toString('ascii');
  assert.match(t, /SIZE 4,0\.5\r\n/);
  assert.match(t, /SET CUTTER BATCH\r\n/);
  assert.match(t, /PRINT 1,1\r\n$/);
  assert.match(buildTrim(2, { trimIn: 99 }).toString('ascii'), /SIZE 2,2\r\n/);
});
test('designs keep fonts, pictures and border thickness, and drop bad ones', () => {
  const png = 'data:image/png;base64,AAAA';
  const t = cleanTemplate({ name: 'x', borderIn: 9, elements: [
    { type: 'text', text: 'A', font: 'caprock', box: {} },
    { type: 'text', text: 'B', font: 'Arial "Black"; x', box: {} },
    { type: 'photo', data: png, box: {} },
    { type: 'photo', data: 'javascript:alert(1)', box: {} },
    { type: 'image', src: 'logo-vms', box: {} },
  ] });
  assert.equal(t.borderIn, 0.5);
  assert.equal(t.elements.length, 4);
  assert.equal(t.elements[0].font, 'caprock');
  assert.equal(t.elements[1].font, 'Arial Black x');
  assert.equal(t.elements[2].data, png);
});

// Caprock Specs is the one source of truth (2026-12-10): the contact line comes from src/shared/specs.json
import { CONTACT_LINE, contactLine } from '../dist/shared/templates.mjs';
import { readFileSync, existsSync } from 'node:fs';
test('the contact line comes from Caprock Specs and keeps the label layout', () => {
  const specs = JSON.parse(readFileSync(new URL('../src/shared/specs.json', import.meta.url), 'utf8'));
  assert.match(specs._note, /export_data\.py/, 'src/shared/specs.json must be the file Caprock Specs generates');
  assert.equal(CONTACT_LINE, contactLine(specs.company));
  assert.equal(contactLine({ phone: '(830) 360-9901', email: 'sales@caprock-rentals.com', website: 'caprock-rentals.com' }),
    'PH: (830) 360-9901  |  SALES@CAPROCK-RENTALS.COM | WWW.CAPROCK-RENTALS.COM');
  const unit = TEMPLATES.find((t) => t.id === 'unit-4x12');
  assert.ok(unit.elements.some((e) => e.text === CONTACT_LINE));
});
test('the copy of Caprock Specs data matches Caprock Specs (when it sits next to this folder)', (t) => {
  const sib = ['Caprock Specs', 'caprock-specs'].map((n) => new URL(`../../${n}/data/specs.json`, import.meta.url)).find((u) => existsSync(u));
  if (!sib) return t.skip('Caprock Specs is not next to this folder');
  assert.equal(readFileSync(new URL('../src/shared/specs.json', import.meta.url), 'utf8'), readFileSync(sib, 'utf8'),
    'run node scripts/sync-specs.mjs');
});
test('hub: one request cannot print a whole roll', async () => {
  printed.length = 0;
  const labels = Array.from({ length: 10 }, () => ({ template: 'unit-4x12', copies: 99 }));
  const r = await handleHub(req({ method: 'POST', path: '/v1/print', headers: key, body: JSON.stringify({ unit: '100120', labels }) }), ctx);
  assert.equal(r.status, 400);
  assert.equal(printed.length, 0);
});

test('Miscellaneous group has the four extension cord labels on 4" x 12"', () => {
  const misc = TEMPLATES.filter((t) => t.group === 'Miscellaneous');
  assert.deepEqual(misc.map((t) => t.id), ['cords-short-new', 'cords-short-rental', 'cords-100-new', 'cords-100-rental']);
  for (const t of misc) {
    assert.equal(t.tapeIn, 4); assert.equal(t.lengthIn, 12);
    const words = t.elements.filter((e) => e.type === 'text').map((e) => e.text);
    assert.ok(words.includes(t.id.endsWith('rental') ? 'RENTAL' : 'NEW'), t.id);
    assert.ok(!words.join(' ').includes('<'), 'no less-than sign');
  }
});

// ---------- rack row letters ----------
test('Rack labels: a 2" and a 4" square on label tape with one big row letter', () => {
  const racks = TEMPLATES.filter((t) => t.group === 'Rack labels');
  assert.deepEqual(racks.map((t) => [t.id, t.tapeIn, t.lengthIn]), [['rack-row-2', 2, 2], ['rack-row-4', 4, 4]]);
  for (const t of racks) {
    assert.equal(t.paper, undefined, 'prints on the label printer, not on paper');
    assert.deepEqual(t.fields.map((f) => [f.key, !!f.optional]), [['row', false]]);
    assert.deepEqual(t.elements.map((e) => e.type === 'text' && e.text), ['{{row}}'], 'nothing on the label but the letter');
    const b = t.elements[0].box;
    assert.ok(Math.abs(b.w - b.h) < 1e-9 && Math.abs(b.x * 2 + b.w - 1) < 1e-9 && Math.abs(b.y * 2 + b.h - 1) < 1e-9, 'the letter sits in the middle of the square');
  }
});

// ---------- bin cards (paper cards for the storage bins) ----------
import { parseCardList } from '../dist/shared/batch.mjs';
import { sheetHtml, sheetLayout } from '../dist/shared/sheet.mjs';
import { fraction, labelSize } from '../dist/shared/templates.mjs';

test('Bin labels: three card sizes from the fit tests, named by size, printing kept 1/4" from the cut edge', () => {
  const bins = TEMPLATES.filter((t) => t.group === 'Bin labels');
  assert.deepEqual(bins.map((t) => [t.id, t.paper.widthIn, t.paper.heightIn]), [['bin-small', 4, 1.6875], ['bin-medium', 4, 2.125], ['bin-large', 4.4375, 2.0625]]);
  for (const t of bins) {
    assert.equal(t.paper.padIn, 0.25);
    assert.deepEqual(labelSize(t), { widthIn: t.paper.widthIn, heightIn: t.paper.heightIn });
    assert.doesNotMatch(t.name, /red|yellow|black/i, 'named by size, never by color');
    assert.match(t.description, /cardstock/);
    assert.deepEqual(t.fields.map((f) => [f.key, !!f.optional]), [['what', false], ['make', true], ['part', true], ['bin', true]]);
  }
  assert.deepEqual(bins[0].bin.colors, ['red', 'black']);
  assert.deepEqual([bins[0].bin.widthIn, bins[0].bin.heightIn, bins[0].bin.depthIn], [8, 7, 14]);
  assert.deepEqual([bins[1].bin.widthIn, bins[1].bin.heightIn, bins[1].bin.depthIn], [11, 10, 17]);
  assert.deepEqual([bins[2].bin.widthIn, bins[2].bin.heightIn, bins[2].bin.depthIn], [19.5, 12, 15]);
  assert.equal(fraction(1.6875), '1 11/16');
  assert.equal(fraction(4.4375), '4 7/16');
  assert.equal(fraction(4), '4');
  // only bin cards are paper cards; every tape label is untouched
  assert.ok(TEMPLATES.filter((t) => t.paper).every((t) => t.group === 'Bin labels'));
});

test('bin cards: Cavvy is not offered them and cannot print them', async () => {
  const list = await handleHub(req({ path: '/v1/templates', headers: key }), ctx);
  assert.ok(list.json.templates.length > 5);
  assert.ok(!list.json.templates.some((t) => t.id.startsWith('bin-')));
  printed.length = 0;
  const r = await handleHub(req({ method: 'POST', path: '/v1/print', headers: key, body: JSON.stringify({ labels: [{ template: 'bin-small', values: { what: 'X' } }] }) }), ctx);
  assert.equal(r.status, 400);
  assert.equal(printed.length, 0);
});

test('bin cards: as many as cut cleanly on a letter sheet, inside the margins, at real size', () => {
  const want = { 'bin-small': 10, 'bin-medium': 8, 'bin-large': 6 };
  for (const t of TEMPLATES.filter((x) => x.paper)) {
    const { widthIn: w, heightIn: h } = t.paper;
    const lay = sheetLayout(w, h);
    assert.equal(lay.perPage, want[t.id], t.id);
    assert.equal(lay.gap, 0, 'cards share their cut lines');
    assert.ok(lay.x0 >= 0.25 - 1e-9 && lay.x0 + lay.cols * w <= lay.pageW - 0.25 + 1e-9, t.id);
    assert.ok(lay.y0 + lay.rows * h <= lay.pageH - 0.75 + 1e-9, `${t.id} leaves room for the note`);
  }
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const cards = Array.from({ length: 11 }, () => ({ png, widthIn: 4, heightIn: 1.6875 }));
  const s = sheetHtml(cards, 'Small bin card <b> · PRINT ON CARDSTOCK');
  assert.equal(s.pages, 2);
  assert.equal(s.html.match(/<img /g).length, 11);
  assert.ok(s.html.includes('width:4in;height:1.6875in'));
  assert.ok(s.html.includes('&lt;b&gt;') && !s.html.includes('<b> ·'), 'the note is escaped');
  assert.ok(s.html.includes('PRINT ON CARDSTOCK'));
  // a picture that is not a plain PNG data address never reaches the page
  const bad = sheetHtml([{ png: 'data:image/png;base64,AA" onerror="x', widthIn: 4, heightIn: 2 }], 'n');
  assert.ok(!bad.html.includes('onerror'));
});

test('bin cards: one card alone sits in the middle; picked spots keep their place', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const one = sheetHtml([{ png, widthIn: 4, heightIn: 1.6875 }], 'n', { center: true });
  assert.equal(one.pages, 1);
  assert.equal(one.layout.landscape, false);
  assert.ok(one.html.includes('left:2.2500in;top:4.6563in'), 'centered on an upright letter page');
  // spots 0 and 9 of the ten: top left and bottom right, the rest of the page blank
  const picked = sheetHtml([{ png, widthIn: 4, heightIn: 1.6875, slot: 0 }, { png, widthIn: 4, heightIn: 1.6875, slot: 9 }], 'n');
  assert.equal(picked.pages, 1);
  assert.equal(picked.html.match(/<img /g).length, 2);
  assert.ok(picked.html.includes('left:0.2500in;top:0.2500in'));
  assert.ok(picked.html.includes('left:4.2500in;top:7.0000in'));
  // a spot that is not on the page is not trusted: the cards just fill in order
  const off = sheetHtml([{ png, widthIn: 4, heightIn: 1.6875, slot: 99 }], 'n');
  assert.ok(off.html.includes('left:0.2500in;top:0.2500in'));
});

test('bin cards: a batch is one card per line, commas or pasted columns', () => {
  const keys = ['what', 'make', 'part', 'bin'];
  assert.deepEqual(parseCardList('What it is, Who makes it, Part, Bin\npadlock, Master Lock, 141DLF, a1\n\nZip ties\n, nothing first', keys), [
    { what: 'PADLOCK', make: 'MASTER LOCK', part: '141DLF', bin: 'A1' },
    { what: 'ZIP TIES', make: '', part: '', bin: '' },
  ]);
  assert.deepEqual(parseCardList('Fuse, 15A\tBussmann\tATC-15\tC2', keys), [{ what: 'FUSE, 15A', make: 'BUSSMANN', part: 'ATC-15', bin: 'C2' }]);
});
