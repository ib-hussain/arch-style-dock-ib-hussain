/**
 * Watches the user's Bin so the dock can show the empty or the full icon. Event driven: a Gio.FileMonitor on
 * `trash:///` reports changes, and each report triggers one asynchronous item-count query (a newer report cancels
 * an older, still running query).
 */
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { SignalManager } from "./signalManager.js";
const TRASH_URI = "trash:///";
export class TrashMonitor {
    onChange;
    signals = new SignalManager();
    monitor = null;
    monitorId = 0;
    query = null;
    full = false;
    file = Gio.File.new_for_uri(TRASH_URI);
    /** @param onChange called with the new state whenever the Bin goes from empty to full or back */
    constructor(onChange) {
        this.onChange = onChange;
    }
    get isFull() {
        return this.full;
    }
    get running() {
        return this.monitor !== null;
    }
    start() {
        // Minimal sessions can lack a GVfs trash backend. Keep the launcher even
        // when live counts are unavailable and retry when the Bin is enabled again.
        let monitor;
        try {
            monitor = this.file.monitor_directory(Gio.FileMonitorFlags.NONE, null);
        }
        catch (error) {
            if (!(error instanceof GLib.Error))
                throw error;
            console.warn(`macos-dock: could not monitor the Bin: ${error.message}`);
            this.full = false;
            return;
        }
        this.monitor = monitor;
        this.monitorId = this.signals.connect(monitor, "changed", () => this.refresh());
        this.refresh();
    }
    stop() {
        this.query?.cancel();
        this.query = null;
        if (this.monitor) {
            this.signals.disconnect(this.monitor, this.monitorId);
            this.monitor.cancel();
            this.monitor = null;
            this.monitorId = 0;
        }
    }
    refresh() {
        this.query?.cancel();
        const query = new Gio.Cancellable();
        this.query = query;
        this.file.query_info_async("trash::item-count", Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, query, (_file, result) => {
            // Cancellation may arrive after GIO completed but before this callback.
            // Finish each request, but only publish the current one's result.
            const current = this.query === query;
            if (current)
                this.query = null;
            let count;
            try {
                count = this.file.query_info_finish(result).get_attribute_uint32("trash::item-count");
            }
            catch (error) {
                if (error instanceof GLib.Error &&
                    error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
                console.error("macos-dock: could not read the Bin's item count", error);
                return;
            }
            if (!current)
                return;
            const full = count > 0;
            if (full === this.full)
                return;
            this.full = full;
            this.onChange(full);
        });
    }
}
