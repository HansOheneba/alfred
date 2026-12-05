// matte.cjs <black.png> <white.png> <outdir>: recover true alpha from black- and white-backed renders, then crop the strip.
const { PNG } = require('pngjs'); const fs = require('fs');
const [,, kf, wf, outdir] = process.argv;
const K = PNG.sync.read(fs.readFileSync(kf)), W = PNG.sync.read(fs.readFileSync(wf));
const names = ['s1','s1done','s2','s3sheet','s3list','s4','s5menu','s6empty','s7sheet','s7result','kb','s9','s10'];
names.forEach((n, i) => {
  const o = new PNG({ width: 700, height: 1102 });
  for (let y = 0; y < 1102; y++) for (let x = 0; x < 700; x++) {
    const s = (y * K.width + x + i * 800) * 4, d = (y * 700 + x) * 4;
    const diff = ((W.data[s] - K.data[s]) + (W.data[s+1] - K.data[s+1]) + (W.data[s+2] - K.data[s+2])) / 3;
    const a = Math.max(0, Math.min(255, 255 - diff));
    for (let c = 0; c < 3; c++) o.data[d + c] = a > 0 ? Math.min(255, Math.round(K.data[s + c] * 255 / a)) : 0;
    o.data[d + 3] = Math.round(a);
  }
  fs.writeFileSync(`${outdir}/${n}.png`, PNG.sync.write(o));
});
