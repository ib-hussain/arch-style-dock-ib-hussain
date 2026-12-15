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
 * CSS Transitions Level 1, reduced to what production-mockup.html needs.
 *
 * Pure TypeScript, no `gi://` imports: the same file runs inside GNOME Shell and under plain
 * Node, where it is replayed against numbers recorded from the HTML dock in Chromium.
 *
 * Time is always a plain number of milliseconds taken from one monotonic clock.
 */

export type EasingFn = (x: number) => number;

/**
 * cubic-bezier(x1, y1, x2, y2), solved the way browsers solve it: a few Newton steps, then
 * bisection as the fallback.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EasingFn {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number): number => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number): number => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx;

  return (x: number): number => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-7) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 64; i++) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-7) break;
      if (x > v) lo = t;
      else hi = t;
      t = (hi - lo) / 2 + lo;
    }
    return sampleY(t);
  };
}

/** The CSS keyword `ease`: cubic-bezier(0.25, 0.1, 0.25, 1). */
export const EASE: EasingFn = cubicBezier(0.25, 0.1, 0.25, 1);

/** How a property type is compared and interpolated. */
export interface ValueKind<T> {
  equals(a: T, b: T): boolean;
  lerp(a: T, b: T, p: number): T;
}

export const NumberKind: ValueKind<number> = {
  equals: (a, b) => a === b,
  lerp: (a, b, p) => a + (b - a) * p,
};

/**
 * `transform: scale(s) translateY(t)` — the only transform list the HTML ever sets.
 * `null` is the keyword `none`, which interpolates as the identity of the other list.
 */
export interface ScaleTranslateY {
  s: number;
  t: number;
}
export type TransformValue = ScaleTranslateY | null;

const IDENTITY: ScaleTranslateY = { s: 1, t: 0 };

export const TransformKind: ValueKind<TransformValue> = {
  equals: (a, b) => {
    if (a === null || b === null) return a === b;
    return a.s === b.s && a.t === b.t;
  },
  lerp: (a, b, p) => {
    const from = a ?? IDENTITY;
    const to = b ?? IDENTITY;
    return { s: from.s + (to.s - from.s) * p, t: from.t + (to.t - from.t) * p };
  },
};

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** One running transition, with the bookkeeping CSS needs to retarget it later. */
export class Transition<T> {
  constructor(
    readonly from: T,
    readonly to: T,
    readonly startTime: number,
    /** Effective duration: the declared duration times the reversing shortening factor. */
    readonly duration: number,
    readonly reversingAdjustedStart: T,
    readonly reversingShorteningFactor: number,
    private readonly kind: ValueKind<T>,
    private readonly easing: EasingFn,
  ) {}

  fraction(now: number): number {
    if (this.duration <= 0) return 1;
    return clamp01((now - this.startTime) / this.duration);
  }

  /** Output of the timing function at `now`. */
  eased(now: number): number {
    return this.easing(this.fraction(now));
  }

  valueAt(now: number): T {
    return this.kind.lerp(this.from, this.to, this.eased(now));
  }

  isFinished(now: number): boolean {
    return now >= this.startTime + this.duration;
  }
}

/**
 * How an *interrupted* transition is retargeted.
 *
 * `spec`:      CSS Transitions Level 1 to the letter: the new transition starts now, from the value the
 *              interrupted one has now.
 * `lastFrame`: what Chromium does (observed, see tests/): the before-change style is the previous frame's
 *              computed style, so the new transition starts from the previous frame's value and the
 *              reversing factor is taken at the previous frame's time. `startAt` says on which clock the
 *              new transition then runs: the style-change frame (`now`) or the previous frame (`prev`).
 */
export interface RetargetPolicy {
  beforeChange: "now" | "prev";
  startAt: "now" | "prev";
  /**
   * An interrupted transition younger than this many frames is retargeted by the spec rule instead
   * (Chromium has not yet taken its first sample of it). 0 = never.
   */
  youngFrames?: number;
}

