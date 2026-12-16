import specs from './specs.json';
import type { TapeColor } from './types';

/** A box in fractions of the label (0-1), measured on the label as you read it. */
export interface Box { x: number; y: number; w: number; h: number }

export type ImageName = 'logo' | 'logo-stacked' | 'logo-large' | 'logo-mark' | 'logo-surveillance' | 'logo-vms' | 'electric' | 'powerlines' | 'level' | 'nutbolt' | 'south';
export const IMAGE_NAMES: ImageName[] = ['logo', 'logo-stacked', 'logo-large', 'logo-mark', 'logo-surveillance', 'logo-vms', 'electric', 'powerlines', 'level', 'nutbolt', 'south'];

/**
 * Lettering styles. Left out = the Caprock Rentals unit number font (Montserrat).
 * 'caprock' = the font of the Caprock logo. Anything else is the name of a font
 * installed on the computer.
 */
export const FONT_UNIT = 'unit';
export const FONT_CAPROCK = 'caprock';
export const DEFAULT_BORDER_IN = 0.035;
type Weight = 600 | 700 | 800 | 900;

export type Element =
  /** one line, scaled to fill its box; knockout = tape-colored text on a black bar */
  | { type: 'text'; text: string; weight: Weight; box: Box; letterSpacingEm?: number; knockout?: boolean; font?: string; /** may break onto this many lines when that lets the words print bigger */ wrap?: 2 }
  /** several centered lines, scaled together to fill the box */
  | { type: 'lines'; lines: string[]; weight: Weight; box: Box; letterSpacingEm?: number; lineHeight: number; font?: string }
  | { type: 'image'; src: ImageName; box: Box }
  /** a picture the person dropped in; data is a PNG data address, black artwork on clear */
  | { type: 'photo'; data: string; box: Box }
  /** solid black bar; with "when", only drawn if that field has something typed in it */
  | { type: 'bar'; box: Box; when?: string }
  /** the four-camera X diagram; numbers run top-left, top-right, bottom-right, bottom-left */
  | { type: 'cameras'; box: Box; numbers: [number, number, number, number] };

export interface Template {
  id: string;
  name: string;
  group: string;
  description: string;
  /** tape width in inches (across the print head) */
  tapeIn: 2 | 4;
  /** read with the tape running top to bottom (tall label) */
  portrait?: boolean;
  /** label length in inches (along the tape) */
  lengthIn: number;
  tape: TapeColor;
  /** starts reversed: black background, tape-colored lettering */
  inverted: boolean;
  /** starts with the border on */
  border: boolean;
  /** border line thickness in inches; left out = the standard thin line */
  borderIn?: number;
  /** fields the person fills in; {{key}} in element text is replaced */
  fields: { key: string; label: string; placeholder: string; /** may be left empty */ optional?: boolean }[];
  elements: Element[];
  /**
   * A card printed on a regular printer and cut out, not a tape label.
   * Size of the cut card as you read it, and how far in from the cut edge
   * the printing stays (the holder's lip covers the edges).
   */
  paper?: { widthIn: number; heightIn: number; padIn: number };
  /** the storage bin a card is made for: outside size in inches, and the colors it comes in */
  bin?: BinInfo;
}

export type BinColor = 'red' | 'black' | 'yellow';
export interface BinInfo { size: 'Small' | 'Medium' | 'Large'; shape: 'hopper' | 'crate'; widthIn: number; heightIn: number; depthIn: number; colors: BinColor[] }

/** Width and height of a label in inches, as you read it. */
export function labelSize(t: Template): { widthIn: number; heightIn: number } {
  if (t.paper) return { widthIn: t.paper.widthIn, heightIn: t.paper.heightIn };
  return t.portrait ? { widthIn: t.tapeIn, heightIn: t.lengthIn } : { widthIn: t.lengthIn, heightIn: t.tapeIn };
}

/** 1.6875 -> 1 11/16 */
export function fraction(v: number): string {
  const n = Math.round(v * 16);
  const whole = Math.floor(n / 16);
  let num = n % 16;
  let den = 16;
  while (num && num % 2 === 0) { num /= 2; den /= 2; }
  return num ? `${whole ? `${whole} ` : ''}${num}/${den}` : String(whole);
}

/**
 * The contact line on the unit number labels. The phone, email and website come from Caprock Specs
 * (src/shared/specs.json - a copy of caprock-specs/data/specs.json; update it with
 * `node scripts/sync-specs.mjs`, never by hand). Only the layout of the line is set here.
 */
export function contactLine(c: { phone: string; email: string; website: string }): string {
  return `PH: ${c.phone}  |  ${c.email.toUpperCase()} | WWW.${c.website.toUpperCase()}`;
}
export const CONTACT_LINE = contactLine(specs.company);

/** tracking on the big number, matched to the Canva artwork */
const SPACING = 0.045;

