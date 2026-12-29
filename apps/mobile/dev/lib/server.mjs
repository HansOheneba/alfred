import { spawn } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import path from 'node:path';

import { APP, CACHE, DEV, PORT, serverStamp } from './paths.mjs';

export const HERE = `http://localhost:${PORT}`;
export const LOG = path.join(CACHE, 'server.log');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const running = () => fetch(`${HERE}/__pictures`, { signal: AbortSignal.timeout(2000) }).then((response) => response.json()).catch(() => null);

export async function stopServer() {
  const found = await running();
  if (found?.app !== APP) return false;
  process.kill(found.pid);
  while (await running()) await wait(50);
  return true;
}

/** Reuses this worktree's server, or starts one. It is replaced when the made-up data changed. */
export async function ensureServer() {
  const found = await running();
  if (found && found.app !== APP) throw new Error(`Port ${PORT} belongs to ${found.app ?? 'something else'}. Set ALFRED_MOCK_PORT to another port.`);
  if (found?.stamp === serverStamp()) return;
  if (found) await stopServer();
  mkdirSync(CACHE, { recursive: true });
  const log = openSync(LOG, 'a');
  const child = spawn(process.execPath, [path.join(DEV, 'mock-api.mjs')], { cwd: APP, detached: true, stdio: ['ignore', log, log], env: { ...process.env, MOCK_STARTED_BY: 'shoot' } });
  child.unref();
  for (let tries = 0; !(await running()); tries++) {
    if (tries > 100 || child.exitCode !== null) throw new Error(`The made-up server didn't start. See ${LOG}`);
    await wait(50);
  }
}