export const SPEC_RETARGET: RetargetPolicy = { beforeChange: "now", startAt: "now" };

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
export const CHROMIUM_MARGIN_RETARGET: RetargetPolicy = {
  beforeChange: "prev",
  startAt: "now",
  youngFrames: 1.5,
};
export const CHROMIUM_TRANSFORM_RETARGET: RetargetPolicy = {
  beforeChange: "prev",
  startAt: "prev",
};

/**
 * A property that transitions. `setSpecified` is the style change event: call it once per
 * frame with the value the style cascade now asks for; the algorithm in CSS Transitions
 * Level 1 section 3 decides whether to start, keep, reverse or replace a transition.
 */
export class AnimatedProperty<T> {
  private specified: T;
  private running: Transition<T> | null = null;

  constructor(
    initial: T,
    private readonly kind: ValueKind<T>,
    /** transition-duration in ms (delay is always 0 in the HTML). */
    private readonly duration: number,
    private readonly easing: EasingFn = EASE,
    private readonly retarget: RetargetPolicy = SPEC_RETARGET,
  ) {
    this.specified = initial;
  }

  /** The after-change value: where the property is heading, or already is. */
  get target(): T {
    return this.specified;
  }

  get transition(): Transition<T> | null {
    return this.running;
  }

  isRunning(now: number): boolean {
    return this.running !== null && !this.running.isFinished(now);
  }

  setSpecified(
    after: T,
    now: number,
    prevNow: number = now,
    policy: RetargetPolicy = this.retarget,
  ): void {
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
        this.running = new Transition(
          this.specified,
          after,
          now,
          this.duration,
          this.specified,
          1,
          this.kind,
          this.easing,
        );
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
      const factor = clamp01(
        Math.abs(
          run.eased(sampleAt) * run.reversingShorteningFactor + (1 - run.reversingShorteningFactor),
        ),
      );
      this.running = new Transition(
        current,
        after,
        startAt,
        this.duration * factor,
        run.to,
        factor,
        this.kind,
        this.easing,
      );
    } else {
      this.running = new Transition(
        current,
        after,
        startAt,
        this.duration,
        current,
        1,
        this.kind,
        this.easing,
      );
    }
    this.specified = after;
  }

  /** The computed value at `now`. */
  valueAt(now: number): T {
    const run = this.running;
    if (run === null) return this.specified;
    if (run.isFinished(now)) return this.specified;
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
} as const;

/** focus(index) in the page's script: [offset from the hovered icon, scale, translateY]. */
export const FOCUS_TABLE: ReadonlyArray<readonly [number, number, number]> = [
  [-2, 1.1, 0],
  [-1, 1.2, -6],
  [0, 1.5, -10],
  [1, 1.2, -6],
  [2, 1.1, 0],
];

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type ItemKind = "icon" | "bin";

