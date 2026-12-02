import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * A page drawn on the server can render a browser component, but it can't call a function or read a
 * constant that lives in a "use client" file: Next hands it a reference, and the call fails only
 * when the page is opened. Type checks and unit tests don't see that, so this does.
 */
const ROOT = resolve(".");
const isClient = (source: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/.test(source);

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return files(path);
    // iCloud leaves "name 2.ts" copies behind; they aren't part of the app.
    return /\.tsx?$/.test(name) && !/ \d+\.tsx?$/.test(name) ? [path] : [];
  });
}

function target(from: string, specifier: string): string | null {
  const base = specifier.startsWith("@/") ? join(ROOT, specifier.slice(2)) : specifier.startsWith(".") ? resolve(dirname(from), specifier) : null;
  if (!base) return null;
  return [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx"), join(base, "index.ts")].find((path) => existsSync(path)) ?? null;
}

describe("pages drawn on the server", () => {
  it("never call a function or read a constant from a \"use client\" file", () => {
    const problems: string[] = [];
    for (const file of files(join(ROOT, "app"))) {
      const source = readFileSync(file, "utf8");
      // Pages, layouts and routes are where the server starts; a helper file with no directive may belong to either side.
      if (!/(?:^|\/)(?:page|layout|route|loading|not-found|default|template)\.tsx?$/.test(file) || isClient(source)) continue;
      for (const match of source.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
        if (match[1]) continue;
        const imported = target(file, match[3]);
        if (!imported || !isClient(readFileSync(imported, "utf8"))) continue;
        for (const part of match[2].split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0];
          // Components (PascalCase) are fine to render; anything else would be called or read on the server.
          if (!name || name.startsWith("type ") || /^[A-Z][a-z]/.test(name) || /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(name)) continue;
          problems.push(`${file.slice(ROOT.length + 1)} imports ${name} from ${imported.slice(ROOT.length + 1)}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
