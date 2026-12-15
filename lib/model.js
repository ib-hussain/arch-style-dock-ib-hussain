/**
 * Dock geometry and CSS-transition engine for the MacOS Dock.
 *
 * This is a pure TypeScript module: it has no GNOME imports and is shared by
 * GNOME Shell runtime code and the Node reference-test harness. Layout, hover
 * magnification, hit-testing, and CSS-style transition behavior are kept here
 * for direct inspection and frontend customization.
 *
 * The numbers originate from examples/production-mockup.html and its Chromium
 * recordings. This file is the consolidated replacement for the former
 * model/dockModel.ts and model/cssTransitions.ts modules.
 */
/**
 * cubic-bezier(x1, y1, x2, y2), solved the way browsers solve it: a few Newton steps, then
 * bisection as the fallback.
 */
export function cubicBezier(x1, y1, x2, y2) {
    const cx = 3 * x1;
    const bx = 3 * (x2 - x1) - cx;
    const ax = 1 - cx - bx;
    const cy = 3 * y1;
    const by = 3 * (y2 - y1) - cy;
    const ay = 1 - cy - by;
    const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
    const sampleY = (t) => ((ay * t + by) * t + cy) * t;
    const sampleDX = (t) => (3 * ax * t + 2 * bx) * t + cx;
    return (x) => {
        if (x <= 0)
            return 0;
        if (x >= 1)
            return 1;
        let t = x;
        for (let i = 0; i < 8; i++) {
            const err = sampleX(t) - x;
            if (Math.abs(err) < 1e-7)
                return sampleY(t);
            const d = sampleDX(t);
            if (Math.abs(d) < 1e-6)
                break;
            t -= err / d;
        }
        let lo = 0;
        let hi = 1;
        t = x;
        for (let i = 0; i < 64; i++) {
            const v = sampleX(t);
            if (Math.abs(v - x) < 1e-7)
                break;
            if (x > v)
                lo = t;
            else
                hi = t;
            t = (hi - lo) / 2 + lo;
        }
        return sampleY(t);
    };
}
/** The CSS keyword `ease`: cubic-bezier(0.25, 0.1, 0.25, 1). */
export const EASE = cubicBezier(0.25, 0.1, 0.25, 1);
export const NumberKind = {
    equals: (a, b) => a === b,
    lerp: (a, b, p) => a + (b - a) * p,
};
const IDENTITY = { s: 1, t: 0 };
export const TransformKind = {
    equals: (a, b) => {
        if (a === null || b === null)
            return a === b;
        return a.s === b.s && a.t === b.t;
    },
    lerp: (a, b, p) => {
        const from = a ?? IDENTITY;
        const to = b ?? IDENTITY;
        return { s: from.s + (to.s - from.s) * p, t: from.t + (to.t - from.t) * p };
    },
};
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** One running transition, with the bookkeeping CSS needs to retarget it later. */
export class Transition {
    from;
    to;
    startTime;
    duration;
    reversingAdjustedStart;
    reversingShorteningFactor;
    kind;
    easing;
    constructor(from, to, startTime, 
    /** Effective duration: the declared duration times the reversing shortening factor. */
    duration, reversingAdjustedStart, reversingShorteningFactor, kind, easing) {
        this.from = from;
        this.to = to;
        this.startTime = startTime;
        this.duration = duration;
        this.reversingAdjustedStart = reversingAdjustedStart;
        this.reversingShorteningFactor = reversingShorteningFactor;
        this.kind = kind;
        this.easing = easing;
    }
    fraction(now) {
        if (this.duration <= 0)
            return 1;
        return clamp01((now - this.startTime) / this.duration);
    }
    /** Output of the timing function at `now`. */
    eased(now) {
        return this.easing(this.fraction(now));
    }
    valueAt(now) {
        return this.kind.lerp(this.from, this.to, this.eased(now));
    }
    isFinished(now) {
        return now >= this.startTime + this.duration;
    }
}
export const SPEC_RETARGET = { beforeChange: "now", startAt: "now" };
/**
 * What Chromium was measured to do (tests/replay.mjs, recordings of production-mockup.html) when a pointer event interrupts a
 * running transition.
 *
 * - Margins (driven by `:hover`): the reversal is worked out from the previous frame's value, the new transition starts on
 *   this frame's clock, and a transition less than one and a half frames old is retargeted by the spec rule instead. That
 *   last rule rests on very few events. When a hover starts and is interrupted on the next frame, Chromium answers either
 *   way, depending on whether the pointer event reaches the page before or after its animation clock ticks, which a
 *   recording does not show. The recordings that ship take one branch; a fresh recording of the fast sweep took the other,
 *   for one frame and under a pixel (see tests/README.md).
 * - Transforms (written by the page's script from its mouse handlers): the previous frame's clock for both, but only while
 *   the previous frame moved the layout; with the layout at rest Chromium takes the change on this frame's clock, which is
 *   the spec rule. `DockModel` picks between the two.
 */
