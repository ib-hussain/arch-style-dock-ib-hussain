/**
 * The dock's actors. This file only draws: every position, size, scale and visibility it applies comes from the
 * geometry of src/lib/model.ts (the HTML dock layout, hover and transitions), and every look it gives an actor
 * comes from stylesheet.css (the HTML dock CSS).
 *
 * Actor tree, bottom to top, which is the page's paint order:
 *
 *   root                 non-reactive strip along the bottom edge of the monitor
 *     blur               one rounded region, or three boxes on Mutter 45
 *     container          .dock-container   (reactive; the glass)
 *     divider            .li-bin's border-left
 *     icon, dot          each li's img and its `::after` dot, item after item
 *     tooltip, arrow     .name and .name::after (one shared pair, moved to the hovered item)
 *
 * Every drawn box is a whole-pixel rectangle chosen by `paintGeometry`; an icon is placed at a whole-pixel position
 * and then scaled and nudged with the actor's own transform (scale, translation), which is what the page does with
 * `transform: scale() translateY()` on the img. The texture of an icon is rendered at its largest size in this file.
 */
import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import Shell from "gi://Shell";
import St from "gi://St";
import { BackdropRepair } from "./backdropRepair.js";
import { CSS, FOCUS_TABLE, paintGeometry } from "./model.js";
import { supportsRoundedClip } from "./roundedClip.js";
import { SignalManager } from "./signalManager.js";
/** St uses Pango for both measuring and painting. Register the family before
 * the first width request. The font map lives for the Shell process, so reuse
 * existing faces across toggles and leave the desktop font settings alone. */
function loadTooltipFonts(label, extensionPath) {
    const map = label.clutter_text.get_pango_context().get_font_map();
    if (typeof map?.add_font_file !== "function" || map.get_family("San Francisco Display"))
        return;
    try {
        for (const weight of [400, 700]) {
            map.add_font_file(`${extensionPath}/assets/dock-${weight}.ttf`);
        }
    }
    catch (error) {
        // A damaged or partial installation must still leave the dock usable.
        console.warn(`macos-dock: could not load a tooltip font: ${error}`);
    }
}
/** Height of the strip the dock is drawn in. The highest thing painted is the tooltip, 69px above the container. */
export const STRIP_HEIGHT = 160;
/** `backdrop-filter: blur(13px)`: a Gaussian blur with a standard deviation of 13 CSS pixels. */
const BLUR_SIGMA = 13;
const BLUR_EFFECT = "macos-dock-blur";
/**
 * Icon rendering belongs with the view so that texture size and actor placement are defined in one place.
 * The texture is 75 logical pixels: a 50px icon multiplied by the model's maximum 1.5x magnification.
 */
export const ICON_TEXTURE_SIZE = Math.ceil(CSS.itemSize * Math.max(...FOCUS_TABLE.map(([, scale]) => scale)));
/**
 * Fallback for Mutter 45: one box as tall as the glass and as wide as it is between its rounded
 * corners, and one box down each end between the corners. Together they are the glass without its four corner squares,
 * which a blurred rectangle would show outside the rounded corners. No two boxes overlap.
 *
 * A box is blurred from the pixels under itself alone, so the glass is cut in as few pieces as that allows: at every
 * joint the blur of one box meets the blur of the next.
 */
export function blurBoxes(glass) {
    const radius = Math.min(CSS.containerRadius, Math.floor(glass.w / 2), Math.floor(glass.h / 2));
    const end = { y: glass.y + radius, w: radius, h: glass.h - 2 * radius };
    return [
        { x: glass.x + radius, y: glass.y, w: glass.w - 2 * radius, h: glass.h },
        { x: glass.x, ...end },
        { x: glass.x + glass.w - radius, ...end },
    ];
}
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** The last box applied to an actor, so that unchanged values are not sent to Clutter again. */
class RectPlacement {
    x = Number.NaN;
    y = Number.NaN;
    w = Number.NaN;
    h = Number.NaN;
    apply(actor, r, originX, originY) {
        const x = r.x - originX;
        const y = r.y - originY;
        if (x !== this.x || y !== this.y) {
            actor.set_position(x, y);
            this.x = x;
            this.y = y;
        }
        if (r.w !== this.w || r.h !== this.h) {
            actor.set_size(r.w, r.h);
            this.w = r.w;
            this.h = r.h;
        }
    }
}
/**
 * The same for an icon, which keeps a whole-pixel position and puts the fraction into the actor's translation, so
 * that a still icon is drawn on whole pixels whatever the allocation does with fractional positions.
 */
