import net from 'node:net';
import type { PrinterSettings, PrintResult } from '../shared/types';

function connect(s: PrinterSettings, timeoutMs = 5000): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: s.host, port: s.port });
    const timer = setTimeout(() => {
      sock.destroy();
      reject(new Error(`No answer from ${s.host}:${s.port}. Check the printer is on and this computer is on the office network.`));
    }, timeoutMs);
    sock.once('connect', () => { clearTimeout(timer); resolve(sock); });
    sock.once('error', (e) => { clearTimeout(timer); reject(new Error(`Could not reach the printer at ${s.host}:${s.port} (${e.message}).`)); });
  });
}

export async function testConnection(s: PrinterSettings): Promise<PrintResult> {
  try {
    const sock = await connect(s, 4000);
    sock.end();
    return { ok: true, message: `Connected to the printer at ${s.host}:${s.port}.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Send every buffer over one connection, in order. */
export async function sendJobs(s: PrinterSettings, buffers: Buffer[]): Promise<PrintResult> {
  let sock: net.Socket;
  try {
    sock = await connect(s);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  try {
    await new Promise<void>((resolve, reject) => {
      sock.once('error', reject);
      let i = 0;
      const next = () => {
        if (i >= buffers.length) { sock.end(() => resolve()); return; }
        sock.write(buffers[i++], (err) => (err ? reject(err) : next()));
      };
      next();
    });
    return { ok: true, message: `Sent ${buffers.length} label${buffers.length === 1 ? '' : 's'} to the printer.` };
  } catch (e) {
    sock.destroy();
    return { ok: false, message: `The connection dropped while printing (${(e as Error).message}).` };
  }
}
