// Runs every check that needs neither GNOME Shell nor a browser, against the built extension in dist/:
//
//   1. the dock's model against recordings of production-mockup.html while the pointer moves (tests/fixtures/dyn-*.json.gz)
//   2. the model against the page at rest and with the pointer parked on every icon (tests/fixtures/settled.json.gz)
//   3. the extension's own code, run against stand-ins for GNOME Shell (tests/lifecycle.mjs)
//
//   npm run build && node tests/run.mjs [--verbose]
//
// Exit status: 0 everything passed, 1 something failed, 2 there is no build to test.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const fixtures = join(here, "fixtures");
const verbose = process.argv.includes("--verbose");

for (const built of ["extension.js", "prefs.js", "lib/model.js", "lib/dockView.js"]) {
  if (!existsSync(join(project, "dist", built))) {
    console.error(`dist/${built} is missing: build first (npm run build, or make build).`);
    process.exit(2);
  }
}

const recordings = readdirSync(fixtures)
  .filter((name) => /^dyn-.+\.json\.gz$/.test(name))
  .sort()
  .map((name) => join(fixtures, name));

const checks = [
  {
    name: "model against the page, pointer moving",
    script: "replay.mjs",
    args: recordings,
    passed: /^OK /gm,
    expected: recordings.length,
    unit: "recordings",
  },
  {
    name: "model against the page, settled states and hit maps",
    script: "settled.mjs",
    args: [join(fixtures, "settled.json.gz")],
    passed: /^OK /gm,
    expected: 16,
    unit: "states",
  },
  {
    name: "extension against the shell stand-ins",
    script: "lifecycle.mjs",
    args: [],
    passed: /^ok /gm,
    expected: null,
    unit: "tests",
  },
];

let failed = 0;
for (const check of checks) {
  const run = spawnSync(process.execPath, [join(here, check.script), ...check.args], {
    cwd: project,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
  const count = (output.match(check.passed) ?? []).length;
  const complete = check.expected === null ? count > 0 : count === check.expected;
  const good = run.status === 0 && complete;
  if (!good) failed++;
  const expected = check.expected === null ? "" : ` of ${check.expected}`;
  console.log(`${good ? "ok  " : "FAIL"}  ${check.name}: ${count}${expected} ${check.unit}`);
  if (!good || verbose) {
    for (const line of output.trimEnd().split("\n")) console.log(`      ${line}`);
  }
  if (run.status === 0 && !complete) console.log("      the check exited cleanly but did not report what it should have");
}

console.log(failed === 0 ? "\nall checks passed" : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
