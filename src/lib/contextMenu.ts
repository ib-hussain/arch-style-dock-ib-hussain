/**
 * The right-click menu of a dock item. The HTML dock has no menus, so this is plain GNOME Shell popup styling; it only
 * adds the actions a desktop dock needs (new window, the app's own actions, pin and unpin, quit, open the Bin).
 */

import type Clutter from "gi://Clutter";
import Shell from "gi://Shell";
import St from "gi://St";
import * as Config from "resource:///org/gnome/shell/misc/config.js";
import * as AppFavorites from "resource:///org/gnome/shell/ui/appFavorites.js";
import * as BoxPointer from "resource:///org/gnome/shell/ui/boxpointer.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import * as PopupMenu from "resource:///org/gnome/shell/ui/popupMenu.js";
import type { DockEntry } from "./appSource.js";
import { SignalManager } from "./signalManager.js";

interface MenuAction {
  label: string;
  run: () => void;
}

// GNOME 51 replaced the positional PopupAnimation argument with options.
const shellMajor = Number.parseInt(Config.PACKAGE_VERSION.split(".")[0], 10);

function openMenu(menu: PopupMenu.PopupMenu): void {
  if (shellMajor >= 51)
    menu.open({ animate: true } as unknown as Parameters<PopupMenu.PopupMenu["open"]>[0]);
  else menu.open(BoxPointer.PopupAnimation.FULL);
}

function closeMenu(menu: PopupMenu.PopupMenu): void {
  if (shellMajor >= 51)
    menu.close({ animate: false } as unknown as Parameters<PopupMenu.PopupMenu["close"]>[0]);
  else menu.close(BoxPointer.PopupAnimation.NONE);
}

export class DockMenu {
  private readonly manager: PopupMenu.PopupMenuManager;
  /** The menu that was opened last. A closed menu is kept until the next one replaces it or the dock is destroyed. */
  private menu: PopupMenu.PopupMenu | null = null;
  private menuSignals: SignalManager | null = null;

  get isOpen(): boolean {
    return this.menu?.isOpen ?? false;
  }

  /**
   * @param owner the actor the menu manager grabs on behalf of
   * @param openBin opens the Bin in the file manager
   * @param onClosed called when the menu has closed. While it is open it holds the pointer, so the dock sees nothing of
   *   the pointer's movements and has to look at it again once the menu is gone.
   */
  constructor(
    owner: Clutter.Actor,
    private readonly openBin: () => void,
    private readonly onClosed: () => void,
  ) {
    this.manager = new PopupMenu.PopupMenuManager(owner);
  }

  open(entry: DockEntry, source: Clutter.Actor): void {
    const groups = this.actionsFor(entry).filter((group) => group.length > 0);
    if (groups.length === 0) return;

    this.dispose();
    // The dock is at the bottom of the screen, so the menu opens above the icon: its arrow is on the menu's bottom side.
    const menu = new PopupMenu.PopupMenu(source, 0.5, St.Side.BOTTOM);
    Main.uiGroup.add_child(menu.actor);
    this.manager.addMenu(menu);
    this.menu = menu;
    const signals = new SignalManager();
    this.menuSignals = signals;
    signals.connect(menu, "open-state-changed", (_menu: PopupMenu.PopupMenu, open: boolean) => {
      if (!open) this.onClosed();
    });

    groups.forEach((group, index) => {
      if (index > 0) menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
      for (const action of group) {
        const item = new PopupMenu.PopupMenuItem(action.label);
        signals.connect(item, "activate", () => action.run());
        menu.addMenuItem(item);
      }
    });
    openMenu(menu);
  }

  close(): void {
    if (this.menu?.isOpen) closeMenu(this.menu);
  }

  destroy(): void {
    this.dispose();
  }

  private dispose(): void {
    const menu = this.menu;
    if (!menu) return;
    this.menu = null;
    this.menuSignals?.disconnectAll();
    this.menuSignals = null;
    // Replacing or destroying a menu is not the user closing it: nobody is told.
    if (menu.isOpen) closeMenu(menu);
    this.manager.removeMenu(menu);
    menu.destroy();
  }

  private actionsFor(entry: DockEntry): MenuAction[][] {
    if (entry.kind === "bin") {
      return [[{ label: "Open Bin", run: () => this.openBin() }]];
    }
    const app = entry.app;
    if (entry.kind !== "app" || !app) return [];

    const launch: MenuAction[] = [];
    if (app.can_open_new_window()) {
      launch.push({ label: "New Window", run: () => app.open_new_window(-1) });
    }
    // Window-backed apps have no desktop file, hence no desktop actions and nothing to pin.
    const info = app.get_app_info();
    if (info) {
      for (const action of info.list_actions()) {
        launch.push({
          label: info.get_action_name(action),
          run: () => app.launch_action(action, global.get_current_time(), -1),
        });
      }
    }

    const pin: MenuAction[] = [];
    if (info) {
      const favourites = AppFavorites.getAppFavorites();
      const id = app.get_id();
      pin.push(
        favourites.isFavorite(id)
          ? { label: "Unpin from Dock", run: () => favourites.removeFavorite(id) }
          : { label: "Pin to Dock", run: () => favourites.addFavorite(id) },
      );
    }

    const quit: MenuAction[] = [];
    if (app.get_state() === Shell.AppState.RUNNING) {
      quit.push({ label: "Quit", run: () => app.request_quit() });
    }
    return [launch, pin, quit];
  }
}
