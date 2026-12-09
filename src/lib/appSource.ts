/**
 * What the dock shows, in order: "Show Apps", pinned apps, then running apps that are not pinned, then
 * (after the divider) the Bin. The HTML dock is a row of app icons followed by `.li-bin`; this is that row for a real
 * desktop. The source only decides *what* is listed; drawing is the view's job and clicking is the dock's.
 */

import type Gio from "gi://Gio";
import Shell from "gi://Shell";
import * as AppFavorites from "resource:///org/gnome/shell/ui/appFavorites.js";
import { SignalManager } from "./signalManager.js";

export type EntryKind = "app" | "show-apps" | "bin";

export interface DockEntry {
  /** Stable key: the desktop-file id of an app, or a fixed id for the two tiles. */
  id: string;
  kind: EntryKind;
  /** Tooltip text (`.name`). */
  label: string;
  app: Shell.App | null;
  /** Whether the dot (`.li-1::after`) is drawn under the icon. */
  running: boolean;
}

export const SHOW_APPS_ID = "macos-dock:show-apps";
export const BIN_ID = "macos-dock:bin";

export class AppSource {
  private readonly signals = new SignalManager();
  /** Running apps that are not pinned, in the order they were first seen (the order a window list would keep). */
  private runningOrder: string[] = [];

  /** @param onChange called when the list may have changed (not coalesced; the caller does that) */
  constructor(
    private readonly settings: Gio.Settings,
    private readonly onChange: () => void,
  ) {}

  start(): void {
    const system = Shell.AppSystem.get_default();
    this.signals.connect(AppFavorites.getAppFavorites(), "changed", () => this.onChange());
    this.signals.connect(system, "app-state-changed", () => this.onChange());
    this.signals.connect(system, "installed-changed", () => this.onChange());
  }

  stop(): void {
    this.signals.disconnectAll();
    this.runningOrder = [];
  }

  entries(): DockEntry[] {
    const entries: DockEntry[] = [];
    if (this.settings.get_boolean("show-apps-button")) {
      entries.push({
        id: SHOW_APPS_ID,
        kind: "show-apps",
        label: "Show Apps",
        app: null,
        running: false,
      });
    }
    const pinned = AppFavorites.getAppFavorites().getFavorites();
    const pinnedIds = new Set(pinned.map((app) => app.get_id()));
    // The running list is window-backed. A pinned app can have a window before
    // its high-level state has settled, so do not rely on get_state() alone.
    const runningApps = Shell.AppSystem.get_default().get_running();
    const runningIds = new Set(runningApps.map((app) => app.get_id()));

    for (const app of pinned) {
      entries.push(this.appEntry(app, runningIds.has(app.get_id())));
    }

    if (this.settings.get_boolean("show-running-apps")) {
      const running = new Map<string, Shell.App>();
      for (const app of runningApps) {
        if (!pinnedIds.has(app.get_id())) running.set(app.get_id(), app);
      }
      this.runningOrder = this.runningOrder.filter((id) => running.has(id));
      for (const id of running.keys()) {
        if (!this.runningOrder.includes(id)) this.runningOrder.push(id);
      }
      for (const id of this.runningOrder) {
        const app = running.get(id);
        if (app) entries.push(this.appEntry(app, true));
      }
    } else {
      this.runningOrder = [];
    }

    if (this.settings.get_boolean("show-bin")) {
      entries.push({ id: BIN_ID, kind: "bin", label: "Bin", app: null, running: false });
    }
    return entries;
  }

  private appEntry(app: Shell.App, hasWindow: boolean): DockEntry {
    return {
      id: app.get_id(),
      kind: "app",
      label: app.get_name(),
      app,
      running: hasWindow || app.get_state() === Shell.AppState.RUNNING,
    };
  }
}
