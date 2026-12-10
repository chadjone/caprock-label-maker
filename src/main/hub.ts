import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { handleHub, MAX_BODY, type HubContext } from '../shared/hubapi';
import { DEFAULT_HUB, type HubSettings, type HubStatus } from '../shared/types';

const file = () => path.join(app.getPath('userData'), 'hub.json');
let server: http.Server | null = null;
let lastError = '';

export function loadHub(): HubSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return {
      enabled: !!raw.enabled,
      port: Number.isInteger(raw.port) && raw.port >= 1024 && raw.port <= 65535 ? raw.port : DEFAULT_HUB.port,
      key: typeof raw.key === 'string' ? raw.key : '',
      origins: Array.isArray(raw.origins) ? cleanOrigins(raw.origins.filter((o: unknown) => typeof o === 'string')) : [...DEFAULT_HUB.origins],
    };
  } catch {
    return { ...DEFAULT_HUB, origins: [...DEFAULT_HUB.origins] };
  }
}

export const newKey = () => `cap_${crypto.randomBytes(24).toString('base64url')}`;

/** Keep only well-formed web addresses, without a path. */
function cleanOrigins(list: string[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    try {
      const u = new URL(raw.trim().includes('://') ? raw.trim() : `https://${raw.trim()}`);
      // https only: a plain http page can be faked by anyone on the same network.
      // The one exception is a page served from this computer itself.
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if ((u.protocol === 'https:' || (u.protocol === 'http:' && local)) && !out.includes(u.origin)) out.push(u.origin);
    } catch { /* skip anything that is not an address */ }
  }
  return out.slice(0, 10);
}

export function saveHub(next: HubSettings): HubSettings {
  const clean: HubSettings = {
    enabled: !!next.enabled,
    port: Number.isInteger(next.port) && next.port >= 1024 && next.port <= 65535 ? next.port : DEFAULT_HUB.port,
    key: next.key || newKey(),
    origins: cleanOrigins(next.origins ?? []),
  };
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(clean, null, 2), { mode: 0o600 });
  return clean;
}

export const hubStatus = (): HubStatus => ({ settings: loadHub(), running: !!server?.listening, error: lastError });

/** Start, restart or stop the local listener to match the saved settings. */
export function applyHub(ctx: Omit<HubContext, 'settings'>): Promise<HubStatus> {
  return new Promise((resolve) => {
    const start = () => {
      const settings = loadHub();
      lastError = '';
      if (!settings.enabled) { resolve(hubStatus()); return; }
      const s = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        req.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BODY) { res.writeHead(413).end(); req.destroy(); return; }
          chunks.push(c);
        });
        req.on('end', async () => {
          const url = new URL(req.url ?? '/', 'http://127.0.0.1');
          const headers: Record<string, string | undefined> = {};
          for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
          let out;
          try {
            out = await handleHub(
              { method: req.method ?? 'GET', path: url.pathname, query: Object.fromEntries(url.searchParams), headers, body: Buffer.concat(chunks).toString('utf8') },
              { ...ctx, settings: loadHub() },
            );
          } catch (e) {
            out = { status: 500, headers: {}, json: { ok: false, message: (e as Error).message } };
          }
          const body = out.json === null ? '' : JSON.stringify(out.json);
          res.writeHead(out.status, { ...out.headers, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
          res.end(body);
        });
      });
      s.once('error', (e: NodeJS.ErrnoException) => {
        lastError = e.code === 'EADDRINUSE' ? `Port ${settings.port} is already in use on this computer. Pick another port.` : e.message;
        server = null;
        resolve(hubStatus());
      });
      // 127.0.0.1 only: nothing else on the network can reach this.
      s.listen(settings.port, '127.0.0.1', () => { server = s; resolve(hubStatus()); });
    };
    if (server) { const old = server; server = null; old.close(() => start()); old.closeAllConnections?.(); } else start();
  });
}
