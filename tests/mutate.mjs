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
  // `Dock` still calls `ticker.stop()` when it is destroyed, hidden or moved, but the ticker also pauses by itself as its
  // actor is unmapped, so leaving out one of those calls is no longer a difference anyone can see. What has to hold is that
  // `stop()` itself does stop: the timeline, and the ticker's following of its actor on and off the stage.
  [
    "stopping the ticker leaves its timeline playing",
    "lib/frameTicker.js",
    "this.mappedHandlerId = 0;\n        }\n        this.pause();",
    "this.mappedHandlerId = 0;\n        }",
    0,
  ],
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
  [
    "a ticker that was stopped starts again by itself",
    "lib/frameTicker.js",
    "this.signals.disconnect(this.actor, this.mappedHandlerId);",
    "void 0;",
    0,
  ],
  [
    "the view is drawn one pixel low",
    "lib/dockView.js",
    "this.originY = monitor.y + monitor.height - STRIP_HEIGHT;",
    "this.originY = monitor.y + monitor.height - STRIP_HEIGHT + 1;",
    0,
  ],
  ["the Bin is still watched after destroy", "lib/dock.js", "this.trash.stop();", "", 0],
  ["the menu is not destroyed", "lib/dock.js", "this.menu.destroy();", "", 0],
  ["the bold tooltip font is missing", "lib/dockView.js", "of [400, 700]", "of [400]", 0],
  ["the drawing strip consumes X11 clicks", "lib/dock.js", "affectsInputRegion: false", "affectsInputRegion: true", 0],
  ["an obsolete flag prevents Shell 50 startup", "lib/dock.js", "this.x11Input ? { affectsInputRegion: false } : {}", "{ affectsInputRegion: false }", 0],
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
  // Bottom-edge hover, continuous zoom and the rounded framebuffer clip.
  ["the Bin repeatedly loses hover on its lower edge", "lib/model.js", "!lifted && !binPadding", "!binPadding", 0],
  ["a growing icon does not reserve its width", "lib/model.js", "row.base += (row.s - 1)", "row.base += 0", 0],
  ["zoom extends past the monitor", "lib/model.js", "Math.min(1, available / extra)", "1", 0],
  ["framebuffer offsets are ignored", "lib/roundedClip.js", "fb.get_viewport_x() + sx * ax", "sx * ax", 0],
  ["corners turn square again", "lib/roundedClip.js", "Math.round(radius - Math.sqrt(radius * radius - dy * dy))", "0", 0],
  ["the arrow has a rectangular backdrop", "lib/roundedClip.js", "Math.ceil(width / 2 - half)", "0", 0],
  ["the clip leaks into other actors", "lib/backdropRepair.js", "fb.pop_clip();", "void 0;", 0],
  // The blur behind the glass: boxes that overlap or cover the corners, and a blur that is not repainted whole.
  [
    "the blur boxes overlap and cover the glass's corners",
    "lib/dockView.js",
    "{ x: glass.x + radius, y: glass.y, w: glass.w - 2 * radius, h: glass.h },",
    "{ x: glass.x, y: glass.y, w: glass.w, h: glass.h },",
    0,
  ],
  [
    "the blur is not repainted whole when the dock moves",
    "lib/dockView.js",
    "this.redrawBackdrop();",
    "",
    0,
  ],
  [
    "the windows behind the glass are not watched",
    "lib/dock.js",
    "this.backdrop.start();",
    "void 0;",
    0,
  ],
  [
    "a window anywhere on the screen repaints the blur",
    "lib/dockView.js",
    "if (!overlaps(local, glass) && !(this.tooltipBox && overlaps(local, this.tooltipBox)))\n                return;",
    "",
    0,
  ],
  [
    "a dock below the output is repainted for its windows",
    "lib/dockView.js",
    "if (lift >= STRIP_HEIGHT)\n            return;",
    "",
    0,
  ],
  [
    "a window that goes is still listened to",
    "lib/backdropDamage.js",
    "this.signals.disconnectSource(child);",
    "",
    0,
  ],
  [
    "the place a window leaves is not repainted",
    "lib/backdropDamage.js",
    "this.onDamage(now && before ? bounds(before, now) : null);",
    "this.onDamage(now);",
    0,
  ],
  [
    "the windows are watched with the blur off",
    "lib/dock.js",
    'const wanted = this.shown && (this.revealed || this.armId !== 0) && this.settings.get_boolean("blur");',
    "const wanted = this.shown && (this.revealed || this.armId !== 0);",
    0,
  ],
  [
    "the windows are watched after the extension is disabled",
    "lib/dock.js",
    "this.backdrop.stop();\n        this.cancelConceal();",
    "this.cancelConceal();",
    0,
  ],
  // The frame ticker follows its actor on and off the stage.
  [
    "the ticker plays while its actor is not mapped",
    "lib/frameTicker.js",
    "if (this.timeline || !this.actor.mapped || !this.actor.get_stage())",
    "if (this.timeline || !this.actor.get_stage())",
    0,
  ],
  [
    "a stale mapped flag starts a timeline without a stage",
    "lib/frameTicker.js",
    "if (this.timeline || !this.actor.mapped || !this.actor.get_stage())",
    "if (this.timeline || !this.actor.mapped)",
    0,
  ],
  [
    "the ticker keeps playing as its actor is taken off the stage",
    "lib/frameTicker.js",
    "else\n                    this.pause();",
    "else\n                    void 0;",
    0,
  ],
  [
    "the ticker does not start again when its actor returns",
    "lib/frameTicker.js",
    "if (this.actor.mapped)\n                    this.play();",
    "if (this.actor.mapped)\n                    void 0;",
    0,
  ],
  // A blur box that Clutter paints for a redraw that is not its own is repainted whole right after that paint.
  ["the blur boxes are not watched", "lib/dockView.js", "this.repair.watch(actor, actor === this.tooltipBlur ? \"tooltip\" : \"glass\");", "", 0],
  [
    "the watch is put behind the blur",
    "lib/dockView.js",
    "this.repair.watch(actor, actor === this.tooltipBlur ? \"tooltip\" : \"glass\");\n                actor.add_effect_with_name(BLUR_EFFECT, new Shell.BlurEffect({\n                    mode: Shell.BlurMode.BACKGROUND,\n                    radius: this.blurRadius(),\n                    brightness: 1,\n                }));",
    "actor.add_effect_with_name(BLUR_EFFECT, new Shell.BlurEffect({\n                    mode: Shell.BlurMode.BACKGROUND,\n                    radius: this.blurRadius(),\n                    brightness: 1,\n                }));\n                this.repair.watch(actor, actor === this.tooltipBlur ? \"tooltip\" : \"glass\");",
    0,
  ],
  ["a box keeps its watch when the blur is turned off", "lib/dockView.js", "this.repair.unwatch(actor);", "", 0],
  ["the repair is left connected when the dock is destroyed", "lib/dockView.js", "this.repair.destroy();", "", 0],
  [
    "a paint that is not a stray goes unnoticed",
    "lib/backdropRepair.js",
    "if (!(flags & Clutter.EffectPaintFlags.ACTOR_DIRTY))",
    "if (false)",
    0,
  ],
  [
    "every paint is taken for a stray",
    "lib/backdropRepair.js",
    "if (!(flags & Clutter.EffectPaintFlags.ACTOR_DIRTY))",
    "if (true)",
    0,
  ],
  [
    "the repaint is queued from inside the paint",
    "lib/backdropRepair.js",
    "this.waiting = true;\n        const id",
    "this.waiting = true;\n        this.repaint();\n        const id",
    0,
  ],
  [
    "the repaint stays connected to the stage once it has run",
    "lib/backdropRepair.js",
    "this.signals.disconnect(stage, id);",
    "void 0;",
    0,
  ],
  [
    "the repaint waiting for the stage is not dropped when the dock goes",
    "lib/backdropRepair.js",
    "this.signals.disconnectAll();\n        this.waiting = false;",
    "this.waiting = false;",
    0,
  ],
  [
    "a second stray in the same frame waits for the stage again",
    "lib/backdropRepair.js",
    "if (this.waiting || !stage)",
    "if (!stage)",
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
