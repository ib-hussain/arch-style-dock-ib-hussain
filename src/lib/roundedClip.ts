/**
 * Pear Dock asks KWin for one rounded blur region. In Shell the equivalent
 * is to clip the output of a single background blur, so neighbouring pixels
 * on opposite sides of a corner still come from the same sample.
 */
import type Clutter from "gi://Clutter";
import type Cogl from "gi://Cogl";
import Mtk from "gi://Mtk";
import { CSS } from "./model.js";

// Mutter 45 takes a Cairo region instead. Keep its three-box layout.
export function supportsRoundedClip(): boolean {
  return typeof Mtk.Region?.create === "function";
}

/** A device-pixel mask, owned by one effect and reused on window redraws. */
export class RoundedClip {
  private last: {
    x: number;
    y: number;
    width: number;
    height: number;
    radius: number;
    tail: number;
    region: Mtk.Region;
  } | null = null;

  constructor(private readonly shape: "glass" | "tooltip") {}

  forActor(actor: Clutter.Actor, fb: Cogl.Framebuffer): Mtk.Region | null {
    const stage = actor.get_stage();
    if (!stage?.width || !stage.height || !actor.height) return null;

    // Cogl region clips use framebuffer coordinates. The stage viewport
    // includes the monitor offset and framebuffer scale. Read the transformed
    // box during paint so the clip also follows the auto-hide slide.
    const sx = fb.get_viewport_width() / stage.width;
    const sy = fb.get_viewport_height() / stage.height;
    const [ax, ay] = actor.get_transformed_position();
    const [aw, ah] = actor.get_transformed_size();
    const x = Math.round(fb.get_viewport_x() + sx * ax);
    const y = Math.round(fb.get_viewport_y() + sy * ay);
    const width = Math.round(sx * aw);
    const height = Math.round(sy * ah);
    const scale = (sy * ah) / actor.height;
    const isLabel = this.shape === "tooltip";
    const tail = isLabel ? Math.round(CSS.arrowHeight * scale) : 0;
    const body = height - tail;
    const radius = Math.min(
      Math.round((isLabel ? CSS.nameRadius : CSS.containerRadius) * scale),
      Math.floor(Math.min(width, body) / 2),
    );
    if (radius < 1) return null;

    const last = this.last;
    if (
      last &&
      last.x === x &&
      last.y === y &&
      last.width === width &&
      last.height === height &&
      last.radius === radius &&
      last.tail === tail
    )
      return last.region;

    // Scan the upper quarter-circle at pixel centres and mirror it below.
    // Mtk merges equal consecutive spans. Never modify a submitted region.
    const region = Mtk.Region.create();
    const row = new Mtk.Rectangle({ x, y: y + radius, width, height: body - 2 * radius });
    if (row.height > 0) region.union_rectangle(row);
    row.height = 1;
    for (let i = 0; i < radius; i++) {
      const dy = radius - i - 0.5;
      const inset = Math.round(radius - Math.sqrt(radius * radius - dy * dy));
      row.x = x + inset;
      row.width = width - 2 * inset;
      row.y = y + i;
      region.union_rectangle(row);
      row.y = y + body - i - 1;
      region.union_rectangle(row);
    }
    // The tooltip and its triangle share one backdrop. Narrow the mask
    // by one logical pixel per side per row, leaving the clear corners alone.
    for (let i = 0; i < tail; i++) {
      const half = ((tail - i - 0.5) * CSS.arrowHalfWidth) / CSS.arrowHeight;
      const inset = Math.ceil(width / 2 - half);
      row.x = x + inset;
      row.width = width - 2 * inset;
      row.y = y + body + i;
      if (row.width > 0) region.union_rectangle(row);
    }
    this.last = { x, y, width, height, radius, tail, region };
    return region;
  }
}
