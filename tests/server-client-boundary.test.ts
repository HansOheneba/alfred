import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = resolve(".");
const isClient = (source: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*["']use client["']/.test(source);

function files(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return files(path);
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
      if (!/(?:^|\/)(?:page|layout|route|loading|not-found|default|template)\.tsx?$/.test(file) || isClient(source)) continue;
      for (const match of source.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
        if (match[1]) continue;
        const imported = target(file, match[3]);
        if (!imported || !isClient(readFileSync(imported, "utf8"))) continue;
        for (const part of match[2].split(",")) {
          const name = part.trim().split(/\s+as\s+/)[0];
          if (!name || name.startsWith("type ") || /^[A-Z][a-z]/.test(name) || /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/.test(name)) continue;
          problems.push(`${file.slice(ROOT.length + 1)} imports ${name} from ${imported.slice(ROOT.length + 1)}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });
});
