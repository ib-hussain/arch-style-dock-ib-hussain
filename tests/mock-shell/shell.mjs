// Stand-ins for the parts of GNOME Shell 50 that the extension calls, so that its own logic (lifecycle, signals, frames,
// clicks, visibility, settings) can run under Node. They are written to be strict where GNOME is:
//
//   - any call on a destroyed actor throws, as it does in GJS ("already disposed");
//   - disconnecting a handler that is not connected throws, and handler ids are per emitter, as for the shell's own
//     EventEmitter;
//   - GLib.source_remove() of an unknown source throws, and GSettings.get_boolean() of a key that is not in the schema
//     throws (in the shell it aborts the process);
//   - an unsupported constructor property or an unmocked module is an error, so nothing is silently accepted.
//
// What they cannot do is tell whether the real GNOME Shell has the method that is called: that was checked against the
// shell's source and typings (see tests/README.md). These stand-ins prove the extension's logic, not GNOME's API.

import { readFileSync } from "node:fs";

const metadata = JSON.parse(readFileSync(new URL("../../metadata.json", import.meta.url), "utf8"));
const SCHEMA = new URL(`../../schemas/${metadata["settings-schema"]}.gschema.xml`, import.meta.url);

export const world = {
  /** Milliseconds. Advanced by `pump`; GLib.get_monotonic_time() reads it. */
  clock: 0,
  /** Where global.get_pointer() says the pointer is. */
  pointer: [0, 0],
  /** Every actor made since the last reset, to find the ones that were never destroyed. */
  actors: [],
  timelines: [],
  barriers: [],
  pressures: [],
  idle: new Map(),
  timeouts: new Map(),
  nextSource: 1,
  fileMonitors: [],
  pendingQueries: [],
  launches: [],
  popupManagers: [],
  trashCount: 0,
  ubuntuSchemaAvailable: true,
  /** Whether the stage is shown: while it is not, nothing on it is mapped. */
  stageMapped: true,
  /** What Mutter would have logged with g_warning (a timeline playing while its actor has no stage). */
  warnings: [],
  /** Everything passed to console.error while a test runs. */
  errors: [],
  /** Called with the frame's time just before a timeline's frame is delivered. */
  beforeFrame: null,
};

// ---------------------------------------------------------------------------------------------
// Signals

export class Emitter {
  constructor() {
    this._handlers = new Map();
    this._nextId = 1;
  }

  _label() {
    return this.constructor.name;
  }

  _alive() {}

  connect(signal, callback) {
    this._alive();
    if (typeof callback !== "function") {
      throw new TypeError(`${this._label()}.connect('${signal}'): the callback is not a function`);
    }
    const id = this._nextId++;
    this._handlers.set(id, { signal, callback });
    return id;
  }

  disconnect(id) {
    this._alive();
    if (!this._handlers.delete(id)) {
      throw new Error(`${this._label()}: there is no handler with id ${id}`);
    }
  }

  /** Runs the handlers in order; the first one to return true stops the emission, as for Clutter's event signals. */
  emit(signal, ...args) {
    this._alive();
    for (const [id, handler] of [...this._handlers]) {
      if (handler.signal !== signal || !this._handlers.has(id)) continue;
      if (handler.callback(this, ...args)) return true;
    }
    return false;
  }

  liveHandlers() {
    return [...this._handlers.values()].map((handler) => handler.signal);
  }

  reset() {
    this._handlers.clear();
    this._nextId = 1;
  }
}

// ---------------------------------------------------------------------------------------------
// Actors (Clutter / St)

class CairoContext {
  constructor() {
    this.calls = [];
    this.disposed = false;
  }
  _record(name, args) {
    if (this.disposed) throw new Error(`cairo: ${name}() after $dispose()`);
    this.calls.push([name, ...args]);
  }
  setSourceRGBA(...args) {
    this._record("setSourceRGBA", args);
  }
  arc(...args) {
    this._record("arc", args);
  }
  fill(...args) {
    this._record("fill", args);
  }
  moveTo(...args) {
    this._record("moveTo", args);
  }
  lineTo(...args) {
    this._record("lineTo", args);
  }
  closePath(...args) {
    this._record("closePath", args);
  }
  $dispose() {
    this.disposed = true;
  }
}

export class Actor extends Emitter {
  constructor(props = {}) {
    super();
    this._destroyed = false;
    this.parent = null;
    this.children = [];
    this.x = 0;
    this.y = 0;
    this.w = null;
    this.h = null;
    this.tx = 0;
    this.ty = 0;
    this.sx = 1;
    this.sy = 1;
    this.translation_y = 0;
    this.pivot = [0, 0];
    this.reactive = false;
    this._visible = true;
    /** As in Clutter: visible, and the parent is mapped (the roots of the stage are mapped while the stage is shown). */
    this._mapped = false;
    /** How many times a repaint of the whole actor was asked for while it could be painted. */
    this.redraws = 0;
    /** Clutter's needs_redraw: a redraw is queued, and the next frame takes it. */
    this._needsRedraw = false;
    /** Clutter's is_dirty: a redraw has been queued on the actor since its last paint (what `ACTOR_DIRTY` is made from). */
    this._dirty = false;
    /** Clutter's propagated_one_redraw: reset when the actor's paint starts, so a redraw queued during it keeps it dirty. */
    this._propagated = false;
    this.effects = new Map();
    for (const [key, value] of Object.entries(props)) this.setProp(key, value);
    world.actors.push(this);
  }

