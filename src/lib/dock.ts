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
 *   chrome    The dock is shell chrome above the windows. It is hidden in the overview and over a fullscreen window, and
 *             it reserves the strip it stands in, so that maximised windows stop above it.
 *   content   What is listed (appSource.ts) and whether the Bin is full (trash.ts).
 *
 * The class is built by `enable()` and torn down by `destroy()` in `disable()`; nothing is left behind by either.
 */

import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import St from "gi://St";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { AppSource, BIN_ID, type DockEntry, SHOW_APPS_ID } from "./appSource.js";
import { DockMenu } from "./contextMenu.js";
import { binGicon, createIcon, DockView, type ViewItem } from "./dockView.js";
import { FrameTicker } from "./frameTicker.js";
import { CSS, DockModel, hitTest, type ItemSpec } from "./model.js";
import { SignalManager } from "./signalManager.js";
import { TrashMonitor } from "./trash.js";

/** What `.dock` covers above the bottom edge: `bottom: 20px; height: 60px`. Maximised windows stop at its top edge. */
const RESERVED_HEIGHT = CSS.dockBottom + CSS.dockHeight;

const BIN_URI = "trash:///";

export class Dock {
  private readonly signals = new SignalManager();
  private readonly view: DockView;
  private readonly ticker: FrameTicker;
  private readonly menu: DockMenu;
  private readonly source: AppSource;
  private readonly trash: TrashMonitor;
  private showAppsIcon: Gio.Icon;
  private readonly extensionPath: string;
  private readonly edge: St.Widget;
  private readonly dashWasVisible: boolean;

  /** Replaced when the output's scale changes: the scale decides how the 1.5px divider is snapped, and is fixed per model. */
  private model: DockModel;
  private modelScale: number;
  private entries: DockEntry[] = [];
  private specs: ItemSpec[] = [];
  private strut: St.Widget | null = null;

  /** Whether the dock is on screen: something to show, no overview, no fullscreen window on its monitor. */
  private shown = false;
  private overviewActive: boolean;
  private rebuildId = 0;
  private motionId = 0;
  private concealId = 0;
  private revealed = false;
  private inOverview = false;
  /** The item and button of a press that has not been released yet. */
  private pressed: { id: string; button: number } | null = null;

  constructor(
    private readonly settings: Gio.Settings,
    extensionPath: string,
  ) {
    this.extensionPath = extensionPath;
    this.showAppsIcon = this.loadShowAppsIcon();
    const scale = this.outputScale(Main.layoutManager.primaryMonitor);
    this.modelScale = scale;
    this.model = new DockModel({ scale });
    this.overviewActive = Main.overview.visible;

    this.view = new DockView(
      {
        onPointer: () => this.wake(),
        onPress: (event) => this.onPress(event),
        onRelease: (event) => this.onRelease(event),
      },
      scale,
    );
    // Wayland only: the stage has no input region to maintain, so the chrome only has to be tracked for its place in the
    // actor tree. Fullscreen is handled here (updateVisibility) rather than by `trackFullscreen`, together with the overview.
    Main.layoutManager.addChrome(this.view.root, {
      affectsStruts: false,
      trackFullscreen: false,
    });
    this.edge = new St.Widget({ name: "macos-dock-edge", reactive: true, visible: false });
    Main.layoutManager.addChrome(this.edge, { affectsStruts: false, trackFullscreen: false });
    this.signals.connect(this.edge, "enter-event", () => {
      this.reveal();
      return Clutter.EVENT_PROPAGATE;
    });
    this.signals.connect(this.edge, "motion-event", () => {
      this.reveal();
      return Clutter.EVENT_PROPAGATE;
    });
    this.dashWasVisible = Main.overview.dash.visible;
    Main.overview.dash.hide();

    this.ticker = new FrameTicker(this.view.root, (now) => this.frame(now));
    this.menu = new DockMenu(
      this.view.root,
      () => this.openBin(),
      () => this.wake(),
    );
    this.source = new AppSource(settings, () => this.queueRebuild());
    this.trash = new TrashMonitor((full) => this.showBinState(full));

    this.view.setBlur(settings.get_boolean("blur"));
    this.connectSignals();
    if (this.overviewActive) this.moveToOverview(true);
    this.source.start();
    this.syncTrash();
    this.placeOnMonitor();
    this.rebuild();
  }

