/**
 * Repaints the blur boxes whole when Clutter has painted them in part.
 *
 * A blur box is made from the pixels that are in the frame buffer under it at the moment it is painted, and the dock
 * asks for every box to be repainted whole whenever it changes something (see DockView.damageBackdrop). But Clutter
 * paints an actor whenever its box meets any redraw, not only a redraw of the actor itself: a tooltip that is redrawn,
 * an icon, a cursor, a window animation. The frame is then clipped to that redraw alone. The rest of the box still
 * holds the previous frame, glass and icons included, and the blur mixes those into the part that was repainted: a
 * grey square behind an icon, which stays until something repaints the whole box.
 *
 * The dock cannot know every such redraw beforehand, but Clutter tells an effect which paints are not the result of a
 * redraw queued on the actor itself: they come without `ACTOR_DIRTY`. A box gets an effect in front of its blur that
 * reports exactly those paints, and the boxes are then repainted whole in the next frame.
 *
 * The repaint is queued after the paint that gave the alarm, from the stage's `after-paint`. Queued from inside the
 * paint it would reach the boxes that are painted later in the same frame, which take it for their own redraw and let
 * the next frame's strays go unnoticed: several frames to settle where one is enough.
 */

import Clutter from "gi://Clutter";
import GObject from "gi://GObject";
import { RoundedClip, supportsRoundedClip } from "./roundedClip.js";
import { SignalManager } from "./signalManager.js";

/** The name of the effect that watches a box. It is put on the box before the blur, so that its paint goes on to the blur. */
export const WATCH_EFFECT = "macos-dock-backdrop-watch";

/** Says so when its actor is painted without a redraw having been queued on that actor. */
const StrayPaintEffect = GObject.registerClass(
  class StrayPaintEffect extends Clutter.Effect {
    clip: RoundedClip | null = null;
    onStrayPaint: (() => void) | null = null;

    vfunc_paint_node(
      node: Clutter.PaintNode,
      paintContext: Clutter.PaintContext,
      flags: Clutter.EffectPaintFlags,
    ): void {
      const actor = this.get_actor();
      if (this.clip && actor) {
        // The default paint node defers the next effect until after this
        // method returns. Run it inside the clip and always restore the stack.
        const fb = paintContext.get_framebuffer();
        const region = this.clip.forActor(actor, fb);
        if (region) fb.push_region_clip(region);
        try {
          actor.continue_paint(paintContext);
        } finally {
          if (region) fb.pop_clip();
        }
      } else {
        super.vfunc_paint_node(node, paintContext, flags);
      }
      if (!(flags & Clutter.EffectPaintFlags.ACTOR_DIRTY)) this.onStrayPaint?.();
    }
  },
);

export class BackdropRepair {
  private readonly signals = new SignalManager();
  private readonly watched = new Map<Clutter.Actor, InstanceType<typeof StrayPaintEffect>>();
  /** Whether the repaint is already waiting for the end of the paint. */
  private waiting = false;

  /** `repaint` repaints every blur box whole. */
  constructor(private readonly repaint: () => void) {}

  /** Put the watching effect on a box. Call it before the box gets its blur. */
  watch(actor: Clutter.Actor, shape: "glass" | "tooltip"): void {
    const effect = new StrayPaintEffect();
    if (supportsRoundedClip()) effect.clip = new RoundedClip(shape);
    effect.onStrayPaint = () => this.repairAfterPaint(actor);
    this.watched.set(actor, effect);
    actor.add_effect_with_name(WATCH_EFFECT, effect);
  }

  unwatch(actor: Clutter.Actor): void {
    const effect = this.watched.get(actor);
    if (!effect) return;
    effect.onStrayPaint = null;
    this.watched.delete(actor);
    actor.remove_effect_by_name(WATCH_EFFECT);
  }

  /** Stop watching every box, and drop the repaint that is waiting. */
  destroy(): void {
    for (const actor of [...this.watched.keys()]) this.unwatch(actor);
    this.signals.disconnectAll();
    this.waiting = false;
  }

  private repairAfterPaint(actor: Clutter.Actor): void {
    const stage = actor.get_stage();
    if (this.waiting || !stage) return;
    this.waiting = true;
    const id = this.signals.connect(stage, "after-paint", () => {
      this.signals.disconnect(stage, id);
      this.waiting = false;
      this.repaint();
    });
  }
}
