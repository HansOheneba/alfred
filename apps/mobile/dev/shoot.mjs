/** Takes pictures of the iPhone app with made-up data. How to use it: dev/README.md. */
import { Buffer } from 'node:buffer';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { SCENARIOS, START } from './data/clock.mjs';
import { openBrowser } from './lib/browser.mjs';
import { bundle } from './lib/bundle.mjs';
import { PHONE } from './lib/phone.mjs';
import { ensureServer, HERE, stopServer } from './lib/server.mjs';

const AI_PERMISSION = readFileSync(new URL('../src/lib/ai-view.ts', import.meta.url), 'utf8').match(/AI_PERMISSION = '([^']+)'/)[1];
const SETTLE_MS = 350;
/** A caret or spinner drawn by the app never stops, so style changes alone hold a picture back only this long. */
const STYLE_MS = 2500;
const GIVE_UP_MS = 15_000;
const AT_ONCE = 4;
const STEPS = ['tap', 'type', 'scroll', 'wait'];
/** What the shortcut on the phone last did with a payment text. `needs_ai:3` holds three. */
const RUNS = ['empty', 'key_rejected', 'signed_out', 'needs_ai'];
const FLAGS = ['bare', 'motion', 'stop', 'signed-out', 'ask-ai'];

function options(args) {
  const read = { route: [], scenario: [], scheme: [], steps: [], out: null, phone: null, height: PHONE.height };
  for (let index = 0; index < args.length; index++) {
    const name = args[index].replace(/^--/, '');
    if (FLAGS.includes(name)) {
      read[name] = true;
      continue;
    }
    const value = args[++index];
    if (value === undefined) throw new Error(`--${name} needs a value.`);
    if (STEPS.includes(name)) read.steps.push([name, value]);
    else if (Array.isArray(read[name])) read[name].push(...value.split(','));
    else if (name in read) read[name] = name === 'height' ? Number(value) : value;
    else throw new Error(`Unknown option --${name}.`);
  }
  if (!read.route.length) read.route = ['/'];
  if (!read.scenario.length) read.scenario = ['full'];
  if (!read.scheme.length) read.scheme = ['light'];
  if (read.scheme.includes('both')) read.scheme = ['light', 'dark'];
  const wrong = read.scenario.find((name) => !SCENARIOS.includes(name));
  if (wrong) throw new Error(`No scenario called ${wrong}. There are: ${SCENARIOS.join(', ')}.`);
  if (read.phone && !RUNS.includes(read.phone.split(':')[0])) throw new Error(`--phone takes ${RUNS.join(', ')}.`);
  if (!read.out && !read.stop) throw new Error('Say where to save with --out.');
  return read;
}