export const CHROMIUM_MARGIN_RETARGET = {
    beforeChange: "prev",
    startAt: "now",
    youngFrames: 1.5,
};
export const CHROMIUM_TRANSFORM_RETARGET = {
    beforeChange: "prev",
    startAt: "prev",
};
/**
 * A property that transitions. `setSpecified` is the style change event: call it once per
 * frame with the value the style cascade now asks for; the algorithm in CSS Transitions
 * Level 1 section 3 decides whether to start, keep, reverse or replace a transition.
 */
export class AnimatedProperty {
    kind;
    duration;
    easing;
    retarget;
    specified;
    running = null;
    constructor(initial, kind, 
    /** transition-duration in ms (delay is always 0 in the HTML). */
    duration, easing = EASE, retarget = SPEC_RETARGET) {
        this.kind = kind;
        this.duration = duration;
        this.easing = easing;
        this.retarget = retarget;
        this.specified = initial;
    }
    /** The after-change value: where the property is heading, or already is. */
    get target() {
        return this.specified;
    }
    get transition() {
        return this.running;
    }
    isRunning(now) {
        return this.running !== null && !this.running.isFinished(now);
    }
    setSpecified(after, now, prevNow = now, policy = this.retarget) {
        // A transition that has run its course is complete. Whether it has is judged on the clock the before-change
        // style is sampled on: the previous frame's when the style change happens before this frame's clock ticks.
        if (this.running?.isFinished(policy.beforeChange === "prev" ? prevNow : now))
            this.running = null;
        const run = this.running;
        const young = run !== null && now - run.startTime < (policy.youngFrames ?? 0) * (now - prevNow);
        const sampleAt = policy.beforeChange === "prev" && !young ? prevNow : now;
        const startAt = policy.startAt === "prev" && !young ? prevNow : now;
        if (run === null) {
            if (!this.kind.equals(this.specified, after) && this.duration > 0) {
                this.running = new Transition(this.specified, after, now, this.duration, this.specified, 1, this.kind, this.easing);
            }
            this.specified = after;
            return;
        }
        // Already heading there: nothing to do.
        if (this.kind.equals(run.to, after)) {
            this.specified = after;
            return;
        }
        const current = run.valueAt(sampleAt);
        if (this.kind.equals(current, after) || this.duration <= 0) {
            this.running = null;
            this.specified = after;
            return;
        }
        if (this.kind.equals(run.reversingAdjustedStart, after)) {
            // Reversal: the new transition is shortened so it takes the same time to go back as it
            // took to arrive.
            const factor = clamp01(Math.abs(run.eased(sampleAt) * run.reversingShorteningFactor + (1 - run.reversingShorteningFactor)));
            this.running = new Transition(current, after, startAt, this.duration * factor, run.to, factor, this.kind, this.easing);
        }
        else {
            this.running = new Transition(current, after, startAt, this.duration, current, 1, this.kind, this.easing);
        }
        this.specified = after;
    }
    /** The computed value at `now`. */
    valueAt(now) {
        const run = this.running;
        if (run === null)
            return this.specified;
        if (run.isFinished(now))
            return this.specified;
        return run.valueAt(now);
    }
}
// -------------------------------------------------------------------------------------------
// Dock model layout and painting (formerly model/dockModel.ts)
// -------------------------------------------------------------------------------------------
/**
 * The dock from production-mockup.html as a pure model: layout, hover, magnification and timing.
 *
 * production-mockup.html is the source of truth. Every number below is traced to a rule of that file
 * (quoted in the comments) and the model is checked against values recorded from the page in
 * Chromium (see tests/). There are no `gi://` imports here; the GNOME layer only reads
 * `Geometry` and places actors.
 *
 * Coordinates are logical pixels in one global space (the monitor's own, plus its offset).
 * `viewport` is the rectangle that plays the role of the browser viewport.
 */
