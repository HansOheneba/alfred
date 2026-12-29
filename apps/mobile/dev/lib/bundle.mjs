import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { APP, CACHE, DEV, PLACEHOLDER, stamp } from './paths.mjs';

export const WEB = path.join(CACHE, 'web');
const MARK = path.join(CACHE, 'web.stamp');
const LOCK = path.join(CACHE, 'building');

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const wanted = () => stamp(path.join(APP, 'src'), path.join(APP, 'assets'), path.join(APP, 'app.json'), path.join(APP, 'package.json'), path.join(DEV, 'shims'), path.join(DEV, 'metro.config.js'));
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function locked(work) {
  mkdirSync(CACHE, { recursive: true });
  for (;;) {
    try {
      writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
      break;
    } catch {
      const holder = Number(read(LOCK));
      if (holder && !alive(holder)) rmSync(LOCK, { force: true });
      else await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(LOCK, { force: true });
  }
}

/** Builds the app for a browser when its source changed since the last picture. Returns whether it had to. */
export async function bundle() {
  if (read(MARK) === wanted()) return false;
  return locked(async () => {
    const mark = wanted();
    if (read(MARK) === mark) return false;
    const fresh = `${WEB}.new`;
    rmSync(fresh, { recursive: true, force: true });
    const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(APP, 'node_modules/expo/bin/cli'), 'export', '--platform', 'web', '--output-dir', fresh], {
      cwd: APP,
      encoding: 'utf8',
      env: {
        ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1', EXPO_OVERRIDE_METRO_CONFIG: path.join(DEV, 'metro.config.js'),
        EXPO_PUBLIC_API_URL: PLACEHOLDER, EXPO_PUBLIC_SUPABASE_URL: PLACEHOLDER, EXPO_PUBLIC_SUPABASE_KEY: 'made-up-key',
      },
    });
    if (status !== 0) throw new Error(`The app didn't build:\n${(stdout + stderr).split('\n').slice(-40).join('\n')}`);
    rmSync(WEB, { recursive: true, force: true });
    renameSync(fresh, WEB);
    writeFileSync(MARK, mark);
    return true;
  });
}
