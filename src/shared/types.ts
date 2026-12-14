import type { Template } from './templates';

export type CutMode = 'each' | 'batch' | 'off';
export type TapeColor = 'white' | 'yellow';

export interface PrinterSettings {
  host: string;
  port: number;
  dpi: number;
  /** 0-15, null = leave the printer's own setting alone */
  density: number | null;
  /** inches per second, null = leave the printer's own setting alone */
  speed: number | null;
  /** nudge across the tape, inches (+ moves print to the right) */
  offsetXIn: number;
  /** nudge along the tape, inches (+ moves print later / down the tape) */
  offsetYIn: number;
  continuous: boolean;
  gapIn: number;
  cut: CutMode;
  /** which printer Print goes to: '' = the LabelTac label printer, otherwise the name of a printer installed on this computer (prints on paper) */
  target: string;
  /** feed a little tape and cut it off before the first print after the app opens, so that label has even ends */
  trimFirst: boolean;
  /** how much tape that first trim feeds, inches */
  trimIn: number;
  /** per-label corrections from photo checks, by label id; inches in reading directions (+x right, +y down) */
  calibration: Record<string, { xIn: number; yIn: number }>;
}

export const DEFAULT_SETTINGS: PrinterSettings = {
  host: '192.168.1.184',
  port: 9100,
  dpi: 300,
  density: null,
  speed: null,
  offsetXIn: 0,
  offsetYIn: 0,
  continuous: true,
  gapIn: 0.125,
  cut: 'each',
  target: '',
  trimFirst: true,
  trimIn: 0.5,
  calibration: {},
};

/** One label, already rendered: 1 bit per dot, rows across the tape, bit set = black. */
export interface LabelBitmap {
  widthDots: number;
  heightDots: number;
  widthIn: number;
  lengthIn: number;
  /** packed rows, MSB first, ceil(widthDots/8) bytes per row */
  data: Uint8Array;
}

export interface PrintJob {
  label: LabelBitmap;
  copies: number;
}

export interface PrintResult {
  ok: boolean;
  message: string;
}

export interface Api {
  getSettings(): Promise<PrinterSettings>;
  saveSettings(s: PrinterSettings): Promise<PrinterSettings>;
  testConnection(s: PrinterSettings): Promise<PrintResult>;
  print(jobs: PrintJob[]): Promise<PrintResult>;
  version(): Promise<string>;

  getHub(): Promise<HubStatus>;
  saveHub(s: HubSettings): Promise<HubStatus>;
  newHubKey(): Promise<HubStatus>;
  copy(text: string): Promise<void>;
  onHubRender(cb: (id: number, labels: LabelRequest[]) => void): void;
  hubRendered(id: number, result: PrintJob[] | string): void;
  onHubPrinted(cb: (r: PrintResult) => void): void;

  listCustom(): Promise<Template[]>;
  saveCustom(list: Template[]): Promise<Template[]>;
  exportTemplate(t: Template): Promise<string>;
  importTemplate(): Promise<Template | string>;

  trimTape(tapeIn: number): Promise<PrintResult>;
  /** the printers installed on this computer */
  listPrinters(): Promise<SystemPrinter[]>;
  /** print label pictures at true size on a paper printer */
  printPaper(printer: string, labels: PaperLabel[]): Promise<PrintResult>;

  adminStatus(): Promise<AdminStatus>;
  /** first time: makes the PIN. After that: checks it. Opens the admin area until adminLock. */
  adminUnlock(pin: string): Promise<AdminStatus | string>;
  adminLock(): Promise<void>;
  adminChangePin(pin: string): Promise<AdminStatus | string>;

  checkPhoto(req: PhotoCheckRequest): Promise<PhotoCheckResult | string>;
  askHelp(question: string, helpText: string): Promise<string>;

  getUpdate(): Promise<UpdateStatus>;
  checkUpdate(): Promise<UpdateStatus>;
  installUpdate(): Promise<void>;
  onUpdate(cb: (s: UpdateStatus) => void): void;
}

// ---------- Hub connection ----------

export interface HubSettings {
  enabled: boolean;
  /** local port the app listens on (this computer only) */
  port: number;
  key: string;
  /** web addresses allowed to ask this app to print */
  origins: string[];
}

export const DEFAULT_HUB: HubSettings = {
  enabled: false,
  port: 47801,
  key: '',
  origins: ['https://hub.caprock-rentals.com'],
};

/** One label to print, by template. Anything left out uses the template's own default. */
export interface LabelRequest {
  template: string;
  values?: Record<string, string>;
  copies?: number;
  reversed?: boolean;
  border?: boolean;
}

export interface HubStatus {
  settings: HubSettings;
  running: boolean;
  error: string;
}

export interface SystemPrinter { name: string; displayName: string; isDefault: boolean }

/** One label as a picture, with its real size as you read it. */
export interface PaperLabel { png: string; widthIn: number; heightIn: number; copies: number; caption: string; /** a card to cut out: several to a page with cut lines, instead of one label after another */ cut?: boolean; /** a cut-out card's spot on the page, counted across then down from 0 */ slot?: number; /** one cut-out card alone in the middle of the page */ center?: boolean }

// ---------- admin, Claude ----------

export interface AdminStatus {
  hasPin: boolean;
  unlocked: boolean;
}

export interface PhotoCheckRequest {
  /** JPEG, base64 without the data: prefix */
  imageBase64: string;
  labelName: string;
  /** label size as you read it, inches */
  widthIn: number;
  heightIn: number;
  description: string;
}

/** What Claude measured on the photo, inches, as you read the label. null = could not tell. */
export interface PhotoCheckResult {
  usable: boolean;
  left: number | null;
  right: number | null;
  top: number | null;
  bottom: number | null;
  measuredWidthIn: number | null;
  measuredHeightIn: number | null;
  confidence: 'high' | 'medium' | 'low';
  notes: string;
}

export interface UpdateStatus {
  state: 'off' | 'idle' | 'checking' | 'downloading' | 'ready' | 'current' | 'error';
  message: string;
}
