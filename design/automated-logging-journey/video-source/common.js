// Shared by index.html (iOS 27) and automation-tab.html (iOS 17-26): theme, easing, the timeline helpers,
// the finger, the captions, and the ending (swipe back to Alfred, tap Done).
// Load it at the end of <body>, before the page's own script. The page then builds its steps, calls ending(),
// and defines screens(t).
const THEME = new URLSearchParams(location.search).get('theme') || 'light';
document.body.className = THEME;
document.querySelectorAll('img[data-src]').forEach(i => i.src = `assets/${THEME}/${i.dataset.src}.png`);
document.getElementById('L_alfred').innerHTML = `
    <div class="said">You’re linked.</div>
    <div id="acard"><div class="cnt">Step 3 of 3</div><div class="ttl">Last step: turn on the automation</div>
      <div class="chips"><span class="chip2" id="adone">Done<div class="press" id="p_done" style="inset:0"></div></span><span class="chip2" id="aopen">Open Shortcuts</span></div></div>
    <div id="abar">Message Alfred</div>`;

// ---------- easing ----------
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const prog = (t, a, b) => clamp((t - a) / (b - a));
const inOut = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const out = p => 1 - Math.pow(1 - p, 4);                 // iOS-like deceleration
const smooth = p => p * p * (3 - 2 * p);
const lerp = (a, b, p) => a + (b - a) * p;
const E = (t, a, b, f = inOut) => f(prog(t, a, b));
function backOut(p) { const s = 1.4; p -= 1; return p * p * ((s + 1) * p + s) + 1; }

// ---------- timeline ----------
// T: named times. caps: [start, caption]. presses: [time, point]. way: finger waypoints. holds: [from, to] finger held down.
const MOVE = 0.7, PRESS_GAP = 0.08, HOLD = 1.05;
const T = {}; const caps = []; const presses = []; const way = []; const holds = [];
let c = 0;
const step = (text) => { caps.push([c, text]); return c; };
const moveTo = (pt, from = c + 0.12, dur = MOVE, arc = 0.14) => { way.push({ t0: from, t1: from + dur, to: pt, arc }); return from + dur; };
const press = (t, pt) => { presses.push([t, pt]); return t; };
const showAt = (t, pt) => way.push({ t0: t, t1: t + 0.25, to: pt, arc: 0, show: 1 });
const hideAfter = (t, pt) => way.push({ t0: t + 0.25, t1: t + 0.55, to: pt, arc: 0, show: 0 });
const drag = (t0, t1, pt) => { way.push({ t0, t1, to: pt, arc: 0, drag: 1 }); holds.push([t0, t1]); };

// Ending: a swipe along the bottom edge goes back to Alfred, whose step 3 card is waiting; tap Done.
// Returns the video's duration.
function ending() {
  step('Go back to Alfred');
  showAt(c + 0.05, [70, 538]);
  T.swipeStart = c + 0.45; T.swipeEnd = T.swipeStart + 0.55;
  drag(T.swipeStart, T.swipeEnd, [290, 538]);
  hideAfter(T.swipeEnd, [300, 500]);
  T.slide = T.swipeStart + 0.05; T.slideEnd = T.swipeEnd + 0.15;
  c = T.slideEnd + HOLD - 0.2;
  step('Tap Done');
  const done = [62, 212];
  showAt(c + 0.05, [200, 360]);
  T.pDone = press(moveTo(done, c + 0.3, 0.6) + PRESS_GAP, done);
  return T.pDone + 1.6;
}
// behind: the Shortcuts layer Alfred slides in over. homebarAt: when the home bar fades in, ahead of the swipe.
function endingScreens(t, behind, homebarAt) {
  const toAlfred = E(t, T.slide, T.slideEnd, out);
  if (t >= T.slide) set(behind, { transform: `translateX(${-350 * toAlfred}px)`, filter: 'none' });
  show('L_alfred', t >= T.slide);
  set('L_alfred', { transform: `translateX(${350 * (1 - toAlfred)}px)` });
  set('homebar', { opacity: 0.35 * clamp(prog(t, homebarAt, homebarAt + 0.3)) });
  set('p_done', { opacity: pressFlash(t, T.pDone, 0.8) });
}