// ---------------------------------------------------------------------------------------------
// Constants, straight from the HTML's CSS
// ---------------------------------------------------------------------------------------------
export const CSS = {
    /** .dock { height: 60px; bottom: 20px; left: 50%; transform: translateX(-50%) } */
    dockHeight: 60,
    dockBottom: 20,
    /** .dock-container { padding: 3px; border: 1px solid ...; border-radius: 16px } */
    containerPadding: 3,
    containerBorder: 1,
    containerRadius: 16,
    /** .dock-container li { width: 50px; height: 50px } */
    itemSize: 50,
    /** .dock-container .li-bin { margin-left: 20px; border-left: 1.5px; padding: 0 10px } */
    binMarginLeft: 20,
    binBorderCss: 1.5,
    binPaddingX: 10,
    /** .ico-bin { width: 94%; height: 94% } of the 50px li content box */
    binImgSize: 47,
    /** li:hover { margin: 0 13px } */
    hoverMargin: 13,
    /** .ico-bin:hover { margin-left: 10px } */
    binImgHoverMarginLeft: 10,
    /** li { transition: 0.2s }  /  .ico { transition: transform 0.3s ease }  /  .ico-bin { transition: 0.2s } */
    liTransitionMs: 200,
    icoTransitionMs: 300,
    binImgTransitionMs: 200,
    /** .name { top: -70px; padding: 10px 15px; height: 10px; border-radius: 5px } */
    nameTop: -70,
    namePaddingX: 15,
    namePaddingY: 10,
    nameContentHeight: 10,
    nameRadius: 5,
    /** .name::after { bottom: -10px; border-left/right: 10px transparent; border-top: 10px } */
    arrowHalfWidth: 10,
    arrowHeight: 10,
    /** .li-1::after { width: 5px; height: 5px; bottom: 2px } */
    dotSize: 5,
    dotBottom: 2,
};
/** focus(index) in the page's script: [offset from the hovered icon, scale, translateY]. */
export const FOCUS_TABLE = [
    [-2, 1.1, 0],
    [-1, 1.2, -6],
    [0, 1.5, -10],
    [1, 1.2, -6],
    [2, 1.1, 0],
];
export const POINTER_BOX = { left: 1, right: 0, top: 1, bottom: 0 };
const EXACT = { left: 0, right: 0, top: 0, bottom: 0 };
const overlapsRect = (r, b) => b.x1 > r.x && b.x0 < r.x + r.w && b.y1 > r.y && b.y0 < r.y + r.h;
/** Does the box overlap the rectangle `r` with all four corners rounded by `radius`? */
const overlapsRounded = (r, radius, b) => {
    if (!overlapsRect(r, b))
        return false;
    const rad = Math.min(radius, r.w / 2, r.h / 2);
    if (rad <= 0)
        return true;
    // The box misses the shape only if what is left of it inside the rectangle lies wholly in one corner square and even
    // its nearest point is outside that corner's arc.
    const right = r.x + r.w;
    const bottom = r.y + r.h;
    const ox0 = Math.max(b.x0, r.x);
    const ox1 = Math.min(b.x1, right);
    const oy0 = Math.max(b.y0, r.y);
    const oy1 = Math.min(b.y1, bottom);
    let cx;
    let nx;
    if (ox1 <= r.x + rad) {
        cx = r.x + rad;
        nx = ox1;
    }
    else if (ox0 >= right - rad) {
        cx = right - rad;
        nx = ox0;
    }
    else {
        return true;
    }
    let cy;
    let ny;
    if (oy1 <= r.y + rad) {
        cy = r.y + rad;
        ny = oy1;
    }
    else if (oy0 >= bottom - rad) {
        cy = bottom - rad;
        ny = oy0;
    }
    else {
        return true;
    }
    return (nx - cx) * (nx - cx) + (ny - cy) * (ny - cy) < rad * rad;
};
/** LayoutUnit.Round(): halves round up. The hair absorbs floating-point noise on values that are exactly .5. */
export const roundHalfUp = (v) => Math.floor(v + 0.5 + 1e-9);
/**
 * PixelSnappedIntRect in the dock's coordinate space, whose origin is (ox, oy): the corner snaps to a whole pixel and
 * the size is round(far edge) - round(near edge).
 */
