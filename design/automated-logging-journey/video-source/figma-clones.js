// Run in Figma (use_figma) once per theme. Light: THEME='light', IDS=light drawing ids, WIFI='370:2121', Y0=30000.
// Dark: THEME='dark', IDS=['368:2004','368:2086','368:2197','368:2306','368:2412','368:2518','368:2610','368:2784','368:2958','368:3054','368:3147'], WIFI='368:2000', Y0=31000.
// Export the returned strip at 2x on its black fill, set the fill to white, export again, run matte.cjs, then delete the strip.
const THEME='light', IDS=['370:2125','370:2207','370:2318','370:2427','370:2533','370:2639','370:2731','370:2905','370:3079','370:3175','370:3268'], WIFI='370:2121', Y0=30000;
const page = await figma.getNodeByIdAsync('14:45');
await figma.setCurrentPageAsync(page);
const g = id => figma.getNodeByIdAsync(id);
const created = {};
let xi = 0;
const FINGER = ['Tap ring','Finger','Finger dot'];
const prep = async (id, key, {h=551, transparent=false}={}) => {
  const src = await g(id);
  const c = src.clone();
  page.appendChild(c);
  c.name = `tmp-video-${THEME}-${key}`;
  c.x = 16000 + (xi++) * 400; c.y = Y0;
  c.strokeAlign = 'INSIDE';
  if (c.height !== h) c.resize(350, h);
  for (const n of c.findAll(n => FINGER.includes(n.name) || /^Order \d/.test(n.name) || n.name==='Arrow')) n.visible = false;
  if (transparent) { c.fills = []; c.strokes = []; }
  created[key] = c.id;
  return c;
};
const all = (c, name) => c.findAll(n => n.name === name);
const one = (c, name, i=0) => all(c, name)[i];
const hideAllBut = (parent, keep) => { for (const ch of parent.children) ch.visible = keep.includes(ch.name) || keep.includes(ch); };
const loadFonts = async (t) => { for (const s of t.getStyledTextSegments(['fontName'])) await figma.loadFontAsync(s.fontName); };

// S1 plain and S1 with the saved shortcut tile
await prep(IDS[0], 's1');
{
  const c = await prep(IDS[0], 's1done');
  const tile = one(c, 'Shortcut What’s a shortcut?');
  const nt = tile.clone(); c.appendChild(nt);
  nt.x = 14; nt.y = 302; nt.name = 'Shortcut New Shortcut 3';
  const s2 = await g(IDS[1]);
  const col = one(s2, 'Shortcut icon').fills;
  nt.fills = JSON.parse(JSON.stringify(col));
  const t = nt.findOne(n => n.type === 'TEXT');
  await loadFonts(t); t.characters = 'New Shortcut 3';
}
await prep(IDS[1], 's2');
// S3: sheet header only, and list only (with an extra Wi-Fi row)
const HEADER = ['Grabber','Search field','Icon/search','Token Automation','Icon/xcircle','Close','Icon/xmark'];
{
  const c = await prep(IDS[2], 's3sheet', {transparent:true});
  const sh = one(c, 'Sheet'); sh.resize(sh.width, 537);
  for (const ch of sh.children) ch.visible = HEADER.includes(ch.name);
}
{
  const c = await prep(IDS[2], 's3list', {transparent:true});
  const sh = one(c, 'Sheet'); sh.resize(sh.width, 537);
  sh.fills = []; sh.strokes = []; sh.effects = [];
  for (const ch of sh.children) ch.visible = !HEADER.includes(ch.name);
  const row = one(sh, 'Row Airplane Mode');
  const dy = 56;
  const r2 = row.clone(); sh.appendChild(r2); r2.y = row.y + dy; r2.name = 'Row Wi-Fi';
  const ttl = one(sh, 'Airplane Mode'); const sub = sh.findOne(n => n.type==='TEXT' && n.name.startsWith('“When Airplane'));
  const info = sh.children.filter(n => n.name==='Icon/info').sort((a,b)=>b.y-a.y)[0];
  const t2 = ttl.clone(); sh.appendChild(t2); t2.y += dy; await loadFonts(t2); t2.characters = 'Wi-Fi';
  const s2 = sub.clone(); sh.appendChild(s2); s2.y += dy; await loadFonts(s2); s2.characters = '“When I join home Wi-Fi”';
  const i2 = info.clone(); sh.appendChild(i2); i2.y += dy;
  const plane = one(sh, 'Icon/airplane');
  const w = (await g(WIFI)).clone(); sh.appendChild(w);
  w.rescale(22/16); w.x = plane.x; w.y = plane.y + dy;
  const blue = THEME==='light' ? {r:0,g:122/255,b:1} : {r:10/255,g:132/255,b:1};
  for (const v of w.findAll(n => 'fills' in n)) {
    if (Array.isArray(v.fills) && v.fills.length) v.fills = [{type:'SOLID', color: blue}];
    if (Array.isArray(v.strokes) && v.strokes.length) v.strokes = [{type:'SOLID', color: blue}];
  }
}
await prep(IDS[3], 's4');
{
  const c = await prep(IDS[4], 's5menu', {transparent:true});
  const keep = [one(c,'Menu'), one(c,'Icon/check'), c.children.find(n=>n.type==='TEXT'&&n.name==='Sender'), c.children.find(n=>n.type==='TEXT'&&n.name==='Message')];
  hideAllBut(c, keep);
}
{
  const c = await prep(IDS[5], 's6empty');
  one(c, 'Token Balance').visible = false;
}
// S7 parts
const s7 = async (key, fn) => {
  const c = await prep(IDS[6], key, {transparent:true});
  one(c, 'Bottom bar').visible = false;
  const sh = one(c, 'Search sheet'); sh.resize(sh.width, 492);
  const kb = one(sh, 'Keyboard'); kb.y = 492 - 222;
  fn(c, sh); return c;
};
const RESULT = ['Result Send to Alfred','Shortcut tile','Icon/plane','Icon/info'];
await s7('s7sheet', (c, sh) => {
  for (const ch of sh.children) {
    const isResultText = ch.type==='TEXT' && ch.name==='Send to Alfred' && ch.y > 100;
    if (RESULT.includes(ch.name) || isResultText || ch.name==='Keyboard' || ch.name==='Cursor' || ch.name==='Icon/xcircle' || (ch.type==='TEXT' && ch.name==='Send to Alfred')) ch.visible = false;
  }
});
await s7('s7result', (c, sh) => {
  sh.fills = []; sh.strokes = []; sh.effects = [];
  for (const ch of sh.children) ch.visible = RESULT.includes(ch.name) || (ch.type==='TEXT' && ch.name==='Send to Alfred' && ch.y > 100);
});
await s7('kb', (c, sh) => {
  sh.fills = []; sh.strokes = []; sh.effects = [];
  for (const ch of sh.children) ch.visible = ch.name==='Keyboard';
});
await prep(IDS[8], 's9');
{
  const c = await prep(IDS[9], 's10');
  one(c, 'Switch on', 1).visible = false; one(c, 'Knob', 1).visible = false;
}
const kids = Object.values(created);
const f = figma.createFrame(); page.appendChild(f);
f.name=`tmp-video-${THEME}-strip`; f.fills=[{type:'SOLID',color:{r:0,g:0,b:0}}]; f.clipsContent=true;
f.x=16000; f.y=Y0; f.resize(kids.length*400-50, 551);
for (const id of kids) { const k=await g(id); const ax=k.x; f.appendChild(k); k.x=ax-16000; k.y=0; }
return {strip:f.id, n:kids.length};
