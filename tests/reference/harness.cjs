'use strict';
// Ground-truth harness: drives production-mockup.html in headless Chromium and records computed styles, rects, DOM events and
// CSS-transition internals. Nothing here is part of the extension: it produces the reference numbers that
// tests/replay.mjs and tests/settled.mjs compare the dock's model with. Needs Playwright (see tests/README.md).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');

let HTML = null;
let DATA = null;

/** Where the page is and where the recordings go. Call this before anything else. */
function configure({ html, out }) {
  HTML = path.resolve(html);
  DATA = path.resolve(out);
  fs.mkdirSync(DATA, { recursive: true });
}

// ---- tiny PNG encoder (solid rounded square), so no external image is ever fetched ----------------
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function hsl(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}
function makePng(size, hue) {
  const [r, g, b] = hsl(hue, 0.65, 0.55);
  const rad = size * 0.22;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const cx = Math.min(Math.max(x + 0.5, rad), size - rad);
      const cy = Math.min(Math.max(y + 0.5, rad), size - rad);
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      const a = Math.max(0, Math.min(1, rad - d + 0.5));
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = Math.round(a * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- page-side recorder ----------------------------------------------------------------------------
const RECORDER = `(() => {
  const lis = [...document.querySelectorAll('.dock-container > li')];
  const imgs = lis.map(l => l.querySelector('img'));
  const names = lis.map(l => l.querySelector('.name'));
  const dock = document.querySelector('.dock');
  const cont = document.querySelector('.dock-container');
  const R = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
  const M = (s) => { if (!s || s === 'none') return [1,0,0,1,0,0]; const m = s.match(/matrix\\(([^)]+)\\)/); return m ? m[1].split(',').map(Number) : null; };
  const label = (el) => {
    if (!el) return null;
    if (el === document.documentElement) return 'html';
    if (el === document.body) return 'body';
    if (el === dock) return 'dock';
    if (el === cont) return 'container';
    let i = lis.indexOf(el); if (i >= 0) return 'li:' + i;
    i = imgs.indexOf(el); if (i >= 0) return 'img:' + i;
    i = names.indexOf(el); if (i >= 0) return 'name:' + i;
    return el.tagName.toLowerCase();
  };
  const rec = { frames: [], events: [], anims: [], seen: new Map(), running: false, t0: performance.now() };
  const aid = (a) => { if (!rec.seen.has(a)) { rec.seen.set(a, rec.seen.size); } return rec.seen.get(a); };
  const targetLabel = (a) => label(a.effect && a.effect.target);
  function snap(ts) {
    const f = { ts, now: performance.now(), dock: R(dock), cont: R(cont), li: [], img: [], name: [], tr: [] };
    for (let i = 0; i < lis.length; i++) {
      const cs = getComputedStyle(lis[i]);
      const ics = getComputedStyle(imgs[i]);
      f.li.push([parseFloat(cs.marginLeft), parseFloat(cs.marginRight), ...R(lis[i]), lis[i].matches(':hover') ? 1 : 0]);
      f.img.push([...M(ics.transform), ...R(imgs[i]), imgs[i].matches(':hover') ? 1 : 0, parseFloat(ics.marginLeft)]);
      const ncs = getComputedStyle(names[i]);
      f.name.push([ncs.visibility === 'visible' ? 1 : 0, ...R(names[i])]);
    }
    for (const a of document.getAnimations()) {
      if (!(a instanceof CSSTransition)) continue;
      const id = aid(a);
      const ct = a.effect.getComputedTiming();
      if (!rec.anims[id]) {
        const kfs = a.effect.getKeyframes().map(k => { const o = {}; for (const key of Object.keys(k)) o[key] = k[key]; return o; });
        const t = a.effect.getTiming();
        rec.anims[id] = { id, prop: a.transitionProperty, target: targetLabel(a), firstSeenTs: ts, startTime: a.startTime, timing: { duration: t.duration, delay: t.delay, easing: t.easing, fill: t.fill }, keyframes: kfs };
      }
      const an = rec.anims[id];
      if (an.startTime == null && a.startTime != null) an.startTime = a.startTime;
      f.tr.push([id, a.currentTime, ct.progress, ct.currentIteration, a.playState === 'running' ? 1 : (a.playState === 'pending' ? 2 : 0)]);
    }
    return f;
  }
  function loop(ts) { if (!rec.running) return; rec.frames.push(snap(ts)); requestAnimationFrame(loop); }
  const EV = ['mouseover','mouseout','mouseenter','mouseleave','mousemove','mousedown','mouseup','click','pointerover','pointerout','pointerenter','pointerleave','pointermove'];
  for (const t of EV) window.addEventListener(t, (e) => {
    if (!rec.running) return;
    rec.events.push({ type: t, ts: e.timeStamp, now: performance.now(), x: e.clientX, y: e.clientY, target: label(e.target), related: label(e.relatedTarget), trusted: e.isTrusted });
  }, true);
  window.__rec = rec;
  window.__start = () => { rec.running = true; rec.t0 = performance.now(); requestAnimationFrame(loop); };
  window.__stop = () => { rec.running = false; };
  window.__dump = () => ({ frames: rec.frames, events: rec.events, anims: rec.anims.filter(Boolean), t0: rec.t0 });
  window.__label = label;
  window.__lis = lis;
  window.__snap = () => snap(performance.now());
  // 1-char code per element for hit maps: img A-O, li a-o, name 0-9 :;<=>, container #, dock $, body _, html -
  const code = (el) => {
    if (!el) return '?';
    if (el === document.documentElement) return '-';
    if (el === document.body) return '_';
    if (el === dock) return '$';
    if (el === cont) return '#';
    let i = imgs.indexOf(el); if (i >= 0) return String.fromCharCode(65 + i);
    i = lis.indexOf(el); if (i >= 0) return String.fromCharCode(97 + i);
    i = names.indexOf(el); if (i >= 0) return String.fromCharCode(48 + i);
    return '?';
  };
  window.__scan = (x0, x1, y0, y1, step, off) => {
    const rows = [];
    for (let y = y0; y < y1; y += step) {
      let s = '';
      for (let x = x0; x < x1; x += step) s += code(document.elementFromPoint(x + off, y + off));
      rows.push(s);
    }
    return rows;
  };
})();`;

async function openPage(opts = {}) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: opts.width || 1920, height: opts.height || 1080 },
    deviceScaleFactor: opts.dpr || 1,
  });
  const page = await context.newPage();
  const requested = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    requested.push(url);
    if (url.startsWith('file:') || url.startsWith('data:') || url.startsWith('about:')) return route.continue();
    const u = new URL(url);
    if (u.hostname.includes('webflow')) {
      const idx = (url.length * 37 + url.charCodeAt(url.length - 7)) % 360;
      return route.fulfill({ status: 200, contentType: 'image/png', body: makePng(128, idx) });
    }
    if (u.hostname.includes('icons101')) return route.fulfill({ status: 200, contentType: 'image/png', body: makePng(128, 200) });
    return route.fulfill({ status: 404, body: '' });
  });
  await page.goto(pathToFileURL(HTML).href);
  await page.waitForFunction(() => [...document.images].every(i => i.complete));
  await page.evaluate(RECORDER);
  return { browser, context, page, requested };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// time-based pointer driver: segments = [{ to:[x,y], ms }, { hold: ms }]