export interface ItemSpec {
  /** Stable key (app id); state survives list changes by key. */
  id: string;
  kind: ItemKind;
  /** Border-box width of the tooltip (text width + 2 * 15px padding). */
  labelWidth: number;
  /** Whether the `.li-1::after` dot is drawn under this item. */
  hasDot: boolean;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ItemGeometry {
  /** li border box. */
  li: Rect;
  /** Horizontal centre of the li content box (tooltip, dot and icon are centred on it). */
  centreX: number;
  /** img box before its transform. */
  img: Rect;
  /** img bounding box after `transform` (what is painted and hit-tested). */
  imgT: Rect;
  /** Computed transform matrix: uniform scale and vertical translation in px. */
  scale: number;
  translateY: number;
  marginLeft: number;
  marginRight: number;
  imgMarginLeft: number;
  nameVisible: boolean;
  name: Rect;
  arrow: Rect;
  dot: Rect | null;
  /** `.li-bin`'s border-left (null for every other item). */
  divider: Rect | null;
}

export interface Geometry {
  /** Packed zoom uses the same fractional icon edges for picking and painting. */
  packed?: boolean;
  /** .dock-container border box. */
  container: Rect;
  /** .dock box (60px tall, same width as the container). */
  dock: Rect;
  items: ItemGeometry[];
}

export type Target =
  | { kind: "none" }
  | { kind: "container" }
  | { kind: "li" | "img" | "name"; index: number };

export interface TickResult {
  geometry: Geometry;
  /** True while another tick is needed (transitions running or hover still settling). */
  animating: boolean;
  hoveredLi: number;
  hoveredImg: number;
}

export interface ModelOptions {
  /** Use a continuous, bottom-anchored zoom instead of the reference focus table. */
  smoothZoom?: boolean;
  /** Device scale of the output; the 1.5px divider is snapped to whole device pixels like Chromium does. */
  scale?: number;
  /**
   * Hit-test the pointer the way Chromium does (a 1x1 pixel box against pixel-snapped shapes, see `hitTest`), which is
   * what keeps hover boundaries where they are in the HTML dock. `false` tests the exact point against exact edges.
   */
  chromiumPointerBox?: boolean;
  /**
   * Which geometry the pointer is tested against in a frame: the one left by the previous frame, or the one the
   * transitions have just advanced to for this frame.
   */
  hitAgainst?: "previous" | "current";
  /**
   * How interrupted transitions are retargeted, per property family. The defaults are what Chromium was measured to do
   * (see `CHROMIUM_MARGIN_RETARGET`); pass `SPEC_RETARGET` for CSS Transitions Level 1 to the letter.
   */
  retargetMargin?: RetargetPolicy;
  retargetTransform?: RetargetPolicy;
}

// ---------------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------------

/**
 * How Chromium's hit test meets the elements of the page (measured with elementFromPoint at 0.01px steps and with real
 * mouse moves, then checked against full 1px hit maps; see tests/):
 *
 * - The pointer is a 1x1 box [x, x+1) x [y, y+1), so it reaches a box one pixel early on its left and top sides and
 *   exactly on its right and bottom sides.
 * - An element with rounded corners (container, tooltip, dot) must pass that box test against its layout rectangle and
 *   then an exact overlap test of the pointer box with its border shape. The shape is built from the border box snapped
 *   to whole pixels in the dock's own coordinate space (the page translates `.dock` by -50%, so that space sits half a
 *   pixel off the screen grid whenever the dock is an odd number of pixels wide).
 * - An img has no border shape. While its transform is anything but the identity (Chromium drops an identity matrix, so
 *   `none` and `scale(1) translateY(0px)` count as no transform) it is a layer of its own whose origin is snapped: its
 *   hit area is its box snapped as above, then transformed about the unsnapped centre of the box. The bin icon (a 47px
 *   img centred in a 50px content box) sits on a .5 offset, so while magnified or hovered its hit area is half a pixel
 *   off its painted box in both directions. Icons at whole-pixel offsets are unaffected.
 */
export interface HitSlop {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export const POINTER_BOX: HitSlop = { left: 1, right: 0, top: 1, bottom: 0 };
const EXACT: HitSlop = { left: 0, right: 0, top: 0, bottom: 0 };

/** The pointer as a half-open box [x0, x1) x [y0, y1). */
interface PointerBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const overlapsRect = (r: Rect, b: PointerBox): boolean =>
  b.x1 > r.x && b.x0 < r.x + r.w && b.y1 > r.y && b.y0 < r.y + r.h;

/** Does the box overlap the rectangle `r` with all four corners rounded by `radius`? */
const overlapsRounded = (r: Rect, radius: number, b: PointerBox): boolean => {
  if (!overlapsRect(r, b)) return false;
  const rad = Math.min(radius, r.w / 2, r.h / 2);
  if (rad <= 0) return true;

  // The box misses the shape only if what is left of it inside the rectangle lies wholly in one corner square and even
  // its nearest point is outside that corner's arc.
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  const ox0 = Math.max(b.x0, r.x);
  const ox1 = Math.min(b.x1, right);
  const oy0 = Math.max(b.y0, r.y);
  const oy1 = Math.min(b.y1, bottom);
  let cx: number;
  let nx: number;
  if (ox1 <= r.x + rad) {
    cx = r.x + rad;
    nx = ox1;
  } else if (ox0 >= right - rad) {
    cx = right - rad;
    nx = ox0;
  } else {
    return true;
  }
  let cy: number;
  let ny: number;
  if (oy1 <= r.y + rad) {
    cy = r.y + rad;
    ny = oy1;
  } else if (oy0 >= bottom - rad) {
    cy = bottom - rad;
    ny = oy0;
  } else {
    return true;
  }
  return (nx - cx) * (nx - cx) + (ny - cy) * (ny - cy) < rad * rad;
};

/** LayoutUnit.Round(): halves round up. The hair absorbs floating-point noise on values that are exactly .5. */
export const roundHalfUp = (v: number): number => Math.floor(v + 0.5 + 1e-9);

/**
 * PixelSnappedIntRect in the dock's coordinate space, whose origin is (ox, oy): the corner snaps to a whole pixel and
 * the size is round(far edge) - round(near edge).
 */
export function snapRect(r: Rect, ox: number, oy: number): Rect {
  const x0 = roundHalfUp(r.x - ox);
  const y0 = roundHalfUp(r.y - oy);
  const x1 = roundHalfUp(r.x + r.w - ox);
  const y1 = roundHalfUp(r.y + r.h - oy);
  return { x: ox + x0, y: oy + y0, w: x1 - x0, h: y1 - y0 };
}

/** The area of an img that catches the pointer: its snapped box under its transform (`transform-origin: 50% 50%`). */
export function imgHitArea(it: ItemGeometry, ox: number, oy: number): Rect {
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

export function unionRects(rects: Rect[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    if (r.w <= 0 || r.h <= 0) continue;
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  if (x0 === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Everything that can catch the pointer or paint outside the container right now. */
export function paintedBounds(g: Geometry): Rect {
  const parts: Rect[] = [g.container];
  for (const it of g.items) {
    parts.push(it.imgT);
    if (it.nameVisible) {
      parts.push(it.name, it.arrow);
    }
    if (it.dot) parts.push(it.dot);
  }
  return unionRects(parts);
}

const sameTarget = (a: Target, b: Target): boolean => {
  if (a.kind !== b.kind) return false;
  if (a.kind === "li" || a.kind === "img" || a.kind === "name") {
    return (b as { index: number }).index === a.index;
  }
  return true;
};

const NONE: Target = { kind: "none" };

/**
 * Topmost element under (px, py), in the page's paint order: later siblings paint over earlier
 * ones, an item's dot over its icon over its tooltip, all of them over the li boxes, which sit
 * over the container. A pseudo-element hits as the element it belongs to (the dot is li-1, the
 * arrow is the tooltip). With `exact` the pointer is a point tested against the painted geometry
 * instead of Chromium's pixel box and snapped shapes.
 */
export function hitTest(g: Geometry, px: number, py: number, exact: boolean): Target {
  const k = exact ? EXACT : POINTER_BOX;
  const b: PointerBox = { x0: px - k.right, y0: py - k.bottom, x1: px + k.left, y1: py + k.top };
  const ox = g.dock.x;
  const oy = g.dock.y;
  /** Rounded element: the box test on the layout rectangle, then the border shape from the snapped rectangle. */
  const inShape = (r: Rect, radius: number): boolean =>
    overlapsRect(r, b) && overlapsRounded(exact ? r : snapRect(r, ox, oy), radius, b);

  for (let j = g.items.length - 1; j >= 0; j--) {
    const it = g.items[j];
    if (it.dot && inShape(it.dot, CSS.dotSize / 2)) return { kind: "li", index: j };
    const identity = it.scale === 1 && it.translateY === 0;
    if (overlapsRect(exact || identity || g.packed ? it.imgT : imgHitArea(it, ox, oy), b))
      return { kind: "img", index: j };
    if (it.nameVisible && (inShape(it.name, CSS.nameRadius) || overlapsRect(it.arrow, b)))
      return { kind: "name", index: j };
  }
  for (let j = 0; j < g.items.length; j++) {
    if (overlapsRect(g.items[j].li, b)) return { kind: "li", index: j };
  }
  if (inShape(g.container, CSS.containerRadius)) return { kind: "container" };
  return NONE;
}

// ---------------------------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------------------------

interface ItemState {
  spec: ItemSpec;
  /** The inline `style.transform` the page's script has written (null = never written). */
  transformSpec: TransformValue;
  marginLeft: AnimatedProperty<number>;
  marginRight: AnimatedProperty<number>;
  transform: AnimatedProperty<TransformValue>;
  imgMarginLeft: AnimatedProperty<number>;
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
  private readonly strength = new AnimatedProperty(0, NumberKind, 200, (x) => 1 - (1 - x) ** 3);
  private x = 0;
  private destination = 0;

  aim(pointerX: number | null, now: number): void {
    if (pointerX !== null) {
      if (this.strength.valueAt(now) === 0) this.x = pointerX;
      this.destination = pointerX;
    } else {
      this.destination = this.x;
    }
    this.strength.setSpecified(pointerX === null ? 0 : 1, now);
  }

  advance(now: number, prev: number): void {
    // A new event may restart the ticker after seconds of inactivity.
    // Do not count that idle time as motion toward a newly selected icon.
    const elapsed = Math.min(40, now - prev);
    const gap = this.destination - this.x;
    this.x = Math.abs(gap) < 0.1 ? this.destination : this.x + gap * (1 - Math.exp(-elapsed / 40));
  }

  idle(now: number): boolean {
    return this.x === this.destination && !this.strength.isRunning(now);
  }

  /** Reserve each icon's growth in its own slot. Limit the entire wave
   * together if it would take the end icons past the monitor edges. */
  expand(
    rows: { ml: number; base: number; s: number; bin: boolean }[],
    left: number,
    available: number,
    now: number,
  ): number {
    const strength = this.strength.valueAt(now);
    if (!strength || available <= 0) return 0;
    let extra = 0;
    for (const row of rows) {
      const centre = left + row.ml + row.base - CSS.itemSize / 2 - (row.bin ? CSS.binPaddingX : 0);
      left += row.ml + row.base;
      // A one-slot standard deviation keeps the peak near the pointer at both ends.
      const distance = (this.x - centre) / CSS.itemSize;
      row.s = 1 + 0.5 * strength * Math.exp(-0.5 * distance * distance);
      extra += (row.s - 1) * ((row.bin ? CSS.binImgSize : CSS.itemSize) + WAVE_SPACING);
    }
    if (!extra) return 0;
    const fraction = Math.min(1, available / extra);
    for (const row of rows) {
      row.s = 1 + (row.s - 1) * fraction;
      row.base += (row.s - 1) * ((row.bin ? CSS.binImgSize : CSS.itemSize) + WAVE_SPACING);
    }
    return extra * fraction;
  }
}

export class DockModel {
  private readonly wave: ZoomWave | null;
  private viewportWidth = Infinity;
  private items: ItemState[] = [];
  private centreX = 0;
  private bottomY = 0;
  private readonly dividerWidth: number;
  private readonly exact: boolean;
  private readonly hitAgainst: "previous" | "current";
  private readonly retargetMargin: RetargetPolicy;
  private readonly retargetTransform: RetargetPolicy;
  private lastTickTime = 0;

  private pointer: { x: number; y: number } | null = null;
  private target: Target = NONE;
  private pointerDirty = false;
  private layoutDirty = true;
  private lastLayoutSignature = "";
  private geometry: Geometry;

  constructor(opts: ModelOptions = {}) {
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
  setViewport(centreX: number, bottomY: number, width = Infinity): void {
    if (centreX === this.centreX && bottomY === this.bottomY && width === this.viewportWidth)
      return;
    this.viewportWidth = width;
    this.centreX = centreX;
    this.bottomY = bottomY;
    this.layoutDirty = true;
    this.geometry = this.computeGeometry(this.lastTickTime);
  }

  /** Replace the item list. State (running transitions, inline transform) is kept per id. */
  setItems(specs: ItemSpec[]): void {
    // The hover target is an index, whereas transitions follow the app ID.
    // After reordering, even a hit on the same index needs a new focus table.
    if (
      this.items.length !== specs.length ||
      specs.some((spec, i) => spec.id !== this.items[i].spec.id)
    ) {
      if (this.target.kind === "img") this.resetIcons();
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
        marginLeft: new AnimatedProperty(
          bin ? CSS.binMarginLeft : 0,
          NumberKind,
          CSS.liTransitionMs,
          EASE,
          this.retargetMargin,
        ),
        marginRight: new AnimatedProperty(
          0,
          NumberKind,
          CSS.liTransitionMs,
          EASE,
          this.retargetMargin,
        ),
        transform: new AnimatedProperty<TransformValue>(
          null,
          TransformKind,
          bin ? CSS.binImgTransitionMs : CSS.icoTransitionMs,
          EASE,
          this.retargetTransform,
        ),
        imgMarginLeft: new AnimatedProperty(
          0,
          NumberKind,
          CSS.binImgTransitionMs,
          EASE,
          this.retargetMargin,
        ),
      };
    });
    this.layoutDirty = true;
    this.lastLayoutSignature = "";
    this.geometry = this.computeGeometry(this.lastTickTime);
  }

  /** Pointer position in the same coordinates as the viewport, or null when it is not on this output. */
  setPointer(x: number | null, y: number | null): void {
    const next = x === null || y === null ? null : { x, y };
    const same =
      (next === null && this.pointer === null) ||
      (next !== null &&
        this.pointer !== null &&
        next.x === this.pointer.x &&
        next.y === this.pointer.y);
    if (same) return;
    this.pointer = next;
    this.pointerDirty = true;
  }

  get currentGeometry(): Geometry {
    return this.geometry;
  }

  get hoverTarget(): Target {
    return this.target;
  }

  /** True when a tick would change nothing (no transition running, no hover update pending). */
  isIdle(now: number): boolean {
    if (this.pointerDirty || this.layoutDirty) return false;
    if (this.wave) return this.wave.idle(now);
    return !this.items.some(
      (it) =>
        it.marginLeft.isRunning(now) ||
        it.marginRight.isRunning(now) ||
        it.transform.isRunning(now) ||
        it.imgMarginLeft.isRunning(now),
    );
  }

  /**
   * One frame at time `now`: hover update, page script, style change event, new geometry.
   * Hit-testing uses the previous frame's geometry, as a browser does.
   */
  tick(now: number): TickResult {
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
      if (this.target.kind === "none") this.wave.aim(null, now);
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
      const binPadding =
        !fromPointerEvent &&
        next.kind === "container" &&
        this.target.kind === "li" &&
        this.items[this.target.index]?.spec.kind === "bin";
      // The raised Bin can also leave a stationary pointer on the
      // bottom row of its own slot. Reversing the zoom there would put
      // the image back under the pointer and restart the same transition.
      const lifted =
        !fromPointerEvent &&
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

    const hoveredLi =
      this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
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
  private restyle(now: number, prev: number, fromPointerEvent: boolean, layoutMoved = false): void {
    const margin = fromPointerEvent ? this.retargetMargin : SPEC_RETARGET;
    const transform = fromPointerEvent && layoutMoved ? this.retargetTransform : SPEC_RETARGET;
    const hoveredLi =
      this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
        ? this.target.index
        : -1;
    const hoveredImg = this.target.kind === "img" ? this.target.index : -1;
    this.items.forEach((it, i) => {
      const bin = it.spec.kind === "bin";
      const hovered = i === hoveredLi;
      // li:hover { margin: 0 13px } beats .li-bin { margin-left: 20px } on specificity, so a hovered bin loses its 20px.
      it.marginLeft.setSpecified(
        hovered ? CSS.hoverMargin : bin ? CSS.binMarginLeft : 0,
        now,
        prev,
        margin,
      );
      it.marginRight.setSpecified(hovered ? CSS.hoverMargin : 0, now, prev, margin);
      it.transform.setSpecified(it.transformSpec, now, prev, transform);
      if (bin)
        it.imgMarginLeft.setSpecified(
          i === hoveredImg ? CSS.binImgHoverMarginLeft : 0,
          now,
          prev,
          margin,
        );
    });
  }

  // -------------------------------------------------------------------------------------------

  /** mouseleave on an img -> resetIcons();  mouseover on an img -> focus(index). */
  private runPageScript(from: Target, to: Target): void {
    if (from.kind === "img" && !(to.kind === "img" && to.index === from.index)) this.resetIcons();
    if (to.kind === "img" && !(from.kind === "img" && from.index === to.index))
      this.focus(to.index);
  }

  private resetIcons(): void {
    for (const it of this.items) it.transformSpec = { s: 1, t: 0 };
  }

  private focus(index: number): void {
    this.resetIcons();
    for (const [offset, s, t] of FOCUS_TABLE) {
      const it = this.items[index + offset];
      if (it) it.transformSpec = { s, t };
    }
  }

  private computeGeometry(now: number): Geometry {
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
    const growth =
      this.wave?.expand(
        rows,
        this.centreX - contentWidth / 2,
        this.viewportWidth - restWidth,
        now,
      ) ?? 0;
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
    const items: ItemGeometry[] = rows.map((r) => {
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
      const img: Rect = { x: imgX, y: imgY, w: size, h: size };

      // transform-origin is the img centre; matrix(s,0,0,s,0,s*t) for scale(s) translateY(t).
      const translateY = this.wave ? (size - size * r.s) / 2 : r.s * r.t;
      const w = size * r.s;
      const imgT: Rect = {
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
    const hoveredLi =
      this.target.kind === "li" || this.target.kind === "img" || this.target.kind === "name"
        ? this.target.index
        : -1;
    if (hoveredLi >= 0 && hoveredLi < items.length) items[hoveredLi].nameVisible = true;

    return {
      packed: growth > 0,
      container: { x: containerX, y: containerY, w: containerW, h: containerH },
      dock: { x: containerX, y: dockY, w: containerW, h: CSS.dockHeight },
      items,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// Painting: where the GNOME layer draws things
// ---------------------------------------------------------------------------------------------

/** Whole-pixel placement of one item's parts, in the same global coordinates as `Geometry`. */
export interface PaintItem {
  /** The img after its transform: whole pixels at rest, fractional while it moves. */
  icon: Rect;
  /** Tooltip border box and its arrow's 20x10 box; null while the tooltip is hidden. */
  name: Rect | null;
  arrow: Rect | null;
  dot: Rect | null;
  divider: Rect | null;
}

export interface PaintGeometry {
  container: Rect;
  items: PaintItem[];
}

/**
 * The geometry as painted. Chromium snaps every box to whole pixels in the dock's own frame (see `hitTest`); that frame
 * sits half a pixel off the screen grid when the dock is an odd number of pixels wide, so the snapped boxes are moved by
 * that offset onto whole screen pixels. All distances between the parts stay exactly those of the snapped page.
 */
export function paintGeometry(g: Geometry): PaintGeometry {
  const ox = g.dock.x;
  const oy = g.dock.y;
  const dx = roundHalfUp(ox) - ox;
  const dy = roundHalfUp(oy) - oy;
  const move = (r: Rect): Rect => ({ x: r.x + dx, y: r.y + dy, w: r.w, h: r.h });
  const snap = (r: Rect): Rect => move(snapRect(r, ox, oy));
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
