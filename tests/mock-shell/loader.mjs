// Node module-customisation hooks. They resolve the imports a GNOME Shell extension makes (gi://... and resource:///...)
// to the stand-ins in shell.mjs. An import that has no stand-in is an error, so the extension cannot reach for a module
// the harness has not been told about.

const SHELL = JSON.stringify(new URL("./shell.mjs", import.meta.url).href);

const GI = new Set(["Adw", "Clutter", "GObject", "Gio", "GLib", "Meta", "Mtk", "Shell", "St"]);

/** The named exports the extension takes from each shell module, and nothing else. */
const RESOURCES = {
  "resource:///org/gnome/shell/misc/config.js": ["PACKAGE_VERSION"],
  "resource:///org/gnome/shell/ui/main.js": ["layoutManager", "overview", "uiGroup"],
  "resource:///org/gnome/shell/ui/layout.js": ["PressureBarrier"],
  "resource:///org/gnome/shell/ui/appFavorites.js": ["getAppFavorites"],
  "resource:///org/gnome/shell/ui/popupMenu.js": [
    "PopupMenuManager",
    "PopupMenu",
    "PopupMenuItem",
    "PopupSeparatorMenuItem",
  ],
  "resource:///org/gnome/shell/ui/boxpointer.js": ["PopupAnimation"],
  "resource:///org/gnome/shell/extensions/extension.js": ["Extension"],
  "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js": ["ExtensionPreferences"],
};

export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("gi://") || specifier.startsWith("resource://")) {
    return { url: `mock-shell:${encodeURIComponent(specifier)}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export function load(url, context, nextLoad) {
  if (!url.startsWith("mock-shell:")) return nextLoad(url, context);
  const specifier = decodeURIComponent(url.slice("mock-shell:".length));

  let source;
  if (specifier.startsWith("gi://")) {
    const name = specifier.slice("gi://".length);
    if (!GI.has(name)) throw new Error(`mock-shell: there is no stand-in for ${specifier}`);
    source = `import { gi } from ${SHELL};\nexport default gi.${name};\n`;
  } else {
    const names = RESOURCES[specifier];
    if (!names) throw new Error(`mock-shell: there is no stand-in for ${specifier}`);
    const key = JSON.stringify(specifier);
    source = `import { resources } from ${SHELL};\n${names
      .map((name) => `export const ${name} = resources[${key}].${name};`)
      .join("\n")}\n`;
  }
  return { format: "module", source, shortCircuit: true };
}