async function drive(page, from, segments, tickMs = 3) {
  let [x, y] = from;
  const trace = [];
  await page.mouse.move(x, y);
  for (const seg of segments) {
    if (seg.hold != null) { await sleep(seg.hold); continue; }
    const [tx, ty] = seg.to;
    const x0 = x, y0 = y, t0 = Date.now();
    const ms = Math.max(1, seg.ms);
    for (;;) {
      const p = Math.min(1, (Date.now() - t0) / ms);
      const e = seg.ease === 'smooth' ? p * p * (3 - 2 * p) : p;
      const nx = x0 + (tx - x0) * e, ny = y0 + (ty - y0) * e;
      await page.mouse.move(nx, ny);
      trace.push([Date.now(), nx, ny]);
      if (p >= 1) break;
      await sleep(tickMs);
    }
    x = tx; y = ty;
  }
  return trace;
}

async function geometry(page) {
  return page.evaluate(() => {
    const dock = document.querySelector('.dock');
    const cont = document.querySelector('.dock-container');
    const R = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
    const lis = [...cont.children];
    const pseudo = (el, p) => { const cs = getComputedStyle(el, p); return { content: cs.content, position: cs.position, left: cs.left, top: cs.top, right: cs.right, bottom: cs.bottom, width: cs.width, height: cs.height, borderLeft: cs.borderLeftWidth, borderTop: cs.borderTopWidth, display: cs.display }; };
    const cs = (el, props) => { const c = getComputedStyle(el); const o = {}; for (const p of props) o[p] = c[p]; return o; };
    return {
      viewport: [innerWidth, innerHeight, devicePixelRatio],
      dock: R(dock), container: R(cont),
      dockStyle: cs(dock, ['width','height','left','bottom','transform','position','display']),
      containerStyle: cs(cont, ['width','height','paddingLeft','paddingTop','borderLeftWidth','borderTopWidth','backgroundColor','borderRadius','borderColor','backdropFilter','boxSizing']),
      li: lis.map(l => ({ rect: R(l), style: cs(l, ['width','height','marginLeft','marginRight','paddingLeft','paddingRight','borderLeftWidth','transition','transitionProperty','transitionDuration','transitionTimingFunction','transformOrigin','display']) })),
      img: lis.map(l => { const i = l.querySelector('img'); return { rect: R(i), style: cs(i, ['width','height','transition','transitionProperty','transitionDuration','transitionTimingFunction','transform','objectFit','transformOrigin']) }; }),
      name: lis.map(l => { const n = l.querySelector('.name'); return { rect: R(n), text: n.textContent, style: cs(n, ['top','left','width','height','paddingLeft','paddingTop','backgroundColor','color','borderRadius','visibility','fontFamily','fontSize','lineHeight','transition']) }; }),
      dot: pseudo(lis[0], '::after'),
      arrow: pseudo(lis[0].querySelector('.name'), '::after'),
      fontsLoaded: [...document.fonts].map(f => f.family + ':' + f.status),
    };
  });
}

module.exports = { configure, dataDir: () => DATA, makePng, openPage, drive, sleep, geometry, RECORDER };
