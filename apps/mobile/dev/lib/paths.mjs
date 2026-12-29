import { createHash } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';

export const APP = path.resolve(import.meta.dirname, '../..');
export const DEV = path.join(APP, 'dev');
export const CACHE = path.join(APP, '.expo/pictures');

/** Each worktree gets its own port, so agents never meet on one server. */
export const PORT = Number(process.env.ALFRED_MOCK_PORT) || 3100 + (createHash('sha256').update(APP).digest().readUInt16BE(0) % 800);

/** Placeholder in the bundle. The server swaps in its own address, so one bundle works on any port. */
export const PLACEHOLDER = 'http://alfred-mock.invalid';

/** Changes whenever a file under these paths does. */
export function stamp(...places) {
  const hash = createHash('sha256');
  const visit = (place) => {
    const stat = statSync(place, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of readdirSync(place).sort()) visit(path.join(place, name));
    else hash.update(`${place}:${stat.size}:${stat.mtimeMs}\n`);
  };
  places.forEach(visit);
  return hash.digest('hex').slice(0, 16);
}

export const serverStamp = () => stamp(path.join(DEV, 'data'), path.join(DEV, 'lib'), path.join(DEV, 'mock-api.mjs'));
