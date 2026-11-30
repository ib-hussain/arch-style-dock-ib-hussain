/**
 * The actors that show an entry's picture. Every icon is created at the largest size it is ever drawn at (the page
 * magnifies an icon to 1.5x, so 50px * 1.5) and is scaled down by the view; this keeps a magnified icon sharp.
 */

import Clutter from "gi://Clutter";
import Gio from "gi://Gio";
import St from "gi://St";
import type { DockEntry } from "./appSource.js";
import { CSS, FOCUS_TABLE } from "./model/dockModel.js";

/** Logical pixels an icon texture is rendered at: the page's li size times its strongest magnification. */
export const ICON_TEXTURE_SIZE = Math.ceil(
  CSS.itemSize * Math.max(...FOCUS_TABLE.map(([, scale]) => scale)),
);

/** Size of the grid glyph on the "Show Apps" tile, relative to the tile (a Launchpad-like proportion). */
const SHOW_APPS_GLYPH_SIZE = 44;

export function binGicon(full: boolean): Gio.Icon {
  return Gio.ThemedIcon.new_from_names(
    full
      ? ["user-trash-full", "user-trash", "user-trash-symbolic"]
      : ["user-trash", "user-trash-symbolic"],
  );
}

export function createIcon(entry: DockEntry, binIsFull: boolean): Clutter.Actor {
  switch (entry.kind) {
    case "app":
      if (entry.app) return entry.app.create_icon_texture(ICON_TEXTURE_SIZE);
      return new St.Icon({ icon_name: "application-x-executable", icon_size: ICON_TEXTURE_SIZE });

    case "show-apps": {
      const glyph = new St.Icon({
        icon_name: "view-app-grid-symbolic",
        icon_size: SHOW_APPS_GLYPH_SIZE,
        style_class: "macos-dock-showapps-glyph",
        x_align: Clutter.ActorAlign.CENTER,
        y_align: Clutter.ActorAlign.CENTER,
      });
      const tile = new St.Bin({ style_class: "macos-dock-showapps", child: glyph });
      tile.set_size(ICON_TEXTURE_SIZE, ICON_TEXTURE_SIZE);
      return tile;
    }

    case "bin":
      return new St.Icon({ gicon: binGicon(binIsFull), icon_size: ICON_TEXTURE_SIZE });
  }
}
