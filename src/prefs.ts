/** Adwaita preferences bind directly to GSettings; the dock listens for changes while running. */
import Adw from "gi://Adw";
import Gio from "gi://Gio";
import { ExtensionPreferences } from "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js";
import { SignalManager } from "./lib/signalManager.js";

/** Data shared by the two groups of boolean settings, keeping UI labels separate from the schema. */
interface SwitchRow {
  key: string;
  title: string;
  subtitle: string;
}

const CONTENT_ROWS: SwitchRow[] = [
  {
    key: "show-running-apps",
    title: "Running apps",
    subtitle: "Show apps that are open but not pinned, after the pinned ones",
  },
  {
    key: "show-apps-button",
    title: "Show Apps button",
    subtitle: "A button that opens the app grid",
  },
  {
    key: "show-bin",
    title: "Bin",
    subtitle: "Show the Bin at the end of the dock, after a divider",
  },
];

const SCREEN_ROWS: SwitchRow[] = [
  {
    key: "reserve-space",
    title: "Keep windows clear of the dock",
    subtitle: "Maximised windows stop above the dock instead of going behind it",
  },
  {
    key: "auto-hide",
    title: "Reveal at screen edge",
    subtitle: "Hide below the screen; move the pointer to the bottom edge to reveal the dock",
  },
  {
    key: "blur",
    title: "Background blur",
    subtitle: "Blur what is behind the dock and its labels",
  },
];

export default class MacosDockPreferences extends ExtensionPreferences {
  private readonly signals = new SignalManager();
  /** Kept for as long as the window is open: a bound Gio.Settings must not be collected while its rows are on screen. */
  private settings: Gio.Settings | null = null;

  async fillPreferencesWindow(window: Adw.PreferencesWindow): Promise<void> {
    const settings = this.getSettings();
    this.settings = settings;
    // Release both the settings reference and the window signal when the preferences window closes.
    let closeId = 0;
    closeId = this.signals.connect(window, "close-request", () => {
      this.settings = null;
      this.signals.disconnect(window, closeId);
      return false;
    });

    const page = new Adw.PreferencesPage({
      title: "General",
      icon_name: "preferences-system-symbolic",
    });
    window.add(page);

    // An empty image path selects the packaged logo; Gio.Settings keeps entry and dock in sync.
    const contents = this.group(settings, "Contents", "What the dock shows", CONTENT_ROWS);
    const iconPath = new Adw.EntryRow({ title: "Show Apps icon path (blank uses media/logo.png)" });
    settings.bind("show-apps-icon-path", iconPath, "text", Gio.SettingsBindFlags.DEFAULT);
    contents.add(iconPath);
    page.add(contents);
    page.add(this.group(settings, "Screen", "How the dock sits on it", SCREEN_ROWS));

    // The look and the motion of the dock are not settings: they are those of the reference dock, whatever the setup.
    const about = new Adw.PreferencesGroup({
      title: "Look and motion",
      description:
        "The size, spacing, magnification and timing of the dock are fixed: they are those of the reference dock it copies.",
    });
    page.add(about);
  }

  private group(
    settings: Gio.Settings,
    title: string,
    description: string,
    rows: SwitchRow[],
  ): Adw.PreferencesGroup {
    // All switches use the same boolean binding; the rows above provide their displayed copy.
    const group = new Adw.PreferencesGroup({ title, description });
    for (const { key, title: rowTitle, subtitle } of rows) {
      const row = new Adw.SwitchRow({ title: rowTitle, subtitle });
      settings.bind(key, row, "active", Gio.SettingsBindFlags.DEFAULT);
      group.add(row);
    }
    return group;
  }
}
