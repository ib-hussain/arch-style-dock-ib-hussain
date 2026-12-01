// Breaks the built extension in one known way at a time and checks that tests/lifecycle.mjs notices every break. A test
// suite that has only ever passed has not been shown to be able to fail.
//
//   npm run build && node tests/mutate.mjs
//
// The breaks are made in copies in a temporary directory; dist/ itself is never touched.
// Exit status: 0 every break was caught, 1 some break went unnoticed (or a pattern no longer matches the build).

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const project = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// [what is broken, file in dist/, text to replace, replacement, which match to replace (0 = the first)]
const BREAKS = [
  ["signals are never disconnected", "lib/dock.js", "this.signals.disconnectAll();", "", 0],
  ["the ticker is not stopped on destroy", "lib/dock.js", "this.ticker.stop();", "", 0],
  ["the queued rebuild is not removed", "lib/dock.js", "GLib.source_remove(this.rebuildId);", "", 0],
  [
    "a finished idle source keeps its id",
    "lib/dock.js",
    "this.rebuildId = 0;\n            this.rebuild();",
    "this.rebuild();",
    0,
  ],
  ["closing a menu no longer wakes the dock", "lib/contextMenu.js", "this.onClosed();", "void 0;", 0],
  [
    "the stage's motion listener is never removed",
    "lib/dock.js",
    "else if (!hovered && this.motionId !== 0) {",
    "else if (false) {",
    0,
  ],
  ["hiding leaves the ticker running", "lib/dock.js", "this.ticker.stop();", "", 1],
  [
    "the view is drawn one pixel low",
    "lib/dockView.js",
    "this.originY = monitor.y + monitor.height - STRIP_HEIGHT;",
    "this.originY = monitor.y + monitor.height - STRIP_HEIGHT + 1;",
    0,
  ],
  ["the Bin is still watched after destroy", "lib/dock.js", "this.trash.stop();", "", 0],
  ["the menu is not destroyed", "lib/dock.js", "this.menu.destroy();", "", 0],
  ["the chrome is not removed", "lib/dock.js", "Main.layoutManager.removeChrome(this.view.root);", "", 0],
  ["the blur is not removed when switched off", "lib/dockView.js", "actor.remove_effect_by_name(BLUR_EFFECT);", "", 0],
  ["a release with another button still clicks", "lib/dock.js", "event.get_button() === pressed.button", "true", 0],
  ["the app source is not stopped", "lib/dock.js", "this.source.stop();", "", 0],
  [
    "the frame timeline never stops by itself",
    "lib/frameTicker.js",
    "if (!this.onFrame(now))\n                this.stop();",
    "this.onFrame(now);",
    0,
  ],
  ["the tooltip is never hidden", "lib/dockView.js", "if (this.tooltip.visible)\n                this.tooltip.hide();", "", 0],
  [
    "a stale press survives a frame with no hover",
    "lib/dock.js",
    "this.pressed = null;\n        return result.animating;",
    "return result.animating;",
    0,
  ],
  [
    "the pointer is read at coarse coordinates",
    "lib/dock.js",
    "this.model.setPointer(x, y);",
    "this.model.setPointer(Math.floor(x / 7) * 7, y);",
    0,
  ],
  ["every settings handler is dropped", "lib/dock.js", 'signals.connect(settings, "changed::blur"', 'void (settings, "changed::blur"', 0],
  [
    "the running apps are not followed",
    "lib/appSource.js",
    'this.signals.connect(system, "app-state-changed", () => this.onChange());',
    "",
    0,
  ],
];

const work = mkdtempSync(join(tmpdir(), "macos-dock-mutate-"));
const skip = new Set(["node_modules", ".git", "assets"]);
const copy = (from, to) => cpSync(from, to, { recursive: true, filter: (path) => !skip.has(basename(path)) });
const lifecycle = (tree) =>
  spawnSync(process.execPath, ["tests/lifecycle.mjs"], { cwd: tree, encoding: "utf8", timeout: 300_000 });

let missed = 0;
try {
  const base = join(work, "base");
  copy(project, base);
  const untouched = lifecycle(base);
  console.log(`unbroken build: lifecycle tests exit ${untouched.status}`);
  if (untouched.status !== 0) {
    console.log(`${untouched.stdout}${untouched.stderr}`);
    process.exit(1);
  }

  BREAKS.forEach(([what, file, from, to, nth], i) => {
    const tree = join(work, `m${i}`);
    copy(base, tree);
    const path = join(tree, "dist", file);
    const text = readFileSync(path, "utf8");
    const at = [];
    for (let from_ = text.indexOf(from); from_ >= 0; from_ = text.indexOf(from, from_ + 1)) at.push(from_);
    if (at.length <= nth) {
      console.log(`  ??      ${what}: the text to break is not in the build (${at.length} matches)`);
      missed++;
      return;
    }
    writeFileSync(path, text.slice(0, at[nth]) + to + text.slice(at[nth] + from.length));
    const run = lifecycle(tree);
    if (run.status === 0) {
      console.log(`  MISSED  ${what}`);
      missed++;
      return;
    }
    const failing = `${run.stdout}${run.stderr}`.split("\n").find((line) => line.startsWith("FAIL"));
    console.log(`  caught  ${what}  <- ${failing ? failing.slice(6, 76).trim() : "the tests crashed"}`);
  });
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${BREAKS.length - missed} of ${BREAKS.length} breaks caught`);
process.exit(missed === 0 ? 0 : 1);
