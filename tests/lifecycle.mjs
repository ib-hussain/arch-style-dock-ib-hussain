// Runs the built extension (dist/) against the stand-ins for GNOME Shell in tests/mock-shell: enable, frames, hover,
// clicks, menus, visibility, settings, monitors, disable. It proves the extension's own logic and that it leaves nothing
// behind; it does not prove that GNOME Shell 50 has the methods the extension calls (see tests/README.md).
//
//   npm run build && node tests/lifecycle.mjs [--only <part of a test name>]

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { register } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const project = resolve(here, "..");
const metadata = JSON.parse(readFileSync(join(project, "metadata.json"), "utf8"));

register("./mock-shell/loader.mjs", import.meta.url);
const shell = await import("./mock-shell/shell.mjs");
const {
  world,
  settings,
  ubuntuSettings,
  stage,
  display,
  overview,
  layoutManager,
  favourites,
  appSystem,
  singletons,
  FakeApp,
  Event,
  gi,
  pump,
  settle,
  runIdle,
  paintFrame,
  redrawQueued,
  completeQueries,
  finishLaunch,
  leaks,
  resetWorld,
  setStageMapped,
} = shell;
const { Clutter } = gi;
const { uiGroup, windowGroup } = singletons;

const dist = (file) => pathToFileURL(resolve(project, "dist", file)).href;
const { default: MacosDockExtension } = await import(dist("extension.js"));
const { CSS, DockModel, paintGeometry } = await import(dist("lib/model.js"));
const { ICON_TEXTURE_SIZE, blurBoxes } = await import(dist("lib/dockView.js"));
const { FrameTicker } = await import(dist("lib/frameTicker.js"));
const { WATCH_EFFECT } = await import(dist("lib/backdropRepair.js"));

const UUID = metadata.uuid;
const BLUR = "macos-dock-blur";

// ---------------------------------------------------------------------------------------------
// A small test runner

const tests = [];
const test = (name, body) => tests.push({ name, body });
const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1] : null;

const near = (actual, expected, what, eps = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= eps, `${what}: ${actual} is not ${expected}`);

// ---------------------------------------------------------------------------------------------
// A desktop to run the dock on

/** Four apps: Files, Terminal and Firefox pinned; Files, Firefox and Calculator running. */
function setup({ pinned = ["files", "terminal", "firefox"], running = ["files", "firefox", "calculator"] } = {}) {
  // The baseline geometry tests exercise the always-visible variant; edge reveal has its own scenarios.
  settings.set_boolean("auto-hide", false);
  settings.set_boolean("reserve-space", true);
  const apps = {
    files: new FakeApp("org.gnome.Nautilus.desktop", "Files", { running: true }),
    terminal: new FakeApp("org.gnome.Terminal.desktop", "Terminal", { actions: ["new-window"] }),
    firefox: new FakeApp("firefox.desktop", "Firefox", { running: true }),
    calculator: new FakeApp("org.gnome.Calculator.desktop", "Calculator", { running: true }),
  };
  favourites.known = Object.values(apps);
  favourites.apps = pinned.map((key) => apps[key]);
  appSystem.running = running.map((key) => apps[key]);
  return apps;
}

function enable() {
  const extension = new MacosDockExtension({ uuid: UUID });
  extension.enable();
  return extension;
}

/** The actors of the dock as they are now (call again after the list has been rebuilt). */
function actors(apps) {
  const chrome = [...layoutManager.chrome.keys()];
  const root = chrome.find((actor) => actor.name === "macos-dock") ?? layoutManager.overviewGroup.children.find((actor) => actor.name === "macos-dock");
  const strut = chrome.find((actor) => actor.name === "macos-dock-strut") ?? null;
  const ofClass = (cls) => root.children.filter((child) => child.style_class === cls);
  const entries = [
    ofClass("macos-dock-showapps")[0] ?? null,
    ...["files", "terminal", "firefox", "calculator"].map((key) => apps[key]?.iconActor ?? null),
    root.children.find((child) => child.gicon?.names?.includes("user-trash")) ?? null,
  ];
  return {
    root,
    strut,
    entries,
    container: ofClass("macos-dock-container")[0],
    blurRegions: ofClass("macos-dock-blur-region"),
    tooltip: ofClass("macos-dock-tooltip")[0],
    arrow: ofClass("macos-dock-tooltip-arrow")[0],
    divider: ofClass("macos-dock-divider")[0] ?? null,
    showApps: entries[0],
    bin: entries[5],
    dotOf: (icon) => {
      const next = root.children[root.children.indexOf(icon) + 1];
      return next?.style_class === "macos-dock-dot" ? next : null;
    },
  };
}

const ENTRIES = [
  { label: "Show Apps", kind: "icon", running: false },
  { label: "Files", kind: "icon", running: true },
  { label: "Terminal", kind: "icon", running: false },
  { label: "Firefox", kind: "icon", running: true },
  { label: "Calculator", kind: "icon", running: true },
  { label: "Bin", kind: "bin", running: false },
];

/**
 * A second model, fed exactly what the dock's model is fed (the pointer and the time of every frame), to compare the
 * actors against. The text of a stand-in label is 8px a character, and a tooltip is that plus 15px of padding each side.
 */
function mirror(entries = ENTRIES, { scale = 1, centreX = 960, bottomY = 1080 } = {}) {
  const model = new DockModel({ scale });
  model.setViewport(centreX, bottomY);
  model.setItems(
    entries.map((entry, i) => ({
      id: `${i}`,
      kind: entry.kind,
      labelWidth: entry.label.length * 8 + 2 * CSS.namePaddingX,
      hasDot: entry.running,
    })),
  );
  const state = { model, last: null, entries };
  world.beforeFrame = (now) => {
    model.setPointer(world.pointer[0], world.pointer[1]);
    state.last = model.tick(now);
  };
  return state;
}

/** The actors say what the model says: every box, scale and the tooltip. */
function expectDrawn(a, state) {
  const { last, entries } = state;
  const paint = paintGeometry(last.geometry);
  const ox = a.root.x;
  const oy = a.root.y;
  const box = (actor, rect, what) => {
    near(actor.x, rect.x - ox, `${what} x`);
    near(actor.y, rect.y - oy, `${what} y`);
    near(actor.w, rect.w, `${what} width`);
    near(actor.h, rect.h, `${what} height`);
  };

  box(a.container, paint.container, "container");
  blurBoxes(paint.container).forEach((rect, i) => box(a.blurRegions[i], rect, `blur box ${i}`));
  entries.forEach((entry, i) => {
    const part = paint.items[i];
    const icon = a.entries[i];
    const wholeX = Math.floor(part.icon.x);
    const wholeY = Math.floor(part.icon.y);
    near(icon.x, wholeX - ox, `${entry.label} x`);
    near(icon.y, wholeY - oy, `${entry.label} y`);
    near(icon.tx, part.icon.x - wholeX, `${entry.label} translation x`);
    near(icon.ty, part.icon.y - wholeY, `${entry.label} translation y`);
    near(icon.sx, part.icon.w / ICON_TEXTURE_SIZE, `${entry.label} scale x`);
    near(icon.sy, part.icon.w / ICON_TEXTURE_SIZE, `${entry.label} scale y`);
    assert.equal(icon.visible, true, `${entry.label} is shown`);
    const dot = a.dotOf(icon);
    if (entry.running) {
      assert.ok(dot, `${entry.label} has a dot`);
      box(dot, part.dot, `${entry.label} dot`);
      assert.equal(dot.visible, true);
    } else {
      assert.equal(dot, null, `${entry.label} has no dot`);
    }
    if (entry.kind === "bin") {
      assert.ok(a.divider, "the Bin has a divider");
      box(a.divider, part.divider, "divider");
    }
  });

  const hovered = last.hoveredLi;
  if (hovered >= 0 && paint.items[hovered].name) {
    assert.equal(a.tooltip.visible, true, "the tooltip is shown");
    assert.equal(a.arrow.visible, true, "the arrow is shown");
    assert.equal(a.tooltip.child.text, entries[hovered].label, "the tooltip says what is hovered");
    box(a.tooltip, paint.items[hovered].name, "tooltip");
    box(a.arrow, paint.items[hovered].arrow, "arrow");
  } else {
    assert.equal(a.tooltip.visible, false, "the tooltip is hidden");
    assert.equal(a.arrow.visible, false, "the arrow is hidden");
  }
}

/** Pump frames until the dock stops asking for them, checking every frame against the model. */
function settleChecked(a, state, limit = 600) {
  for (let frames = 0; frames < limit; frames++) {
    if (pump() === 0) return frames;
    expectDrawn(a, state);
  }
  throw new Error(`the dock was still asking for frames after ${limit} frames`);
}

/** Where the pointer has to be to be on the middle of an icon as it is drawn now. */
function centreOf(actor) {
  const size = ICON_TEXTURE_SIZE;
  return [
    layoutManager.chrome.keys().next().value.x + actor.x + actor.tx + (size * actor.sx) / 2,
    layoutManager.chrome.keys().next().value.y + actor.y + actor.ty + (size * actor.sy) / 2,
  ];
}

const motion = (x, y) => new Event(Clutter.EventType.MOTION, x, y);
const press = (actor, [x, y], button = Clutter.BUTTON_PRIMARY) =>
  actor.emit("button-press-event", new Event(Clutter.EventType.BUTTON_PRESS, x, y, button));
const release = (actor, [x, y], button = Clutter.BUTTON_PRIMARY) =>
  actor.emit("button-release-event", new Event(Clutter.EventType.BUTTON_RELEASE, x, y, button));
const click = (actor, at, button) => {
  press(actor, at, button);
  return release(actor, at, button);
};
const timelineStarts = () => world.timelines.reduce((sum, timeline) => sum + timeline.starts, 0);
const running = () => world.timelines.some((timeline) => timeline.running);

// ---------------------------------------------------------------------------------------------
// Lifecycle

test("the tooltip registers both bundled faces once across Shell toggles", () => {
  setup();
  const files = [];
  world.fontMap = {
    get_family: name => name === "San Francisco Display" && files.length > 0 ? {} : null,
    add_font_file: path => { files.push(path); return true; },
  };
  const extension = enable();
  extension.disable();
  extension.enable();
  extension.disable();
  assert.deepEqual(files, [400, 700].map(weight => `/mock/extensions/${UUID}/assets/dock-${weight}.ttf`));
  assert.deepEqual(leaks(), []);
});

