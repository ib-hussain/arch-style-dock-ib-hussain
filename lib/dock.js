/**
 * The dock: the one object that owns the model, the view and everything that feeds them, and that does what only a
 * desktop dock does (clicks, hiding, reserving screen space).
 *
 * The page's dock is a function of the pointer and of time; so is this one. src/lib/model.ts holds the page's layout,
 * hover rules and transitions and knows nothing of GNOME; dockView.ts holds the actors that draw the model's geometry.
 * This class is where the shell comes in:
 *
 *   frames    The pointer is read once per frame and a frame is only asked for while something can change: an event on a
 *             dock actor, a motion while something is hovered, a transition still running, a change of what is listed.
 *             There is no timeout and no polling.
 *   clicks    A press and a release on the same item (the page has no clicks; this is what a desktop dock adds).
 *   chrome    The dock is shell chrome above windows. In the overview the same actor moves into the overview group;
 *             fullscreen hides it. A strut reserves its strip only when requested and auto-hide is off.
 *   content   What is listed (appSource.ts) and whether the Bin is full (trash.ts).
 *
 * The class is built by `enable()` and torn down by `destroy()` in `disable()`; nothing is left behind by either.
 */
import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Meta from "gi://Meta";
import Shell from "gi://Shell";
import St from "gi://St";
import * as Layout from "resource:///org/gnome/shell/ui/layout.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { AppSource, BIN_ID, SHOW_APPS_ID } from "./appSource.js";
import { BackdropDamage } from "./backdropDamage.js";
import { DockMenu } from "./contextMenu.js";
import { binGicon, createIcon, DockView } from "./dockView.js";
import { FrameTicker } from "./frameTicker.js";
import { CSS, DockModel, hitTest } from "./model.js";
import { optionalSettings } from "./optionalSettings.js";
import { SignalManager } from "./signalManager.js";
import { TrashMonitor } from "./trash.js";
/** What `.dock` covers above the bottom edge: `bottom: 20px; height: 60px`. Maximised windows stop at its top edge. */
const RESERVED_HEIGHT = CSS.dockBottom + CSS.dockHeight;
const BIN_URI = "trash:///";
// Ubuntu Dock's own GSettings values also work when that extension is disabled.
const UBUNTU_SETTINGS = "org.gnome.shell.extensions.dash-to-dock";
const DEFAULT_REVEAL = { animation: 200, show: 250, hide: 200, pressure: 100 };
export class Dock {
    settings;
    signals = new SignalManager();
    view;
    ticker;
    backdrop;
    menu;
    source;
    trash;
    showAppsIcon;
    extensionPath;
    edge;
    x11Input;
    dashWasVisible;
    ubuntuSettings;
    pressureBarrier = null;
    barrier = null;
    armId = 0;
    edgeDwellId = 0;
    /** Replaced when the output's scale changes: the scale decides how the 1.5px divider is snapped, and is fixed per model. */
    model;
    modelScale;
    entries = [];
    specs = [];
    strut = null;
    /** Whether the dock is on screen: something to show, no overview, no fullscreen window on its monitor. */
    shown = false;
    overviewActive;
    rebuildId = 0;
    motionId = 0;
    concealId = 0;
    revealed = false;
    inOverview = false;
    /** The item and button of a press that has not been released yet. */
    pressed = null;
    constructor(settings, extensionPath) {
        this.settings = settings;
        this.extensionPath = extensionPath;
        this.showAppsIcon = this.loadShowAppsIcon();
        const scale = this.outputScale(Main.layoutManager.primaryMonitor);
        this.modelScale = scale;
        this.model = this.createModel(scale);
        this.overviewActive = Main.overview.visible;
        this.ubuntuSettings = optionalSettings(Gio, UBUNTU_SETTINGS, [
            "pressure-threshold",
            "require-pressure-to-show",
            "show-delay",
            "hide-delay",
            "animation-time",
        ]);
        this.view = new DockView({
            onPointer: () => this.wake(),
            onPress: (event) => this.onPress(event),
            onRelease: (event) => this.onRelease(event),
        }, scale, extensionPath);
        // X11 sends events for the whole rectangle of a tracked chrome actor,
        // even when it is non-reactive. Only claim the dock, never the full
        // monitor-wide drawing strip. Add the sensor behind the real controls.
        // Wayland-only Mutter releases omit this function.
        const meta = Meta;
        this.x11Input =
            meta.is_wayland_compositor?.() === false
                ? new St.Widget({ name: "macos-dock-input", reactive: true, visible: false })
                : null;
        if (this.x11Input) {
            Main.layoutManager.addChrome(this.x11Input, { affectsStruts: false, trackFullscreen: false });
            for (const event of ["enter-event", "motion-event", "leave-event"]) {
                this.signals.connect(this.x11Input, event, () => {
                    this.wake();
                    return Clutter.EVENT_PROPAGATE;
                });
            }
        }
        this.addDrawingChrome(this.view.root, false);
        this.edge = new St.Widget({ name: "macos-dock-edge", reactive: true, visible: false });
        Main.layoutManager.addChrome(this.edge, { affectsStruts: false, trackFullscreen: false });
        this.signals.connect(this.edge, "enter-event", () => {
            this.dwellAtEdge();
            return Clutter.EVENT_PROPAGATE;
        });
        this.signals.connect(this.edge, "motion-event", () => {
            this.dwellAtEdge();
            return Clutter.EVENT_PROPAGATE;
        });
        this.signals.connect(this.edge, "leave-event", () => {
            this.cancelEdgeDwell();
            if (this.revealed)
                this.wake();
            return Clutter.EVENT_PROPAGATE;
        });
        this.dashWasVisible = Main.overview.dash.visible;
        Main.overview.dash.hide();
        this.ticker = new FrameTicker(this.view.root, (now) => this.frame(now));
        // In the overview the windows are drawn elsewhere than where their actors are: then any change can matter.
        this.backdrop = new BackdropDamage((area) => this.view.damageBackdrop(this.inOverview ? null : area));
        this.menu = new DockMenu(this.view.root, () => this.openBin(), () => this.wake());
        this.source = new AppSource(settings, () => this.queueRebuild());
        this.trash = new TrashMonitor((full) => this.showBinState(full));
        this.view.setBlur(settings.get_boolean("blur"));
        this.connectSignals();
        if (this.overviewActive)
            this.moveToOverview(true);
        this.source.start();
        this.syncTrash();
        this.placeOnMonitor();
        this.rebuild();
    }
    destroy() {
        // Taking the strut, the edge sensor and the dock itself off the stage makes the shell send crossing events to the dock's
        // actors, and from them to wake(). Nothing may ask for a frame from here on.
        this.view.disconnectInput();
        this.ticker.stop();
        this.backdrop.stop();
        this.cancelConceal();
        this.cancelArm();
        this.cancelEdgeDwell();
        this.releasePressure();
        this.view.root.remove_all_transitions();
        if (this.rebuildId !== 0) {
            GLib.source_remove(this.rebuildId);
            this.rebuildId = 0;
        }
        this.signals.disconnectAll();
        this.motionId = 0;
        if (this.dashWasVisible)
            Main.overview.dash.show();
        this.menu.destroy();
        this.trash.stop();
        this.source.stop();
        if (this.strut) {
            Main.layoutManager.removeChrome(this.strut);
            this.strut.destroy();
            this.strut = null;
        }
        Main.layoutManager.removeChrome(this.edge);
        this.edge.destroy();
        if (this.x11Input) {
            Main.layoutManager.removeChrome(this.x11Input);
            this.x11Input.destroy();
        }
        if (this.inOverview)
            Main.layoutManager.overviewGroup.remove_child(this.view.root);
        else
            Main.layoutManager.removeChrome(this.view.root);
        this.view.destroy();
    }
    // -------------------------------------------------------------------------------------------
    // Signals
    connectSignals() {
        const { settings, signals } = this;
        signals.connect(settings, "changed::show-running-apps", () => this.queueRebuild());
        signals.connect(settings, "changed::show-apps-button", () => this.queueRebuild());
        signals.connect(settings, "changed::show-apps-icon-path", () => {
            this.showAppsIcon = this.loadShowAppsIcon();
            const icon = this.view.iconOf(SHOW_APPS_ID);
            if (icon instanceof St.Icon)
                icon.set_gicon(this.showAppsIcon);
        });
        signals.connect(settings, "changed::show-bin", () => {
            this.syncTrash();
            this.queueRebuild();
        });
        signals.connect(settings, "changed::reserve-space", () => this.updateStrut());
        signals.connect(settings, "changed::auto-hide", () => {
            this.updateStrut();
            this.updateVisibility();
        });
        signals.connect(settings, "changed::smooth-zoom", () => {
            this.model = this.createModel(this.modelScale);
            this.model.setItems(this.specs);
            this.placeOnMonitor();
        });
        signals.connect(settings, "changed::blur", () => {
            this.view.setBlur(settings.get_boolean("blur"));
            this.syncBackdrop();
        });
        if (this.ubuntuSettings) {
            for (const key of ["pressure-threshold", "require-pressure-to-show", "show-delay"]) {
                signals.connect(this.ubuntuSettings, `changed::${key}`, () => {
                    this.releasePressure();
                    this.syncRevealSource();
                });
            }
        }
        signals.connect(Main.layoutManager, "monitors-changed", () => this.placeOnMonitor());
        signals.connect(global.display, "in-fullscreen-changed", () => this.updateVisibility());
        signals.connect(Main.overview, "showing", () => {
            this.overviewActive = true;
            this.moveToOverview(true);
            this.updateVisibility();
        });
        signals.connect(Main.overview, "hidden", () => {
            this.overviewActive = false;
            this.moveToOverview(false);
            this.updateVisibility();
        });
        // The tooltips' widths come from the theme's font: measure them again when it changes.
        signals.connect(St.ThemeContext.get_for_stage(global.stage), "changed", () => this.queueRebuild());
    }
    // -------------------------------------------------------------------------------------------
    // Frames
    /** Ask for frames. Harmless when frames are already coming; they stop by themselves once the model has settled. */
    wake() {
        if (this.shown)
            this.ticker.start();
    }
    /** One frame: the pointer where it is now, the model advanced to this frame's time, the actors brought in line. */
    frame(now) {
        const [x, y] = global.get_pointer();
        if (this.revealed)
            this.model.setPointer(x, y);
        else
            this.model.setPointer(null, null);
        const result = this.model.tick(now);
        this.view.apply(result.geometry, result.hoveredLi);
        const c = result.geometry.container;
        let top = c.y - 80;
        if (this.x11Input && this.revealed && !this.inOverview) {
            top = c.y;
            for (const item of result.geometry.items)
                top = Math.min(top, item.imgT.y);
            const bottom = this.settings.get_boolean("auto-hide")
                ? result.geometry.dock.y + RESERVED_HEIGHT
                : c.y + c.h;
            this.x11Input.set_position(Math.round(c.x), Math.floor(top));
            this.x11Input.set_size(Math.round(c.w), bottom - Math.floor(top));
            this.x11Input.show();
        }
        this.followPointer(result.hoveredLi >= 0 || (this.revealed && this.settings.get_boolean("auto-hide")));
        if (this.revealed && this.settings.get_boolean("auto-hide") && !this.overviewActive) {
            // The dock sits 20px above the edge: that gap must still count as a hover.
            const monitor = Main.layoutManager.primaryMonitor;
            // Let the pointer travel along the edge to the dock. Otherwise a
            // stationary pointer outside the dock width triggers an endless cycle.
            const atEdge = monitor && this.edge.visible && y === monitor.y + monitor.height - 1;
            const inside = monitor !== null &&
                x >= c.x &&
                x <= c.x + c.w &&
                y >= Math.floor(top) &&
                y < monitor.y + monitor.height;
            if (atEdge || inside || this.menu.isOpen)
                this.cancelConceal();
            else
                this.scheduleConceal();
        }
        // A press whose release the dock never saw (the pointer was let go elsewhere) must not complete a later click.
        if (result.hoveredLi < 0)
            this.pressed = null;
        return result.animating;
    }
    /**
     * While an item is hovered, any pointer motion asks for a frame, whether or not a dock actor is under the pointer.
     * The page's hit test reaches a pixel past the edge of an element, so the pointer can have left every actor of the dock
     * while the page still counts it as over the item; without this the hover would only end at the next event on the dock.
     * Only listened to while something is hovered.
     */
    followPointer(hovered) {
        if (hovered && this.motionId === 0) {
            this.motionId = this.signals.connect(global.stage, "captured-event", (_stage, event) => {
                if (event.type() === Clutter.EventType.MOTION)
                    this.wake();
                return Clutter.EVENT_PROPAGATE;
            });
        }
        else if (!hovered && this.motionId !== 0) {
            this.signals.disconnect(global.stage, this.motionId);
            this.motionId = 0;
        }
    }
    // -------------------------------------------------------------------------------------------
    // Place and visibility
    createModel(scale) {
        return new DockModel({ scale, smoothZoom: this.settings.get_boolean("smooth-zoom") });
    }
    /** Put the dock on the primary monitor: the view's strip, the model's viewport and the reserved strip. */
    placeOnMonitor() {
        this.releasePressure();
        const monitor = Main.layoutManager.primaryMonitor;
        if (monitor) {
            const scale = this.outputScale(monitor);
            if (scale !== this.modelScale) {
                this.modelScale = scale;
                this.model = this.createModel(scale);
                this.model.setItems(this.specs);
                this.view.setScale(scale);
            }
            this.view.setMonitor(monitor);
            this.model.setViewport(monitor.x + monitor.width / 2, monitor.y + monitor.height, monitor.width);
            this.placeEdge();
        }
        this.updateStrut();
        this.updateVisibility();
        this.syncRevealSource();
        this.wake();
    }
    /**
     * Device pixels per logical pixel of a monitor. Asked of the display, which is documented API: the layout manager's own
     * field for it is named differently from one shell release to the next (`geometryScale` in the typings,
     * `geometry_scale` in GNOME 50's source).
     */
    outputScale(monitor) {
        return monitor ? global.display.get_monitor_scale(monitor.index) : 1;
    }
    /** The strip the dock stands in, as a strut: the work area of the monitor ends above it. */
    updateStrut() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor ||
            !this.settings.get_boolean("reserve-space") ||
            this.settings.get_boolean("auto-hide")) {
            if (this.strut) {
                Main.layoutManager.removeChrome(this.strut);
                this.strut.destroy();
                this.strut = null;
            }
            return;
        }
        if (!this.strut) {
            this.strut = new St.Widget({ name: "macos-dock-strut", reactive: false });
            this.addDrawingChrome(this.strut, true);
        }
        this.strut.set_position(monitor.x, monitor.y + monitor.height - RESERVED_HEIGHT);
        this.strut.set_size(monitor.width, RESERVED_HEIGHT);
    }
    updateVisibility() {
        const monitor = Main.layoutManager.primaryMonitor;
        const show = monitor !== null &&
            this.entries.length > 0 &&
            !global.display.get_monitor_in_fullscreen(monitor.index);
        if (show !== this.shown) {
            this.shown = show;
            if (show)
                this.view.root.show();
            else {
                this.ticker.stop();
                this.followPointer(false);
                this.menu.close();
                this.model.setPointer(null, null);
                this.view.root.remove_all_transitions();
                this.view.root.hide();
            }
        }
        if (!show) {
            this.cancelConceal();
            this.cancelArm();
            this.cancelEdgeDwell();
            this.revealed = false;
            this.x11Input?.hide();
            this.syncBackdrop();
            this.view.setRevealed(false, false);
            this.syncRevealSource();
            return;
        }
        if (this.overviewActive || !this.settings.get_boolean("auto-hide"))
            this.reveal();
        else if (!this.revealed && !this.armId) {
            this.view.setRevealed(false, false);
            this.syncRevealSource();
        }
        else
            this.wake();
    }
    /** The windows behind the glass are watched only while the glass is blurred and on screen. */
    syncBackdrop() {
        const wanted = this.shown && (this.revealed || this.armId !== 0) && this.settings.get_boolean("blur");
        if (wanted && !this.backdrop.watching)
            this.backdrop.start();
        else if (!wanted && this.backdrop.watching)
            this.backdrop.stop();
    }
    addDrawingChrome(actor, affectsStruts) {
        // On X11 the full-width strip and strut must leave input to the narrow
        // sensor. Shell 50 removed affectsInputRegion and rejects even a false value.
        Main.layoutManager.addChrome(actor, {
            ...(this.x11Input ? { affectsInputRegion: false } : {}),
            affectsStruts,
            trackFullscreen: false,
        });
    }
    /** Keep one actor, with the same children, in both the desktop and the applications overview. */
    moveToOverview(overview) {
        if (overview === this.inOverview)
            return;
        this.menu.close();
        // The frame clock belongs to the stage. Never leave its timeline running
        // while the root is between desktop chrome and the overview group.
        this.ticker.stop();
        this.view.root.remove_all_transitions();
        if (overview) {
            this.x11Input?.hide();
            Main.layoutManager.removeChrome(this.view.root);
            Main.layoutManager.overviewGroup.add_child(this.view.root);
        }
        else {
            Main.layoutManager.overviewGroup.remove_child(this.view.root);
            this.addDrawingChrome(this.view.root, false);
        }
        this.inOverview = overview;
        if (this.shown)
            this.wake();
    }
    placeEdge() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        // Ubuntu Dock listens along the bottom work area, not just the dock width.
        const work = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        this.edge.set_position(work.x + 1, monitor.y + monitor.height - 1);
        this.edge.set_size(Math.max(1, work.width - 2), 1);
    }
    loadShowAppsIcon() {
        const custom = this.settings.get_string("show-apps-icon-path").trim();
        const candidate = custom.startsWith("/") ? Gio.File.new_for_path(custom) : null;
        const file = candidate?.query_exists(null)
            ? candidate
            : Gio.File.new_for_path(`${this.extensionPath}/media/logo.png`);
        return new Gio.FileIcon({ file });
    }
    reveal() {
        if (!this.shown)
            return;
        this.cancelConceal();
        this.cancelArm();
        this.cancelEdgeDwell();
        if (this.revealed) {
            this.syncRevealSource();
            this.wake();
            return;
        }
        this.revealed = true;
        this.syncBackdrop();
        this.syncRevealSource();
        this.view.setRevealed(true, true, this.timing("animation-time", DEFAULT_REVEAL.animation));
        this.wake();
    }
    scheduleConceal() {
        if (this.concealId !== 0)
            return;
        this.concealId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.timing("hide-delay", DEFAULT_REVEAL.hide), () => {
            this.concealId = 0;
            if (!this.shown || this.overviewActive || !this.settings.get_boolean("auto-hide"))
                return GLib.SOURCE_REMOVE;
            this.revealed = false;
            this.x11Input?.hide();
            this.edge.hide();
            this.menu.close();
            this.followPointer(false);
            this.model.setPointer(null, null);
            const duration = this.timing("animation-time", DEFAULT_REVEAL.animation);
            this.view.setRevealed(false, true, duration);
            this.cancelArm();
            this.armId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, duration, () => {
                this.armId = 0;
                this.syncBackdrop();
                this.syncRevealSource();
                return GLib.SOURCE_REMOVE;
            });
            return GLib.SOURCE_REMOVE;
        });
    }
    cancelConceal() {
        if (this.concealId === 0)
            return;
        GLib.source_remove(this.concealId);
        this.concealId = 0;
    }
    /** Ubuntu Dock stores seconds in GSettings; the view and GLib use milliseconds. */
    timing(key, fallback) {
        const value = this.ubuntuSettings?.get_double(key);
        return value === undefined || !Number.isFinite(value)
            ? fallback
            : Math.max(0, Math.round(value * 1000));
    }
    cancelArm() {
        if (!this.armId)
            return;
        GLib.source_remove(this.armId);
        this.armId = 0;
    }
    cancelEdgeDwell() {
        if (!this.edgeDwellId)
            return;
        GLib.source_remove(this.edgeDwellId);
        this.edgeDwellId = 0;
    }
    /** A one-pixel sensor handles edge dwell without needing relative motion. */
    dwellAtEdge() {
        if (!this.shown || this.revealed || this.armId || this.edgeDwellId)
            return;
        this.edgeDwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.timing("show-delay", DEFAULT_REVEAL.show), () => {
            this.edgeDwellId = 0;
            const monitor = Main.layoutManager.primaryMonitor;
            const [x, y] = global.get_pointer();
            const work = monitor && Main.layoutManager.getWorkAreaForMonitor(monitor.index);
            if (monitor &&
                work &&
                y === monitor.y + monitor.height - 1 &&
                x > work.x &&
                x < work.x + work.width - 1) {
                this.reveal();
            }
            return GLib.SOURCE_REMOVE;
        });
    }
    releasePressure() {
        if (this.barrier) {
            this.pressureBarrier?.removeBarrier(this.barrier);
            this.barrier.destroy();
            this.barrier = null;
        }
        if (this.pressureBarrier) {
            this.signals.disconnectSource(this.pressureBarrier);
            this.pressureBarrier.destroy();
            this.pressureBarrier = null;
        }
    }
    /** Use the same bottom-edge Meta barrier and Shell pressure detector as Ubuntu Dock. */
    syncRevealSource() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!this.shown ||
            this.armId !== 0 ||
            this.overviewActive ||
            !this.settings.get_boolean("auto-hide") ||
            !monitor) {
            this.edge.hide();
            this.cancelEdgeDwell();
            this.releasePressure();
            return;
        }
        const display = global.display;
        const supported = display.supports_extended_barriers?.() ??
            !!(global.backend.capabilities & Meta.BackendCapabilities.BARRIERS);
        const required = this.ubuntuSettings?.get_boolean("require-pressure-to-show") ?? true;
        // Absolute tablets and VM pointers can reach the X11 edge without
        // generating pressure. Honour an explicit Ubuntu Dock pressure policy.
        if (!supported || !required || (this.x11Input && !this.ubuntuSettings)) {
            this.releasePressure();
            this.edge.show();
            return;
        }
        this.edge.hide();
        this.cancelEdgeDwell();
        if (this.revealed) {
            this.releasePressure();
            return;
        }
        if (this.barrier)
            return;
        const threshold = this.ubuntuSettings?.get_double("pressure-threshold") ?? DEFAULT_REVEAL.pressure;
        const delay = this.timing("show-delay", DEFAULT_REVEAL.show);
        const pressure = new Layout.PressureBarrier(threshold, delay, Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
        this.pressureBarrier = pressure;
        this.signals.connect(pressure, "trigger", () => this.reveal());
        const work = Main.layoutManager.getWorkAreaForMonitor(monitor.index);
        const y = monitor.y + monitor.height;
        const barrier = new Meta.Barrier({
            backend: global.backend,
            x1: work.x + 1,
            x2: work.x + work.width - 1,
            y1: y,
            y2: y,
            directions: Meta.BarrierDirection.NEGATIVE_Y,
        });
        this.barrier = barrier;
        pressure.addBarrier(barrier);
    }
    // -------------------------------------------------------------------------------------------
    // Content
    syncTrash() {
        const wanted = this.settings.get_boolean("show-bin");
        if (wanted && !this.trash.running)
            this.trash.start();
        else if (!wanted && this.trash.running)
            this.trash.stop();
    }
    showBinState(full) {
        const icon = this.view.iconOf(BIN_ID);
        if (icon instanceof St.Icon)
            icon.set_gicon(binGicon(full));
    }
    /** Several changes often arrive together (an app starting changes its state more than once): list once, when idle. */
    queueRebuild() {
        if (this.rebuildId !== 0)
            return;
        this.rebuildId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.rebuildId = 0;
            this.rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }
    /** List what the dock shows now, in the view and in the model. Items that stay keep their actors and their transitions. */
    rebuild() {
        this.entries = this.source.entries();
        this.view.setItems(this.entries.map((entry) => this.viewItem(entry)));
        this.specs = this.entries.map((entry) => this.itemSpec(entry));
        this.model.setItems(this.specs);
        this.placeEdge();
        this.updateVisibility();
        this.wake();
    }
    viewItem(entry) {
        return {
            id: entry.id,
            label: entry.label,
            hasDivider: entry.kind === "bin",
            hasDot: entry.running,
            createIcon: () => createIcon(entry, this.trash.isFull, this.showAppsIcon),
        };
    }
    itemSpec(entry) {
        return {
            id: entry.id,
            kind: entry.kind === "bin" ? "bin" : "icon",
            labelWidth: this.view.measureTooltip(entry.label),
            hasDot: entry.running,
        };
    }
    // -------------------------------------------------------------------------------------------
    // Clicks
    onPress(event) {
        const entry = this.entryAt(event);
        this.pressed = entry ? { id: entry.id, button: event.get_button() } : null;
        // The dock is a solid surface: a press on it never reaches what is behind it.
        return true;
    }
    /** A click is a press and a release on the same item with the same button. */
    onRelease(event) {
        const pressed = this.pressed;
        this.pressed = null;
        if (!pressed)
            return true;
        const entry = this.entryAt(event);
        if (entry && entry.id === pressed.id && event.get_button() === pressed.button)
            this.activate(entry, pressed.button);
        return true;
    }
    /** The item the page's hit test finds under the event's pointer (whole pixels, as in the page), or null. */
    entryAt(event) {
        const [x, y] = event.get_coords();
        const target = hitTest(this.model.currentGeometry, Math.floor(x), Math.floor(y), false);
        if (target.kind === "li" || target.kind === "img" || target.kind === "name")
            return this.entries[target.index];
        return null;
    }
    activate(entry, button) {
        switch (button) {
            case Clutter.BUTTON_PRIMARY:
                this.open(entry);
                break;
            case Clutter.BUTTON_MIDDLE:
                if (entry.app?.can_open_new_window())
                    entry.app.open_new_window(-1);
                break;
            case Clutter.BUTTON_SECONDARY:
                this.cancelConceal();
                this.menu.open(entry, this.view.iconOf(entry.id) ?? this.view.root);
                break;
        }
    }
    /** What a plain click does: launch or raise an app, show the app grid, open the Bin. */
    open(entry) {
        switch (entry.kind) {
            case "app":
                entry.app?.activate();
                break;
            case "show-apps":
                Main.overview.showApps();
                break;
            case "bin":
                this.openBin();
                break;
        }
    }
    openBin() {
        Gio.AppInfo.launch_default_for_uri_async(BIN_URI, global.create_app_launch_context(global.get_current_time(), -1), null, (_source, result) => {
            try {
                Gio.AppInfo.launch_default_for_uri_finish(result);
            }
            catch (error) {
                console.error("macos-dock: could not open the Bin", error);
            }
        });
    }
}