/** tracking on the WARNING headline */
const WARN_SPACING = 0.1;

const unitField = [{ key: 'unit', label: 'Unit number', placeholder: '100355' }];

/** Shop labels in the Miscellaneous group: id, big title, NEW or RENTAL. */
const MISC_CORDS: [string, string, 'NEW' | 'RENTAL'][] = [
  ['cords-short-new', 'Short Extension Cords', 'NEW'],
  ['cords-short-rental', 'Short Extension Cords', 'RENTAL'],
  ['cords-100-new', "100' Extension Cords", 'NEW'],
  ['cords-100-rental', "100' Extension Cords", 'RENTAL'],
];

/**
 * Cards for the label holders on the shop storage bins. Printed on cardstock
 * on a regular printer, cut out and slid into the holder. Sizes come from fit
 * tests in the real bins (December 2026). Named by size, never by color: the
 * same size of bin comes in more than one color.
 */
const BINS: [string, BinInfo, number, number][] = [
  ['bin-small', { size: 'Small', shape: 'hopper', widthIn: 8, heightIn: 7, depthIn: 14, colors: ['red', 'black'] }, 4, 1.6875],
  ['bin-medium', { size: 'Medium', shape: 'hopper', widthIn: 11, heightIn: 10, depthIn: 17, colors: ['yellow'] }, 4, 2.125],
  ['bin-large', { size: 'Large', shape: 'crate', widthIn: 19.5, heightIn: 12, depthIn: 15, colors: ['red'] }, 4.4375, 2.0625],
];
/** how far the printing stays in from the cut edge of a bin card: the holder's lip hides about 1/8" */
export const BIN_PAD_IN = 0.25;

const binTemplate = ([id, bin, widthIn, heightIn]: [string, BinInfo, number, number]): Template => ({
  id,
  name: `${bin.size} bin card`,
  group: 'Bin labels',
  description: `${fraction(widthIn)}" x ${fraction(heightIn)}" card · for the ${bin.widthIn}" wide, ${bin.heightIn}" tall bin · print on cardstock`,
  tapeIn: 4,
  lengthIn: widthIn,
  tape: 'white',
  inverted: false,
  border: false,
  paper: { widthIn, heightIn, padIn: BIN_PAD_IN },
  bin,
  fields: [
    { key: 'what', label: 'What it is', placeholder: 'PADLOCK' },
    { key: 'make', label: 'Who makes it', placeholder: 'MASTER LOCK', optional: true },
    { key: 'part', label: 'Part or model number', placeholder: '141DLF', optional: true },
    { key: 'bin', label: 'Bin location', placeholder: 'A1', optional: true },
  ],
  elements: [
    { type: 'text', text: '{{what}}', weight: 900, wrap: 2, box: { x: 0, y: 0, w: 1, h: 0.5 } },
    { type: 'text', text: '{{make}}', weight: 700, box: { x: 0.08, y: 0.575, w: 0.84, h: 0.15 } },
    { type: 'text', text: '{{part}}', weight: 800, box: { x: 0.19, y: 0.8, w: 0.62, h: 0.2 } },
    // the bin location, small, in the bottom right corner
    { type: 'bar', when: 'bin', box: { x: 0.85, y: 0.78, w: 0.15, h: 0.22 } },
    { type: 'text', text: '{{bin}}', weight: 900, knockout: true, box: { x: 0.87, y: 0.83, w: 0.11, h: 0.12 } },
  ],
});

/**
 * Built-in templates. These ship inside the app; adding one here and
 * releasing an update is how the whole team gets a new label.
 * Positions were measured from the existing Canva artwork.
 */
