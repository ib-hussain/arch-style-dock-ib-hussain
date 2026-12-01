'use strict';
// Records production-mockup.html in headless Chromium: the numbers the extension is tested against.
//
//   node tests/reference/record.cjs --html <production-mockup.html> --out <directory> [--only <name>[,<name>...]]
//
// Writes dyn-<name>.json for each pointer path below and settled.json (the page at rest and with the pointer parked on
// each icon, with a 1px hit map of every state). Check a new recording against the model with
//
//   node tests/replay.mjs <directory>/dyn-*.json
//   node tests/settled.mjs <directory>/settled.json
//
// Needs Playwright with Chromium (npm install --no-save playwright && npx playwright install chromium). The page's
// pictures are replaced by generated squares, so nothing is fetched from the network. The scripted pointer positions
// assume the page at 1920x1080 and a device pixel ratio of 1, as the page is laid out in the recordings that ship.

const fs = require('fs');
const path = require('path');
const { configure, dataDir, openPage, drive, sleep, geometry } = require('./harness.cjs');

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const html = opt('--html');
const out = opt('--out');
if (!html || !out) {
  console.error('usage: node tests/reference/record.cjs --html <production-mockup.html> --out <directory> [--only <name>[,<name>...]]');
  process.exit(2);
}
if (!fs.existsSync(html)) {
  console.error(`there is no page at ${html}`);
  process.exit(2);
}
configure({ html, out });
const only = (opt('--only') || '').split(',').filter(Boolean);

const centres = (g) => g.img.map((i) => i.rect[0] + i.rect[2] / 2);

// Pointer paths. Each returns where the pointer starts, what it does, and how long to keep recording afterwards.
const PATHS = {
  // enter icon 4 from above, hold, leave upwards
  'enter-hold-leave': (g) => {
    const c = centres(g);
    return { from: [c[4], 700], segments: [{ to: [c[4], 1034], ms: 350, ease: 'smooth' }, { hold: 1300 }, { to: [c[4], 700], ms: 350, ease: 'smooth' }], tail: 900 };
  },
  // hop between adjacent icons quickly
  'hop-adjacent': (g) => {
    const c = centres(g);
    return { from: [c[4], 700], segments: [{ to: [c[4], 1034], ms: 300 }, { hold: 700 }, { to: [c[5], 1034], ms: 120 }, { hold: 900 }, { to: [c[5], 700], ms: 300 }], tail: 800 };
  },
  // slow sweep across the full dock and a fast return
  'sweep-slow': () => ({ from: [530, 1034], segments: [{ to: [1390, 1034], ms: 5000 }, { hold: 800 }, { to: [530, 1034], ms: 1500 }], tail: 900 }),
  'sweep-fast': () => ({ from: [530, 1034], segments: [{ to: [1390, 1034], ms: 500 }, { to: [530, 1034], ms: 500 }], tail: 900 }),
  // the bin: its picture, then its padding, then back to the icon before it
  'bin-hover': (g) => {
    const c = centres(g);
    return { from: [c[14], 700], segments: [{ to: [c[14], 1034], ms: 300 }, { hold: 900 }, { to: [1290, 1034], ms: 150 }, { hold: 900 }, { to: [1272, 1034], ms: 150 }, { hold: 700 }, { to: [1272, 700], ms: 300 }], tail: 800 };
  },
  // the dot under icon 0: the pointer moves down onto it, then back up
  'dot-quirk': (g) => {
    const c = centres(g);
    return { from: [c[0], 700], segments: [{ to: [c[0], 1034], ms: 300 }, { hold: 800 }, { to: [c[0], 1062], ms: 100 }, { hold: 1000 }, { to: [c[0], 1034], ms: 100 }, { hold: 800 }, { to: [c[0], 700], ms: 300 }], tail: 800 };
  },
  // the pointer parked on the bottom 1-2px strip of an icon: is there a hover feedback loop?
  'stationary-bottom': (g) => {
    const c = centres(g);
    return { from: [c[6], 700], segments: [{ to: [c[6], 1058], ms: 40 }, { hold: 2500 }], tail: 200 };
  },
  // settle first (margins done), then slide down onto the bottom strip and park there
  'settled-then-bottom': (g) => {
    const c = centres(g);
    return { from: [c[6], 700], segments: [{ to: [c[6], 1034], ms: 300 }, { hold: 900 }, { to: [c[6], 1058], ms: 40 }, { hold: 2500 }], tail: 200 };
  },
  // the same, parking in the dead band below the li
  'settled-then-band': (g) => {
    const c = centres(g);
    return { from: [c[6], 700], segments: [{ to: [c[6], 1034], ms: 300 }, { hold: 900 }, { to: [c[6], 1063], ms: 40 }, { hold: 1500 }, { to: [c[6], 1034], ms: 40 }, { hold: 1200 }], tail: 200 };
  },
  // slowly rise out of the top of a magnified icon
  'rise-out-top': (g) => {
    const c = centres(g);
    return { from: [c[6], 1034], segments: [{ hold: 800 }, { to: [c[6], 950], ms: 2000 }], tail: 800 };
  },
  // glide through the gap between two icons at the dead band (container padding, y=1003)
  'container-band': (g) => {
    const c = centres(g);
    return { from: [c[3], 1034], segments: [{ hold: 600 }, { to: [c[3], 1003], ms: 100 }, { hold: 700 }, { to: [c[7], 1003], ms: 800 }, { hold: 700 }, { to: [c[7], 1034], ms: 100 }, { hold: 700 }], tail: 400 };
  },
};

