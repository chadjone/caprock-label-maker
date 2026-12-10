import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminStatus } from '../shared/types';

/**
 * The admin area: Cavvy connection. It is opened with a PIN
 * that is made the first time someone opens it on this computer. Only a salted
 * hash of the PIN is kept. To start over after a lost PIN, delete admin.json
 * from the app's data folder.
 */
interface AdminFile { salt?: string; hash?: string }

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

export function adminStatus(): AdminStatus {
  const a = load();
  return { hasPin: !!a.hash, unlocked };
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
    save({ salt, hash: hashPin(pin, salt) });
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
  save({ salt, hash: hashPin(pin, salt) });
  return adminStatus();
}