export function snapRect(r, ox, oy) {
    const x0 = roundHalfUp(r.x - ox);
    const y0 = roundHalfUp(r.y - oy);
    const x1 = roundHalfUp(r.x + r.w - ox);
    const y1 = roundHalfUp(r.y + r.h - oy);
    return { x: ox + x0, y: oy + y0, w: x1 - x0, h: y1 - y0 };
}
/** The area of an img that catches the pointer: its snapped box under its transform (`transform-origin: 50% 50%`). */
export function imgHitArea(it, ox, oy) {
    const snapped = snapRect(it.img, ox, oy);
    const originX = snapped.x + it.img.w / 2;
    const originY = snapped.y + it.img.h / 2;
    const s = it.scale;
    const left = originX + (snapped.x - originX) * s;
    const top = originY + (snapped.y - originY) * s + it.translateY;
    const right = originX + (snapped.x + snapped.w - originX) * s;
    const bottom = originY + (snapped.y + snapped.h - originY) * s + it.translateY;
    return { x: left, y: top, w: right - left, h: bottom - top };
}
export function unionRects(rects) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const r of rects) {
        if (r.w <= 0 || r.h <= 0)
            continue;
        x0 = Math.min(x0, r.x);
        y0 = Math.min(y0, r.y);
        x1 = Math.max(x1, r.x + r.w);
        y1 = Math.max(y1, r.y + r.h);
    }
    if (x0 === Infinity)
        return { x: 0, y: 0, w: 0, h: 0 };
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** Everything that can catch the pointer or paint outside the container right now. */
export function paintedBounds(g) {
    const parts = [g.container];
    for (const it of g.items) {
        parts.push(it.imgT);
        if (it.nameVisible) {
            parts.push(it.name, it.arrow);
        }
        if (it.dot)
            parts.push(it.dot);
    }
    return unionRects(parts);
}
const sameTarget = (a, b) => {
    if (a.kind !== b.kind)
        return false;
    if (a.kind === "li" || a.kind === "img" || a.kind === "name") {
        return b.index === a.index;
    }
    return true;
};
const NONE = { kind: "none" };
/**
 * Topmost element under (px, py), in the page's paint order: later siblings paint over earlier
 * ones, an item's dot over its icon over its tooltip, all of them over the li boxes, which sit
 * over the container. A pseudo-element hits as the element it belongs to (the dot is li-1, the
 * arrow is the tooltip). With `exact` the pointer is a point tested against the painted geometry
 * instead of Chromium's pixel box and snapped shapes.
 */
export function hitTest(g, px, py, exact) {
    const k = exact ? EXACT : POINTER_BOX;
    const b = { x0: px - k.right, y0: py - k.bottom, x1: px + k.left, y1: py + k.top };
    const ox = g.dock.x;
    const oy = g.dock.y;
    /** Rounded element: the box test on the layout rectangle, then the border shape from the snapped rectangle. */
    const inShape = (r, radius) => overlapsRect(r, b) && overlapsRounded(exact ? r : snapRect(r, ox, oy), radius, b);
    for (let j = g.items.length - 1; j >= 0; j--) {
        const it = g.items[j];
        if (it.dot && inShape(it.dot, CSS.dotSize / 2))
            return { kind: "li", index: j };
        const identity = it.scale === 1 && it.translateY === 0;
        if (overlapsRect(exact || identity || g.packed ? it.imgT : imgHitArea(it, ox, oy), b))
            return { kind: "img", index: j };
        if (it.nameVisible && (inShape(it.name, CSS.nameRadius) || overlapsRect(it.arrow, b)))
            return { kind: "name", index: j };
    }
    for (let j = 0; j < g.items.length; j++) {
        if (overlapsRect(g.items[j].li, b))
            return { kind: "li", index: j };
    }
    if (inShape(g.container, CSS.containerRadius))
        return { kind: "container" };
    return NONE;
}
// Leave a small gap even for icon themes whose images fill the whole texture.
// At 1.5x this adds two pixels on each side. Nothing changes at rest.
const WAVE_SPACING = 8;
/**
 * Inspired by Pear Dock's DockZoom.js and Task.qml. Track the pointer in
 * unexpanded coordinates so growing icons never steer the next frame.
 * Ease entry separately from lateral motion. The latter advances on the
 * frame clock so a stopped pointer converges even without new events.
 */
