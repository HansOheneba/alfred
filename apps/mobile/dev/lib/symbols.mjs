import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import { CACHE } from './paths.mjs';

const run = promisify(execFile);
const FOLDER = path.join(CACHE, 'symbols');
const WEIGHTS = { ultraLight: -0.8, thin: -0.6, light: -0.4, regular: 0, medium: 0.23, semibold: 0.3, bold: 0.4, heavy: 0.56, black: 0.62 };
const DRAW = `
ObjC.import('AppKit');
function run([name, weight, file]) {
  const image = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(name, $());
  if (image.isNil()) throw new Error('No symbol called ' + name);
  const sized = image.imageWithSymbolConfiguration($.NSImageSymbolConfiguration.configurationWithPointSizeWeight(96, Number(weight)));
  const bitmap = $.NSBitmapImageRep.imageRepWithData(sized.TIFFRepresentation);
  bitmap.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $({})).writeToFileAtomically(file, true);
}`;
const drawing = new Map();

/** macOS draws its own SF Symbols, so icons match the phone's. Anywhere else, or for a wrong name, nothing shows. */
export async function symbol(name, weight) {
  if (!/^[\w.]+$/.test(name) || !(weight in WEIGHTS)) return null;
  const file = path.join(FOLDER, `${name}@${weight}.png`);
  if (!existsSync(file)) {
    mkdirSync(FOLDER, { recursive: true });
    if (!drawing.has(file)) drawing.set(file, run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', DRAW, name, String(WEIGHTS[weight]), file]).finally(() => drawing.delete(file)));
    await drawing.get(file).catch((error) => console.error(`Symbol ${name}: ${error.message.split('\n').at(-2) ?? error.message}`));
  }
  return existsSync(file) ? readFileSync(file) : null;
}
