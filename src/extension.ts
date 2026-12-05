/** GNOME Shell entry point; Dock owns all actors and signal connections for one enable/disable cycle. */
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import { Dock } from "./lib/dock.js";

export default class MacosDockExtension extends Extension {
  private dock: Dock | null = null;

  enable(): void {
    // The extension supplies its own schema and installation path; Dock creates the visible actors.
    this.dock = new Dock(this.getSettings(), this.path);
  }

  disable(): void {
    // Destroy before dropping the reference so repeated toggles never leave old chrome or handlers behind.
    this.dock?.destroy();
    this.dock = null;
  }
}