  get mapped() {
    this._alive();
    return this._mapped;
  }

  _shouldMap() {
    if (this._destroyed || !this._visible) return false;
    if (this === uiGroup || this === layoutManager.overviewGroup) return world.stageMapped;
    return !!this.parent && this.parent._mapped;
  }

  /** Map or unmap to what the visibility, the parent and the stage say. Children are mapped first, then the notification. */
  _updateMapped() {
    const want = this._shouldMap();
    if (want === this._mapped) return;
    if (!want) return this._unmap();
    this._mapped = true;
    for (const child of [...this.children]) child._updateMapped();
    this.emit("notify::mapped");
  }

  /** Children first, then this actor, then the notification: Clutter does all of it before an actor is detached. */
  _unmap() {
    for (const child of [...this.children]) child._unmap();
    if (!this._mapped) return;
    this._mapped = false;
    this.emit("notify::mapped");
  }

  /** Mutter: a timeline that is playing while its actor has no stage is logged, because the frame clock cannot drive it. */
  _noteDetached() {
    for (const timeline of world.timelines) {
      if (!timeline.running || timeline.actor._destroyed || timeline.actor.get_stage() !== null) continue;
      for (let ancestor = timeline.actor; ancestor; ancestor = ancestor.parent) {
        if (ancestor !== this) continue;
        world.warnings.push(
          `Timelines with detached actors are not supported. ${timeline.actor._label()} in animation of duration ${timeline.duration}ms but not on stage.`,
        );
        break;
      }
    }
  }

  queue_redraw() {
    this._alive();
    if (!this._mapped) return;
    this.redraws++;
    this._needsRedraw = true;
    this._dirty = true;
    this._propagated = true;
  }

  get_children() {
    this._alive();
    return [...this.children];
  }

  get_transformed_position() {
    this._alive();
    return [this.x, this.y];
  }

  get_transformed_size() {
    this._alive();
    return [this.w ?? 0, this.h ?? 0];
  }

  setProp(key, value) {
    switch (key) {
      case "visible":
        this._visible = value;
        break;
      case "reactive":
        this.reactive = value;
        break;
      case "name":
      case "style_class":
      case "x_align":
      case "y_align":
        this[key] = value;
        break;
      default:
        throw new Error(`${this._label()}: unsupported property '${key}'`);
    }
  }

