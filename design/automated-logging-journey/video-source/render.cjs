const { chromium } = require('playwright-core');
const { spawn, execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const PAGES = {
  ios27: { html: 'index.html', dir: 'ios27' },
  'automation-tab': { html: 'automation-tab.html', dir: 'automation-tab' },
};
const flags = Object.fromEntries(process.argv.slice(2).filter(a => a.startsWith('--')).map(a => a.slice(2).split('=')));
const [themeArg, fpsArg] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const theme = themeArg || 'light';
const fps = Number(fpsArg || 60);
const pageName = flags.page || 'ios27';
const PAGE = PAGES[pageName];
if (!PAGE) throw new Error(`unknown --page=${pageName}; one of ${Object.keys(PAGES).join(', ')}`);
const FFMPEG = process.env.FFMPEG || '/opt/homebrew/bin/ffmpeg';
const CHROME = process.env.CHROME || path.join(process.env.HOME,
  'Library/Caches/ms-playwright/chromium_headless_shell-1254/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const OUT = process.env.OUT || path.resolve(__dirname, '../../../public/guides/automated-logging', PAGE.dir);
fs.mkdirSync(OUT, { recursive: true });
const base = path.join(OUT, `turn-on-the-automation-${theme}`);

(async () => {
  const browser = await chromium.launch({ executablePath: fs.existsSync(CHROME) ? CHROME : undefined,
    args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage({ viewport: { width: 350, height: 620 }, deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, PAGE.html) + '?theme=' + theme);
  const duration = await page.evaluate(() => window.ready);
  const frames = Math.round(duration * fps);
  const ff = spawn(FFMPEG, ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-tune', 'animation', base + '.mp4'], { stdio: ['pipe', 'inherit', 'inherit'] });
  for (let i = 0; i < frames; i++) {
    await page.evaluate(t => window.render(t), i / fps);
    const buf = await page.screenshot({ type: 'png' });
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (i % 300 === 0) process.stdout.write(`${theme} ${i}/${frames}\n`);
  }
  ff.stdin.end();
  await new Promise(r => ff.on('close', r));
  await page.evaluate(t => window.render(t), 1.0);
  await page.screenshot({ path: base + '.png', type: 'png' });
  execFileSync(FFMPEG, ['-loglevel', 'error', '-y', '-i', base + '.png', '-q:v', '3', base + '.jpg']);
  fs.unlinkSync(base + '.png');
  await browser.close();
  console.log(`${pageName} ${theme}: ${duration.toFixed(2)}s, ${frames} frames @ ${fps}fps -> ${base}.mp4`);
})().catch(e => { console.error(e); process.exit(1); });