class ZoomWave {
    strength = new AnimatedProperty(0, NumberKind, 200, (x) => 1 - (1 - x) ** 3);
    x = 0;
    destination = 0;
    aim(pointerX, now) {
        if (pointerX !== null) {
            if (this.strength.valueAt(now) === 0)
                this.x = pointerX;
            this.destination = pointerX;
        }
        else {
            this.destination = this.x;
        }
        this.strength.setSpecified(pointerX === null ? 0 : 1, now);
    }
    advance(now, prev) {
        // A new event may restart the ticker after seconds of inactivity.
        // Do not count that idle time as motion toward a newly selected icon.
        const elapsed = Math.min(40, now - prev);
        const gap = this.destination - this.x;
        this.x = Math.abs(gap) < 0.1 ? this.destination : this.x + gap * (1 - Math.exp(-elapsed / 40));
    }
    idle(now) {
        return this.x === this.destination && !this.strength.isRunning(now);
    }
    /** Reserve each icon's growth in its own slot. Limit the entire wave
     * together if it would take the end icons past the monitor edges. */
    expand(rows, left, available, now) {
        const strength = this.strength.valueAt(now);
        if (!strength || available <= 0)
            return 0;
        let extra = 0;
        for (const row of rows) {
            const centre = left + row.ml + row.base - CSS.itemSize / 2 - (row.bin ? CSS.binPaddingX : 0);
            left += row.ml + row.base;
            // A one-slot standard deviation keeps the peak near the pointer at both ends.
            const distance = (this.x - centre) / CSS.itemSize;
            row.s = 1 + 0.5 * strength * Math.exp(-0.5 * distance * distance);
            extra += (row.s - 1) * ((row.bin ? CSS.binImgSize : CSS.itemSize) + WAVE_SPACING);
        }
        if (!extra)
            return 0;
        const fraction = Math.min(1, available / extra);
        for (const row of rows) {
            row.s = 1 + (row.s - 1) * fraction;
            row.base += (row.s - 1) * ((row.bin ? CSS.binImgSize : CSS.itemSize) + WAVE_SPACING);
        }
        return extra * fraction;
    }
}
export class DockModel {
    wave;
    viewportWidth = Infinity;
    items = [];
    centreX = 0;
    bottomY = 0;
    dividerWidth;
    exact;
    hitAgainst;
    retargetMargin;
    retargetTransform;
    lastTickTime = 0;
    pointer = null;
    target = NONE;
    pointerDirty = false;
    layoutDirty = true;
    lastLayoutSignature = "";
    geometry;
    constructor(opts = {}) {
        this.wave = opts.smoothZoom ? new ZoomWave() : null;
        const scale = opts.scale ?? 1;
        // Chromium floors border widths to whole device pixels (minimum one): 1.5px is 1px at 1x, 1.5px at 2x.
        this.dividerWidth = Math.max(1, Math.floor(CSS.binBorderCss * scale)) / scale;
        this.exact = !(opts.chromiumPointerBox ?? true);
        this.hitAgainst = opts.hitAgainst ?? "previous";
        this.retargetMargin = opts.retargetMargin ?? CHROMIUM_MARGIN_RETARGET;
        this.retargetTransform = opts.retargetTransform ?? CHROMIUM_TRANSFORM_RETARGET;
        this.geometry = this.computeGeometry(this.lastTickTime);
    }
    /** Position of the dock: the viewport's horizontal centre and bottom edge. */
    setViewport(centreX, bottomY, width = Infinity) {
        if (centreX === this.centreX && bottomY === this.bottomY && width === this.viewportWidth)
            return;
        this.viewportWidth = width;
        this.centreX = centreX;
        this.bottomY = bottomY;
        this.layoutDirty = true;
        this.geometry = this.computeGeometry(this.lastTickTime);
    }
    /** Replace the item list. State (running transitions, inline transform) is kept per id. */
    setItems(specs) {
        // The hover target is an index, whereas transitions follow the app ID.
        // After reordering, even a hit on the same index needs a new focus table.
        if (this.items.length !== specs.length ||
            specs.some((spec, i) => spec.id !== this.items[i].spec.id)) {
            if (this.target.kind === "img")
                this.resetIcons();
            this.target = NONE;
        }
        const old = new Map(this.items.map((s) => [s.spec.id, s]));
        this.items = specs.map((spec) => {
            const kept = old.get(spec.id);
            if (kept) {
                kept.spec = spec;
                return kept;
            }
            const bin = spec.kind === "bin";
            return {
                spec,
                transformSpec: null,
                marginLeft: new AnimatedProperty(bin ? CSS.binMarginLeft : 0, NumberKind, CSS.liTransitionMs, EASE, this.retargetMargin),
                marginRight: new AnimatedProperty(0, NumberKind, CSS.liTransitionMs, EASE, this.retargetMargin),
                transform: new AnimatedProperty(null, TransformKind, bin ? CSS.binImgTransitionMs : CSS.icoTransitionMs, EASE, this.retargetTransform),
                imgMarginLeft: new AnimatedProperty(0, NumberKind, CSS.binImgTransitionMs, EASE, this.retargetMargin),
            };
        });
        this.layoutDirty = true;
        this.lastLayoutSignature = "";
        this.geometry = this.computeGeometry(this.lastTickTime);
    }
    /** Pointer position in the same coordinates as the viewport, or null when it is not on this output. */
    setPointer(x, y) {
        const next = x === null || y === null ? null : { x, y };
        const same = (next === null && this.pointer === null) ||
            (next !== null &&
                this.pointer !== null &&
                next.x === this.pointer.x &&
                next.y === this.pointer.y);
        if (same)
            return;
        this.pointer = next;
        this.pointerDirty = true;
    }
    get currentGeometry() {
        return this.geometry;
    }
    get hoverTarget() {
        return this.target;
    }
    /** True when a tick would change nothing (no transition running, no hover update pending). */
    isIdle(now) {
        if (this.pointerDirty || this.layoutDirty)
            return false;
        if (this.wave)
            return this.wave.idle(now);
        return !this.items.some((it) => it.marginLeft.isRunning(now) ||
            it.marginRight.isRunning(now) ||
            it.transform.isRunning(now) ||
            it.imgMarginLeft.isRunning(now));
    }
    /**
     * One frame at time `now`: hover update, page script, style change event, new geometry.
     * Hit-testing uses the previous frame's geometry, as a browser does.
     */
    tick(now) {
        const prev = this.lastTickTime || now;
        this.lastTickTime = now;
        if (this.wave) {
            // Only real motion or a new set of slots can retarget the wave.
            // A moving divider or dot must never switch it off and back on.
            if (this.pointerDirty || this.layoutDirty) {
                const target = this.pointer
                    ? hitTest(this.geometry, this.pointer.x, this.pointer.y, this.exact)
                    : NONE;
                const inside = target.kind !== "none" && target.kind !== "name";
                this.wave.aim(this.pointer && inside ? this.pointer.x : null, now);
            }
            this.wave.advance(now, prev);
            this.pointerDirty = this.layoutDirty = false;
            this.geometry = this.computeGeometry(now);
            // Pick against the resulting layout, as a button press will. The
            // tooltip, running dot and click target must identify the same app.
            this.target = this.pointer
                ? hitTest(this.geometry, this.pointer.x, this.pointer.y, this.exact)
                : NONE;
            if (this.target.kind === "none")
                this.wave.aim(null, now);
            const hoveredLi = "index" in this.target ? this.target.index : -1;
            for (const [index, item] of this.geometry.items.entries())
                item.nameVisible = index === hoveredLi;
            return {
                geometry: this.geometry,
                animating: !this.isIdle(now),
                hoveredLi,
                hoveredImg: this.target.kind === "img" ? this.target.index : -1,
            };
        }
        if (this.hitAgainst === "current") {
            // Advance the transitions to this frame first, so the pointer is tested against what is on screen now.
            this.restyle(now, prev, false);
            this.geometry = this.computeGeometry(now);
        }
        // A style change caused by a pointer event is handled before the frame's animation clock has advanced; one
        // caused by the hover refresh after a layout change is handled after it (see RetargetPolicy). The script's transform
        // change is only resolved on the previous frame's clock when the previous frame moved the layout (measured: with the
        // layout at rest Chromium takes it on this frame's clock, as the spec says).
        const fromPointerEvent = this.pointerDirty;
        const layoutMoved = this.layoutDirty;
        if (this.pointerDirty || this.layoutDirty) {
            const next = this.pointer
                ? hitTest(this.geometry, this.pointer.x, this.pointer.y, this.exact)
                : NONE;
            this.pointerDirty = false;
            this.layoutDirty = false;
            // The Bin trades 20px of left margin for 13px on each side. Its
            // right padding can slide out from under a stationary pointer and
            // back forever. Keep that padding hovered until the next real motion.
            const binPadding = !fromPointerEvent &&
                next.kind === "container" &&
                this.target.kind === "li" &&
                this.items[this.target.index]?.spec.kind === "bin";
            // The raised Bin can also leave a stationary pointer on the
            // bottom row of its own slot. Reversing the zoom there would put
            // the image back under the pointer and restart the same transition.
            const lifted = !fromPointerEvent &&
                this.target.kind === "img" &&
                next.kind === "li" &&
                next.index === this.target.index &&
                this.items[next.index].spec.kind === "bin";
            if (!lifted && !binPadding && !sameTarget(next, this.target)) {
                this.runPageScript(this.target, next);
                this.target = next;
            }
        }
        this.restyle(now, prev, fromPointerEvent, layoutMoved);
        this.geometry = this.computeGeometry(now);
        const layout = this.geometry.items
            .map((g) => `${g.marginLeft},${g.marginRight},${g.imgMarginLeft}`)
            .join("|");
        const signature = `${layout}#${this.items.length}`;
        if (signature !== this.lastLayoutSignature) {
            // Layout moved under the pointer: look again next frame (browsers do the same after a reflow).
            this.lastLayoutSignature = signature;
            this.layoutDirty = true;
        }
        const hoveredLi = this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
            ? this.target.index
            : -1;
        const hoveredImg = this.target.kind === "img" ? this.target.index : -1;
        const animating = this.layoutDirty || this.pointerDirty || !this.isIdle(now);
        return { geometry: this.geometry, animating, hoveredLi, hoveredImg };
    }
    /**
     * Style change event: hand every transitioning property the value the cascade now asks for.
     * `fromPointerEvent`: a pointer event (not a hover refresh) drove this frame's hover change.
     * `layoutMoved`: the previous frame moved the layout.
     */
    restyle(now, prev, fromPointerEvent, layoutMoved = false) {
        const margin = fromPointerEvent ? this.retargetMargin : SPEC_RETARGET;
        const transform = fromPointerEvent && layoutMoved ? this.retargetTransform : SPEC_RETARGET;
        const hoveredLi = this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
            ? this.target.index
            : -1;
        const hoveredImg = this.target.kind === "img" ? this.target.index : -1;
        this.items.forEach((it, i) => {
            const bin = it.spec.kind === "bin";
            const hovered = i === hoveredLi;
            // li:hover { margin: 0 13px } beats .li-bin { margin-left: 20px } on specificity, so a hovered bin loses its 20px.
            it.marginLeft.setSpecified(hovered ? CSS.hoverMargin : bin ? CSS.binMarginLeft : 0, now, prev, margin);
            it.marginRight.setSpecified(hovered ? CSS.hoverMargin : 0, now, prev, margin);
            it.transform.setSpecified(it.transformSpec, now, prev, transform);
            if (bin)
                it.imgMarginLeft.setSpecified(i === hoveredImg ? CSS.binImgHoverMarginLeft : 0, now, prev, margin);
        });
    }
    // -------------------------------------------------------------------------------------------
    /** mouseleave on an img -> resetIcons();  mouseover on an img -> focus(index). */
    runPageScript(from, to) {
        if (from.kind === "img" && !(to.kind === "img" && to.index === from.index))
            this.resetIcons();
        if (to.kind === "img" && !(from.kind === "img" && from.index === to.index))
            this.focus(to.index);
    }
    resetIcons() {
        for (const it of this.items)
            it.transformSpec = { s: 1, t: 0 };
    }
    focus(index) {
        this.resetIcons();
        for (const [offset, s, t] of FOCUS_TABLE) {
            const it = this.items[index + offset];
            if (it)
                it.transformSpec = { s, t };
        }
    }
    computeGeometry(now) {
        const P = CSS.containerPadding;
        const B = CSS.containerBorder;
        const rows = this.items.map((it) => {
            const bin = it.spec.kind === "bin";
            const ml = it.marginLeft.valueAt(now);
            const mr = it.marginRight.valueAt(now);
            const tf = it.transform.valueAt(now);
            return {
                it,
                bin,
                ml,
                mr,
                imgMl: it.imgMarginLeft.valueAt(now),
                s: tf ? tf.s : 1,
                t: tf ? tf.t : 0,
                base: bin ? this.dividerWidth + CSS.binPaddingX * 2 + CSS.itemSize : CSS.itemSize,
            };
        });
        const contentWidth = rows.reduce((sum, r) => sum + r.ml + r.base + r.mr, 0);
        const restWidth = contentWidth + 2 * (P + B);
        const growth = this.wave?.expand(rows, this.centreX - contentWidth / 2, this.viewportWidth - restWidth, now) ?? 0;
        const containerW = restWidth + growth;
        const containerH = CSS.dockHeight + 2 * (P + B);
        const containerX = this.centreX - containerW / 2;
        const dockY = this.bottomY - CSS.dockBottom - CSS.dockHeight;
        const containerY = dockY;
        const liY = containerY + B + P + (CSS.dockHeight - CSS.itemSize) / 2;
        const nameY = containerY + B + CSS.nameTop;
        const nameH = CSS.nameContentHeight + 2 * CSS.namePaddingY;
        const dotY = containerY + B + P + CSS.dockHeight + P - CSS.dotBottom - CSS.dotSize;
        let cursor = containerX + B + P;
        const items = rows.map((r) => {
            cursor += r.ml;
            const liX = cursor;
            cursor += r.base + r.mr;
            const size = r.bin ? CSS.binImgSize : CSS.itemSize;
            const spread = this.wave ? ((size + WAVE_SPACING) * (r.s - 1)) / 2 : 0;
            const contentLeft = liX + (r.bin ? this.dividerWidth + CSS.binPaddingX : 0) + spread;
            const centreX = contentLeft + CSS.itemSize / 2;
            // Flex centring of the img's margin box inside the 50px content box: the margin-left shifts the img by half of it.
            const imgX = r.bin
                ? contentLeft + (CSS.itemSize - size - r.imgMl) / 2 + r.imgMl
                : contentLeft;
            const imgY = liY + (CSS.itemSize - size) / 2;
            const img = { x: imgX, y: imgY, w: size, h: size };
            // transform-origin is the img centre; matrix(s,0,0,s,0,s*t) for scale(s) translateY(t).
            const translateY = this.wave ? (size - size * r.s) / 2 : r.s * r.t;
            const w = size * r.s;
            const imgT = {
                x: imgX + size / 2 - w / 2,
                y: imgY + size / 2 + translateY - w / 2,
                w,
                h: w,
            };
            return {
                li: { x: liX, y: liY, w: r.base, h: CSS.itemSize },
                centreX,
                img,
                imgT,
                scale: r.s,
                translateY,
                marginLeft: r.ml,
                marginRight: r.mr,
                imgMarginLeft: r.imgMl,
                nameVisible: false,
                name: {
                    x: centreX - r.it.spec.labelWidth / 2,
                    y: nameY,
                    w: r.it.spec.labelWidth,
                    h: nameH,
                },
                arrow: {
                    x: centreX - CSS.arrowHalfWidth,
                    y: nameY + nameH,
                    w: CSS.arrowHalfWidth * 2,
                    h: CSS.arrowHeight,
                },
                dot: r.it.spec.hasDot
                    ? { x: centreX - CSS.dotSize / 2, y: dotY, w: CSS.dotSize, h: CSS.dotSize }
                    : null,
                divider: r.bin ? { x: liX, y: liY, w: this.dividerWidth, h: CSS.itemSize } : null,
            };
        });
        // `.name` is visible only while its li is :hover (li:hover .name { visibility: visible }).
        const hoveredLi = this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
            ? this.target.index
            : -1;
        if (hoveredLi >= 0 && hoveredLi < items.length)
            items[hoveredLi].nameVisible = true;
        return {
            packed: growth > 0,
            container: { x: containerX, y: containerY, w: containerW, h: containerH },
            dock: { x: containerX, y: dockY, w: containerW, h: CSS.dockHeight },
            items,
        };
    }
}
/**
 * The geometry as painted. Chromium snaps every box to whole pixels in the dock's own frame (see `hitTest`); that frame
 * sits half a pixel off the screen grid when the dock is an odd number of pixels wide, so the snapped boxes are moved by
 * that offset onto whole screen pixels. All distances between the parts stay exactly those of the snapped page.
 */
export function paintGeometry(g) {
    const ox = g.dock.x;
    const oy = g.dock.y;
    const dx = roundHalfUp(ox) - ox;
    const dy = roundHalfUp(oy) - oy;
    const move = (r) => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
    const snap = (r) => move(snapRect(r, ox, oy));
    return {
        container: snap(g.container),
        items: g.items.map((it) => ({
            icon: move(g.packed ? it.imgT : imgHitArea(it, ox, oy)),
            name: it.nameVisible ? snap(it.name) : null,
            arrow: it.nameVisible ? snap(it.arrow) : null,
            dot: it.dot ? snap(it.dot) : null,
            divider: it.divider ? snap(it.divider) : null,
        })),
    };
}