  _label() {
    return `${this.constructor.name}${this.name ? `#${this.name}` : ""}${
      this.style_class ? `.${this.style_class}` : ""
    }`;
  }

  _alive() {
    if (this._destroyed) {
      throw new Error(`Object ${this._label()} has been already disposed — impossible to access it`);
    }
  }

  get visible() {
    this._alive();
    return this._visible;
  }

  show() {
    this._alive();
    this._visible = true;
    this._updateMapped();
  }

  hide() {
    this._alive();
    this._visible = false;
    this._updateMapped();
  }

  add_child(child) {
    this._alive();
    child._alive();
    if (child.parent) throw new Error(`${child._label()} already has a parent`);
    child.parent = this;
    this.children.push(child);
    child._updateMapped();
    this.emit("child-added", child);
  }

  remove_child(child) {
    this._alive();
    if (child.parent !== this) throw new Error(`${child._label()} is not a child of ${this._label()}`);
    // Clutter unmaps the child, and says so, before it lets go of it.
    child._unmap();
    this.children = this.children.filter((c) => c !== child);
    child.parent = null;
    child._noteDetached();
    this.emit("child-removed", child);
  }

  set_child_above_sibling(child, sibling) {
    this._alive();
    if (child.parent !== this) throw new Error(`${child._label()} is not a child of ${this._label()}`);
    this.children = this.children.filter((c) => c !== child);
    if (sibling === null) {
      this.children.push(child);
    } else {
      const at = this.children.indexOf(sibling);
      if (at < 0) throw new Error("set_child_above_sibling: the sibling is not a child");
      this.children.splice(at + 1, 0, child);
    }
  }

  set_position(x, y) {
    this._alive();
    this.x = x;
    this.y = y;
  }

  set_size(w, h) {
    this._alive();
    this.w = w;
    this.h = h;
  }

  set_translation(x, y, z) {
    this._alive();
    this.tx = x;
    this.ty = y;
    this.tz = z;
  }

  set_scale(x, y) {
    this._alive();
    this.sx = x;
    this.sy = y;
  }

  remove_all_transitions() { this._alive(); }
  ease({ translation_y, duration, mode }) {
    this._alive();
    if (duration < 0 || mode !== Clutter.AnimationMode.EASE_OUT_QUAD)
      throw new Error("unexpected dock reveal animation");
    this.translation_y = translation_y;
  }

  get_stage() {
    this._alive();
    let ancestor = this;
    while (ancestor && ancestor !== uiGroup && ancestor !== layoutManager.overviewGroup)
      ancestor = ancestor.parent;
    return ancestor ? stage : null;
  }

  set_pivot_point(x, y) {
    this._alive();
    this.pivot = [x, y];
  }

  set_reactive(reactive) {
    this._alive();
    this.reactive = reactive;
  }

  get_effect(name) {
    this._alive();
    return this.effects.get(name) ?? null;
  }

  add_effect_with_name(name, effect) {
    this._alive();
    if (this.effects.has(name)) throw new Error(`${this._label()} already has an effect named ${name}`);
    effect.actor = this;
    this.effects.set(name, effect);
  }

  remove_effect_by_name(name) {
    this._alive();
    const effect = this.effects.get(name);
    if (effect) effect.actor = null;
    this.effects.delete(name);
  }

  destroy() {
    this._alive();
    this._unmap();
    for (const child of [...this.children]) child.destroy();
    if (this.parent) {
      const parent = this.parent;
      parent.children = parent.children.filter((c) => c !== this);
      this.parent = null;
      parent.emit("child-removed", this);
    }
    this.emit("destroy");
    this._destroyed = true;
    this._handlers.clear();
  }

  reset() {
    super.reset();
    this.children = [];
    this._mapped = false;
    this.redraws = 0;
    this._needsRedraw = false;
    this._dirty = false;
    this._propagated = false;
  }
}

class Widget extends Actor {}

/** What the compositor makes of a window. Its position and size are those of the actor, and it can be damaged. */
class WindowActor extends Actor {}

class Bin extends Widget {
  setProp(key, value) {
    if (key === "child") {
      this.child = value;
      this.add_child(value);
    } else {
      super.setProp(key, value);
    }
  }
}

/** The text is measured as 8px a character, so that widths are predictable. */
class Label extends Widget {
  clutter_text = {
    get_pango_context: () => ({ get_font_map: () => world.fontMap }),
  };

  set_text(text) {
    this._alive();
    this.text = text;
  }

  get_preferred_width(_forHeight) {
    this._alive();
    return [0, (this.text ?? "").length * 8];
  }
}

class Icon extends Widget {
  setProp(key, value) {
    if (key === "icon_name" || key === "icon_size" || key === "gicon") this[key] = value;
    else super.setProp(key, value);
  }

  set_gicon(gicon) {
    this._alive();
    this.gicon = gicon;
  }
}

class DrawingArea extends Widget {
  constructor(props) {
    super(props);
    this.contexts = [];
  }

  get_context() {
    this._alive();
    const context = new CairoContext();
    this.contexts.push(context);
    return context;
  }
}

class Timeline extends Emitter {
  static new_for_actor(actor, duration) {
    const timeline = new Timeline(actor, duration);
    world.timelines.push(timeline);
    return timeline;
  }

  constructor(actor, duration) {
    super();
    this.actor = actor;
    this.duration = duration;
    this.running = false;
    this.startedAt = 0;
    this.starts = 0;
  }

  start() {
    this.actor._alive();
    if (this.running) return;
    if (this.actor.get_stage() === null) {
      world.warnings.push(
        `Timelines with detached actors are not supported. ${this.actor._label()} in animation of duration ${this.duration}ms but not on stage.`,
      );
    }
    this.running = true;
    this.startedAt = world.clock;
    this.starts++;
  }

  stop() {
    this.running = false;
  }
}

export class Event {
  constructor(type, x = 0, y = 0, button = 0) {
    this._type = type;
    this._x = x;
    this._y = y;
    this._button = button;
  }
  type() {
    return this._type;
  }
  get_coords() {
    return [this._x, this._y];
  }
  get_button() {
    return this._button;
  }
}

/** What an effect is: Clutter calls `vfunc_paint_node` when the actor it is on is painted (see `paintFrame`). */
class Effect {
  get_actor() { return this.actor; }
  vfunc_paint_node(_node, _paintContext, _flags) {}
}

const GObject = {
  /** GJS wires the class into the type system; here it is the class itself. A second argument is the class, the first its options. */
  registerClass(...args) {
    return args.at(-1);
  },
};

const Clutter = {
  AnimationMode: { EASE_IN_OUT_QUAD: 1, EASE_OUT_QUAD: 2 },
  Actor,
  Effect,
  EffectPaintFlags: { NONE: 0, ACTOR_DIRTY: 1, BYPASS_EFFECT: 2 },
  Timeline,
  EVENT_PROPAGATE: false,
  EVENT_STOP: true,
  BUTTON_PRIMARY: 1,
  BUTTON_MIDDLE: 2,
  BUTTON_SECONDARY: 3,
  ActorAlign: { FILL: 0, START: 1, CENTER: 2, END: 3 },
  EventType: { NOTHING: 0, KEY_PRESS: 1, KEY_RELEASE: 2, MOTION: 3, BUTTON_PRESS: 4, BUTTON_RELEASE: 5, ENTER: 6, LEAVE: 7 },
};

// ---------------------------------------------------------------------------------------------
// Shell

class BlurEffect extends Effect {
  constructor(props) {
    super();
    this.mode = props.mode;
    this.radius = props.radius;
    this.brightness = props.brightness;
  }
  set_radius(radius) {
    this.radius = radius;
  }
}

export class FakeApp {
  constructor(id, name, { running = false, canOpenNewWindow = true, desktop = true, actions = [] } = {}) {
    this.id = id;
    this.name = name;
    this.running = running;
    this.canOpenNewWindow = canOpenNewWindow;
    this.desktop = desktop;
    this.actions = actions;
    this.calls = [];
    this.iconActor = null;
    this.iconSizes = [];
  }
  get_id() {
    return this.id;
  }
  get_name() {
    return this.name;
  }
  get_state() {
    return this.running ? Shell.AppState.RUNNING : Shell.AppState.STOPPED;
  }
  can_open_new_window() {
    return this.canOpenNewWindow;
  }
  open_new_window(workspace) {
    this.calls.push(["open_new_window", workspace]);
  }
  activate() {
    this.calls.push(["activate"]);
  }
  request_quit() {
    this.calls.push(["request_quit"]);
  }
  launch_action(action, timestamp, workspace) {
    this.calls.push(["launch_action", action, timestamp, workspace]);
  }
  get_app_info() {
    if (!this.desktop) return null;
    return {
      list_actions: () => this.actions,
      get_action_name: (action) => `Action ${action}`,
    };
  }
  create_icon_texture(size) {
    this.iconSizes.push(size);
    this.iconActor = new Icon({ icon_name: this.id, icon_size: size });
    return this.iconActor;
  }
}

class AppSystem extends Emitter {
  constructor() {
    super();
    this.running = [];
  }
  get_running() {
    return [...this.running];
  }
  reset() {
    super.reset();
    this.running = [];
  }
}

const Shell = {
  BlurEffect,
  BlurMode: { ACTOR: 0, BACKGROUND: 1 },
  AppState: { STOPPED: 0, STARTING: 1, RUNNING: 2 },
  AppSystem: { get_default: () => appSystem },
  ActionMode: { NORMAL: 1, OVERVIEW: 2 },
};

class Barrier {
  constructor(props) {
    Object.assign(this, props);
    this.destroyed = false;
    world.barriers.push(this);
  }
  destroy() { this.destroyed = true; }
}
const Meta = {
  is_wayland_compositor: () => !world.x11,
  BackendCapabilities: { BARRIERS: 1 },
  BarrierDirection: { NEGATIVE_Y: 1 },
  Barrier,
  WindowActor,
};
class PressureBarrier extends Emitter {
  constructor(threshold, timeout, modes) {
    super();
    Object.assign(this, { threshold, timeout, modes, barriers: new Set(), destroyed: false });
    world.pressures.push(this);
  }
  addBarrier(barrier) { this.barriers.add(barrier); }
  removeBarrier(barrier) { this.barriers.delete(barrier); }
  destroy() { this.destroyed = true; }
}
const Layout = { PressureBarrier };

// ---------------------------------------------------------------------------------------------
// GLib / Gio

class GLibError extends Error {
  constructor(domain, code, message) {
    super(message);
    this.domain = domain;
    this.code = code;
  }
  matches(domain, code) {
    return domain === this.domain && code === this.code;
  }
}

const GLib = {
  PRIORITY_DEFAULT: 0,
  PRIORITY_DEFAULT_IDLE: 200,
  SOURCE_REMOVE: false,
  SOURCE_CONTINUE: true,
  Error: GLibError,
  idle_add(_priority, callback) {
    const id = world.nextSource++;
    world.idle.set(id, callback);
    return id;
  },
  timeout_add(_priority, delay, callback) {
    const id = world.nextSource++;
    world.timeouts.set(id, { deadline: world.clock + delay, callback });
    return id;
  },
  source_remove(id) {
    if (!world.idle.delete(id) && !world.timeouts.delete(id)) {
      throw new Error(`Source ID ${id} was not found when attempting to remove it`);
    }
    return true;
  },
  get_monotonic_time() {
    return world.clock * 1000;
  },
};

class Cancellable {
  constructor() {
    this.cancelled = false;
  }
  cancel() {
    this.cancelled = true;
  }
}

class FileMonitor extends Emitter {
  constructor() {
    super();
    this.cancelled = false;
  }
  cancel() {
    this.cancelled = true;
    return true;
  }
}

class File {
  constructor(uri) {
    this.uri = uri;
  }
  query_exists(_cancellable) {
    return this.uri === "/mock/custom-icon.png";
  }
  monitor_directory(_flags, _cancellable) {
    const monitor = new FileMonitor();
    world.fileMonitors.push(monitor);
    return monitor;
  }
  query_info_async(attributes, _flags, _priority, cancellable, callback) {
    if (attributes !== "trash::item-count") throw new Error(`unexpected attributes '${attributes}'`);
    world.pendingQueries.push({ file: this, cancellable, callback });
  }
  query_info_finish(result) {
    if (result.cancellable.cancelled) {
      throw new GLibError(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED, "Operation was cancelled");
    }
    return {
      get_attribute_uint32(name) {
        if (name !== "trash::item-count") throw new Error(`unexpected attribute '${name}'`);
        return world.trashCount;
      },
    };
  }
}

const Gio = {
  SettingsSchemaSource: { get_default: () => ({ lookup: (id) =>
    id === "org.gnome.shell.extensions.dash-to-dock" && world.ubuntuSchemaAvailable
      ? { get_path: () => "/org/gnome/shell/extensions/dash-to-dock/", has_key: () => true }
      : null,
  }) },
  Settings: {
    new: () => { throw new Error("optional schema must never use Gio.Settings.new"); },
    new_full: () => ubuntuSettings,
  },
  SettingsBindFlags: { DEFAULT: 0 },
  FileMonitorFlags: { NONE: 0 },
  FileQueryInfoFlags: { NONE: 0 },
  IOErrorEnum: { CANCELLED: 19 },
  Cancellable,
  File: { new_for_uri: (uri) => new File(uri), new_for_path: (path) => new File(path) },
  FileIcon: class { constructor({ file }) { this.file = file; } },
  ThemedIcon: { new_from_names: (names) => ({ names }) },
  AppInfo: {
    launch_default_for_uri_async(uri, context, cancellable, callback) {
      world.launches.push({ uri, context, cancellable, callback });
    },
    launch_default_for_uri_finish(result) {
      if (result.error) throw new Error(result.error);
      return true;
    },
  },
};

/** GSettings, with the keys, types and defaults read from the extension's own schema file. */
class Settings extends Emitter {
  constructor() {
    super();
    this.schema = new Map();
    const xml = readFileSync(SCHEMA, "utf8");
    for (const match of xml.matchAll(/<key name="([^"]+)" type="([^"]+)">\s*<default>([^<]*)<\/default>/g)) {
      this.schema.set(match[1], { type: match[2], value: match[2] === "b" ? match[3] === "true" : match[3].slice(1, -1) });
    }
    this.values = new Map();
    this.bindings = [];
    this.reset();
  }
  _key(key, type) {
    const entry = this.schema.get(key);
    if (!entry) throw new Error(`g_settings_schema_get_value: key '${key}' is not in the schema`);
    if (entry.type !== type) throw new Error(`key '${key}' is of type '${entry.type}', not '${type}'`);
    return entry;
  }
  get_boolean(key) {
    this._key(key, "b");
    return this.values.get(key);
  }
  get_string(key) {
    this._key(key, "s");
    return this.values.get(key);
  }
  set_string(key, value) {
    this._key(key, "s");
    if (this.values.get(key) === value) return;
    this.values.set(key, value);
    this.emit(`changed::${key}`, key);
    this.emit("changed", key);
  }
  set_boolean(key, value) {
    this._key(key, "b");
    if (this.values.get(key) === value) return;
    this.values.set(key, value);
    this.emit(`changed::${key}`, key);
    this.emit("changed", key);
  }
  bind(key, object, property, flags) {
    if (!this.schema.has(key)) throw new Error(`unknown setting ${key}`);
    this.bindings.push({ key, object, property, flags });
  }
  reset() {
    super.reset();
    this.bindings = [];
    this.values = new Map([...this.schema].map(([key, entry]) => [key, entry.value]));
  }
}

class UbuntuSettings extends Emitter {
  reset() {
    super.reset();
    this.values = new Map([
      ["animation-time", 0.2], ["show-delay", 0.25],
      ["hide-delay", 0.2], ["pressure-threshold", 100],
      ["require-pressure-to-show", true],
    ]);
  }
  get_double(key) { return this.values.get(key); }
  get_boolean(key) { return this.values.get(key); }
  set_double(key, value) { this.values.set(key, value); this.emit(`changed::${key}`); }
  set_boolean(key, value) { this.values.set(key, value); this.emit(`changed::${key}`); }
}

// ---------------------------------------------------------------------------------------------
// Libraries of the shell's own (resource:///org/gnome/shell/...)

class Stage extends Emitter {}
class ThemeContext extends Emitter {}

class Display extends Emitter {
  constructor() {
    super();
    this.scale = 1;
    this.fullscreen = false;
  }
  get_monitor_scale(index) {
    if (index !== 0) throw new Error(`there is no monitor ${index}`);
    return this.scale;
  }
  get_monitor_in_fullscreen(index) {
    if (index !== 0) throw new Error(`there is no monitor ${index}`);
    return this.fullscreen;
  }
  reset() {
    super.reset();
    this.scale = 1;
    this.fullscreen = false;
  }
}

class Overview extends Emitter {
  constructor() {
    super();
    this.visible = false;
    this.showAppsCalls = 0;
    this.dash = new Actor();
  }
  showApps() {
    this.showAppsCalls++;
  }
  reset() {
    super.reset();
    this.visible = false;
    this.showAppsCalls = 0;
    this.dash.show();
  }
}

const uiGroup = new Actor();
/** global.window_group: where the compositor puts the actor of every window. */
const windowGroup = new Actor();

class LayoutManager extends Emitter {
  constructor() {
    super();
    this.chrome = new Map();
    this.primaryMonitor = null;
    this.overviewGroup = new Actor();
  }
  addChrome(actor, params) {
    actor._alive();
    if (!world.x11 && Object.hasOwn(params, "affectsInputRegion"))
      throw new Error('Unrecognized parameter "affectsInputRegion"');
    if (this.chrome.has(actor)) throw new Error(`${actor._label()} is chrome already`);
    uiGroup.add_child(actor);
    this.chrome.set(actor, params);
  }
  removeChrome(actor) {
    if (!this.chrome.delete(actor)) throw new Error(`${actor._label()} is not chrome`);
    uiGroup.remove_child(actor);
  }
  getWorkAreaForMonitor(index) {
    if (index !== 0) throw new Error(`there is no work area for ${index}`);
    return { ...this.primaryMonitor };
  }
  reset() {
    super.reset();
    this.chrome.clear();
    this.primaryMonitor = { index: 0, x: 0, y: 0, width: 1920, height: 1080 };
  }
}

class Favourites extends Emitter {
  constructor() {
    super();
    this.apps = [];
    this.known = [];
  }
  getFavorites() {
    return [...this.apps];
  }
  isFavorite(id) {
    return this.apps.some((app) => app.get_id() === id);
  }
  addFavorite(id) {
    const app = this.known.find((a) => a.get_id() === id);
    if (!app) return false;
    this.apps.push(app);
    this.emit("changed");
    return true;
  }
  removeFavorite(id) {
    const before = this.apps.length;
    this.apps = this.apps.filter((app) => app.get_id() !== id);
    if (this.apps.length === before) return false;
    this.emit("changed");
    return true;
  }
  reset() {
    super.reset();
    this.apps = [];
    this.known = [];
  }
}

class PopupMenuItem extends Emitter {
  constructor(label) {
    super();
    this.label = label;
  }
}

class PopupSeparatorMenuItem extends Emitter {}

class PopupMenu extends Emitter {
  constructor(source, arrowAlignment, arrowSide) {
    super();
    this.source = source;
    this.arrowAlignment = arrowAlignment;
    this.arrowSide = arrowSide;
    this.actor = new Widget({ style_class: "popup-menu" });
    this.items = [];
    this.isOpen = false;
    this.destroyed = false;
  }
  addMenuItem(item) {
    if (this.destroyed) throw new Error("the menu has been destroyed");
    this.items.push(item);
  }
  open(_animation) {
    this.source._alive();
    if (this.isOpen) return;
    this.isOpen = true;
    this.emit("open-state-changed", true);
  }
  close(_animation) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.emit("open-state-changed", false);
  }
  /** As in the shell: destroying a menu closes it first, and closing is announced. */
  destroy() {
    if (this.destroyed) throw new Error("the menu has been destroyed already");
    this.close();
    this.destroyed = true;
    this.actor.destroy();
    this._handlers.clear();
  }
}

class PopupMenuManager {
  constructor(owner) {
    owner._alive();
    this.owner = owner;
    this.menus = new Set();
    world.popupManagers.push(this);
  }
  addMenu(menu) {
    this.menus.add(menu);
  }
  removeMenu(menu) {
    if (!this.menus.delete(menu)) throw new Error("removeMenu: the menu was not added");
  }
}

class Extension {
  constructor(metadata) {
    this.metadata = metadata;
    this.path = "/mock/extensions/arch-style-dock@ib-hussain";
  }
  getSettings() {
    return settings;
  }
}

// Preferences (a separate process in GNOME, hence a separate library)
class PreferencesGroup {
  constructor(props) {
    this.props = props;
    this.rows = [];
  }
  add(row) {
    this.rows.push(row);
  }
}
class PreferencesPage {
  constructor(props) {
    this.props = props;
    this.groups = [];
  }
  add(group) {
    this.groups.push(group);
  }
}
class SwitchRow {
  constructor(props) {
    this.props = props;
    this.active = false;
  }
}
class EntryRow extends SwitchRow {}

// ---------------------------------------------------------------------------------------------
// The one shell there is

export const settings = new Settings();
export const ubuntuSettings = new UbuntuSettings();
export const stage = new Stage();
export const themeContext = new ThemeContext();
export const display = new Display();
export const overview = new Overview();
export const layoutManager = new LayoutManager();
export const favourites = new Favourites();
export const appSystem = new AppSystem();

/** Everything that holds signal handlers and outlives the extension. */
export const singletons = {
  settings,
  ubuntuSettings,
  stage,
  themeContext,
  display,
  overview,
  layoutManager,
  favourites,
  appSystem,
  uiGroup,
  windowGroup,
};

const St = {
  Widget,
  Bin,
  Label,
  Icon,
  DrawingArea,
  Side: { TOP: 0, RIGHT: 1, BOTTOM: 2, LEFT: 3 },
  ThemeContext: {
    get_for_stage(candidate) {
      if (candidate !== stage) throw new Error("get_for_stage: not the stage");
      return themeContext;
    },
  },
};

export const gi = { Mtk: {}, Clutter, GObject, St, Shell, Meta, Gio, GLib, Adw: { PreferencesPage, PreferencesGroup, SwitchRow, EntryRow } };

export const resources = {
  "resource:///org/gnome/shell/misc/config.js": { PACKAGE_VERSION: "48.5" },
  "resource:///org/gnome/shell/ui/main.js": { layoutManager, overview, uiGroup },
  "resource:///org/gnome/shell/ui/layout.js": Layout,
  "resource:///org/gnome/shell/ui/appFavorites.js": { getAppFavorites: () => favourites },
  "resource:///org/gnome/shell/ui/popupMenu.js": {
    PopupMenuManager,
    PopupMenu,
    PopupMenuItem,
    PopupSeparatorMenuItem,
  },
  "resource:///org/gnome/shell/ui/boxpointer.js": { PopupAnimation: { NONE: 0, SLIDE: 1, FADE: 2, FULL: 3 } },
  "resource:///org/gnome/shell/extensions/extension.js": { Extension },
  "resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js": { ExtensionPreferences: Extension },
};

// The shell's global object.
globalThis.global = {
  backend: { capabilities: Meta.BackendCapabilities.BARRIERS },
  display,
  stage,
  window_group: windowGroup,
  get_pointer: () => [world.pointer[0], world.pointer[1], 0],
  get_current_time: () => 12345,
  create_app_launch_context: (timestamp, workspace) => ({ timestamp, workspace }),
};

// ---------------------------------------------------------------------------------------------
// Driving the shell from a test

/** Back to a fresh session: one 1920x1080 monitor at scale 1, nothing running, nothing pinned, every setting at its default. */
export function resetWorld() {
  world.clock = 0;
  world.x11 = false;
  world.fontMap = {}; // Older Pango versions have no add_font_file().
  world.pointer = [100, 100];
  world.timelines = [];
  world.barriers = [];
  world.pressures = [];
  world.idle.clear();
  world.timeouts.clear();
  world.nextSource = 1;
  world.fileMonitors = [];
  world.pendingQueries = [];
  world.launches = [];
  world.popupManagers = [];
  world.trashCount = 0;
  world.ubuntuSchemaAvailable = true;
  world.stageMapped = true;
  world.warnings = [];
  world.errors = [];
  world.beforeFrame = null;
  for (const emitter of Object.values(singletons)) emitter.reset();
  layoutManager.overviewGroup._mapped = false;
  uiGroup._updateMapped();
  layoutManager.overviewGroup._updateMapped();
  world.actors = [];
}

/** Show or hide the stage itself, as the compositor does: everything on it is mapped or unmapped with it. */
export function setStageMapped(mapped) {
  world.stageMapped = mapped;
  uiGroup._updateMapped();
  layoutManager.overviewGroup._updateMapped();
}

/** Advance the clock by `dt` ms and deliver one frame to every running timeline. Returns how many frames were delivered. */
export function pump(dt = 1000 / 60) {
  world.clock += dt;
  for (const [id, source] of [...world.timeouts]) {
    if (world.clock >= source.deadline) {
      world.timeouts.delete(id);
      if (source.callback() === GLib.SOURCE_CONTINUE)
        world.timeouts.set(id, { ...source, deadline: world.clock + dt });
    }
  }
  const running = world.timelines.filter((timeline) => timeline.running);
  if (running.length > 1) throw new Error(`${running.length} timelines are running at once`);
  for (const timeline of running) {
    world.beforeFrame?.(world.clock);
    timeline.emit("new-frame", world.clock - timeline.startedAt);
  }
  return running.length;
}

/**
 * Whether Clutter has a frame to paint for a redraw: some actor has one queued.
 */
export function redrawQueued() {
  return world.actors.some((actor) => !actor._destroyed && actor._needsRedraw);
}

/**
 * One frame of Clutter's painting, as far as the blur needs it.
 *
 * The actors that have a redraw queued are collected, as `finish_layout` does, together with `others`: actors that are
 * painted because a redraw of something else meets them (a tooltip, a cursor, a window animation), which have no redraw
 * of their own. Every one of them that is mapped is painted in paint order, and the effects of an actor are given
 * `ACTOR_DIRTY` when a redraw has been queued on the actor since it was last painted. A redraw that is queued while an
 * actor is painted belongs to the next frame and keeps the actor dirty, as in Clutter. The stage's `after-paint` closes the
 * frame, unless `afterPaint` is false. Returns how many actors were collected.
 */
export function paintFrame(others = [], { afterPaint = true } = {}) {
  const collected = new Set(others);
  for (const actor of world.actors) {
    if (actor._destroyed || !actor._needsRedraw) continue;
    actor._needsRedraw = false;
    collected.add(actor);
  }
  const order = [];
  const walk = (actor) => {
    order.push(actor);
    for (const child of actor.children) walk(child);
  };
  walk(uiGroup);
  walk(layoutManager.overviewGroup);
  for (const actor of order) {
    if (!collected.has(actor) || actor._destroyed || !actor._mapped) continue;
    actor._propagated = false;
    const flags = actor._dirty ? Clutter.EffectPaintFlags.ACTOR_DIRTY : Clutter.EffectPaintFlags.NONE;
    for (const effect of [...actor.effects.values()]) effect.vfunc_paint_node(null, null, flags);
    actor._dirty = actor._propagated;
  }
  if (afterPaint) stage.emit("after-paint");
  return collected.size;
}

/** Pump until no timeline is running. Returns the number of frames it took. Throws if the dock never settles. */
export function settle(limit = 600) {
  let frames = 0;
  for (let i = 0; i < limit; i++) {
    if (pump() === 0) return frames;
    frames++;
  }
  throw new Error(`the dock was still asking for frames after ${limit} frames`);
}

/** Run every pending idle source once, as the main loop would. Returns how many ran. */
export function runIdle() {
  let ran = 0;
  for (const [id, callback] of [...world.idle]) {
    if (!world.idle.has(id)) continue;
    ran++;
    if (callback() === GLib.SOURCE_REMOVE) world.idle.delete(id);
  }
  return ran;
}

/** Complete every pending asynchronous query of the Bin (cancelled ones complete with an error, as in GIO). */
export function completeQueries() {
  const pending = world.pendingQueries;
  world.pendingQueries = [];
  for (const query of pending) query.callback(query.file, { cancellable: query.cancellable });
  return pending.length;
}

/** Finish the nth launch request, successfully or with an error message. */
export function finishLaunch(index, error = null) {
  const launch = world.launches[index];
  launch.callback(null, { error });
}

/** Everything the extension left behind that it should not have. An empty list is a clean disable. */
export function leaks() {
  const found = [];
  for (const [name, emitter] of Object.entries(singletons)) {
    const live = emitter.liveHandlers();
    if (live.length > 0) found.push(`${name} still has handlers for: ${live.join(", ")}`);
  }
  for (const actor of world.actors) {
    if (!actor._destroyed) found.push(`actor not destroyed: ${actor._label()}`);
  }
  for (const timeline of world.timelines) {
    if (timeline.running) found.push("a frame timeline is still running");
    if (timeline.liveHandlers().length > 0) found.push("a frame timeline still has a handler");
  }
  for (const barrier of world.barriers) {
    if (!barrier.destroyed) found.push("a Meta barrier was left active");
  }
  for (const pressure of world.pressures) {
    if (!pressure.destroyed || pressure.liveHandlers().length || pressure.barriers.size)
      found.push("a pressure detector was left active");
  }
  for (const monitor of world.fileMonitors) {
    if (!monitor.cancelled) found.push("a file monitor was not cancelled");
    if (monitor.liveHandlers().length > 0) found.push("a file monitor still has a handler");
  }
  for (const query of world.pendingQueries) {
    if (!query.cancellable.cancelled) found.push("an asynchronous query of the Bin was left running");
  }
  if (world.idle.size > 0) found.push(`${world.idle.size} idle source(s) left`);
  if (world.timeouts.size > 0) found.push(`${world.timeouts.size} timeout source(s) left`);
  if (layoutManager.overviewGroup.children.length > 0) found.push("overview actor left");
  if (!overview.dash.visible) found.push("built-in dash left hidden");
  if (layoutManager.chrome.size > 0) found.push(`${layoutManager.chrome.size} chrome actor(s) left`);
  for (const manager of world.popupManagers) {
    if (manager.menus.size > 0) found.push("a popup menu was left in the menu manager");
  }
  if (world.errors.length > 0) found.push(`console.error was called: ${world.errors.join(" | ")}`);
  for (const warning of world.warnings) found.push(`Mutter logged a warning: ${warning}`);
  return found;
}

resetWorld();
