/**
 * Tells the dock when something painted behind its glass has changed.
 *
 * The blur behind the glass is made from the pixels already in the frame buffer under it, and Clutter repaints only what
 * was damaged (see `DockView.damageBackdrop`). What changes under the dock while it sits still is the windows behind it:
 * their content is redrawn (`damaged`, which the compositor emits whenever a window's surface is redrawn), and they are
 * moved, resized, shown, hidden or animated, which are changes of the window actor's properties (`notify`). This listens
 * to both on every actor in the window group and says which part of the stage is affected: the window as it was and as it
 * is now.
 */

import type Clutter from "gi://Clutter";
import Meta from "gi://Meta";
import type { Rect } from "./model.js";
import { SignalManager } from "./signalManager.js";

export class BackdropDamage {
  private readonly signals = new SignalManager();
  private group: Clutter.Actor | null = null;
  /** Where each window was when it last changed: the place it leaves has changed too. */
  private readonly areas = new Map<Clutter.Actor, Rect | null>();

  /** @param onDamage called with the part of the stage that changed, or null if that cannot be told */
  constructor(private readonly onDamage: (area: Rect | null) => void) {}

  get watching(): boolean {
    return this.group !== null;
  }

  start(): void {
    if (this.group) return;
    const group = global.window_group;
    this.group = group;
    this.signals.connect(group, "child-added", (_group: Clutter.Actor, child: Clutter.Actor) => {
      this.watch(child);
      this.onDamage(null);
    });
    // The signal comes while the child is still alive, which is when its connections have to go.
    this.signals.connect(group, "child-removed", (_group: Clutter.Actor, child: Clutter.Actor) => {
      const area = this.areas.get(child) ?? null;
      this.signals.disconnectSource(child);
      this.areas.delete(child);
      this.onDamage(area);
    });
    for (const child of group.get_children()) this.watch(child);
  }

  stop(): void {
    this.signals.disconnectAll();
    this.areas.clear();
    this.group = null;
  }

  private watch(child: Clutter.Actor): void {
    if (!(child instanceof Meta.WindowActor)) return;
    this.areas.set(child, areaOf(child));
    const changed = () => this.changed(child);
    this.signals.connect(child, "damaged", changed);
    this.signals.connect(child, "notify", changed);
  }

  private changed(window: Clutter.Actor): void {
    const now = areaOf(window);
    const before = this.areas.get(window) ?? null;
    this.areas.set(window, now);
    this.onDamage(now && before ? bounds(before, now) : null);
  }
}

/** The box of an actor on the stage, or null if it cannot be told. */
function areaOf(actor: Clutter.Actor): Rect | null {
  const [x, y] = actor.get_transformed_position();
  const [w, h] = actor.get_transformed_size();
  return Number.isFinite(x + y + w + h) ? { x, y, w, h } : null;
}

/** The smallest box that holds both. */
function bounds(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    w: Math.max(a.x + a.w, b.x + b.w) - x,
    h: Math.max(a.y + a.h, b.y + b.h) - y,
  };
}
