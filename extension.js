// Historical compiled snapshot. Edit src/extension.ts; make build produces the installed dist/extension.js.
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import { Dock } from "./lib/dock.js";
export default class MacosDockExtension extends Extension {
    dock = null;
    enable() {
        this.dock = new Dock(this.getSettings(), this.path);
    }
    disable() {
        this.dock?.destroy();
        this.dock = null;
    }
}
