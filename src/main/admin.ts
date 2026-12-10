import { app, safeStorage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminStatus } from '../shared/types';

/**
 * The admin area: Cavvy connection and the Claude key. It is opened with a PIN
 * that is made the first time someone opens it on this computer. Only a salted
 * hash of the PIN is kept. To start over after a lost PIN, delete admin.json
 * from the app's data folder (the Cavvy key and the Claude key go with it).
 */
interface AdminFile { salt?: string; hash?: string; aiKey?: string; aiKeyPlain?: string }

const file = () => path.join(app.getPath('userData'), 'admin.json');
let unlocked = false;

function load(): AdminFile {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')) as AdminFile; } catch { return {}; }
}
function save(a: AdminFile) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(a, null, 2), { mode: 0o600 });
}
const hashPin = (pin: string, salt: string) => crypto.scryptSync(pin, Buffer.from(salt, 'hex'), 32).toString('hex');
const pinOk = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4,12}$/.test(pin);

export function aiKey(): string {
  const a = load();
  try {
    if (a.aiKey && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(a.aiKey, 'base64'));
  } catch { /* the key was saved by another user of this computer; treat as not set */ }
  return a.aiKeyPlain ?? '';
}

export function adminStatus(): AdminStatus {
  const a = load();
  const key = aiKey();
  return { hasPin: !!a.hash, unlocked, hasAiKey: !!key, aiKeyHint: key ? key.slice(-4) : '' };
}

export const isUnlocked = () => unlocked;
export function adminLock() { unlocked = false; }

let failures = 0;
let lockedUntil = 0;

/** First call on a computer makes the PIN; later calls check it. */
export function adminUnlock(pin: unknown): AdminStatus | string {
  if (!pinOk(pin)) return 'The PIN is 4 to 12 digits.';
  const a = load();
  if (!a.hash || !a.salt) {
    const salt = crypto.randomBytes(16).toString('hex');
    save({ ...a, salt, hash: hashPin(pin, salt) });
    unlocked = true;
    return adminStatus();
  }
  if (Date.now() < lockedUntil) return `Too many wrong tries. Wait ${Math.ceil((lockedUntil - Date.now()) / 1000)} seconds.`;
  const good = crypto.timingSafeEqual(Buffer.from(hashPin(pin, a.salt), 'hex'), Buffer.from(a.hash, 'hex'));
  if (!good) {
    failures += 1;
    if (failures >= 5) { lockedUntil = Date.now() + 60_000; failures = 0; }
    return 'That PIN is not right.';
  }
  failures = 0;
  unlocked = true;
  return adminStatus();
}

export function adminChangePin(pin: unknown): AdminStatus | string {
  if (!unlocked) return 'Open the admin area first.';
  if (!pinOk(pin)) return 'The PIN is 4 to 12 digits.';
  const salt = crypto.randomBytes(16).toString('hex');
  save({ ...load(), salt, hash: hashPin(pin, salt) });
  return adminStatus();
}

export function setAiKey(key: unknown): AdminStatus | string {
  if (!unlocked) return 'Open the admin area first.';
  const k = typeof key === 'string' ? key.trim() : '';
  if (k && !/^sk-ant-[\w-]{20,300}$/.test(k)) return 'That does not look like a Claude key. It starts with sk-ant-.';
  const a = load();
  delete a.aiKey;
  delete a.aiKeyPlain;
  if (k) {
    if (safeStorage.isEncryptionAvailable()) a.aiKey = safeStorage.encryptString(k).toString('base64');
    else a.aiKeyPlain = k;
  }
  save(a);
  return adminStatus();
}
