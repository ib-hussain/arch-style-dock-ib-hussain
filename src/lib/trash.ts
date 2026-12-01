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
  private readonly signals = new SignalManager();
  private monitor: Gio.FileMonitor | null = null;
  private monitorId = 0;
  private query: Gio.Cancellable | null = null;
  private full = false;
  private readonly file = Gio.File.new_for_uri(TRASH_URI);

  /** @param onChange called with the new state whenever the Bin goes from empty to full or back */
  constructor(private readonly onChange: (full: boolean) => void) {}

  get isFull(): boolean {
    return this.full;
  }

  get running(): boolean {
    return this.monitor !== null;
  }

  start(): void {
    const monitor = this.file.monitor_directory(Gio.FileMonitorFlags.NONE, null);
    this.monitor = monitor;
    this.monitorId = this.signals.connect(monitor, "changed", () => this.refresh());
    this.refresh();
  }

  stop(): void {
    this.query?.cancel();
    this.query = null;
    if (this.monitor) {
      this.signals.disconnect(this.monitor, this.monitorId);
      this.monitor.cancel();
      this.monitor = null;
      this.monitorId = 0;
    }
  }

  private refresh(): void {
    this.query?.cancel();
    const query = new Gio.Cancellable();
    this.query = query;
    this.file.query_info_async(
      "trash::item-count",
      Gio.FileQueryInfoFlags.NONE,
      GLib.PRIORITY_DEFAULT,
      query,
      (_file, result) => {
        let count: number;
        try {
          count = this.file.query_info_finish(result).get_attribute_uint32("trash::item-count");
        } catch (error) {
          if (
            error instanceof GLib.Error &&
            error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)
          )
            return;
          console.error("macos-dock: could not read the Bin's item count", error);
          return;
        }
        if (this.query === query) this.query = null;
        const full = count > 0;
        if (full === this.full) return;
        this.full = full;
        this.onChange(full);
      },
    );
  }
}
