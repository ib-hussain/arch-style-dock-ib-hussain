// Settled-state parity: the model against rest and 15 "pointer parked on icon i" states recorded from
// production-mockup.html in Chromium (see tests/README.md): every computed margin / transform / rect, the tooltip
// rect, and a 1px hit map (which element is topmost at each sampled point).
//
//   node tests/settled.mjs <settled.json> [--model <dir with model.js>] [--verbose]
import { readRecording } from "./recording.mjs";
import { resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const verbose = args.includes("--verbose");
const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--model");
const modelDir = resolve(opt("--model", resolve(here, "../dist/lib")));
const { DockModel, hitTest } = await import(pathToFileURL(resolve(modelDir, "model.js")).href);

const rec = readRecording(file);
const g = rec.geometry;
const [vw, vh, dpr] = g.viewport;
const n = g.li.length;
const specs = g.li.map((_, i) => ({ id: `i${i}`, kind: i === n - 1 ? "bin" : "icon", labelWidth: g.name[i].rect[2], hasDot: i === 0 }));
const { X0, X1, Y0, Y1, STEP, OFF } = rec.scan;
const FRAME = 1000 / 60;

// Hit-map alphabet used by the recorder: img A.., li a.., tooltip 0.., container #, nothing (body) _
const codeOf = (t) => {
  switch (t.kind) {
    case "img": return String.fromCharCode(65 + t.index);
    case "li": return String.fromCharCode(97 + t.index);
    case "name": return String.fromCharCode(48 + t.index);
    case "container": return "#";
    default: return "_";
  }
};

const TOL = { margin: 0.02, rect: 0.17, scale: 0.001, f: 0.02 };
let failed = 0;

for (const [key, st] of Object.entries(rec.states)) {
  const model = new DockModel({ scale: dpr });
  model.setViewport(vw / 2, vh);
  model.setItems(specs);
  model.setPointer(20, 20);
  let t = 0;
  for (let k = 0; k < 30; k++) model.tick((t += FRAME));
  if (st.pointer) model.setPointer(st.pointer[0], st.pointer[1]);
  let res = model.tick(t);
  for (let k = 0; k < 240 && res.animating; k++) {
    res = model.tick((t += FRAME));
  }
  const geo = res.geometry;
  const snap = st.snap;

  let dMax = 0;
  const bad = [];
  const cmp = (what, a, b, tol) => {
    const d = Math.abs(a - b);
    if (d > dMax) dMax = d;
    if (d > tol) bad.push(`${what}: recorded ${a} model ${b}`);
  };
  ["x", "y", "w", "h"].forEach((p, j) => cmp(`container.${p}`, snap.cont[j], geo.container[p], TOL.rect));
  for (let i = 0; i < n; i++) {
    const li = snap.li[i];
    const im = snap.img[i];
    const m = geo.items[i];
    cmp(`li${i}.marginLeft`, li[0], m.marginLeft, TOL.margin);
    cmp(`li${i}.marginRight`, li[1], m.marginRight, TOL.margin);
    ["x", "y", "w", "h"].forEach((p, j) => cmp(`li${i}.${p}`, li[2 + j], m.li[p], TOL.rect));
    cmp(`img${i}.scale`, im[0], m.scale, TOL.scale);
    cmp(`img${i}.translateY`, im[5], m.translateY, TOL.f);
    ["x", "y", "w", "h"].forEach((p, j) => cmp(`img${i}.${p}`, im[6 + j], m.imgT[p], TOL.rect));
    if ((li[6] === 1) !== (res.hoveredLi === i)) bad.push(`li${i}.:hover recorded ${li[6]} model ${res.hoveredLi === i ? 1 : 0}`);
    if ((im[10] === 1) !== (res.hoveredImg === i)) bad.push(`img${i}.:hover recorded ${im[10]} model ${res.hoveredImg === i ? 1 : 0}`);
    const nm = snap.name[i];
    if ((nm[0] === 1) !== m.nameVisible) bad.push(`name${i}.visible recorded ${nm[0]} model ${m.nameVisible}`);
    if (nm[0] === 1) ["x", "y", "w", "h"].forEach((p, j) => cmp(`name${i}.${p}`, nm[1 + j], m.name[p], TOL.rect));
  }

  // 1px hit map, sampled at (x + OFF, y + OFF) like the recorder
  let cells = 0;
  let wrong = 0;
  const examples = [];
  const kinds = new Map();
  st.rows.forEach((row, ry) => {
    const y = Y0 + ry * STEP;
    for (let rx = 0; rx < row.length; rx++) {
      const x = X0 + rx * STEP;
      const got = codeOf(hitTest(geo, x + OFF, y + OFF, false));
      const want = row[rx] === "$" ? "#" : row[rx];
      cells++;
      if (got !== want) {
        wrong++;
        const kk = `${row[rx]}->${got}`;
        kinds.set(kk, (kinds.get(kk) ?? 0) + 1);
        if (examples.length < 6) examples.push(`(${x},${y}) recorded ${row[rx]} model ${got}`);
      }
    }
  });

  const ok = bad.length === 0 && wrong === 0;
  if (!ok) failed++;
  console.log(
    `${ok ? "OK  " : "DIFF"} state ${String(key).padEnd(4)} max|geometry error|=${dMax.toExponential(2)}  hit-map cells=${cells} wrong=${wrong}` +
      (st.pointer ? `  pointer=(${st.pointer.join(",")})` : "  (no pointer)"),
  );
  if (!ok || verbose) {
    for (const b of bad.slice(0, 8)) console.log("   " + b);
    for (const e of examples) console.log("   hit " + e);
    if (kinds.size) console.log("   hit-map mismatch kinds (recorded->model): " + [...kinds].map(([k, v]) => `${k}:${v}`).join(" "));
  }
}
process.exit(failed ? 1 : 0);