  destroy(): void {
    this.ticker.stop();
    this.cancelConceal();
    if (this.rebuildId !== 0) {
      GLib.source_remove(this.rebuildId);
      this.rebuildId = 0;
    }
    this.signals.disconnectAll();
    this.motionId = 0;
    if (this.dashWasVisible) Main.overview.dash.show();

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
    if (this.inOverview) Main.layoutManager.overviewGroup.remove_child(this.view.root);
    else Main.layoutManager.removeChrome(this.view.root);
    this.view.destroy();
  }

  // -------------------------------------------------------------------------------------------
  // Signals

  private connectSignals(): void {
    const { settings, signals } = this;

    signals.connect(settings, "changed::show-running-apps", () => this.queueRebuild());
    signals.connect(settings, "changed::show-apps-button", () => this.queueRebuild());
    signals.connect(settings, "changed::show-apps-icon-path", () => {
      this.showAppsIcon = this.loadShowAppsIcon();
      const icon = this.view.iconOf(SHOW_APPS_ID);
      if (icon instanceof St.Icon) icon.set_gicon(this.showAppsIcon);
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
    signals.connect(settings, "changed::blur", () =>
      this.view.setBlur(settings.get_boolean("blur")),
    );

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
    signals.connect(St.ThemeContext.get_for_stage(global.stage), "changed", () =>
      this.queueRebuild(),
    );
  }

  // -------------------------------------------------------------------------------------------
  // Frames

  /** Ask for frames. Harmless when frames are already coming; they stop by themselves once the model has settled. */
  private wake(): void {
    if (this.shown) this.ticker.start();
  }

  /** One frame: the pointer where it is now, the model advanced to this frame's time, the actors brought in line. */
  private frame(now: number): boolean {
    const [x, y] = global.get_pointer();
    this.model.setPointer(x, y);
    const result = this.model.tick(now);
    this.view.apply(result.geometry, result.hoveredLi);
    this.followPointer(
      result.hoveredLi >= 0 || (this.revealed && this.settings.get_boolean("auto-hide")),
    );
    if (this.revealed && this.settings.get_boolean("auto-hide") && !this.overviewActive) {
      const c = result.geometry.container;
      const inside = x >= c.x && x <= c.x + c.w && y >= c.y - 80 && y <= c.y + c.h;
      if (inside || this.menu.isOpen) this.cancelConceal();
      else this.scheduleConceal();
    }
    // A press whose release the dock never saw (the pointer was let go elsewhere) must not complete a later click.
    if (result.hoveredLi < 0) this.pressed = null;
    return result.animating;
  }

  /**
   * While an item is hovered, any pointer motion asks for a frame, whether or not a dock actor is under the pointer.
   * The page's hit test reaches a pixel past the edge of an element, so the pointer can have left every actor of the dock
   * while the page still counts it as over the item; without this the hover would only end at the next event on the dock.
   * Only listened to while something is hovered.
   */
  private followPointer(hovered: boolean): void {
    if (hovered && this.motionId === 0) {
      this.motionId = this.signals.connect(
        global.stage,
        "captured-event",
        (_stage: Clutter.Stage, event: Clutter.Event) => {
          if (event.type() === Clutter.EventType.MOTION) this.wake();
          return Clutter.EVENT_PROPAGATE;
        },
      );
    } else if (!hovered && this.motionId !== 0) {
      this.signals.disconnect(global.stage, this.motionId);
      this.motionId = 0;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Place and visibility

  /** Put the dock on the primary monitor: the view's strip, the model's viewport and the reserved strip. */
  private placeOnMonitor(): void {
    const monitor = Main.layoutManager.primaryMonitor;
    if (monitor) {
      const scale = this.outputScale(monitor);
      if (scale !== this.modelScale) {
        this.modelScale = scale;
        this.model = new DockModel({ scale });
        this.model.setItems(this.specs);
        this.view.setScale(scale);
      }
      this.view.setMonitor(monitor);
      this.model.setViewport(monitor.x + monitor.width / 2, monitor.y + monitor.height);
      this.placeEdge();
    }
    this.updateStrut();
    this.updateVisibility();
    this.wake();
  }

  /**
   * Device pixels per logical pixel of a monitor. Asked of the display, which is documented API: the layout manager's own
   * field for it is named differently from one shell release to the next (`geometryScale` in the typings,
   * `geometry_scale` in GNOME 50's source).
   */
  private outputScale(monitor: { index: number } | null): number {
    return monitor ? global.display.get_monitor_scale(monitor.index) : 1;
  }

  /** The strip the dock stands in, as a strut: the work area of the monitor ends above it. */
  private updateStrut(): void {
    const monitor = Main.layoutManager.primaryMonitor;
    if (
      !monitor ||
      !this.settings.get_boolean("reserve-space") ||
      this.settings.get_boolean("auto-hide")
    ) {
      if (this.strut) {
        Main.layoutManager.removeChrome(this.strut);
        this.strut.destroy();
        this.strut = null;
      }
      return;
    }
    if (!this.strut) {
      this.strut = new St.Widget({ name: "macos-dock-strut", reactive: false });
      Main.layoutManager.addChrome(this.strut, {
        affectsStruts: true,
        trackFullscreen: false,
      });
    }
    this.strut.set_position(monitor.x, monitor.y + monitor.height - RESERVED_HEIGHT);
    this.strut.set_size(monitor.width, RESERVED_HEIGHT);
  }

  private updateVisibility(): void {
    const monitor = Main.layoutManager.primaryMonitor;
    const show =
      monitor !== null &&
      this.entries.length > 0 &&
      !global.display.get_monitor_in_fullscreen(monitor.index);
    if (show !== this.shown) {
      this.shown = show;
      if (show) this.view.root.show();
      else {
        this.ticker.stop();
        this.followPointer(false);
        this.menu.close();
        this.model.setPointer(null, null);
        this.view.root.hide();
      }
    }
    if (!show) {
      this.cancelConceal();
      this.edge.hide();
      this.revealed = false;
      return;
    }
    if (this.overviewActive || !this.settings.get_boolean("auto-hide")) this.reveal();
    else if (!this.revealed) {
      this.view.setRevealed(false, false);
      this.edge.show();
    } else this.wake();
  }

  /** Keep one actor, with the same children, in both the desktop and the applications overview. */
  private moveToOverview(overview: boolean): void {
    if (overview === this.inOverview) return;
    this.menu.close();
    if (overview) {
      Main.layoutManager.removeChrome(this.view.root);
      Main.layoutManager.overviewGroup.add_child(this.view.root);
    } else {
      Main.layoutManager.overviewGroup.remove_child(this.view.root);
      Main.layoutManager.addChrome(this.view.root, {
        affectsStruts: false,
        trackFullscreen: false,
      });
    }
    this.inOverview = overview;
  }

  private placeEdge(): void {
    const monitor = Main.layoutManager.primaryMonitor;
    if (!monitor) return;
    const c = this.model.currentGeometry.container;
    this.edge.set_position(Math.max(monitor.x, Math.floor(c.x)), monitor.y + monitor.height - 2);
    this.edge.set_size(Math.min(monitor.width, Math.ceil(c.w)), 2);
  }

  private loadShowAppsIcon(): Gio.Icon {
    const custom = this.settings.get_string("show-apps-icon-path").trim();
    const candidate = custom.startsWith("/") ? Gio.File.new_for_path(custom) : null;
    const file = candidate?.query_exists(null)
      ? candidate
      : Gio.File.new_for_path(`${this.extensionPath}/media/logo.png`);
    return new Gio.FileIcon({ file });
  }

  private reveal(): void {
    if (!this.shown) return;
    this.cancelConceal();
    if (this.revealed) return;
    this.revealed = true;
    this.edge.hide();
    this.view.setRevealed(true);
    this.wake();
  }

  private scheduleConceal(): void {
    if (this.concealId !== 0) return;
    this.concealId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 350, () => {
      this.concealId = 0;
      this.revealed = false;
      this.menu.close();
      this.followPointer(false);
      this.model.setPointer(null, null);
      this.view.setRevealed(false);
      this.edge.show();
      return GLib.SOURCE_REMOVE;
    });
  }

  private cancelConceal(): void {
    if (this.concealId === 0) return;
    GLib.source_remove(this.concealId);
    this.concealId = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Content

  private syncTrash(): void {
    const wanted = this.settings.get_boolean("show-bin");
    if (wanted && !this.trash.running) this.trash.start();
    else if (!wanted && this.trash.running) this.trash.stop();
  }

  private showBinState(full: boolean): void {
    const icon = this.view.iconOf(BIN_ID);
    if (icon instanceof St.Icon) icon.set_gicon(binGicon(full));
  }

  /** Several changes often arrive together (an app starting changes its state more than once): list once, when idle. */
  private queueRebuild(): void {
    if (this.rebuildId !== 0) return;
    this.rebuildId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      this.rebuildId = 0;
      this.rebuild();
      return GLib.SOURCE_REMOVE;
    });
  }

  /** List what the dock shows now, in the view and in the model. Items that stay keep their actors and their transitions. */
  private rebuild(): void {
    this.entries = this.source.entries();
    this.view.setItems(this.entries.map((entry) => this.viewItem(entry)));
    this.specs = this.entries.map((entry) => this.itemSpec(entry));
    this.model.setItems(this.specs);
    this.placeEdge();
    this.updateVisibility();
    this.wake();
  }

  private viewItem(entry: DockEntry): ViewItem {
    return {
      id: entry.id,
      label: entry.label,
      hasDivider: entry.kind === "bin",
      hasDot: entry.running,
      createIcon: () => createIcon(entry, this.trash.isFull, this.showAppsIcon),
    };
  }

  private itemSpec(entry: DockEntry): ItemSpec {
    return {
      id: entry.id,
      kind: entry.kind === "bin" ? "bin" : "icon",
      labelWidth: this.view.measureTooltip(entry.label),
      hasDot: entry.running,
    };
  }

  // -------------------------------------------------------------------------------------------
  // Clicks

  private onPress(event: Clutter.Event): boolean {
    const entry = this.entryAt(event);
    this.pressed = entry ? { id: entry.id, button: event.get_button() } : null;
    // The dock is a solid surface: a press on it never reaches what is behind it.
    return true;
  }

  /** A click is a press and a release on the same item with the same button. */
  private onRelease(event: Clutter.Event): boolean {
    const pressed = this.pressed;
    this.pressed = null;
    if (!pressed) return true;
    const entry = this.entryAt(event);
    if (entry && entry.id === pressed.id && event.get_button() === pressed.button)
      this.activate(entry, pressed.button);
    return true;
  }

  /** The item the page's hit test finds under the event's pointer (whole pixels, as in the page), or null. */
  private entryAt(event: Clutter.Event): DockEntry | null {
    const [x, y] = event.get_coords();
    const target = hitTest(this.model.currentGeometry, Math.floor(x), Math.floor(y), false);
    if (target.kind === "li" || target.kind === "img" || target.kind === "name")
      return this.entries[target.index];
    return null;
  }

  private activate(entry: DockEntry, button: number): void {
    switch (button) {
      case Clutter.BUTTON_PRIMARY:
        this.open(entry);
        break;
      case Clutter.BUTTON_MIDDLE:
        if (entry.app?.can_open_new_window()) entry.app.open_new_window(-1);
        break;
      case Clutter.BUTTON_SECONDARY:
        this.cancelConceal();
        this.menu.open(entry, this.view.iconOf(entry.id) ?? this.view.root);
        break;
    }
  }

  /** What a plain click does: launch or raise an app, show the app grid, open the Bin. */
  private open(entry: DockEntry): void {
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

  private openBin(): void {
    Gio.AppInfo.launch_default_for_uri_async(
      BIN_URI,
      global.create_app_launch_context(global.get_current_time(), -1),
      null,
      (_source, result) => {
        try {
          Gio.AppInfo.launch_default_for_uri_finish(result);
        } catch (error) {
          console.error("macos-dock: could not open the Bin", error);
        }
      },
    );
  }
}