test("a rejected tooltip font leaves the dock usable with desktop fonts", () => {
  const apps = setup();
  world.fontMap = {
    get_family: () => null,
    add_font_file() { throw new Error("invalid font"); },
  };
  const warn = console.warn;
  const warnings = [];
  console.warn = message => warnings.push(message);
  try {
    const extension = enable();
    settle();
    assert.ok(actors(apps).root.visible);
    extension.disable();
    assert.deepEqual(leaks(), []);
  } finally {
    console.warn = warn;
  }
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /invalid font/);
});

test("enable puts the dock on the screen; disable takes all of it away", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);

  assert.equal(layoutManager.chrome.size, 3, "the dock, edge sensor and reserved strip");
  assert.deepEqual(layoutManager.chrome.get(a.root), {
    affectsStruts: false,
    trackFullscreen: false,
  });
  assert.deepEqual(layoutManager.chrome.get(a.strut), {
    affectsStruts: true,
    trackFullscreen: false,
  });
  assert.deepEqual([a.root.x, a.root.y, a.root.w, a.root.h], [0, 1080 - 160, 1920, 160]);
  assert.deepEqual(
    [a.strut.x, a.strut.y, a.strut.w, a.strut.h],
    [0, 1080 - (CSS.dockBottom + CSS.dockHeight), 1920, CSS.dockBottom + CSS.dockHeight],
  );
  assert.equal(a.root.visible, true);
  assert.equal(a.root.reactive, false, "the strip around the dock does not take the pointer");
  assert.equal(a.entries.filter(Boolean).length, 6, "four apps, Show Apps and the Bin");
  for (const app of Object.values(apps)) {
    assert.deepEqual(app.iconSizes, [ICON_TEXTURE_SIZE], `${app.name}: one icon, at the largest size it is drawn`);
  }

  settle();
  extension.disable();
  assert.equal(extension.dock, null);
  assert.deepEqual(leaks(), []);
});

