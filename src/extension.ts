/** GNOME Shell entry point; Dock owns all actors and signal connections for one enable/disable cycle. */
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { Dock } from "./lib/dock.js";
import { SignalManager } from "./lib/signalManager.js";

export default class MacosDockExtension extends Extension {
  private readonly signals = new SignalManager();
  private dock: Dock | null = null;

  enable(): void {
    // The extension supplies its own schema and installation path; Dock creates the visible actors.
    this.dock = new Dock(this.getSettings(), this.path);
    // On logout Shell destroys uiGroup before draining its shutdown loop.
    // Stop window damage and queued app changes while chrome is still alive.
    this.signals.connect(Main.uiGroup, "destroy", () => this.disable());
  }

  disable(): void {
    // Destroy before dropping the reference so repeated toggles never leave old chrome or handlers behind.
    this.signals.disconnectAll();
    this.dock?.destroy();
    this.dock = null;
  }
}
