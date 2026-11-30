import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import { Dock } from "./lib/dock.js";

export default class MacosDockExtension extends Extension {
  private dock: Dock | null = null;

  enable(): void {
    this.dock = new Dock(this.getSettings());
  }

  disable(): void {
    this.dock?.destroy();
    this.dock = null;
  }
}
