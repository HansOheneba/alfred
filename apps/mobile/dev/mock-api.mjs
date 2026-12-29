/**
 * Alfred's API, Supabase sign-in and the app itself, all made up, on one local port. `node dev/shoot.mjs` starts it
 * for you; to look around by hand, run `node dev/mock-api.mjs` and open the address it prints. See dev/README.md.
 */
import { Buffer } from 'node:buffer';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

import * as account from './data/account.mjs';
import * as accountPages from './data/account-pages.mjs';
import * as budgets from './data/budgets.mjs';
import * as categories from './data/categories.mjs';
import * as chat from './data/chat.mjs';
import { now } from './data/clock.mjs';
import * as logging from './data/logging.mjs';
import * as milestones from './data/milestones.mjs';
import * as overview from './data/overview.mjs';
import * as payments from './data/payments.mjs';
import * as settings from './data/settings.mjs';
import * as whatsNew from './data/whats-new.mjs';
import { authRoutes, claims } from './lib/auth.mjs';
import { bundle, WEB } from './lib/bundle.mjs';
import { APP, PLACEHOLDER, PORT, serverStamp } from './lib/paths.mjs';
import { BODY, HEAD } from './lib/phone.mjs';
import { symbol } from './lib/symbols.mjs';

const AREAS = { account, settings, payments, budgets, overview, categories, milestones, logging, whatsNew, chat, accountPages };
const ROUTES = Object.assign({}, ...Object.values(AREAS).map((area) => area.routes));
const HERE = `http://localhost:${PORT}`;
const STAMP = serverStamp();
const IDLE_MS = 20 * 60_000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ttf': 'font/ttf', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE' };

/** Every sign-in has its own copy of the data, kept while the server runs. */
const worlds = new Map();
function worldFor(who) {
  if (!worlds.has(who.visit)) {
    const world = { ownerId: who.ownerId, scenario: who.scenario };
    for (const [name, area] of Object.entries(AREAS)) if (area.seed) world[name] = area.seed(who.scenario, world);
    worlds.set(who.visit, world);
    if (worlds.size > 200) worlds.delete(worlds.keys().next().value);
  }
  return worlds.get(who.visit);
}

/** These come without a sign-in token: they go to whoever used the app last. */
const OPEN = ['/api/auth/otp', '/api/ingest/sms', '/push'];
let lastVisit = null;

async function answer(request, response, url) {
  const parts = [];
  for await (const part of request) parts.push(part);
  const raw = Buffer.concat(parts);
  const json = request.headers['content-type']?.includes('json') && raw.length;
  const body = json ? JSON.parse(raw) : {};
  const key = `${request.method} ${url.pathname}`;
  const who = claims(request.headers.authorization) ?? (OPEN.includes(url.pathname) ? (lastVisit ?? { ownerId: 'nobody', visit: 'nobody', scenario: 'full' }) : null);
  if (authRoutes[key]) return authRoutes[key]({ url, body, who, now });
  const route = ROUTES[key];
  if (!route) {
    console.error(`No made-up answer for ${key}. Add it to the routes of its file in dev/data.`);
    return [404, { ok: false, text: `The mock has no answer for ${key}.` }];
  }
  if (!who) return [401, { ok: false, text: 'Sign in first.' }];
  lastVisit = who;
  if (who.scenario === 'error' && url.pathname !== '/api/chat/notifications') return [503, { ok: false, text: 'Alfred could not load that. Please try again.' }];
  return route({ world: worldFor(who), url, body, raw, request, response });
}

async function file(response, url) {
  if (url.pathname.startsWith('/__symbol/')) {
    const [name, weight] = decodeURIComponent(url.pathname.slice(10, -4)).split('@');
    const png = await symbol(name, weight);
    response.writeHead(png ? 200 : 404, { ...CORS, 'content-type': 'image/png', 'cache-control': 'max-age=3600' });
    return response.end(png ?? undefined);
  }
  const wanted = path.join(WEB, path.normalize(decodeURIComponent(url.pathname)));
  const type = TYPES[path.extname(wanted)];
  const found = type && wanted.startsWith(WEB) && existsSync(wanted);
  if (type && !found) {
    response.writeHead(404);
    return response.end();
  }
  const name = found ? wanted : path.join(WEB, 'index.html');
  let content = readFileSync(name);
  if (!found) content = content.toString().replace('<head>', `<head>${HEAD}`).replace('</body>', `${BODY}</body>`);
  else if (name.endsWith('.js')) content = content.toString().replaceAll(PLACEHOLDER, HERE);
  response.writeHead(200, { 'content-type': found ? type : TYPES['.html'], 'cache-control': 'no-cache' });
  response.end(content);
}

const send = (response, status, body) => {
  response.writeHead(status, { ...CORS, 'content-type': 'application/json' });
  response.end(body === null ? undefined : JSON.stringify(body));
};

let quit;
const stayUp = () => {
  clearTimeout(quit);
  quit = setTimeout(() => process.exit(0), IDLE_MS);
};

const server = createServer(async (request, response) => {
  stayUp();
  const url = new URL(request.url, HERE);
  try {
    if (request.method === 'OPTIONS') return send(response, 204, null);
    if (url.pathname === '/__pictures') return send(response, 200, { app: APP, stamp: STAMP, pid: process.pid });
    const made = /^\/(api|auth\/v1)\/|^\/push$/.test(url.pathname);
    if (!made) return await file(response, url);
    const result = await answer(request, response, url);
    if (process.env.MOCK_LOG) console.log(request.method, request.url, Array.isArray(result) ? result[0] : 200);
    if (result === undefined) return;
    const [status, body] = Array.isArray(result) ? result : [200, result];
    send(response, status, body);
  } catch (error) {
    console.error(request.method, request.url, error);
    if (!response.headersSent) send(response, 500, { ok: false, text: 'The mock API tripped over that.' });
    else response.end();
  }
});

/** No live connection: the app must cope without one, as it does on a bad network. */
server.on('upgrade', (_, socket) => socket.destroy());

if (process.env.MOCK_STARTED_BY !== 'shoot') await bundle();
server.listen(PORT, 'localhost', () => {
  stayUp();
  console.log(`Made-up Alfred on ${HERE}. Sign in with ama.mensah@example.com, or ama.mensah+empty@example.com for another scenario, and any password.`);
});