class IconPlacement {
    x = Number.NaN;
    y = Number.NaN;
    fx = Number.NaN;
    fy = Number.NaN;
    scale = Number.NaN;
    apply(actor, quad, originX, originY) {
        const wholeX = Math.floor(quad.x);
        const wholeY = Math.floor(quad.y);
        const fx = quad.x - wholeX;
        const fy = quad.y - wholeY;
        const scale = quad.w / ICON_TEXTURE_SIZE;
        if (wholeX - originX !== this.x || wholeY - originY !== this.y) {
            this.x = wholeX - originX;
            this.y = wholeY - originY;
            actor.set_position(this.x, this.y);
        }
        if (fx !== this.fx || fy !== this.fy) {
            this.fx = fx;
            this.fy = fy;
            actor.set_translation(fx, fy, 0);
        }
        if (scale !== this.scale) {
            this.scale = scale;
            actor.set_scale(scale, scale);
        }
    }
}
export class DockView {
    input;
    signals = new SignalManager();
    root;
    container;
    /** Use one continuous blur when the framebuffer can clip it to the glass. */
    blurRegions;
    blurPlacements;
    tooltipBlur;
    tooltipBlurPlacement = new RectPlacement();
    tooltipBox = null;
    backdrops;
    /** Repaints the boxes whole when Clutter paints one of them for a redraw that is not its own. */
    repair = new BackdropRepair(() => this.redrawBackdrop());
    /** The glass as it was last drawn, in stage coordinates with the dock revealed: what the blur is made from. */
    glass = null;
    tooltip;
    tooltipLabel;
    arrow;
    containerPlacement = new RectPlacement();
    tooltipPlacement = new RectPlacement();
    arrowPlacement = new RectPlacement();
    items = [];
    originX = 0;
    originY = 0;
    shownLabel = "";
    blurEnabled = false;
    scale;
    constructor(input, scale, extensionPath) {
        this.input = input;
        this.scale = scale;
        // Hidden until the dock has something to show and is allowed to be seen (see Dock.updateVisibility).
        this.root = new St.Widget({ name: "macos-dock", reactive: false, visible: false });
        // The hidden dock is wholly below the monitor; its independent edge sensor lives in Dock.
        this.root.translation_y = STRIP_HEIGHT;
        this.container = new St.Widget({
            style_class: "macos-dock-container",
            reactive: true,
            visible: false,
        });
        this.blurRegions = Array.from({ length: supportsRoundedClip() ? 1 : 3 }, () => new St.Widget({
            style_class: "macos-dock-blur-region",
            reactive: false,
            visible: false,
        }));
        this.blurPlacements = this.blurRegions.map(() => new RectPlacement());
        this.tooltipBlur = supportsRoundedClip()
            ? new St.Widget({
                style_class: "macos-dock-tooltip-blur",
                reactive: false,
                visible: false,
            })
            : null;
        this.backdrops = this.tooltipBlur ? [...this.blurRegions, this.tooltipBlur] : this.blurRegions;
        this.tooltipLabel = new St.Label({
            style_class: "macos-dock-tooltip-label",
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        loadTooltipFonts(this.tooltipLabel, extensionPath);
        this.tooltip = new St.Bin({
            style_class: "macos-dock-tooltip",
            child: this.tooltipLabel,
            reactive: true,
            visible: false,
        });
        this.arrow = new St.DrawingArea({
            style_class: "macos-dock-tooltip-arrow",
            reactive: true,
            visible: false,
        });
        this.signals.connect(this.arrow, "repaint", () => drawArrow(this.arrow));
        for (const actor of this.blurRegions)
            this.root.add_child(actor);
        this.root.add_child(this.container);
        if (this.tooltipBlur)
            this.root.add_child(this.tooltipBlur);
        this.root.add_child(this.tooltip);
        this.root.add_child(this.arrow);
        this.wire(this.container);
        this.wire(this.tooltip);
        this.wire(this.arrow);
    }
    /** Put the strip along the bottom edge of a monitor; the model's viewport must be set to the same monitor. */
    setMonitor(monitor) {
        this.originX = monitor.x;
        this.originY = monitor.y + monitor.height - STRIP_HEIGHT;
        this.root.set_position(this.originX, this.originY);
        this.root.set_size(monitor.width, STRIP_HEIGHT);
    }
    /** Edge reveal is outside the page; when visible the root sits at the page's exact coordinates. */
    setRevealed(revealed, animate = true, duration = CSS.liTransitionMs) {
        this.root.remove_all_transitions();
        const translation_y = revealed ? 0 : STRIP_HEIGHT;
        if (animate && this.root.get_stage())
            // GJS accepts the GObject property spelling; @girs currently types the ease() key as translationY.
            this.root.ease({
                translation_y,
                duration,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        else
            this.root.translation_y = translation_y;
    }
    /** The output's device scale: needed for the blur, whose radius is in device pixels. */
    setScale(scale) {
        this.scale = scale;
        for (const actor of this.backdrops) {
            const effect = actor.get_effect(BLUR_EFFECT);
            if (effect instanceof Shell.BlurEffect)
                effect.set_radius(this.blurRadius());
        }
    }
    /** `backdrop-filter: blur(13px)`, constrained to the glass. */
    setBlur(enabled) {
        if (enabled === this.blurEnabled)
            return;
        this.blurEnabled = enabled;
        for (const actor of this.backdrops) {
            if (enabled) {
                // The watch goes first: what it is given to paint is the blur.
                this.repair.watch(actor, actor === this.tooltipBlur ? "tooltip" : "glass");
                actor.add_effect_with_name(BLUR_EFFECT, new Shell.BlurEffect({
                    mode: Shell.BlurMode.BACKGROUND,
                    radius: this.blurRadius(),
                    brightness: 1,
                }));
            }
            else {
                actor.remove_effect_by_name(BLUR_EFFECT);
                this.repair.unwatch(actor);
            }
        }
        for (const actor of this.backdrops) {
            const visible = actor === this.tooltipBlur ? this.tooltip.visible : this.container.visible;
            if (enabled && visible)
                actor.show();
            else
                actor.hide();
        }
    }
    /**
     * Width of a tooltip for this text: the text plus the page's 15px of padding on both sides. Needs the strip to be on
     * the stage (the font comes from the theme).
     */
    measureTooltip(text) {
        this.tooltipLabel.set_text(text);
        this.shownLabel = text;
        const [, natural] = this.tooltipLabel.get_preferred_width(-1);
        return natural + 2 * CSS.namePaddingX;
    }
    iconOf(id) {
        return this.items.find((item) => item.id === id)?.icon ?? null;
    }
    /** Bring the actors in line with a new list, keeping the actors of items that stay. */
    setItems(entries) {
        const previous = new Map(this.items.map((item) => [item.id, item]));
        const next = [];
        for (const entry of entries) {
            let item = previous.get(entry.id);
            if (item)
                previous.delete(entry.id);
            else
                item = this.createItem(entry);
            item.label = entry.label;
            this.syncDot(item, entry.hasDot);
            next.push(item);
        }
        for (const removed of previous.values()) {
            this.signals.disconnectSource(removed.icon);
            if (removed.divider)
                this.signals.disconnectSource(removed.divider);
            if (removed.dot)
                this.signals.disconnectSource(removed.dot);
            removed.icon.destroy();
            removed.divider?.destroy();
            removed.dot?.destroy();
        }
        this.items = next;
        this.restack();
    }
    /** Draw one frame of the model's geometry. `hoveredLi` is the item whose tooltip is shown, or -1. */
    apply(geometry, hoveredLi) {
        const paint = paintGeometry(geometry);
        const ox = this.originX;
        const oy = this.originY;
        if (!this.container.visible)
            this.container.show();
        this.containerPlacement.apply(this.container, paint.container, ox, oy);
        this.glass = paint.container;
        const boxes = this.blurRegions.length === 1 ? [paint.container] : blurBoxes(paint.container);
        for (let i = 0; i < this.blurRegions.length; i++) {
            const actor = this.blurRegions[i];
            this.blurPlacements[i].apply(actor, boxes[i], ox, oy);
            if (this.blurEnabled && !actor.visible)
                actor.show();
            if (!this.blurEnabled && actor.visible)
                actor.hide();
        }
        const count = Math.min(this.items.length, paint.items.length);
        for (let i = 0; i < count; i++) {
            const item = this.items[i];
            const part = paint.items[i];
            item.iconPlacement.apply(item.icon, part.icon, ox, oy);
            if (item.divider && part.divider) {
                item.dividerPlacement.apply(item.divider, part.divider, ox, oy);
                if (!item.divider.visible)
                    item.divider.show();
            }
            if (item.dot && part.dot) {
                item.dotPlacement.apply(item.dot, part.dot, ox, oy);
                if (!item.dot.visible)
                    item.dot.show();
            }
            if (!item.placed) {
                item.placed = true;
                item.icon.show();
            }
        }
        const hovered = hoveredLi >= 0 && hoveredLi < count ? paint.items[hoveredLi] : null;
        if (hovered?.name && hovered.arrow) {
            const label = this.items[hoveredLi].label;
            if (label !== this.shownLabel) {
                this.tooltipLabel.set_text(label);
                this.shownLabel = label;
            }
            if (this.tooltipBlur) {
                this.tooltipBox = { ...hovered.name, h: hovered.name.h + hovered.arrow.h };
                this.tooltipBlurPlacement.apply(this.tooltipBlur, this.tooltipBox, ox, oy);
                if (this.blurEnabled && !this.tooltipBlur.visible)
                    this.tooltipBlur.show();
            }
            this.tooltipPlacement.apply(this.tooltip, hovered.name, ox, oy);
            this.arrowPlacement.apply(this.arrow, hovered.arrow, ox, oy);
            if (!this.tooltip.visible)
                this.tooltip.show();
            if (!this.arrow.visible)
                this.arrow.show();
        }
        else {
            this.tooltipBox = null;
            if (this.tooltipBlur?.visible)
                this.tooltipBlur.hide();
            if (this.tooltip.visible)
                this.tooltip.hide();
            if (this.arrow.visible)
                this.arrow.hide();
        }
        // The icons, the dots and the tooltip have just moved over the blur boxes.
        this.redrawBackdrop();
    }
    /**
     * Something painted behind the glass has changed: a window under it was redrawn or moved. `area` is the part of the
     * stage it covers, or null if that is not known.
     *
     * The blur of a box is made from the pixels that are in the frame buffer under the box at the moment the box is painted,
     * and Clutter only repaints what was damaged. Pixels of the box outside the damage are still the last frame's, with the
     * blurred glass, the icons and the dots of that frame in them, and the blur mixes those into the new one: grey squares,
     * a band across the glass and blurred ghosts of the dots. So the whole of every box is repainted whenever anything
     * under or over it changes, which also makes everything under the box a fresh copy of what is behind the dock. A
     * paint of a box that nothing here asked for is caught by `BackdropRepair`, which has the boxes repainted whole after it.
     */
    damageBackdrop(area) {
        const glass = this.glass;
        if (!glass || !this.blurEnabled || !this.root.visible)
            return;
        const lift = this.root.translation_y;
        if (lift >= STRIP_HEIGHT)
            return;
        if (area) {
            const local = { ...area, y: area.y - lift };
            if (!overlaps(local, glass) && !(this.tooltipBox && overlaps(local, this.tooltipBox)))
                return;
        }
        this.redrawBackdrop();
    }
    /** From here on the actors tell the dock nothing. The shell sends crossing events to them while it takes the dock apart. */
    disconnectInput() {
        this.signals.disconnectAll();
    }
    destroy() {
        this.signals.disconnectAll();
        this.repair.destroy();
        this.items = [];
        this.root.destroy();
    }
    // -------------------------------------------------------------------------------------------
    blurRadius() {
        // Shell.BlurEffect's radius is twice the Gaussian's sigma, and counts device pixels.
        return Math.round(2 * BLUR_SIGMA * this.scale);
    }
    /** Repaint every blur box whole, in this frame: see `damageBackdrop` for why. */
    redrawBackdrop() {
        if (!this.blurEnabled)
            return;
        for (const actor of this.backdrops) {
            if (actor.visible)
                actor.queue_redraw();
        }
    }
    createItem(entry) {
        const icon = entry.createIcon();
        icon.set_reactive(true);
        icon.set_pivot_point(0, 0);
        icon.hide();
        this.root.add_child(icon);
        this.wire(icon);
        let divider = null;
        if (entry.hasDivider) {
            divider = new St.Widget({
                style_class: "macos-dock-divider",
                reactive: false,
                visible: false,
            });
            this.root.add_child(divider);
        }
        return {
            id: entry.id,
            label: entry.label,
            icon,
            divider,
            dot: null,
            iconPlacement: new IconPlacement(),
            dividerPlacement: new RectPlacement(),
            dotPlacement: new RectPlacement(),
            placed: false,
        };
    }
    syncDot(item, wanted) {
        if (wanted && !item.dot) {
            // A native rounded St background stays crisp at five pixels; the Cairo
            // texture on X11 sometimes appeared as several faint spots when scaled.
            const dot = new St.Widget({
                style_class: "macos-dock-dot",
                reactive: false,
                visible: false,
            });
            this.root.add_child(dot);
            item.dot = dot;
            // The placement cache belongs to the actor. A stopped app destroys the
            // old dot, and the replacement needs its box even if geometry is identical.
            item.dotPlacement = new RectPlacement();
        }
        else if (!wanted && item.dot) {
            this.signals.disconnectSource(item.dot);
            item.dot.destroy();
            item.dot = null;
        }
    }
    /** Paint order: container, dividers, then each item's icon and dot in turn, then the tooltip. */
    restack() {
        const order = [...this.blurRegions, this.container];
        for (const item of this.items) {
            if (item.divider)
                order.push(item.divider);
        }
        for (const item of this.items) {
            order.push(item.icon);
            if (item.dot)
                order.push(item.dot);
        }
        if (this.tooltipBlur)
            order.push(this.tooltipBlur);
        order.push(this.tooltip, this.arrow);
        for (const actor of order)
            this.root.set_child_above_sibling(actor, null);
    }
    /**
     * Everything that can be under the pointer wakes the frame ticker; presses and releases go to the dock. These handlers
     * are connected to actors this view creates and destroys, so they go away with the actors.
     */
    wire(actor) {
        const pointer = () => {
            this.input.onPointer();
            return Clutter.EVENT_PROPAGATE;
        };
        this.signals.connect(actor, "enter-event", pointer);
        this.signals.connect(actor, "motion-event", pointer);
        this.signals.connect(actor, "leave-event", pointer);
        this.signals.connect(actor, "button-press-event", (_actor, event) => this.input.onPress(event) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE);
        this.signals.connect(actor, "button-release-event", (_actor, event) => this.input.onRelease(event) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE);
    }
}
// ---------------- Consolidated icon and drawing helpers ----------------
/** Return a themed trash icon for the empty or full Bin state. */
export function binGicon(full) {
    return Gio.ThemedIcon.new_from_names(full
        ? ["user-trash-full", "user-trash", "user-trash-symbolic"]
        : ["user-trash", "user-trash-symbolic"]);
}
/** Create the actor for an application, Show Apps tile, or Bin entry. */
export function createIcon(entry, binIsFull, showAppsIcon) {
    switch (entry.kind) {
        case "app":
            if (entry.app) {
                const icon = entry.app.create_icon_texture(ICON_TEXTURE_SIZE);
                if (icon instanceof St.Icon)
                    icon.style_class = "macos-dock-icon";
                return icon;
            }
            return new St.Icon({
                icon_name: "application-x-executable",
                icon_size: ICON_TEXTURE_SIZE,
                style_class: "macos-dock-icon",
            });
        case "show-apps":
            return new St.Icon({
                gicon: showAppsIcon,
                icon_size: ICON_TEXTURE_SIZE,
                style_class: "macos-dock-showapps",
            });
        case "bin":
            return new St.Icon({
                gicon: binGicon(binIsFull),
                icon_size: ICON_TEXTURE_SIZE,
                style_class: "macos-dock-icon",
            });
    }
}
/** Paint the tooltip's downward-pointing 20x10 triangular arrow. */
function drawArrow(area) {
    const cr = area.get_context();
    cr.setSourceRGBA(0, 0, 0, 0.5);
    cr.moveTo(0, 0);
    cr.lineTo(2 * CSS.arrowHalfWidth, 0);
    cr.lineTo(CSS.arrowHalfWidth, CSS.arrowHeight);
    cr.closePath();
    cr.fill();
    cr.$dispose();
}
