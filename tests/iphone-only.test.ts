import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";

const script = path.resolve(__dirname, "../scripts/iphone-only.sh");
let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).trim();

function commit(...files: string[]) {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), `${Math.random()}`);
  }
  git("add", "-A");
  git("commit", "-qm", "change");
  return git("rev-parse", "HEAD");
}

// 0 tells Vercel to skip the build, 1 to go ahead.
const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync("bash", [script, ...args], { cwd: repo, env: { PATH: process.env.PATH!, NODE_ENV: "test", ...env } }).status;

beforeAll(() => {
  repo = mkdtempSync(path.join(tmpdir(), "iphone-only-"));
  git("init", "-q");
  commit("app/page.tsx");
});
afterAll(() => rmSync(repo, { recursive: true, force: true }));

test("skips the website build when only the iPhone app changed", () => {
  const from = git("rev-parse", "HEAD");
  commit("apps/mobile/app.json", "tests/mobile-money.test.ts");
  expect(run([from, commit(".github/workflows/testflight.yml")])).toBe(0);
});

test("builds when any commit in the range touched the website", () => {
  const from = git("rev-parse", "HEAD");
  commit("lib/money.ts");
  expect(run([from, commit("apps/mobile/app.json")])).toBe(1);
});

test("builds when a file moves from the website into the iPhone app", () => {
  const from = commit("lib/moved.ts");
  git("mv", "lib/moved.ts", "apps/mobile/moved.ts");
  git("commit", "-qm", "move");
  expect(run([from, "HEAD"])).toBe(1);
});

test("builds when it can't tell what changed", () => {
  expect(run(["HEAD", "HEAD"])).toBe(1);
  expect(run(["0".repeat(40), "HEAD"])).toBe(1);
  expect(run([])).toBe(1);
});