test("Shell shutdown drains no dock callbacks after the UI group is destroyed", () => {
  setup();
  const window = addWindow(0, 0, 1920, 1080);
  const extension = enable();
  favourites.emit("changed");
  assert.equal(world.idle.size, 1);
  uiGroup.emit("destroy");
  assert.equal(runIdle(), 0);
  assert.deepEqual(window.liveHandlers(), []);
  window.destroy();
  completeQueries();
  assert.deepEqual(leaks(), []);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("enable, disable, enable, disable leaves nothing behind each time", () => {
  const apps = setup();
  for (let round = 1; round <= 3; round++) {
    const extension = enable();
    pump();
    pump();
    extension.disable();
    assert.deepEqual(leaks(), [], `after round ${round}`);
    assert.equal(layoutManager.chrome.size, 0);
  }
  assert.ok(apps.files.iconSizes.length === 3, "each round makes its own icons");
});

test("nothing polls: with nothing to animate no frame is asked for, and nothing is scheduled", () => {
  setup();
  const extension = enable();
  settle();
  const starts = timelineStarts();
  for (let i = 0; i < 300; i++) assert.equal(pump(), 0);
  runIdle();
  assert.equal(timelineStarts(), starts, "no timeline was started while idle");
  assert.equal(world.idle.size, 0);
  assert.deepEqual(stage.liveHandlers(), [], "no pointer listener on the stage while nothing is hovered");
  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// Hover: what is drawn is what the model says

test("hover: the actors show what the model computes, frame by frame, and the frames stop", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  const state = mirror();
  const iconTop = (i) => a.root.y + a.entries[i].y + a.entries[i].ty;

  settleChecked(a, state);
  assert.equal(a.entries[1].style_class, "macos-dock-icon", "running app icon has no inherited hover tile");
  assert.equal(a.bin.style_class, "macos-dock-icon", "the Bin uses the same transparent icon paint");
  const restTop = iconTop(3);
  assert.equal(a.tooltip.visible, false);
  const [cx, cy] = centreOf(a.entries[3]);
  near(cy, 1034, "the pointer row of the page's recordings", 0.5);

  // The pointer arrives on Firefox.
  world.pointer = [cx, cy];
  const hoverStart = world.clock;
  a.entries[3].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  assert.ok(running(), "an event on the dock asks for frames");
  const frames = settleChecked(a, state);
  const settledAfter = world.clock - hoverStart;

  assert.ok(frames >= 15, `the magnification is animated (${frames} frames)`);
  assert.ok(settledAfter > 280 && settledAfter < 420, `and takes the page's 0.3s (${settledAfter.toFixed(1)}ms)`);
  assert.equal(a.tooltip.visible, true);
  assert.equal(a.tooltip.child.text, "Firefox");
  // The page's focus table: hovered 1.5, its neighbours 1.2, the next ones 1.1, the rest 1 (the Bin's picture is 47px).
  const wanted = [1, 1.1, 1.2, 1.5, 1.2, 1.1];
  wanted.forEach((scale, i) => near(a.entries[i].sx, ((i === 5 ? 47 : 50) * scale) / ICON_TEXTURE_SIZE, `scale of icon ${i}`, 1e-6));
  near(a.entries[5].sx, (47 * 1.1) / ICON_TEXTURE_SIZE, "the Bin is a second neighbour", 1e-6);
  assert.ok(restTop - iconTop(3) > 20, "the hovered icon rises");
  assert.deepEqual(stage.liveHandlers(), ["captured-event"], "while hovered, the stage's motion is listened to");
  assert.equal(running(), false, "a parked pointer needs no frames");

  // A motion anywhere asks for a frame; other events do not.
  stage.emit("captured-event", new Event(Clutter.EventType.BUTTON_PRESS, cx, cy, 1));
  assert.equal(running(), false, "only motion wakes the dock");
  assert.equal(stage.emit("captured-event", motion(cx + 1, cy)), false, "and the event goes on to whatever is under it");
  assert.ok(running());
  settleChecked(a, state);

  // The pointer leaves; no actor of the dock hears of it, only the stage does.
  world.pointer = [100, 100];
  stage.emit("captured-event", motion(100, 100));
  assert.ok(running());
  settleChecked(a, state);
  assert.equal(a.tooltip.visible, false);
  assert.deepEqual(stage.liveHandlers(), [], "the stage is left alone again");
  a.entries.forEach((icon, i) =>
    near(icon.sx, (i === 5 ? 47 : 50) / ICON_TEXTURE_SIZE, `icon ${i} is back at rest`, 1e-6),
  );

  // And once more, ending with the actor's own leave event.
  world.pointer = [cx, cy];
  a.container.emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  settleChecked(a, state);
  assert.equal(a.tooltip.visible, true);
  world.pointer = [100, 100];
  a.container.emit("leave-event", new Event(Clutter.EventType.LEAVE, 100, 100));
  settleChecked(a, state);
  assert.equal(a.tooltip.visible, false);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("hover: sweeping across the dock, the bin and back stay in step with the model", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  const state = mirror();
  settleChecked(a, state);

  // Sweep along the pointer row from left of the dock to right of it in 1.5s, waking the dock as a real motion would.
  const row = 1034;
  for (let step = 0; step <= 90; step++) {
    world.pointer = [500 + (step * (1420 - 500)) / 90, row];
    stage.emit("captured-event", motion(...world.pointer));
    a.container.emit("motion-event", motion(...world.pointer));
    if (pump() > 0) expectDrawn(a, state);
  }
  settleChecked(a, state);
  assert.equal(state.last.hoveredLi, -1, "the sweep ended off the dock");
  world.pointer = [100, 100];
  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// Where and when the dock is on screen

test("a stationary pointer in the Bin's right padding stops requesting frames", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const bin = extension.dock.model.currentGeometry.items.at(-1).li;
  for (const inset of [2, 4, 8]) {
    world.pointer = [Math.floor(bin.x + bin.w - inset), Math.floor(bin.y + bin.h / 2)];
    a.container.emit("motion-event", motion(...world.pointer));
    settle(60);
    assert.equal(a.tooltip.visible, true);
    assert.equal(a.tooltip.child.text, "Bin");
    world.pointer = [100, 100];
    stage.emit("captured-event", motion(...world.pointer));
    settle(60);
    assert.equal(a.tooltip.visible, false);
  }
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the bottom of the Bin settles even when zoom lifts the image away from the pointer", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const { img } = extension.dock.model.currentGeometry.items.at(-1);
  world.pointer = [Math.floor(img.x + img.w / 2), Math.floor(img.y + img.h - 0.5)];
  a.bin.emit("motion-event", motion(...world.pointer));
  settle(50);
  assert.equal(a.tooltip.child.text, "Bin");
  assert.equal(a.tooltip.visible, true);
  assert.equal(running(), false);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("smooth magnification keeps every painted icon apart and above its dot throughout a sweep", () => {
  const entries = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), kind: i === 7 ? "bin" : "icon", hasDot: i > 0 && i < 7, labelWidth: 120,
  }));
  for (const hz of [30, 60, 120]) {
    const model = new DockModel({ smoothZoom: true });
    model.setViewport(640, 768, 1280);
    model.setItems(entries);
    let now = 100;
    const rest = model.tick(now).geometry;
    const advance = () => {
      const result = model.tick(now += 1000 / hz);
      const { items, container } = paintGeometry(result.geometry);
      let edge = container.x;
      for (const [i, { icon, dot }] of items.entries()) {
        assert.ok(icon.x >= edge - 1e-6, "no overlapping textures");
        edge = icon.x + icon.w;
        assert.ok(edge <= container.x + container.w, "icons fit in the glass");
        if (dot) {
          assert.ok(icon.y + icon.h <= dot.y, "the dot is below the icon");
          near(icon.x + icon.w / 2, dot.x + dot.w / 2, "dot stays centred", 0.51);
        }
        assert.ok(icon.w <= 75 && icon.w >= (i === 7 ? 47 : 50));
      }
      return result;
    };
    const restAt = (x, y) => {
      model.setPointer(x, y);
      for (let i = 0; i < hz; i++) {
        const frame = advance();
        if (!frame.animating) return frame;
      }
      assert.fail(`still animating at ${x},${y} at ${hz} Hz`);
    };
    const cx = rest.items[3].centreX;
    const peak = restAt(cx, 720).geometry.items;
    near(peak[3].scale, 1.5, "same maximum texture size");
    near(peak[2].scale, peak[4].scale, "symmetric neighbours");
    assert.ok(peak[3].scale > peak[2].scale && peak[2].scale > peak[1].scale);
    near(peak[3].imgT.y + peak[3].imgT.h, rest.items[3].img.y + 50, "fixed baseline");
    const between = restAt(cx + 25, 720).geometry.items;
    near(between[3].scale, between[4].scale, "continuous handoff at the midpoint");
    now += 3000;
    model.setPointer(470, 720);
    assert.ok(advance().animating, "a long rest does not skip the next handoff");
    for (const x of [460, 520, 600, 720, 825, 712, 634, 453, 697, 833]) {
      model.setPointer(x, 720);
      advance();
    }
    for (const [x, y] of [[789, 720], [495, 750], [825, 745], [470, 720]]) restAt(x, y);
    const off = restAt(null, null);
    assert.equal(off.hoveredLi, -1);
    assert.deepEqual(paintGeometry(off.geometry), paintGeometry(rest));
    model.setViewport(2200, 1120, rest.container.w + 12);
    const tight = restAt(2200, 1070).geometry.container;
    near(tight.w, rest.container.w + 12, "limit growth on a crowded monitor");
    near(tight.x + tight.w / 2, 2200, "stay centred on an offset monitor");
  }
});

test("smooth magnification switches live, survives monitor and app changes, and picks the displayed icon", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  assert.equal(settings.get_boolean("smooth-zoom"), false);
  const actor = a.entries[3];
  world.pointer = centreOf(actor);
  actor.emit("motion-event", motion(...world.pointer));
  settle();
  const originalWidth = a.container.w;
  settings.set_boolean("smooth-zoom", true);
  settle();
  assert.ok(a.container.w > originalWidth);
  assert.equal(actors(apps).entries[3], actor);
  assert.equal(a.tooltip.child.text, "Firefox");
  click(actor, centreOf(actor));
  assert.deepEqual(apps.firefox.calls, [["activate"]]);
  const [x, y] = centreOf(a.entries[4]);
  world.pointer = [x, y];
  stage.emit("captured-event", motion(x, y));
  settle();
  assert.equal(a.tooltip.child.text, "Calculator");
  click(a.entries[4], [x, y]);
  assert.deepEqual(apps.calculator.calls, [["activate"]]);
  display.scale = 2;
  layoutManager.emit("monitors-changed");
  settle();
  assert.ok(a.container.w > originalWidth);
  favourites.apps = [apps.firefox, apps.files, apps.terminal];
  favourites.emit("changed");
  runIdle();
  settle();
  assert.equal(actors(apps).entries[3], actor);
  settings.set_boolean("smooth-zoom", false);
  settle();
  assert.equal(actors(apps).root, a.root);
  assert.ok(!extension.dock.model.currentGeometry.packed);
  settings.set_boolean("smooth-zoom", true);
  pump();
  extension.disable();
  assert.deepEqual(leaks(), []);
  const again = enable();
  settle();
  assert.equal(again.dock.model.currentGeometry.packed, true);
  again.disable();
  assert.deepEqual(leaks(), []);
});

test("moving a favourite under a stationary pointer transfers focus to the new icon", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  world.pointer = centreOf(apps.files.iconActor);
  a.container.emit("motion-event", motion(...world.pointer));
  settle();
  favourites.apps = [apps.firefox, apps.terminal, apps.files];
  favourites.emit("changed");
  runIdle();
  settle();
  assert.equal(a.tooltip.child.text, "Firefox");
  near(apps.firefox.iconActor.sx * ICON_TEXTURE_SIZE, 75, "the new first app is magnified");
  near(apps.files.iconActor.sx * ICON_TEXTURE_SIZE, 55, "the former first app is two slots away");
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the same dock is in the overview; fullscreen hides it", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  assert.equal(a.root.visible, true);

  overview.visible = true;
  overview.emit("showing");
  assert.equal(a.root.visible, true);
  assert.equal(layoutManager.overviewGroup.children.includes(a.root), true);
  assert.equal(overview.dash.visible, false, "the built-in dash does not duplicate the dock");
  overview.visible = false;
  overview.emit("hidden");
  assert.equal(a.root.visible, true);
  assert.equal(layoutManager.chrome.has(a.root), true);
  settle();

  const [fx, fy] = centreOf(a.entries[3]);
  world.pointer = [fx, fy];
  a.entries[3].emit("enter-event", new Event(Clutter.EventType.ENTER, fx, fy));
  assert.equal(running(), true);
  display.fullscreen = true;
  display.emit("in-fullscreen-changed");
  assert.equal(a.root.visible, false);
  assert.equal(running(), false, "fullscreen stops the current animation");
  display.fullscreen = false;
  display.emit("in-fullscreen-changed");
  assert.equal(a.root.visible, true);
  settle();

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("entering the overview preserves the hovered dock and its pointer tracking", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();

  // The pointer arrives on Firefox, and the magnification is under way when the overview opens.
  const [cx, cy] = centreOf(a.entries[3]);
  world.pointer = [cx, cy];
  a.entries[3].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  pump();
  pump();
  assert.ok(running(), "the magnification is under way");
  assert.deepEqual(stage.liveHandlers(), ["captured-event"], "and the stage's motion is listened to");

  overview.visible = true;
  overview.emit("showing");
  assert.equal(a.root.visible, true);
  assert.equal(layoutManager.overviewGroup.children.includes(a.root), true);
  settle();
  assert.deepEqual(stage.liveHandlers(), ["captured-event"]);
  stage.emit("captured-event", motion(cx + 1, cy));
  assert.equal(running(), true);
  settle();

  // The overview closes with the pointer still on Firefox: the hover starts again.
  overview.visible = false;
  overview.emit("hidden");
  assert.equal(a.root.visible, true);
  assert.equal(layoutManager.chrome.has(a.root), true);
  settle();
  near(a.entries[3].sx, (50 * 1.5) / ICON_TEXTURE_SIZE, "Firefox is magnified again", 1e-6);
  assert.equal(a.tooltip.visible, true);
  assert.deepEqual(stage.liveHandlers(), ["captured-event"]);

  world.pointer = [100, 100];
  stage.emit("captured-event", motion(100, 100));
  settle();
  assert.equal(a.tooltip.visible, false);
  assert.deepEqual(stage.liveHandlers(), []);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("an overview already open receives the dock on enable", () => {
  const apps = setup();
  overview.visible = true;
  const extension = enable();
  const a = actors(apps);
  assert.equal(a.root.visible, true);
  assert.equal(layoutManager.overviewGroup.children.includes(a.root), true);
  overview.visible = false;
  overview.emit("hidden");
  assert.equal(a.root.visible, true);
  settle();
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("Arch X11 accepts a resting pointer, releases blank space and stops tracking while hidden", () => {
  world.x11 = true;
  world.ubuntuSchemaAvailable = false;
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  const behind = addWindow(0, 0, 1920, 1080);
  const extension = enable();
  const a = actors(apps);
  const chrome = name => [...layoutManager.chrome.keys()].find(actor => actor.name === name);
  const edge = chrome("macos-dock-edge");
  const input = chrome("macos-dock-input");
  settle();
  assert.equal(layoutManager.chrome.get(a.root).affectsInputRegion, false);
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.equal(edge.visible, true);
    assert.equal(input.visible, false);
    assert.deepEqual(behind.liveHandlers(), []);
    world.pointer = [1400, 1079];
    edge.emit("enter-event");
    pump(100);
    assert.equal(input.visible, false);
    pump(160);
    settle();
    assert.ok(input.visible && edge.visible);
    pump(500);
    assert.equal(input.visible, true, "a pointer parked to one side does not cycle the dock");
    assert.equal(world.timeouts.size, 0);
    assert.equal(input.w, a.container.w);
    assert.equal(input.x, a.root.x + a.container.x);
    assert.equal(input.y + input.h, 1080);
    assert.deepEqual(behind.liveHandlers().sort(), ["damaged", "notify"]);
    world.pointer = [1400, 990];
    edge.emit("leave-event");
    pump();
    pump(210);
    pump(210);
    settle();
  }
  assert.equal(input.visible, false);
  assert.deepEqual(behind.liveHandlers(), []);
  settings.set_boolean("auto-hide", false);
  settle();
  assert.equal(input.visible, true);
  assert.equal(input.h, a.container.h);
  assert.equal(layoutManager.chrome.get(chrome("macos-dock-strut")).affectsInputRegion, false);
  assert.equal(layoutManager.chrome.get(input).affectsInputRegion, undefined);
  assert.equal(layoutManager.chrome.get(edge).affectsInputRegion, undefined);
  overview.emit("showing");
  assert.equal(input.visible, false);
  overview.emit("hidden");
  settle();
  assert.equal(layoutManager.chrome.get(a.root).affectsInputRegion, false);
  assert.equal(input.visible, true);
  extension.disable();
  behind.destroy();
  assert.deepEqual(leaks(), []);
});

test("a hidden dock ignores the pointer during an app rebuild", () => {
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  const extension = enable();
  const a = actors(apps);
  settle();
  world.pointer = centreOf(apps.files.iconActor);
  favourites.emit("changed");
  runIdle();
  settle();
  assert.equal(a.tooltip.visible, false);
  assert.deepEqual(stage.liveHandlers(), []);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("Ubuntu pressure reveal holds at the edge and re-arms after the hide animation", () => {
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  settings.set_boolean("reserve-space", false);
  const extension = enable();
  const a = actors(apps);
  const edge = [...layoutManager.chrome.keys()].find((actor) => actor.name === "macos-dock-edge");
  assert.ok(edge);
  assert.equal(a.strut, null);
  assert.equal(a.root.translation_y, 160, "the hidden dock is entirely below the output");
  assert.equal(edge.visible, false, "the pressure barrier owns the edge on Wayland");
  assert.equal(world.pressures.at(-1).threshold, 100);
  assert.equal(world.pressures.at(-1).timeout, 250);
  assert.equal(world.barriers.at(-1).directions, gi.Meta.BarrierDirection.NEGATIVE_Y);
  assert.equal(world.barriers.at(-1).y1, 1080);
  assert.ok(a.showApps.gicon.file.uri.endsWith("/media/logo.png"));
  settings.set_string("show-apps-icon-path", "/mock/custom-icon.png");
  assert.equal(a.showApps.gicon.file.uri, "/mock/custom-icon.png", "custom image replaces the logo immediately");
  settings.set_string("show-apps-icon-path", "/mock/missing.png");
  assert.ok(a.showApps.gicon.file.uri.endsWith("/media/logo.png"), "invalid image falls back to logo");
  assert.equal(a.root.children.indexOf(a.showApps) < a.root.children.indexOf(a.entries[1]), true);
  assert.ok(a.dotOf(a.entries[1]), "the leftmost running app keeps its indicator");

  world.pointer = [960, 1079];
  world.pressures.at(-1).emit("trigger");
  assert.equal(a.root.translation_y, 0);
  assert.equal(edge.visible, false);
  settle();
  assert.equal(world.timeouts.size, 0, "the 20px gap to the edge does not conceal the dock");

  world.pointer = centreOf(a.entries[1]);
  a.entries[1].emit("enter-event", new Event(Clutter.EventType.ENTER, ...world.pointer));
  settle();
  assert.equal(world.timeouts.size, 0);

  world.pointer = [100, 100];
  stage.emit("captured-event", motion(100, 100));
  pump();
  assert.equal(world.timeouts.size, 1);
  pump(210);
  assert.equal(a.root.translation_y, 160);
  assert.equal(world.barriers.at(-1).destroyed, true, "no barrier while the dock slides away");
  pump(210);
  assert.equal(world.barriers.at(-1).destroyed, false, "the barrier is back after the slide");
  assert.equal(edge.visible, false);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("Ubuntu Dock timing updates and dwell fallback use the same edge area", () => {
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  const extension = enable();
  ubuntuSettings.set_double("pressure-threshold", 140);
  ubuntuSettings.set_double("show-delay", 0.3);
  assert.equal(world.pressures.at(-1).threshold, 140);
  assert.equal(world.pressures.at(-1).timeout, 300);
  ubuntuSettings.set_boolean("require-pressure-to-show", false);
  assert.equal(world.pressures.at(-1).destroyed, true);
  const edge = [...layoutManager.chrome.keys()].find((actor) => actor.name === "macos-dock-edge");
  assert.equal(edge.visible, true);
  assert.equal(edge.w, 1918, "the sensor spans the work area");
  world.pointer = [960, 1079];
  edge.emit("enter-event", new Event(Clutter.EventType.ENTER, ...world.pointer));
  pump(301);
  assert.equal(actors(apps).root.translation_y, 0);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the overview reveals the same auto-hidden dock and restores its edge behaviour", () => {
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  settings.set_boolean("reserve-space", false);
  const extension = enable();
  const a = actors(apps);
  assert.equal(a.root.translation_y, 160);
  overview.visible = true;
  overview.emit("showing");
  assert.equal(a.root.translation_y, 0);
  assert.equal(layoutManager.overviewGroup.children.includes(a.root), true);
  assert.ok(a.bin, "the same Bin actor appears in the applications overview");
  overview.visible = false;
  overview.emit("hidden");
  settle();
  pump(360);
  assert.equal(a.root.translation_y, 160);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("with nothing to show the dock is not shown, and it appears when there is something", () => {
  const apps = setup({ pinned: [], running: [] });
  settings.set_boolean("show-apps-button", false);
  settings.set_boolean("show-bin", false);
  const extension = enable();
  const a = actors(apps);
  assert.equal(a.root.visible, false);
  assert.equal(world.fileMonitors.length, 0, "no Bin, nothing watching the Bin");

  favourites.apps = [apps.files];
  favourites.emit("changed");
  assert.equal(world.idle.size, 1);
  runIdle();
  assert.equal(a.root.visible, true);
  assert.ok(apps.files.iconActor);
  settle();
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("another monitor size or scale moves the dock and rebuilds the model", () => {
  const apps = setup();
  const extension = enable();
  let a = actors(apps);
  settle();

  layoutManager.primaryMonitor = { index: 0, x: 0, y: 0, width: 2560, height: 1440 };
  display.scale = 2;
  layoutManager.emit("monitors-changed");
  assert.deepEqual([a.root.x, a.root.y, a.root.w, a.root.h], [0, 1440 - 160, 2560, 160]);
  assert.deepEqual([a.strut.x, a.strut.y, a.strut.w, a.strut.h], [0, 1440 - 80, 2560, 80]);
  for (const region of a.blurRegions)
    assert.equal(region.get_effect(BLUR).radius, Math.round(2 * 13 * 2), "the blur is in device pixels");
  assert.equal(a.arrow.get_effect(BLUR), null, "the triangular tooltip arrow must not sample a square background");

  const state = mirror(ENTRIES, { scale: 2, centreX: 1280, bottomY: 1440 });
  a = actors(apps);
  settleChecked(a, state);
  const [cx, cy] = centreOf(a.entries[2]);
  world.pointer = [cx, cy];
  a.entries[2].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  settleChecked(a, state);
  assert.equal(a.tooltip.child.text, "Terminal");
  world.pointer = [100, 100];
  stage.emit("captured-event", motion(100, 100));
  settleChecked(a, state);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// Settings

test("a pinned app with a window keeps its dot while its app state is stale", () => {
  const apps = setup({ running: ["files", "terminal", "firefox", "calculator"] });
  assert.equal(apps.terminal.get_state(), shell.gi.Shell.AppState.STOPPED);
  const extension = enable();
  const a = actors(apps);
  settle();
  assert.ok(a.dotOf(a.entries[2]), "Terminal is in the window-backed running list");
  assert.equal(a.dotOf(a.entries[2]).style_class, "macos-dock-dot");
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a pinned app's dot is placed again after it stops and starts", () => {
  const apps = setup();
  const extension = enable();
  settle();
  let a = actors(apps);
  const oldDot = a.dotOf(a.entries[1]);
  const box = [oldDot.x, oldDot.y, oldDot.w, oldDot.h];

  apps.files.running = false;
  appSystem.running = appSystem.running.filter((app) => app !== apps.files);
  appSystem.emit("app-state-changed", apps.files);
  runIdle();
  settle();
  assert.equal(oldDot._destroyed, true);
  assert.equal(actors(apps).dotOf(apps.files.iconActor), null);

  apps.files.running = true;
  appSystem.running.push(apps.files);
  appSystem.emit("app-state-changed", apps.files);
  runIdle();
  settle();
  a = actors(apps);
  const dot = a.dotOf(a.entries[1]);
  assert.ok(dot && dot !== oldDot, "a new running indicator is present");
  assert.deepEqual([dot.x, dot.y, dot.w, dot.h], box, "the new actor gets its full box");
  assert.ok(dot.w > 0 && dot.h > 0);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// The blur behind the glass

/** A window actor, in the window group, at a place on the stage. */
function addWindow(x, y, w, h) {
  const window = new gi.Meta.WindowActor();
  Object.assign(window, { x, y, w, h });
  windowGroup.add_child(window);
  return window;
}

/** By how much each blur box has been repainted whole while `change` ran. */
function redrawnBy(a, change) {
  const before = a.blurRegions.map((actor) => actor.redraws);
  change();
  return a.blurRegions.map((actor, i) => actor.redraws - before[i]);
}

// The other cases leave Mtk.Region absent to exercise the Mutter 45 fallback.
test("one continuous blur follows all four corners, viewport scaling and the slide", () => {
  const apps = setup();
  const region = () => ({
    rects: [],
    union_rectangle(r) { this.rects.push({ ...r }); },
  });
  gi.Mtk.Region = { create: region };
  gi.Mtk.Rectangle = class { constructor(r) { Object.assign(this, r); } };
  try {
    const extension = enable();
    const a = actors(apps);
    settle();
    assert.equal(a.blurRegions.length, 1);
    const [actor] = a.blurRegions;
    assert.deepEqual([actor.x, actor.y, actor.w, actor.h],
      [a.container.x, a.container.y, a.container.w, a.container.h]);
    assert.deepEqual([...actor.effects.keys()], [WATCH_EFFECT, BLUR]);
    const watch = actor.get_effect(WATCH_EFFECT);
    let top = 300;
    let scale = 1;
    let clipped = null;
    let painted = null;
    const stageSize = { width: 3840, height: 1080 };
    Object.assign(actor, {
      get_stage: () => Object.assign(stage, stageSize),
      height: 68,
      get_transformed_position: () => [2000, top],
      get_transformed_size: () => [220, 68],
      continue_paint() { assert.ok(clipped); painted = clipped; },
    });
    const fb = {
      get_viewport_x: () => -1920 * scale,
      get_viewport_y: () => -100 * scale,
      get_viewport_width: () => stageSize.width * scale,
      get_viewport_height: () => stageSize.height * scale,
      push_region_clip(r) { assert.equal(clipped, null); clipped = r; },
      pop_clip() { assert.ok(clipped); clipped = null; },
    };
    function paint(flags = Clutter.EffectPaintFlags.ACTOR_DIRTY) {
      painted = null;
      watch.vfunc_paint_node(null, { get_framebuffer: () => fb }, flags);
      assert.equal(clipped, null, "the rest of Shell paints without the dock clip");
      assert.ok(painted);
      return painted;
    }
    for (scale of [1, 1.25, 2]) {
      const mask = paint();
      assert.equal(paint(), mask, "unchanged geometry reuses the mask");
      const w = 220 * scale, h = 68 * scale, r = 16 * scale;
      const rows = new Map();
      for (const rect of mask.rects)
        for (let j = 0; j < rect.height; j++) rows.set(rect.y + j - 200 * scale, rect);
      assert.equal(rows.size, h);
      for (let y = 0; y < h; y++) {
        const row = rows.get(y);
        const x0 = row.x - 80 * scale;
        assert.equal(2 * x0 + row.width, w, "each span is centred");
        for (let x = 0; x <= r; x++) {
          const dy = Math.max(0, r - Math.min(y + 0.5, h - y - 0.5));
          const dx = Math.max(0, r - x - 0.5);
          assert.equal(x >= x0, dx * dx + dy * dy <= r * r, "the blur reaches exactly the arc");
        }
      }
      top += 12;
      assert.equal(paint().rects[0].y, mask.rects[0].y + 12 * scale);
      top -= 12;
    }
    // A single separate sample covers both the rounded label and its
    // triangular arrow, never a rectangular patch beside the arrow.
    const tip = a.root.children.find(child => child.style_class === "macos-dock-tooltip-blur");
    assert.equal(tip.visible, false);
    world.pointer = centreOf(a.entries[3]);
    a.entries[3].emit("motion-event", motion(...world.pointer));
    settle();
    assert.equal(tip.visible, true);
    assert.equal(tip.h, a.tooltip.h + a.arrow.h);
    const tipWatch = tip.get_effect(WATCH_EFFECT);
    Object.assign(tip, {
      height: 40,
      get_transformed_position: () => [2000, 300],
      get_transformed_size: () => [100, 40],
      continue_paint() { painted = clipped; },
    });
    scale = 1;
    tipWatch.vfunc_paint_node(null, { get_framebuffer: () => fb }, Clutter.EffectPaintFlags.ACTOR_DIRTY);
    assert.equal(clipped, null);
    const tail = painted.rects.filter(r => r.y >= 230);
    assert.ok(tail.length >= 9);
    assert.ok(tail.every(r => r.x + r.width / 2 === 130 && r.width <= 20));
    assert.ok(tail.at(-1).width <= 2);
    const previous = tip.redraws;
    extension.dock.view.damageBackdrop({ x: tip.x + a.root.x, y: tip.y + a.root.y, w: 5, h: 5 });
    assert.equal(tip.redraws, previous + 1, "damage behind just the label is tracked");
    paint(Clutter.EffectPaintFlags.NONE);
    assert.equal(afterPaintHandlers(), 1);
    stage.emit("after-paint");
    assert.equal(afterPaintHandlers(), 0);
    actor.continue_paint = () => { throw new Error("interrupted paint"); };
    assert.throws(() => paint(), /interrupted paint/);
    assert.equal(clipped, null);
    settings.set_boolean("blur", false);
    assert.equal(actor.effects.size, 0);
    assert.equal(tip.visible, false);
    assert.equal(tip.effects.size, 0);
    settings.set_boolean("blur", true);
    assert.equal(tip.visible, true);
    assert.equal(actor.effects.size, 2);
    extension.disable();
    assert.deepEqual(leaks(), []);
  } finally {
    delete gi.Mtk.Region;
    delete gi.Mtk.Rectangle;
    delete stage.width;
    delete stage.height;
  }
});

test("the fallback blur is a block and two ends that cover the glass without its corners and never overlap", () => {
  const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
  assert.deepEqual(blurBoxes({ x: 802, y: 1000, w: 317, h: 60 }), [
    { x: 818, y: 1000, w: 285, h: 60 },
    { x: 802, y: 1016, w: 16, h: 28 },
    { x: 1103, y: 1016, w: 16, h: 28 },
  ]);

  const glasses = [
    { x: 802, y: 1000, w: 317, h: 60 },
    { x: 100.5, y: 20, w: 58, h: 60 }, // the narrowest dock, not on whole pixels
    { x: 0, y: 0, w: 20, h: 20 }, // less than two corners wide
    { x: 3, y: 4, w: 7, h: 9 },
    { x: 0, y: 0, w: 0, h: 0 },
  ];
  for (const glass of glasses) {
    const r = Math.min(CSS.containerRadius, Math.floor(glass.w / 2), Math.floor(glass.h / 2));
    const corners = [
      { x: glass.x, y: glass.y, w: r, h: r },
      { x: glass.x + glass.w - r, y: glass.y, w: r, h: r },
      { x: glass.x, y: glass.y + glass.h - r, w: r, h: r },
      { x: glass.x + glass.w - r, y: glass.y + glass.h - r, w: r, h: r },
    ];
    const boxes = blurBoxes(glass);
    let area = 0;
    boxes.forEach((box, i) => {
      const what = `box ${i} of ${JSON.stringify(glass)}`;
      assert.ok(box.w >= 0 && box.h >= 0, `${what} has a size`);
      assert.ok(
        box.x >= glass.x &&
          box.y >= glass.y &&
          box.x + box.w <= glass.x + glass.w &&
          box.y + box.h <= glass.y + glass.h,
        `${what} stays inside the glass`,
      );
      for (const corner of corners) assert.equal(overlap(box, corner), false, `${what} leaves the corners alone`);
      for (const other of boxes.slice(i + 1)) assert.equal(overlap(box, other), false, `${what} overlaps no other`);
      area += box.w * box.h;
    });
    assert.equal(area, glass.w * glass.h - 4 * r * r, "together they are the glass without its four corners");
  }
});

test("while the dock moves, every frame repaints the whole blur, and with the blur off nothing is repainted", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();

  // The blur is made from what is under it in the frame buffer: repainted in part, it would read the last frame's glass.
  const [cx, cy] = centreOf(a.entries[2]);
  world.pointer = [cx, cy];
  let frames = 0;
  let by = redrawnBy(a, () => {
    a.entries[2].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
    frames = settle();
  });
  assert.ok(frames > 5, "the hover is animated");
  assert.deepEqual(by, [frames, frames, frames], "every blur box is repainted whole in every frame, once");

  assert.deepEqual(
    redrawnBy(a, () => assert.equal(pump(), 0)),
    [0, 0, 0],
    "a dock that stands still repaints nothing",
  );

  settings.set_boolean("blur", false);
  by = redrawnBy(a, () => {
    world.pointer = [100, 100];
    stage.emit("captured-event", motion(100, 100));
    assert.ok(settle() > 5, "the dock still moves");
  });
  assert.deepEqual(by, [0, 0, 0], "with the blur off there is nothing to repaint");

  settings.set_boolean("blur", true);
  by = redrawnBy(a, () => {
    world.pointer = [cx, cy];
    a.entries[2].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
    frames = settle();
  });
  assert.deepEqual(by, [frames, frames, frames], "and it is repainted again once the blur is back");

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a window changing behind the glass repaints the whole blur; one that cannot reach the glass does not", () => {
  const apps = setup();
  const behind = addWindow(0, 0, 1920, 1080); // maximised: it is under the dock
  const away = addWindow(500, 0, 920, 400); // wide enough to be over the dock's columns, but at the top of the screen
  const extension = enable();
  const a = actors(apps);
  settle();
  const glass = [a.root.x + a.container.x, a.root.y + a.container.y, a.container.w, a.container.h];
  assert.ok(glass[1] > 400 && glass[0] > 500 && glass[0] + glass[2] < 1420, "the test windows are placed around the glass");

  assert.deepEqual(redrawnBy(a, () => behind.emit("damaged")), [1, 1, 1], "a window under the dock is redrawn");
  assert.deepEqual(redrawnBy(a, () => away.emit("damaged")), [0, 0, 0], "a window far above it is redrawn");

  // Moving a window damages what it leaves as well as what it covers.
  away.y = 700;
  assert.deepEqual(redrawnBy(a, () => away.emit("notify")), [1, 1, 1], "a window moves down over the dock");
  away.y = 0;
  assert.deepEqual(redrawnBy(a, () => away.emit("notify")), [1, 1, 1], "and up again: the place it leaves is damaged");
  assert.deepEqual(redrawnBy(a, () => away.emit("notify")), [0, 0, 0], "then it changes where it cannot reach the glass");

  // Windows come and go.
  let late = null;
  assert.deepEqual(
    redrawnBy(a, () => {
      late = addWindow(100, 100, 200, 200);
    }),
    [1, 1, 1],
    "a window appears: nothing is known of what it covers",
  );
  assert.deepEqual(redrawnBy(a, () => late.emit("damaged")), [0, 0, 0], "a new window is watched too");
  Object.assign(late, { x: 900, y: 900, w: 300, h: 300 });
  assert.deepEqual(redrawnBy(a, () => late.emit("damaged")), [1, 1, 1], "it has been moved over the dock");
  assert.deepEqual(
    redrawnBy(a, () => windowGroup.remove_child(late)),
    [1, 1, 1],
    "a window goes: the place it leaves is damaged",
  );
  assert.deepEqual(late.liveHandlers(), [], "a window that left the group is no longer listened to");
  late.destroy();

  // In the overview the windows are drawn elsewhere than where their actors are.
  overview.visible = true;
  overview.emit("showing");
  settle();
  assert.deepEqual(redrawnBy(a, () => away.emit("damaged")), [1, 1, 1], "in the overview any change may matter");
  overview.visible = false;
  overview.emit("hidden");
  settle();
  assert.deepEqual(redrawnBy(a, () => away.emit("damaged")), [0, 0, 0], "and out of it, only what reaches the glass");

  extension.disable();
  behind.destroy();
  away.destroy();
  assert.deepEqual(leaks(), []);
});

test("a dock that is lifted off the screen is not repainted for what happens behind it", () => {
  const apps = setup();
  settings.set_boolean("auto-hide", true);
  settings.set_boolean("reserve-space", false);
  const behind = addWindow(0, 0, 1920, 1080);
  const extension = enable();
  const a = actors(apps);
  settle(); // the glass is drawn, below the output
  assert.equal(a.root.translation_y, 160);
  assert.deepEqual(redrawnBy(a, () => extension.dock.view.damageBackdrop(null)), [0, 0, 0],
    "damage arriving at the end of a slide is ignored even before the watchers detach");
  assert.equal(a.blurRegions.every((region) => region.visible), true, "the blur is drawn, out of sight");
  assert.deepEqual(redrawnBy(a, () => behind.emit("damaged")), [0, 0, 0], "it is below the output");
  // A window that comes or goes damages somewhere that is not known: that has to be a repaint for a dock on the screen only.
  let late = null;
  assert.deepEqual(
    redrawnBy(a, () => {
      late = addWindow(100, 100, 200, 200);
    }),
    [0, 0, 0],
    "nothing under the dock is known to change, and it is not on the screen",
  );

  world.pointer = [960, 1079];
  world.pressures.at(-1).emit("trigger");
  settle();
  assert.equal(a.root.translation_y, 0);
  assert.deepEqual(redrawnBy(a, () => behind.emit("damaged")), [1, 1, 1], "revealed, it is");
  let later = null;
  assert.deepEqual(
    redrawnBy(a, () => {
      later = addWindow(100, 100, 200, 200);
    }),
    [1, 1, 1],
    "and so is a window that comes",
  );

  extension.disable();
  later.destroy();
  late.destroy();
  behind.destroy();
  assert.deepEqual(leaks(), []);
});

test("the windows are listened to only while the blur is on and the dock is on screen", () => {
  const apps = setup();
  const behind = addWindow(0, 0, 1920, 1080);
  const listening = ["child-added", "child-removed"];
  assert.deepEqual(windowGroup.liveHandlers(), []);
  const extension = enable();
  settle();
  assert.deepEqual(windowGroup.liveHandlers().sort(), listening);
  assert.deepEqual(behind.liveHandlers().sort(), ["damaged", "notify"]);

  settings.set_boolean("blur", false);
  assert.deepEqual(windowGroup.liveHandlers(), [], "no blur, nothing to repaint");
  assert.deepEqual(behind.liveHandlers(), []);
  settings.set_boolean("blur", true);
  assert.deepEqual(windowGroup.liveHandlers().sort(), listening);
  assert.deepEqual(behind.liveHandlers().sort(), ["damaged", "notify"]);

  display.fullscreen = true;
  display.emit("in-fullscreen-changed");
  assert.deepEqual(windowGroup.liveHandlers(), [], "a dock that is not on screen listens to nothing");
  assert.deepEqual(behind.liveHandlers(), []);
  display.fullscreen = false;
  display.emit("in-fullscreen-changed");
  assert.deepEqual(windowGroup.liveHandlers().sort(), listening);

  // A window that is destroyed in the group goes without a trace.
  const late = addWindow(10, 10, 100, 100);
  assert.deepEqual(late.liveHandlers().sort(), ["damaged", "notify"]);
  late.destroy();

  extension.disable();
  assert.deepEqual(windowGroup.liveHandlers(), []);
  assert.deepEqual(behind.liveHandlers(), []);
  behind.destroy();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// A blur box that Clutter paints for a redraw that is not its own

/** Run the dock's frames to the end and paint after each, as Clutter does: until nothing is queued any more. */
function settlePainting(limit = 600) {
  let frames = 0;
  for (let i = 0; i < limit; i++) {
    const ran = pump();
    if (ran > 0) frames++;
    let paints = 0;
    while (redrawQueued()) {
      paintFrame();
      assert.ok(++paints < 5, "a paint keeps asking for another one");
    }
    if (ran === 0) return frames;
  }
  throw new Error(`the dock was still asking for frames after ${limit} frames`);
}

const afterPaintHandlers = () => stage.liveHandlers().filter((signal) => signal === "after-paint").length;

test("a blur box painted for a redraw that is not its own is repainted whole, once, right after that paint", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settlePainting();
  assert.equal(afterPaintHandlers(), 0, "nothing waits while the dock stands still");

  // A redraw of a tooltip, a cursor or a window animation meets two of the boxes: Clutter paints them, in part, and no
  // redraw was queued on them. Inside the paint nothing is asked for yet: the boxes that come later in the frame would
  // take it for their own.
  let by = redrawnBy(a, () => paintFrame([a.blurRegions[0], a.blurRegions[1]], { afterPaint: false }));
  assert.deepEqual(by, [0, 0, 0], "nothing is queued from inside the paint");
  assert.equal(afterPaintHandlers(), 1, "one repaint waits for the end of the paint, however many boxes were painted");

  by = redrawnBy(a, () => stage.emit("after-paint"));
  assert.deepEqual(by, [1, 1, 1], "after it, every box is repainted whole, also the one that was not painted");
  assert.equal(afterPaintHandlers(), 0, "and the connection is gone");

  // That repaint is one frame, and in it no box is a stray in turn.
  let frames = 0;
  by = redrawnBy(a, () => {
    while (redrawQueued()) {
      paintFrame();
      assert.ok(++frames < 5, "the repair keeps asking for frames");
    }
  });
  assert.equal(frames, 1, "one frame is enough");
  assert.deepEqual(by, [0, 0, 0], "it asks for nothing more");
  assert.equal(afterPaintHandlers(), 0);

  // The same with the paint and its end in one go, for the box on its own.
  by = redrawnBy(a, () => paintFrame([a.blurRegions[2]]));
  assert.deepEqual(by, [1, 1, 1], "a box that is painted alone brings the whole blur back");
  assert.equal(settlePainting(), 0, "and the dock is quiet again");

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the frames the dock asks for are never taken for strays", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settlePainting();

  // Every frame of a hover is painted whole: a box that has a redraw queued is not a stray, so the repair adds nothing.
  const [cx, cy] = centreOf(a.entries[2]);
  world.pointer = [cx, cy];
  let frames = 0;
  let by = redrawnBy(a, () => {
    a.entries[2].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
    frames = settlePainting();
  });
  assert.ok(frames > 5, "the hover is animated");
  assert.deepEqual(by, [frames, frames, frames], "a box is repainted once for each frame, and not once more");
  assert.equal(afterPaintHandlers(), 0, "nothing waits");

  // And so is every frame of the dock moving away again.
  by = redrawnBy(a, () => {
    world.pointer = [100, 100];
    stage.emit("captured-event", motion(100, 100));
    frames = settlePainting();
  });
  assert.ok(frames > 5, "the dock settles back");
  assert.deepEqual(by, [frames, frames, frames]);
  assert.equal(afterPaintHandlers(), 0);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("each box is watched in front of its blur, only while the blur is on", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  for (const region of a.blurRegions)
    assert.deepEqual([...region.effects.keys()], [WATCH_EFFECT, BLUR], "the watch is first: its paint goes on to the blur");
  assert.equal(a.container.get_effect(WATCH_EFFECT), null, "the glass is not watched");
  assert.equal(a.arrow.get_effect(WATCH_EFFECT), null, "neither is the arrow");

  settings.set_boolean("blur", false);
  for (const region of a.blurRegions) assert.deepEqual([...region.effects.keys()], [], "no blur, nothing to watch");
  settings.set_boolean("blur", true);
  for (const region of a.blurRegions)
    assert.deepEqual([...region.effects.keys()], [WATCH_EFFECT, BLUR], "and both are back, in the same order");
  settings.set_boolean("blur", true);
  for (const region of a.blurRegions) assert.equal(region.effects.size, 2, "switching it on twice adds nothing");

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a repaint that waits when the blur is turned off, or the dock is disabled, leaves nothing behind", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settlePainting();

  paintFrame([a.blurRegions[0]], { afterPaint: false });
  assert.equal(afterPaintHandlers(), 1);
  settings.set_boolean("blur", false);
  assert.deepEqual(
    redrawnBy(a, () => stage.emit("after-paint")),
    [0, 0, 0],
    "with the blur off the boxes are not repainted",
  );
  assert.equal(afterPaintHandlers(), 0, "the connection was used up all the same");
  settings.set_boolean("blur", true);
  settlePainting();

  // Disabled with a repaint waiting: nothing is left connected to the stage.
  paintFrame([a.blurRegions[1]], { afterPaint: false });
  assert.equal(afterPaintHandlers(), 1);
  extension.disable();
  assert.equal(afterPaintHandlers(), 0, "a disabled dock does not wait for the stage");
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// The frame ticker and the stage

test("a frame ticker runs only while its actor is mapped, and picks up again by itself while frames are wanted", () => {
  const actor = new gi.St.Widget();
  let delivered = 0;
  const ticker = new FrameTicker(actor, () => ++delivered > 0);
  const before = world.timelines.length;

  ticker.start();
  assert.equal(world.timelines.length, before, "an actor that is not on the stage gets no timeline");

  uiGroup.add_child(actor);
  assert.equal(ticker.running, true, "it starts by itself when the actor is mapped");
  assert.equal(pump(), 1);
  assert.equal(delivered, 1);

  actor.hide();
  assert.equal(ticker.running, false, "hiding the actor pauses it");
  ticker.start();
  assert.equal(ticker.running, false, "an attached but hidden actor must also wait");
  assert.equal(pump(), 0);
  actor.show();
  assert.equal(ticker.running, true, "showing the actor starts it again");

  setStageMapped(false);
  assert.equal(ticker.running, false, "so does a stage that is not shown");
  setStageMapped(true);
  assert.equal(ticker.running, true);

  uiGroup.remove_child(actor);
  assert.deepEqual(world.warnings, [], "no timeline was playing as the actor left the stage");
  assert.equal(ticker.running, false);
  uiGroup.add_child(actor);
  assert.equal(ticker.running, true, "it plays again when the actor is back");

  ticker.stop();
  assert.equal(ticker.running, false);
  actor.hide();
  actor.show();
  assert.equal(ticker.running, false, "nothing starts it once frames are no longer wanted");
  assert.deepEqual(actor.liveHandlers(), []);

  uiGroup.remove_child(actor);
  actor.destroy();
  assert.deepEqual(leaks(), []);
});

test("the shell's crossing events while the dock is taken off the stage leave no timeline playing", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const [cx, cy] = centreOf(a.entries[2]);
  world.pointer = [cx, cy];

  // Clutter unmaps the children of an actor before the actor itself, and the pointer leaves them as that happens: the event
  // reaches the dock while its root still says it is mapped, and asks for frames. The root is unmapped an instant later and
  // detached after that; Mutter logs a warning for a timeline that is playing when its actor is detached.
  let crossings = 0;
  a.container.connect("notify::mapped", () => {
    if (a.container.mapped) return;
    crossings++;
    a.container.emit("leave-event", new Event(Clutter.EventType.LEAVE, cx, cy));
    assert.equal(a.root.mapped, true, "the root is still mapped as its child's crossing event arrives");
  });

  overview.visible = true;
  overview.emit("showing");
  assert.equal(crossings, 1, "the dock left the desktop");
  assert.deepEqual(world.warnings, [], "no timeline was playing as the dock left the desktop for the overview");
  settle();
  assert.equal(a.root.parent, layoutManager.overviewGroup);

  overview.visible = false;
  overview.emit("hidden");
  assert.equal(crossings, 2, "the dock left the overview");
  assert.deepEqual(world.warnings, [], "nor as it came back");
  settle();
  assert.deepEqual(world.warnings, []);

  extension.disable();
  assert.equal(crossings, 3, "the dock was taken off the stage for good");
  assert.deepEqual(world.warnings, [], "nor as the extension took it away");
  assert.equal(running(), false);
  assert.deepEqual(leaks(), []);
});

test("a mapped flag alone cannot start an animation on a detached dock", () => {
  const actor = new gi.St.Widget();
  const ticker = new FrameTicker(actor, () => false);
  actor._mapped = true; // A crossing event arrives before the unmap notification.
  ticker.start();
  assert.equal(ticker.running, false);
  assert.deepEqual(world.warnings, []);
  actor._unmap();
  uiGroup.add_child(actor);
  assert.equal(ticker.running, true);
  pump();
  assert.equal(ticker.running, false);
  uiGroup.remove_child(actor);
  actor.destroy();
  assert.deepEqual(leaks(), []);
});

test("a frame ticker waits for an actor to join the stage", () => {
  const actor = new gi.St.Widget();
  const ticker = new FrameTicker(actor, () => false);
  const before = world.timelines.length;
  ticker.start();
  assert.equal(world.timelines.length, before, "detached actors start no timeline");
  uiGroup.add_child(actor);
  ticker.start();
  assert.equal(world.timelines.length, before + 1);
  pump();
  assert.equal(ticker.running, false);
  uiGroup.remove_child(actor);
  actor.destroy();
  assert.deepEqual(leaks(), []);
});

test("Arch can enable the dock without Ubuntu Dock's settings schema", () => {
  const apps = setup();
  world.ubuntuSchemaAvailable = false;
  const extension = enable();
  settle();
  assert.ok(actors(apps).root.visible);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("every setting acts as soon as it changes", () => {
  const apps = setup();
  const extension = enable();
  let a = actors(apps);
  settle();

  // blur
  for (const actor of a.blurRegions) assert.equal(actor.get_effect(BLUR).radius, 26);
  assert.equal(a.arrow.get_effect(BLUR), null);
  assert.equal(a.container.get_effect(BLUR), null, "the rounded glass has no square blur effect");
  assert.equal(a.blurRegions.length, 3);
  assert.deepEqual(a.blurRegions.map(actor => [actor.x, actor.y, actor.w, actor.h]), [
    [a.container.x + 16, a.container.y, a.container.w - 32, a.container.h],
    [a.container.x, a.container.y + 16, 16, a.container.h - 32],
    [a.container.x + a.container.w - 16, a.container.y + 16, 16, a.container.h - 32],
  ], "the blur is a block with an end on each side: within the rounded edge, without a rectangular corner");
  settings.set_boolean("blur", false);
  for (const actor of a.blurRegions) assert.equal(actor.get_effect(BLUR), null);
  settings.set_boolean("blur", true);
  for (const actor of a.blurRegions) assert.equal(actor.get_effect(BLUR).radius, 26);
  assert.equal(a.arrow.get_effect(BLUR), null);

  // the strip kept clear of windows
  const strut = a.strut;
  settings.set_boolean("reserve-space", false);
  assert.equal(layoutManager.chrome.size, 2);
  assert.equal(strut._destroyed, true);
  settings.set_boolean("reserve-space", true);
  assert.equal(layoutManager.chrome.size, 3);
  assert.deepEqual([...layoutManager.chrome.values()].map((p) => p.affectsStruts), [false, false, true]);

  // the Bin, and the file monitor behind its icon
  assert.equal(world.fileMonitors.length, 1);
  const bin = a.bin;
  settings.set_boolean("show-bin", false);
  assert.equal(world.fileMonitors[0].cancelled, true, "the Bin is no longer watched");
  assert.equal(world.idle.size, 1, "the list is rebuilt when idle");
  runIdle();
  assert.equal(bin._destroyed, true);
  assert.equal(a.divider._destroyed, true);
  a = actors(apps);
  assert.equal(a.bin, null);
  assert.equal(a.divider, null);
  settle();
  settings.set_boolean("show-bin", true);
  runIdle();
  assert.equal(world.fileMonitors.length, 2);
  assert.equal(world.fileMonitors[1].cancelled, false);
  a = actors(apps);
  assert.ok(a.bin && a.divider, "the Bin and its divider are back");
  settle();

  // the Show Apps button
  settings.set_boolean("show-apps-button", false);
  runIdle();
  a = actors(apps);
  assert.equal(a.showApps, null);
  settings.set_boolean("show-apps-button", true);
  runIdle();
  assert.ok(actors(apps).showApps);

  // running apps that are not pinned
  const calculator = apps.calculator.iconActor;
  settings.set_boolean("show-running-apps", false);
  runIdle();
  assert.equal(calculator._destroyed, true);
  settings.set_boolean("show-running-apps", true);
  runIdle();
  assert.ok(apps.calculator.iconActor && !apps.calculator.iconActor._destroyed);

  settle();
  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// What is listed

test("apps coming and going rebuild the list once, and the icons that stay stay", () => {
  const apps = setup();
  const extension = enable();
  settle();
  const before = {
    files: apps.files.iconActor,
    firefox: apps.firefox.iconActor,
    calculator: apps.calculator.iconActor,
  };
  const editor = new FakeApp("gedit.desktop", "Text Editor", { running: true });
  favourites.known.push(editor);
  appSystem.running = [...appSystem.running, editor];
  appSystem.emit("app-state-changed", editor);
  appSystem.emit("app-state-changed", editor);
  appSystem.emit("installed-changed");
  favourites.emit("changed");
  assert.equal(world.idle.size, 1, "four changes, one rebuild");
  runIdle();
  assert.ok(editor.iconActor && !editor.iconActor._destroyed);
  assert.equal(apps.files.iconActor, before.files, "Files keeps its icon");
  assert.equal(apps.files.iconSizes.length, 1, "and did not make a new one");

  // Calculator is closed; Files is no longer running but stays, without its dot.
  apps.calculator.running = false;
  apps.files.running = false;
  appSystem.running = [apps.firefox, editor];
  appSystem.emit("app-state-changed", apps.calculator);
  runIdle();
  assert.equal(before.calculator._destroyed, true);
  const a = actors(apps);
  assert.equal(a.dotOf(a.entries[1]), null, "Files has lost its dot");
  assert.ok(a.dotOf(a.entries[3]), "Firefox has its dot");

  // The model follows: what is drawn is still what the model says for the new list.
  const entries = [
    { label: "Show Apps", kind: "icon", running: false },
    { label: "Files", kind: "icon", running: false },
    { label: "Terminal", kind: "icon", running: false },
    { label: "Firefox", kind: "icon", running: true },
    { label: "Text Editor", kind: "icon", running: true },
    { label: "Bin", kind: "bin", running: false },
  ];
  const state = mirror(entries);
  a.entries[4] = editor.iconActor;
  settleChecked(a, state);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("an unavailable trash backend leaves the Bin usable and the dock reversible", () => {
  const apps = setup();
  const createFile = gi.Gio.File.new_for_uri;
  const warn = console.warn;
  const warnings = [];
  console.warn = message => warnings.push(message);
  let extension;
  try {
    gi.Gio.File.new_for_uri = (uri) => {
      const file = createFile(uri);
      file.monitor_directory = () => {
        throw new gi.GLib.Error(gi.Gio.IOErrorEnum, 15, "Operation not supported");
      };
      return file;
    };
    extension = enable();
  } finally {
    gi.Gio.File.new_for_uri = createFile;
    console.warn = warn;
  }
  settle();
  const a = actors(apps);
  assert.ok(a.bin.visible && a.showApps.visible);
  assert.equal(world.pendingQueries.length, 0);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /monitor the Bin/);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a completed but superseded trash query cannot overwrite the latest count", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  const old = world.pendingQueries.shift();
  world.fileMonitors[0].emit("changed");
  world.trashCount = 2;
  completeQueries();
  // Simulate a result that had already completed when cancel() was called.
  world.trashCount = 0;
  old.callback(old.file, { cancellable: { cancelled: false } });
  assert.equal(a.bin.gicon.names[0], "user-trash-full");
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the Bin's icon follows the trash, and a newer question replaces an older one", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  assert.equal(world.pendingQueries.length, 1, "the Bin is asked about when it starts to be watched");
  assert.deepEqual(a.bin.gicon.names, ["user-trash", "user-trash-symbolic"]);

  world.trashCount = 3;
  completeQueries();
  assert.deepEqual(a.bin.gicon.names, ["user-trash-full", "user-trash", "user-trash-symbolic"]);

  world.trashCount = 0;
  const monitor = world.fileMonitors[0];
  monitor.emit("changed");
  monitor.emit("changed");
  assert.equal(world.pendingQueries.length, 2);
  assert.equal(world.pendingQueries[0].cancellable.cancelled, true, "the older question is cancelled");
  completeQueries();
  assert.deepEqual(a.bin.gicon.names, ["user-trash", "user-trash-symbolic"]);
  assert.deepEqual(world.errors, [], "a cancelled question is not an error");

  extension.disable();
  completeQueries();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// Clicks

test("a click is a press and a release on the same item with the same button", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const at = a.entries.map(centreOf);

  assert.equal(press(a.entries[1], at[1]), true, "a press on the dock never reaches the windows behind it");
  assert.equal(release(a.entries[1], at[1]), true);
  assert.deepEqual(apps.files.calls, [["activate"]], "a click launches or raises the app");

  click(a.entries[3], at[3]);
  assert.deepEqual(apps.firefox.calls, [["activate"]]);

  press(a.entries[2], at[2]);
  release(a.entries[4], at[4]);
  assert.deepEqual(apps.terminal.calls, [], "pressed on one item, released on another");
  assert.deepEqual(apps.calculator.calls, []);

  press(a.entries[2], at[2], Clutter.BUTTON_PRIMARY);
  release(a.entries[2], at[2], Clutter.BUTTON_SECONDARY);
  assert.deepEqual(apps.terminal.calls, [], "pressed with one button, released with another");

  release(a.entries[2], at[2]);
  assert.deepEqual(apps.terminal.calls, [], "a release with no press");

  click(a.entries[0], at[0]);
  assert.equal(overview.showAppsCalls, 1, "Show Apps opens the app grid");

  click(a.entries[2], at[2], Clutter.BUTTON_MIDDLE);
  assert.deepEqual(apps.terminal.calls, [["open_new_window", -1]], "a middle click opens a new window");
  apps.terminal.canOpenNewWindow = false;
  click(a.entries[2], at[2], Clutter.BUTTON_MIDDLE);
  assert.equal(apps.terminal.calls.length, 1, "unless the app cannot");

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a click on the hovered, magnified dock lands on the item that is drawn under the pointer", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  const state = mirror();
  settleChecked(a, state);

  const [cx, cy] = centreOf(a.entries[3]);
  world.pointer = [cx, cy];
  a.entries[3].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  settleChecked(a, state);
  // The icon next to it has grown towards the pointer; the pointer is still on Firefox.
  click(a.entries[3], centreOf(a.entries[3]));
  assert.deepEqual(apps.firefox.calls, [["activate"]]);
  assert.deepEqual(apps.calculator.calls, []);
  // A click on the magnified neighbour's own centre is a click on the neighbour.
  const [nx, ny] = centreOf(a.entries[4]);
  world.pointer = [nx, ny];
  stage.emit("captured-event", motion(nx, ny));
  settleChecked(a, state);
  click(a.entries[4], centreOf(a.entries[4]));
  assert.deepEqual(apps.calculator.calls, [["activate"]]);

  world.pointer = [100, 100];
  stage.emit("captured-event", motion(100, 100));
  settleChecked(a, state);
  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("a press whose release never came cannot complete a later click", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const at = centreOf(a.entries[1]);

  press(a.entries[1], at);
  // The pointer moves about the dock and ends off it; a frame finds nothing hovered.
  world.pointer = [100, 100];
  a.container.emit("motion-event", motion(100, 100));
  assert.ok(running());
  settle();
  release(a.entries[1], at);
  assert.deepEqual(apps.files.calls, []);

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("the Bin opens in the file manager, and a failure is reported, not swallowed", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const at = centreOf(a.bin);

  click(a.bin, at);
  assert.equal(world.launches.length, 1);
  assert.equal(world.launches[0].uri, "trash:///");
  assert.deepEqual(world.launches[0].context, { timestamp: 12345, workspace: -1 });
  finishLaunch(0);
  assert.deepEqual(world.errors, []);

  click(a.bin, at);
  finishLaunch(1, "no application can open this");
  assert.equal(world.errors.length, 1);
  assert.match(world.errors[0], /could not open the Bin/);
  world.errors = [];

  extension.disable();
  assert.deepEqual(leaks(), []);
});

// ---------------------------------------------------------------------------------------------
// The context menu

test("right click: the menu opens above the icon, its actions work, and closing it wakes the dock", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  const at = a.entries.map(centreOf);
  const manager = world.popupManagers[0];

  click(a.entries[2], at[2], Clutter.BUTTON_SECONDARY);
  assert.equal(manager.menus.size, 1);
  const menu = [...manager.menus][0];
  assert.equal(menu.isOpen, true);
  assert.equal(menu.source, a.entries[2], "the menu comes out of the icon it was asked on");
  assert.equal(menu.arrowSide, 2, "above the icon: the arrow is on the bottom side");
  assert.equal(uiGroup.children.includes(menu.actor), true);
  const labels = menu.items.map((item) => item.label ?? "---");
  assert.deepEqual(labels, ["New Window", "Action new-window", "---", "Unpin from Dock"]);
  assert.equal(running(), false, "opening the menu needs no frames");

  // Choosing "New Window".
  menu.items[0].emit("activate");
  assert.deepEqual(apps.terminal.calls, [["open_new_window", -1]]);
  menu.items[1].emit("activate");
  assert.deepEqual(apps.terminal.calls[1], ["launch_action", "new-window", 12345, -1]);

  // The menu goes away without a choice: the dock looks at the pointer again.
  const starts = timelineStarts();
  menu.close();
  assert.equal(timelineStarts(), starts + 1);
  settle();

  // Unpinning rebuilds the list.
  click(a.entries[2], at[2], Clutter.BUTTON_SECONDARY);
  const second = [...manager.menus].at(-1);
  assert.notEqual(second, menu, "a new menu");
  assert.equal(menu.destroyed, true, "the old one is gone");
  second.items.at(-1).emit("activate");
  assert.equal(favourites.isFavorite(apps.terminal.get_id()), false);
  runIdle();
  assert.equal(a.entries[2]._destroyed, true, "Terminal is neither pinned nor running, so it has left the dock");
  second.close();
  settle();

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("right click on a running app, a window-backed app, the Bin and Show Apps", () => {
  const apps = setup();
  apps.calculator.desktop = false;
  const extension = enable();
  const a = actors(apps);
  settle();
  const manager = world.popupManagers[0];
  /** Right-click an icon; the labels of the menu it opens ("---" for a separator), or null if no menu opened. */
  const rightClick = (actor) => {
    const before = [...manager.menus];
    click(actor, centreOf(actor), Clutter.BUTTON_SECONDARY);
    const opened = [...manager.menus].find((menu) => !before.includes(menu));
    return opened ? opened.items.map((item) => item.label ?? "---") : null;
  };

  assert.deepEqual(rightClick(a.entries[1]), ["New Window", "---", "Unpin from Dock", "---", "Quit"]);
  assert.deepEqual(rightClick(a.entries[4]), ["New Window", "---", "Quit"], "no desktop file: nothing to pin");
  assert.deepEqual(rightClick(a.showApps), null, "Show Apps has no menu");
  assert.deepEqual(rightClick(a.bin), ["Open Bin"]);

  const menu = [...manager.menus].at(-1);
  menu.items[0].emit("activate");
  assert.equal(world.launches.at(-1).uri, "trash:///");

  extension.disable();
  assert.deepEqual(leaks(), []);
});

test("disable while a menu is open, a rebuild is queued and the Bin is being asked about", () => {
  const apps = setup();
  const extension = enable();
  const a = actors(apps);
  settle();
  click(a.entries[1], centreOf(a.entries[1]), Clutter.BUTTON_SECONDARY);
  favourites.emit("changed");
  const [cx, cy] = centreOf(a.entries[3]);
  world.pointer = [cx, cy];
  a.entries[3].emit("enter-event", new Event(Clutter.EventType.ENTER, cx, cy));
  pump();
  assert.ok(world.idle.size > 0 && world.pendingQueries.length > 0 && running());
  const starts = timelineStarts();

  extension.disable();
  assert.equal(timelineStarts(), starts, "closing the menu on the way out does not ask for a frame");
  assert.deepEqual(leaks(), []);
  // What may still arrive after disable does nothing.
  assert.equal(runIdle(), 0);
  completeQueries();
  assert.equal(pump(), 0);
  assert.deepEqual(world.errors, []);
});

// ---------------------------------------------------------------------------------------------
// Preferences

test("preferences: every setting has a bound control", async () => {
  const { default: Preferences } = await import(dist("prefs.js"));
  const preferences = new Preferences({ uuid: UUID });
  const window = new shell.Emitter();
  window.pages = [];
  window.add = (page) => window.pages.push(page);

  await preferences.fillPreferencesWindow(window);
  const bound = settings.bindings.map((binding) => binding.key).sort();
  assert.deepEqual(bound, [...settings.schema.keys()].sort(), "each key of the schema has exactly one control");
  for (const binding of settings.bindings) {
    assert.equal(binding.property, binding.key === "show-apps-icon-path" ? "text" : "active");
    assert.ok(binding.object.props.title.length > 0);
  }
  assert.equal(window.pages.length, 1);
  assert.deepEqual(window.pages[0].groups.map((group) => group.props.title), ["Contents", "Screen", "Look and motion"]);

  window.emit("close-request");
  assert.equal(preferences.settings, null);
});

// ---------------------------------------------------------------------------------------------
// The files as they are

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : path.endsWith(".ts") ? [path] : [];
  });
const read = (path) => readFileSync(resolve(project, path), "utf8");
const shellSide = () => sourceFiles(resolve(project, "src")).filter((path) => !path.endsWith("prefs.ts"));

test("the schema, the preferences and the code agree on the keys", () => {
  const schemaId = metadata["settings-schema"];
  const schemaPath = `/${schemaId.split(".").join("/")}/`;
  const xml = read(`schemas/${schemaId}.gschema.xml`);
  const schemaKeys = [...xml.matchAll(/<key name="([^"]+)"/g)].map((m) => m[1]).sort();
  const prefsKeys = [...read("src/prefs.ts").matchAll(/key: "([^"]+)"/g)].map((m) => m[1]);
  prefsKeys.push(...[...read("src/prefs.ts").matchAll(/settings\.bind\("([^"]+)"/g)].map((m) => m[1]));
  prefsKeys.sort();
  const code = shellSide().map((path) => readFileSync(path, "utf8")).join("\n");
  const readKeys = [...new Set([...code.matchAll(/get_(?:boolean|string)\("([^"]+)"\)/g)]
    .map((m) => m[1]).filter((key) => key !== "require-pressure-to-show"))].sort();
  assert.ok(code.includes('ubuntuSettings?.get_boolean("require-pressure-to-show")'),
    "the external setting belongs to Ubuntu Dock's schema");
  const watchedKeys = [...new Set([...code.matchAll(/"changed::([^"]+)"/g)].map((m) => m[1]))].sort();

  assert.deepEqual(prefsKeys, schemaKeys, "preferences vs schema");
  assert.deepEqual(readKeys, schemaKeys, "the code reads every key, and no other");
  assert.deepEqual(watchedKeys, schemaKeys, "and acts on a change of every key");
  assert.ok(xml.includes(`<schema id="${schemaId}"`), "schema id comes from metadata");
  assert.ok(xml.includes(`path="${schemaPath}"`), "schema path comes from metadata");
});

test("metadata.json provides the extension identity and supported shell versions", () => {
  assert.equal(metadata.uuid, UUID);
  assert.ok(Array.isArray(metadata["shell-version"]));
  assert.ok(metadata["shell-version"].length > 0);
  assert.ok(metadata["shell-version"].every((version) => typeof version === "string"));
  for (const field of ["name", "description", "url", "version"]) assert.ok(metadata[field], field);
  const version = JSON.parse(read("package.json")).version;
  const lock = JSON.parse(read("package-lock.json"));
  assert.ok(Number.isInteger(metadata.version) && metadata.version > 0);
  assert.match(metadata["version-name"], /^\d+\.\d+\.\d+$/);
  assert.equal(metadata["version-name"], version);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[""].version, version);
});

test("the stylesheet and the code use the same classes", () => {
  const css = read("stylesheet.css");
  const code = shellSide().map((path) => readFileSync(path, "utf8")).join("\n");
  const used = new Set([...code.matchAll(/style_class: "([^"]+)"/g)].map((m) => m[1]));
  const styled = new Set([...css.matchAll(/^\.([a-z-]+)\s*[,\{]/gm)].map((m) => m[1]));
  // The triangular arrow is drawn with Cairo; the dot uses a styled St.Widget.
  const drawn = new Set(["macos-dock-tooltip-arrow"]);

  for (const cls of used) assert.ok(styled.has(cls) || drawn.has(cls), `${cls} is used but has no rule`);
  for (const cls of styled) assert.ok(used.has(cls), `${cls} has a rule but nothing uses it`);
});

test("the shell side and the preferences side keep to their own libraries, and nothing is polled", () => {
  const SHELL_ONLY = ["Clutter", "Meta", "Shell", "St"];
  const PREFS_ONLY = ["Adw", "Gdk", "Gtk"];
  for (const path of shellSide()) {
    const code = readFileSync(path, "utf8");
    for (const lib of PREFS_ONLY) assert.ok(!code.includes(`gi://${lib}`), `${path} imports ${lib} into the shell`);
    assert.ok(!/imports\.(gi|ui|misc)/.test(code), `${path} uses the legacy importer`);
    assert.ok(!/\b(Mainloop|setTimeout|setInterval)/.test(code), `${path} polls`);
  }
  const prefs = read("src/prefs.ts");
  for (const lib of SHELL_ONLY) assert.ok(!prefs.includes(`gi://${lib}`), `prefs.ts imports ${lib}`);
  assert.ok(!/imports\.(gi|ui|misc)/.test(prefs));

  for (const path of sourceFiles(resolve(project, "src"))) {
    if (path.endsWith("signalManager.ts")) continue;
    const code = readFileSync(path, "utf8");
    assert.doesNotMatch(code, /(?<!signals)\.connect\(/, `${path} connects a signal outside SignalManager`);
  }
});

// ---------------------------------------------------------------------------------------------

let failed = 0;
const log = console.log;
for (const { name, body } of tests) {
  if (only && !name.includes(only)) continue;
  resetWorld();
  const consoleError = console.error;
  console.error = (...args) => world.errors.push(args.map(String).join(" "));
  try {
    await body();
    log(`ok    ${name}`);
  } catch (error) {
    failed++;
    log(`FAIL  ${name}\n${String(error.stack ?? error).replace(/^/gm, "      ")}`);
  } finally {
    console.error = consoleError;
  }
}
log(failed === 0 ? "\nall passed" : `\n${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
