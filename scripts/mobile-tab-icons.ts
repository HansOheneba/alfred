import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import sharp from "sharp";

import { NAV_ICONS, type TabIcon } from "../app/components/nav-icons";

/** The iPhone app's tab bar takes images, so this draws the web app's tab icons as PNGs for it: `npm run icons:mobile`. */
export const TAB_ICON_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../apps/mobile/assets/images/tabs");
/** The web's tab icon size on a phone, in points. */
const SIZE = 24;

/** The system colours the shape itself, so the light cut-in details become holes. */
function svg(icon: TabIcon, filled: boolean) {
  const body = filled
    ? `<mask id="m"><path d="${icon.filled.shape}" fill="#fff"/><path d="${icon.filled.cut}" fill="#000"/></mask><rect width="24" height="24" mask="url(#m)"/>`
    : `<path d="${icon.outline.stroke}" fill="none" stroke="#000" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>${icon.outline.dots ? `<path d="${icon.outline.dots}"/>` : ""}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24">${body}</svg>`;
}

/** Changes whenever the web's icons do, so a test can tell the images are out of date. */
export function iconFingerprint() {
  return createHash("sha256").update(JSON.stringify(NAV_ICONS)).digest("hex");
}

async function main() {
  await mkdir(TAB_ICON_DIR, { recursive: true });
  for (const [name, icon] of Object.entries(NAV_ICONS)) {
    for (const filled of [false, true]) {
      for (const scale of [1, 2, 3]) {
        const file = `${name}${filled ? "-filled" : ""}${scale > 1 ? `@${scale}x` : ""}.png`;
        await sharp(Buffer.from(svg(icon, filled)), { density: 72 * scale }).resize(SIZE * scale, SIZE * scale).png().toFile(path.join(TAB_ICON_DIR, file));
      }
    }
  }
  await writeFile(path.join(TAB_ICON_DIR, "source.txt"), `${iconFingerprint()}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) void main();