function shots({ route, scenario, scheme, out }) {
  const all = route.flatMap((where) => scenario.flatMap((which) => scheme.map((look) => ({ route: where, scenario: which, scheme: look }))));
  if (all.length === 1 && out.endsWith('.png')) return [{ ...all[0], file: out }];
  const folder = out.endsWith('.png') ? out.slice(0, -4) : out;
  return all.map((shot) => {
    const name = shot.route.replace(/^\//, '').replace(/[^\w-]+/g, '-') || 'chat';
    return { ...shot, file: path.join(folder, [name, scenario.length > 1 && shot.scenario, shot.scheme].filter(Boolean).join('-') + '.png') };
  });
}

/** Runs in the page before the app: counts requests and notes the last change, to tell when it has settled. */
const WATCH = `(() => {
  const state = (window.__settle = { changed: performance.now(), styled: 0, open: 0 });
  const real = window.fetch;
  window.fetch = async (...given) => {
    state.open += 1;
    try { return await real(...given); } finally { state.open -= 1; state.changed = performance.now(); }
  };
  new MutationObserver((changes) => { state[changes.every((item) => item.attributeName === 'style') ? 'styled' : 'changed'] = performance.now(); }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
})();`;
const SETTLED = `(() => {
  const { changed, styled, open } = window.__settle, since = performance.now() - changed;
  const moving = document.getAnimations().some((item) => item.playState === 'running' && item.effect.getTiming().iterations !== Infinity);
  const loading = document.fonts.status !== 'loaded' || [...document.images].some((image) => { const { top, bottom } = image.getBoundingClientRect(); return !image.complete && image.checkVisibility() && bottom > 0 && top < innerHeight; });
  if (!document.querySelector('#root')?.childElementCount) return 'nothing drawn yet';
  if (open) return open + ' requests open';
  if (moving) return 'an animation running';
  if (loading) return 'a picture or font loading';
  return since > ${SETTLE_MS} && (performance.now() - styled > ${SETTLE_MS} || since > ${STYLE_MS}) ? 'settled' : 'the page still changing';
})()`;

/** The middle of the first thing in front with this label or text. Things made to be tapped win. */
const FIND = (label) => `(() => {
  const wanted = ${JSON.stringify(label.toLowerCase())};
  const said = (item) => [item.getAttribute('aria-label'), item.getAttribute('placeholder'), item.childElementCount ? '' : item.textContent].filter(Boolean).map((text) => text.trim().toLowerCase());
  const front = [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].at(-1) ?? document.querySelector('#root');
  const tappable = (item) => Boolean(item.closest('a, button, input, textarea, [tabindex="0"]'));
  const all = [...front.querySelectorAll('*')].sort((a, b) => tappable(b) - tappable(a));
  for (const fits of [(text) => text === wanted, (text) => text.startsWith(wanted), (text) => text.includes(wanted)]) {
    for (const item of all.filter((one) => said(one).some(fits))) {
      let box = item.getBoundingClientRect();
      if (!box.width) continue;
      if (box.top < 60 || box.bottom > innerHeight - 90) { item.scrollIntoView({ block: 'center' }); box = item.getBoundingClientRect(); }
      const x = box.x + box.width / 2, y = box.y + box.height / 2, top = document.elementFromPoint(x, y);
      if (top && (item.contains(top) || top.contains(item))) return { x, y };
    }
  }
  return null;
})()`;
const SCROLL = (by) => `(() => {
  const areas = [...document.querySelectorAll('body *')].filter((item) => item.scrollHeight > item.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(item).overflowY) && item.getBoundingClientRect().width);
  areas.sort((a, b) => a.clientHeight * a.clientWidth - b.clientHeight * b.clientWidth);
  (document.querySelector('[role=dialog]') ? areas.filter((item) => item.closest('[role=dialog]')) : areas).at(-1)?.scrollBy(0, ${Number(by)});
})()`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function phoneAfter(run) {
  const [result, texts = '1'] = run.split(':');
  const waiting = result === 'needs_ai' ? Number(texts) : 0;
  const signedOut = result === 'signed_out';
  return { hasKey: !signedOut, hasRun: true, lastRun: signedOut ? null : { at: START - 120_000, result }, pending: waiting, needsAi: waiting };
}

async function signIn(scenario, askAi, phone) {
  const response = await fetch(`${HERE}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `ama.mensah+${scenario}@example.com`, password: 'made-up' }),
  });
  const session = await response.json();
  const kept = JSON.stringify(session);
  const permission = askAi ? '' : ` localStorage.setItem('ai-permission.${session.user.id}', '${AI_PERMISSION}');`;
  const ran = phone ? ` localStorage.setItem('made-up-phone', '${JSON.stringify(phoneAfter(phone))}');` : '';
  const parts = kept.match(/[\s\S]{1,1800}/g);
  // How src/lib/secure-storage.ts keeps a session: numbered parts and a count.
  return `if (!localStorage.length) { ${JSON.stringify(parts)}.forEach((part, index) => localStorage.setItem('sb-localhost-auth-token.' + index, part)); localStorage.setItem('sb-localhost-auth-token.n', '${parts.length}');${permission}${ran} }`;
}

async function take(browser, shot, { steps, height, bare, motion, phone, 'signed-out': signedOut, 'ask-ai': askAi }) {
  const problems = [];
  const { call, close } = await browser.page((method, params) => {
    if (method === 'Runtime.exceptionThrown') problems.push(params.exceptionDetails.exception?.description?.split('\n')[0] ?? params.exceptionDetails.text);
    if (method === 'Network.responseReceived' && params.response.status >= 400 && !(shot.scenario === 'error' && params.response.status === 503)) problems.push(`${params.response.status} ${new URL(params.response.url).pathname}`);
  });
  const run = async (expression) => (await call('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const settle = async () => {
    const until = Date.now() + GIVE_UP_MS;
    for (;;) {
      const state = await run(SETTLED).catch((error) => error.message);
      if (state === 'settled') return;
      if (Date.now() > until) return problems.push(`It never settled (${state}), so this may be mid-change.`);
      await wait(50);
    }
  };
  const doStep = async ([name, value]) => {
    if (name === 'wait') return wait(Number(value));
    if (name === 'scroll') await run(SCROLL(value));
    if (name === 'type') await call('Input.insertText', { text: value });
    if (name === 'tap') {
      const spot = await run(FIND(value));
      if (!spot) return problems.push(`Nothing to tap called "${value}".`);
      for (const type of ['mousePressed', 'mouseReleased']) await call('Input.dispatchMouseEvent', { type, ...spot, button: 'left', clickCount: 1 });
    }
    await wait(50);
    await settle();
  };

  try {
    await Promise.all([call('Page.enable'), call('Runtime.enable'), call('Network.enable')]);
    await call('Emulation.setDeviceMetricsOverride', { width: PHONE.width, height, deviceScaleFactor: 2, mobile: false });
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: shot.scheme }, { name: 'prefers-reduced-motion', value: motion ? 'no-preference' : 'reduce' }] });
    await Promise.all([call('Emulation.setTimezoneOverride', { timezoneId: 'Africa/Accra' }), call('Emulation.setLocaleOverride', { locale: 'en-GH' })]);
    const session = signedOut || shot.route.startsWith('/sign-in') ? '' : await signIn(shot.scenario, askAi, phone);
    await call('Page.addScriptToEvaluateOnNewDocument', { source: WATCH + session });
    await call('Page.navigate', { url: `${HERE}${shot.route}` });
    await settle();
    if (bare) await run(`document.querySelector('#phone').remove()`);
    for (const step of steps) await doStep(step);
    const { data } = await call('Page.captureScreenshot', { format: 'png' });
    mkdirSync(path.dirname(path.resolve(shot.file)), { recursive: true });
    writeFileSync(shot.file, Buffer.from(data, 'base64'));
  } finally {
    await close();
  }
  return [...new Set(problems)];
}

async function main() {
  const asked = options(process.argv.slice(2));
  if (asked.stop) return console.log((await stopServer()) ? 'Stopped.' : 'Nothing was running.');
  const began = Date.now();
  const since = () => `${((Date.now() - began) / 1000).toFixed(1)}s`;
  if (await bundle()) console.log(`Built the app (${since()})`);
  const [browser] = await Promise.all([openBrowser(), ensureServer()]);
  const queue = shots(asked);
  let failed = false;
  try {
    await Promise.all(
      Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
        for (let shot = queue.shift(); shot; shot = queue.shift()) {
          const problems = await take(browser, shot, asked);
          failed ||= problems.length > 0;
          console.log(`${shot.file} (${since()})${problems.map((problem) => `\n  ! ${problem}`).join('')}`);
        }
      }),
    );
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