// ---------- finger ----------
function finger(t) {
  let pos = way[0].to, show = 0, pressScale = 1;
  for (const w of way) {
    if (t < w.t0) break;
    const p = w.t1 > w.t0 ? E(t, w.t0, w.t1) : 1;
    const a = pos;
    const x = lerp(a[0], w.to[0], p), y = lerp(a[1], w.to[1], p);
    const dx = w.to[0] - a[0], dy = w.to[1] - a[1], d = Math.hypot(dx, dy) || 1;
    const bend = Math.sin(Math.PI * p) * w.arc * d;
    const cur = [x - dy / d * bend, y + dx / d * bend];
    if ('show' in w) show = w.show === 1 ? (w.t1 > w.t0 ? p : 1) : (w.t1 > w.t0 ? 1 - p : 0);
    if (t >= w.t1) { pos = w.to; if ('show' in w) show = w.show; } else { pos = cur; break; }
  }
  for (const [pt] of presses) {
    const k = t - pt;
    if (k > -0.02 && k < 0.3) pressScale = Math.min(pressScale, 1 - 0.2 * (k < 0.08 ? out(prog(k, -0.02, 0.08)) : 1 - inOut(prog(k, 0.08, 0.3))));
  }
  // a drag holds the finger down
  for (const [a, b] of holds) {
    if (t > a - 0.08 && t < b + 0.12) {
      const k = Math.min(prog(t, a - 0.08, a), 1 - prog(t, b, b + 0.12));
      pressScale = Math.min(pressScale, 1 - 0.16 * k);
    }
  }
  const f = document.getElementById('finger');
  f.style.transform = `translate(${pos[0]}px, ${pos[1]}px) scale(${pressScale})`;
  f.style.opacity = show;
  const r = document.getElementById('ripple');
  let last = null; for (const pr of presses) if (t >= pr[0]) last = pr;
  if (last && t - last[0] < 0.55) {
    const k = prog(t - last[0], 0, 0.55), rad = lerp(12, 34, out(k));
    r.style.width = r.style.height = `${rad * 2}px`;
    r.style.transform = `translate(${last[1][0] - rad}px, ${last[1][1] - rad}px)`;
    r.style.opacity = 0.75 * (1 - k);
  } else r.style.opacity = 0;
}

// ---------- caption ----------
function caption(t) {
  let i = 0; for (let k = 0; k < caps.length; k++) if (t >= caps[k][0]) i = k;
  const A = document.getElementById('capA'), B = document.getElementById('capB');
  const start = caps[i][0];
  const pin = i === 0 ? 1 : out(prog(t, start + 0.1, start + 0.42));
  A.textContent = caps[i][1]; A.style.opacity = pin; A.style.transform = `translateY(${(1 - pin) * 10}px)`;
  if (i > 0) {
    const pout = inOut(prog(t, start, start + 0.2));
    B.textContent = caps[i - 1][1]; B.style.opacity = 1 - pout; B.style.transform = `translateY(${-pout * 10}px)`;
  } else B.style.opacity = 0;
}

// ---------- screens ----------
const $ = id => document.getElementById(id);
const set = (id, o) => { const s = $(id).style; for (const k in o) s[k] = o[k]; };
const show = (id, v) => set(id, { visibility: v ? 'visible' : 'hidden' });
const caretOn = t => (Math.floor(t / 0.5) % 2 === 0);
function pressFlash(t, tp, peak = 1) { return peak * Math.min(prog(t, tp - 0.02, tp + 0.06), 1 - prog(t, tp + 0.18, tp + 0.4)); }
function mix(a, b, p) {
  const h = s => { s = s.trim().replace('#', ''); return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)); };
  const A = h(a), B = h(b); return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], p))).join(',')})`;
}

// The page calls boot(duration) once its timeline is built and screens(t) is defined.
function boot(duration) {
  window.DURATION = duration;
  window.render = (t) => { screens(t); caption(t); finger(t); };
  window.ready = Promise.all([document.fonts.load('17px SFV'), ...[...document.images].map(i => i.decode())]).then(() => { render(0); return duration; });
}