export const TEMPLATES: Template[] = [
  {
    id: 'unit-4x12',
    name: 'Unit number, large',
    group: 'Unit numbers',
    description: '4" x 12" · trailers, skids, masts, light towers',
    tapeIn: 4,
    lengthIn: 12,
    tape: 'white',
    inverted: false,
    border: true,
    fields: unitField,
    elements: [
      { type: 'text', text: '{{unit}}', weight: 900, box: { x: 0.066, y: 0.097, w: 0.864, h: 0.494 }, letterSpacingEm: SPACING },
      { type: 'text', text: CONTACT_LINE, weight: 600, box: { x: 0.152, y: 0.699, w: 0.691, h: 0.042 } },
      { type: 'image', src: 'logo', box: { x: 0.325, y: 0.762, w: 0.336, h: 0.177 } },
    ],
  },
  {
    id: 'unit-2x6',
    name: 'Unit number, small',
    group: 'Unit numbers',
    description: '2" x 6" · pole cameras, solar battery',
    tapeIn: 2,
    lengthIn: 6,
    tape: 'white',
    inverted: true,
    border: false,
    fields: unitField,
    elements: [
      { type: 'text', text: '{{unit}}', weight: 900, box: { x: 0.08, y: 0.097, w: 0.84, h: 0.493 }, letterSpacingEm: SPACING },
      { type: 'text', text: CONTACT_LINE, weight: 600, box: { x: 0.157, y: 0.646, w: 0.683, h: 0.048 } },
      { type: 'image', src: 'logo', box: { x: 0.323, y: 0.75, w: 0.342, h: 0.206 } },
    ],
  },
  {
    id: 'warning-electrical',
    name: 'Warning: electrical',
    group: 'Safety',
    description: '4" x 12" · electricity storage inside',
    tapeIn: 4,
    lengthIn: 12,
    tape: 'yellow',
    inverted: false,
    border: false,
    fields: [],
    elements: [
      { type: 'image', src: 'electric', box: { x: 0.044, y: 0.168, w: 0.262, h: 0.681 } },
      { type: 'bar', box: { x: 0.331, y: 0.168, w: 0.608, h: 0.289 } },
      { type: 'text', text: 'WARNING', weight: 900, knockout: true, letterSpacingEm: WARN_SPACING, box: { x: 0.3675, y: 0.214, w: 0.535, h: 0.193 } },
      {
        type: 'lines', weight: 800, letterSpacingEm: 0.08, lineHeight: 1.33, box: { x: 0.3375, y: 0.525, w: 0.5965, h: 0.322 },
        lines: [
          'Electricity storage devices inside. Contact a qualified',
          'electrician for service or to open electrical cabinet. Electric',
          'shock will cause death or serious injury. Failure to operate',
          'this machine without authorized supervision increases the',
          'risk of injury to yourself or others.',
        ],
      },
    ],
  },
  {
    id: 'warning-power-line',
    name: 'Warning: power line',
    group: 'Safety',
    description: '4" x 12" · level surface, overhead wire',
    tapeIn: 4,
    lengthIn: 12,
    tape: 'yellow',
    inverted: false,
    border: false,
    fields: [],
    elements: [
      { type: 'image', src: 'powerlines', box: { x: 0.0765, y: 0.166, w: 0.2005, h: 0.64 } },
      { type: 'bar', box: { x: 0.315, y: 0.153, w: 0.608, h: 0.291 } },
      { type: 'text', text: 'WARNING', weight: 900, knockout: true, letterSpacingEm: WARN_SPACING, box: { x: 0.3515, y: 0.199, w: 0.535, h: 0.193 } },
      {
        type: 'lines', weight: 800, letterSpacingEm: 0.08, lineHeight: 1.3, box: { x: 0.3175, y: 0.487, w: 0.471, h: 0.39 },
        lines: [
          'This machine must be placed on a level surface away',
          'from overhead electric wire. Do not attempt to place or',
          'relocate while mast is assembled. Mast should only be',
          'assembled by authorized personnel. Failure to do so',
          'could cause a falling top device resulting in serious',
          'injury or death. Contact with overhead electric wire',
          'will cause serious injury or death.',
        ],
      },
      { type: 'image', src: 'level', box: { x: 0.8445, y: 0.487, w: 0.0685, h: 0.204 } },
      { type: 'image', src: 'nutbolt', box: { x: 0.809, y: 0.687, w: 0.0595, h: 0.165 } },
    ],
  },
  {
    id: 'warning-power-line-vertical',
    name: 'Warning: power line, vertical',
    group: 'Safety',
    description: '4" x 12" tall · level surface, overhead wire',
    tapeIn: 4,
    lengthIn: 12,
    portrait: true,
    tape: 'yellow',
    inverted: false,
    border: false,
    fields: [],
    elements: [
      { type: 'bar', box: { x: 0.054, y: 0.021, w: 0.894, h: 0.047 } },
      { type: 'text', text: 'WARNING', weight: 900, knockout: true, letterSpacingEm: WARN_SPACING, box: { x: 0.117, y: 0.029, w: 0.783, h: 0.031 } },
      {
        type: 'lines', weight: 800, letterSpacingEm: 0.08, lineHeight: 1.33, box: { x: 0.072, y: 0.0925, w: 0.87, h: 0.645 },
        lines: [
          'This machine must', 'be placed on a level', 'surface away from', 'overhead electric', 'wire. Do not attempt',
          'to place or relocate', 'while mast is', 'assembled. Mast', 'should only be', 'assembled by', 'authorized',
          'personnel. Failure to', 'do so could cause a', 'falling top device', 'resulting in serious', 'injury or death.',
          'Contact with', 'overhead electric', 'wire will cause', 'serious injury or', 'death.',
        ],
      },
      { type: 'image', src: 'powerlines', box: { x: 0.142, y: 0.77, w: 0.33, h: 0.1175 } },
      { type: 'image', src: 'level', box: { x: 0.693, y: 0.77, w: 0.207, h: 0.0675 } },
      { type: 'image', src: 'nutbolt', box: { x: 0.604, y: 0.8275, w: 0.178, h: 0.0575 } },
      { type: 'bar', box: { x: 0.054, y: 0.925, w: 0.894, h: 0.047 } },
      { type: 'text', text: 'WARNING', weight: 900, knockout: true, letterSpacingEm: WARN_SPACING, box: { x: 0.117, y: 0.933, w: 0.783, h: 0.031 } },
    ],
  },
  {
    id: 'solar-face-south',
    name: 'Solar panels must face south',
    group: 'Information',
    description: '2" x 8"',
    tapeIn: 2,
    lengthIn: 8,
    tape: 'yellow',
    inverted: false,
    border: false,
    fields: [],
    elements: [
      { type: 'image', src: 'south', box: { x: 0.025, y: 0.09, w: 0.1105, h: 0.828 } },
      { type: 'image', src: 'south', box: { x: 0.864, y: 0.09, w: 0.1105, h: 0.828 } },
      { type: 'lines', weight: 900, letterSpacingEm: 0.08, lineHeight: 0.95, box: { x: 0.2025, y: 0.18, w: 0.596, h: 0.7 }, lines: ['SOLAR PANELS', 'MUST FACE', 'SOUTH'] },
    ],
  },
  ...([[4, 1, 2, 3], [3, 4, 1, 2], [2, 3, 4, 1], [1, 2, 3, 4]] as [number, number, number, number][]).map((numbers, i): Template => ({
    id: `camera-location-${i + 1}`,
    name: `Camera location ${i + 1}`,
    group: 'Information',
    description: `4" x 4" · camera 1 at ${['front right', 'back right', 'back left', 'front left'][i]}`,
    tapeIn: 4,
    lengthIn: 4,
    tape: 'white',
    inverted: false,
    border: false,
    fields: [],
    elements: [
      { type: 'text', text: 'CAMERA LOCATION', weight: 900, box: { x: 0.068, y: 0.068, w: 0.87, h: 0.057 } },
      { type: 'text', text: 'FRONT OF TRAILER', weight: 900, box: { x: 0.145, y: 0.17, w: 0.709, h: 0.049 } },
      { type: 'cameras', numbers, box: { x: 0.259, y: 0.255, w: 0.487, h: 0.49 } },
      { type: 'text', text: 'BACK OF TRAILER', weight: 900, box: { x: 0.168, y: 0.78, w: 0.665, h: 0.049 } },
      { type: 'image', src: 'logo', box: { x: 0.29, y: 0.847, w: 0.403, h: 0.068 } },
    ],
  })),
  ...MISC_CORDS.map(([id, title, kind]): Template => {
    const rental = kind === 'RENTAL';
    return {
      id,
      name: `${title}, ${kind.toLowerCase()}`,
      group: 'Miscellaneous',
      description: '4" x 12" · shelf and bin label',
      tapeIn: 4,
      lengthIn: 12,
      tape: 'white',
      inverted: false,
      border: true,
      fields: [],
      elements: [
        { type: 'text', text: title, weight: 900, box: { x: 0.0625, y: 0.085, w: 0.874, h: 0.215 }, letterSpacingEm: SPACING },
        // NEW or RENTAL with a line under it, as on the Canva artwork
        { type: 'text', text: kind, weight: 900, box: rental ? { x: 0.3405, y: 0.4303, w: 0.3235, h: 0.1529 } : { x: 0.404, y: 0.4303, w: 0.1955, h: 0.1529 } },
        { type: 'bar', box: rental ? { x: 0.3555, y: 0.5967, w: 0.293, h: 0.0195 } : { x: 0.409, y: 0.5967, w: 0.186, h: 0.0195 } },
        { type: 'text', text: CONTACT_LINE, weight: 600, box: { x: 0.152, y: 0.699, w: 0.691, h: 0.042 } },
        { type: 'image', src: 'logo', box: { x: 0.325, y: 0.762, w: 0.336, h: 0.177 } },
      ],
    };
  }),
  // Row letters for the shop racks (A, B, C ... AA, BB): a square with one big letter.
  ...([2, 4] as (2 | 4)[]).map((size): Template => ({
    id: `rack-row-${size}`,
    name: `Rack row letter, ${size}"`,
    group: 'Rack labels',
    description: `${size}" x ${size}" square · one big letter for a rack or row (A, B, AA)`,
    tapeIn: size,
    lengthIn: size,
    tape: 'white',
    inverted: false,
    border: true,
    fields: [{ key: 'row', label: 'Row letter', placeholder: 'A' }],
    elements: [
      { type: 'text', text: '{{row}}', weight: 900, box: { x: 0.14, y: 0.14, w: 0.72, h: 0.72 } },
    ],
  })),
  ...BINS.map(binTemplate),
];