async function recordMoving(name, build) {
  const { browser, page } = await openPage();
  try {
    const g = await geometry(page);
    await page.mouse.move(20, 20);
    await sleep(400);
    await page.evaluate(() => window.__start());
    await sleep(150);
    const script = build(g);
    const trace = await drive(page, script.from, script.segments);
    await sleep(script.tail || 600);
    await page.evaluate(() => window.__stop());
    const dump = await page.evaluate(() => window.__dump());
    fs.writeFileSync(path.join(dataDir(), `dyn-${name}.json`), JSON.stringify({ name, geometry: g, trace, ...dump }));
    console.log(`dyn-${name}: ${dump.frames.length} frames, ${dump.events.length} events, ${dump.anims.length} transitions`);
  } finally {
    await browser.close();
  }
}

// The page once everything has finished moving: the pointer parked on each icon's centre, and at rest. Every computed
// value, and the topmost element at every pixel of the region around the dock.
const X0 = 520, X1 = 1400, Y0 = 920, Y1 = 1076, STEP = 1, OFF = 0.25;

async function recordSettled() {
  const { browser, page } = await openPage();
  try {
    const g = await geometry(page);
    const cx = centres(g);
    const cy = 1034;
    const result = { geometry: g, scan: { X0, X1, Y0, Y1, STEP, OFF }, states: {} };

    await page.mouse.move(20, 20);
    await sleep(500);
    await page.evaluate(() => window.__start());
    await sleep(200);
    result.states.rest = { snap: await page.evaluate(() => window.__snap()), rows: await page.evaluate((a) => window.__scan(...a), [X0, X1, Y0, Y1, STEP, OFF]) };

    for (let i = 0; i < cx.length; i++) {
      await page.mouse.move(cx[i], cy);
      await sleep(1000);
      const snap = await page.evaluate(() => window.__snap());
      const rows = await page.evaluate((a) => window.__scan(...a), [X0, X1, Y0, Y1, STEP, OFF]);
      result.states[i] = { snap, rows, pointer: [cx[i], cy] };
      await page.mouse.move(20, 20);
      await sleep(800);
      console.log(`settled: pointer on icon ${i}`);
    }
    await page.evaluate(() => window.__stop());
    fs.writeFileSync(path.join(dataDir(), 'settled.json'), JSON.stringify(result));
    console.log('settled.json written');
  } finally {
    await browser.close();
  }
}

(async () => {
  const wanted = (name) => only.length === 0 || only.includes(name);
  const unknown = only.filter((name) => name !== 'settled' && !(name in PATHS));
  if (unknown.length > 0) {
    console.error(`unknown recording(s): ${unknown.join(', ')}. Known: ${[...Object.keys(PATHS), 'settled'].join(', ')}`);
    process.exit(2);
  }
  for (const [name, build] of Object.entries(PATHS)) {
    if (wanted(name)) await recordMoving(name, build);
  }
  if (wanted('settled')) await recordSettled();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
