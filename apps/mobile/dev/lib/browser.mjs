import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';

const PLAYWRIGHT = path.join(homedir(), 'Library/Caches/ms-playwright');
const shells = () => (existsSync(PLAYWRIGHT) ? readdirSync(PLAYWRIGHT) : []).filter((name) => name.startsWith('chromium_headless_shell')).sort().reverse()
  .flatMap((name) => readdirSync(path.join(PLAYWRIGHT, name)).map((inner) => path.join(PLAYWRIGHT, name, inner, 'chrome-headless-shell')));

function program() {
  const found = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ...shells(), '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((file) => file && existsSync(file));
  if (!found) throw new Error('No Chrome here. Set CHROME to a Chrome or Chromium program.');
  return found;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** A browser of our own with an empty profile, driven over the DevTools protocol. Never the person's Chrome. */
export async function openBrowser() {
  const profile = mkdtempSync(path.join(tmpdir(), 'alfred-pictures-'));
  const child = spawn(program(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync',
    '--disable-background-networking', '--disable-component-update', '--mute-audio', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--hide-scrollbars', '--use-mock-keychain', '--password-store=basic', 'about:blank',
  ], { stdio: 'ignore' });
  const gone = new Promise((resolve) => child.once('exit', resolve));
  const tidy = () => {
    child.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  process.once('exit', tidy);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1));

  const ready = path.join(profile, 'DevToolsActivePort');
  for (let tries = 0; !existsSync(ready) || !readFileSync(ready, 'utf8').includes('\n'); tries++) {
    if (tries > 400 || child.exitCode !== null) throw new Error('Chrome did not start.');
    await wait(50);
  }
  const [port, address] = readFileSync(ready, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${address}`);
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: reject }));

  let last = 0;
  const waiting = new Map();
  const listeners = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error, method, params, sessionId } = JSON.parse(data);
    if (!id) return listeners.get(sessionId)?.(method, params);
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(error.message));
    else resolve(result);
  };
  const call = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      waiting.set(++last, { resolve, reject });
      socket.send(JSON.stringify({ id: last, method, params, sessionId }));
    });

  return {
    /** A page in its own private context, so sign-ins never mix. */
    async page(listener) {
      const { browserContextId } = await call('Target.createBrowserContext');
      const { targetId } = await call('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await call('Target.attachToTarget', { targetId, flatten: true });
      listeners.set(sessionId, listener);
      return { call: (method, params) => call(method, params, sessionId), close: () => call('Target.disposeBrowserContext', { browserContextId }) };
    },
    async close() {
      call('Browser.close').catch(() => undefined);
      await Promise.race([gone, wait(400)]);
      tidy();
    },
  };
}
