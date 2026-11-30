/**
 * CSS Transitions Level 1, reduced to what macos-dock.html needs.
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
 * What Chromium was measured to do (tests/replay.mjs, recordings of macos-dock.html) when a pointer event interrupts a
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
