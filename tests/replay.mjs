// Replays a recording made from macos-dock.html in Chromium (see tests/README.md) through the
// extension's pure DockModel and reports every difference.
//
//   node tests/replay.mjs <recording.json>... [--model <dir with dockModel.js>] [--verbose]
//
// A recording holds, per animation frame, the computed margins / transforms / rects / :hover flags
// the browser produced, plus the real pointer events that drove it.
import { resolve, dirname } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { readRecording } from "./recording.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : dflt;
};
const modelDir = resolve(opt("--model", resolve(here, "../dist/lib/model")));
const verbose = flag("--verbose");
const files = args.filter((a, i) => !a.startsWith("--") && !["--model", "--margin", "--transform", "--assign", "--hit"].includes(args[i - 1]));
// Which frame a recorded pointermove belongs to: `ts` = first frame starting at or after the event's own timestamp
// (fits the recordings best); `now` = the frame during whose start the page's handler ran.
const assign = opt("--assign", "ts");

const { DockModel } = await import(pathToFileURL(resolve(modelDir, "dockModel.js")).href);

// Chromium lays out in LayoutUnits of 1/64 px (0.0156); margins snap to it per item, so a 15-item row can drift by up to ~11/64 px.
// That explains every residual below these tolerances.
const TOL = { margin: 0.02, rect: 0.17, scale: 0.001, f: 0.02 };
let totalFail = 0;

for (const file of files) {
  const rec = readRecording(file);
  const g = rec.geometry;
  const [vw, vh, dpr] = g.viewport;
  const n = g.li.length;
  const specs = g.li.map((_, i) => ({
    id: `i${i}`,
    kind: i === n - 1 ? "bin" : "icon",
    labelWidth: g.name[i].rect[2],
    hasDot: i === 0,
  }));

  const policy = (spec) => {
    const [b, st, y] = spec.split("/");
    return { beforeChange: b, startAt: st, youngFrames: y ? Number(y) : 0 };
  };
  const model = new DockModel({
    scale: dpr,
    hitAgainst: opt("--hit", "previous"),
    ...(opt("--margin") ? { retargetMargin: policy(opt("--margin")) } : {}),
    ...(opt("--transform") ? { retargetTransform: policy(opt("--transform")) } : {}),
  });
  model.setViewport(vw / 2, vh);
  model.setItems(specs);
  model.setPointer(20, 20);

  const stamp = (e) => (assign === "ts" ? e.ts : e.now - 2);
  const moves = rec.events.filter((e) => e.type === "pointermove" && e.trusted).sort((a, b) => stamp(a) - stamp(b));
  let mi = 0;

  const stats = { frames: 0, maxMargin: 0, maxLi: 0, maxScale: 0, maxF: 0, maxImg: 0, maxContainer: 0, hoverLi: 0, hoverImg: 0, nameVis: 0 };
  const worst = [];
  const note = (frame, what, value, extra) => worst.push({ frame, what, value, extra });

  rec.frames.forEach((fr, k) => {
    while (mi < moves.length && stamp(moves[mi]) <= fr.ts) {
      model.setPointer(moves[mi].x, moves[mi].y);
      mi++;
    }
    const res = model.tick(fr.ts);
    stats.frames++;

    const dc = Math.max(
      ...fr.cont.map((v, j) => Math.abs(v - [res.geometry.container.x, res.geometry.container.y, res.geometry.container.w, res.geometry.container.h][j])),
    );
    if (dc > stats.maxContainer) stats.maxContainer = dc;
    if (dc > TOL.rect) note(k, "container", dc, { rec: fr.cont, model: res.geometry.container });

    for (let i = 0; i < n; i++) {
      const li = fr.li[i];
      const im = fr.img[i];
      const m = res.geometry.items[i];
      const dMargin = Math.max(Math.abs(li[0] - m.marginLeft), Math.abs(li[1] - m.marginRight));
      const dLi = Math.max(Math.abs(li[2] - m.li.x), Math.abs(li[3] - m.li.y), Math.abs(li[4] - m.li.w), Math.abs(li[5] - m.li.h));
      const dScale = Math.abs(im[0] - m.scale);
      const dF = Math.abs(im[5] - m.translateY);
      const dImg = Math.max(Math.abs(im[6] - m.imgT.x), Math.abs(im[7] - m.imgT.y), Math.abs(im[8] - m.imgT.w), Math.abs(im[9] - m.imgT.h));
      stats.maxMargin = Math.max(stats.maxMargin, dMargin);
      stats.maxLi = Math.max(stats.maxLi, dLi);
      stats.maxScale = Math.max(stats.maxScale, dScale);
      stats.maxF = Math.max(stats.maxF, dF);
      stats.maxImg = Math.max(stats.maxImg, dImg);
      if (dMargin > TOL.margin) note(k, `li${i} margin`, dMargin, { rec: [li[0], li[1]], model: [m.marginLeft, m.marginRight] });
      if (dImg > TOL.rect) note(k, `img${i} rect`, dImg, { rec: im.slice(6, 10), model: [m.imgT.x, m.imgT.y, m.imgT.w, m.imgT.h] });
      if (dScale > TOL.scale) note(k, `img${i} scale`, dScale, { rec: im[0], model: m.scale });

      if ((li[6] === 1) !== (res.hoveredLi === i)) {
        stats.hoverLi++;
        note(k, `li${i} :hover`, 1, { rec: li[6], model: res.hoveredLi === i ? 1 : 0 });
      }
      if ((im[10] === 1) !== (res.hoveredImg === i)) {
        stats.hoverImg++;
        note(k, `img${i} :hover`, 1, { rec: im[10], model: res.hoveredImg === i ? 1 : 0 });
      }
      const nv = fr.name[i][0] === 1;
      if (nv !== m.nameVisible) {
        stats.nameVis++;
        note(k, `name${i} visible`, 1, { rec: nv, model: m.nameVisible });
      }
    }
  });

  const failed =
    stats.maxMargin > TOL.margin ||
    stats.maxImg > TOL.rect ||
    stats.maxLi > TOL.rect ||
    stats.maxContainer > TOL.rect ||
    stats.maxScale > TOL.scale ||
    stats.maxF > TOL.f ||
    stats.hoverLi + stats.hoverImg + stats.nameVis > 0;
  if (failed) totalFail++;
  console.log(
    `${failed ? "DIFF" : "OK  "} ${file.split("/").pop()}: frames=${stats.frames} ` +
      `max|margin|=${stats.maxMargin.toExponential(2)} max|li|=${stats.maxLi.toExponential(2)} max|scale|=${stats.maxScale.toExponential(2)} ` +
      `max|f|=${stats.maxF.toExponential(2)} max|imgRect|=${stats.maxImg.toExponential(2)} max|container|=${stats.maxContainer.toExponential(2)} ` +
      `hover mismatches: li=${stats.hoverLi} img=${stats.hoverImg} name=${stats.nameVis}`,
  );
  if (failed || verbose) {
    const seen = new Set();
    let shown = 0;
    for (const w of worst) {
      const key = w.what.replace(/\d+/g, "#");
      if (seen.has(key) && !verbose) continue;
      seen.add(key);
      console.log(`   frame ${w.frame}: ${w.what} (${typeof w.value === "number" ? w.value.toFixed(4) : w.value}) ${JSON.stringify(w.extra)}`);
      if (++shown >= 14) break;
    }
  }
}
process.exit(totalFail ? 1 : 0);
