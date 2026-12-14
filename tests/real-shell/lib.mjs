import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Cogl from 'gi://Cogl';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

Gio._promisify(Shell.Screenshot.prototype, 'screenshot');
Gio._promisify(Shell.Screenshot, 'composite_to_stream');

export const OUT = GLib.getenv('HARNESS_OUT');
export const say = m => console.log(`[harness] ${m}`);
export const sleep = ms => new Promise(res => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { res(); return GLib.SOURCE_REMOVE; }));

export async function shot(name) {
    const file = Gio.File.new_for_path(`${OUT}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await new Shell.Screenshot().screenshot(false, stream);
    stream.close(null);
}

export function dump(actor, depth = 0, max = 4) {
    const r = actor.get_transformed_extents();
    say(`${'  '.repeat(depth)}${actor.constructor.name}#${actor.name ?? ''}.${actor.style_class ?? ''} [${Math.round(r.get_x())},${Math.round(r.get_y())} ${Math.round(r.get_width())}x${Math.round(r.get_height())}] vis=${actor.visible} mapped=${actor.mapped} ty=${actor.translation_y} fx=${actor.get_effects().map(e => e.constructor.name).join('+')}`);
    if (depth < max)
        for (const child of actor.get_children())
            dump(child, depth + 1, max);
}

export function findDock() {
    return Main.layoutManager.uiGroup.get_children().find(a => a.name === 'macos-dock') ?? null;
}

export function pointer() {
    const backend = Clutter.get_default_backend();
    const seat = backend.get_default_seat();
    const device = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
    return (x, y) => device.notify_absolute_motion(GLib.get_monotonic_time(), x, y);
}

export function launch(argv) {
    const launcher = new Gio.SubprocessLauncher({flags: Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE});
    launcher.setenv('WAYLAND_DISPLAY', 'wayland-test', true);
    launcher.setenv('GDK_BACKEND', 'wayland', true);
    launcher.setenv('GSK_RENDERER', 'cairo', true);
    for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NO_PROXY', 'no_proxy'])
        launcher.unsetenv(name);
    return launcher.spawnv(argv);
}

export async function until(test, what, timeoutMs = 20000) {
    const started = GLib.get_monotonic_time();
    while (!test()) {
        if ((GLib.get_monotonic_time() - started) / 1000 > timeoutMs) {
            say(`timeout waiting for ${what}`);
            return false;
        }
        await sleep(200);
    }
    return true;
}

export async function prepare(uuid) {
    const ext = Main.extensionManager.lookup(uuid);
    await until(() => Main.extensionManager.lookup(uuid)?.state === 1, `${uuid} to be active`);
    // The headless Shell keeps an animation inhibit from its start-up; one uninhibit gives it the animations a desktop session has.
    if (GLib.getenv('ANIM') === '1' && !St.Settings.get().enable_animations)
        St.Settings.get().uninhibit_animations();
    say(`animations enabled: ${St.Settings.get().enable_animations}`);
    const e = Main.extensionManager.lookup(uuid);
    say(`extension ${uuid}: state=${e?.state} error=${e?.error ?? ''}`);
    if (Main.overview.visible) {
        Main.overview.hide();
        await until(() => !Main.overview.visible, 'the overview to close');
    }
    await sleep(1500);
    return ext;
}

export async function openWindows() {
    launch(['gnome-text-editor']);
    launch(['gnome-calculator']);
    await until(() => global.get_window_actors().length >= 2, 'two windows');
    await sleep(2500);
    const windows = global.get_window_actors().map(a => a.meta_window);
    for (const w of windows) say(`window ${w.get_wm_class()} / ${w.get_title()} ${w.get_frame_rect().x},${w.get_frame_rect().y} ${w.get_frame_rect().width}x${w.get_frame_rect().height}`);
    const editor = windows.find(w => (w.get_wm_class() ?? '').includes('TextEditor'));
    if (editor) {
        editor.maximize(Meta.MaximizeFlags.BOTH);
        editor.activate(global.get_current_time());
    }
    await sleep(2500);
    return windows;
}


/** What is in the view's frame buffer now: the composite that is on the screen, stale pixels and all (Shell.Screenshot repaints instead). */
export async function liveShot(name) {
    const view = global.stage.peek_stage_views()[0];
    const fb = view.get_framebuffer();
    const w = fb.get_width();
    const h = fb.get_height();
    const texture = Cogl.Texture2D.new_with_size(fb.get_context(), w, h);
    const copy = Cogl.Offscreen.new_with_texture(texture);
    copy.allocate();
    Cogl.blit_framebuffer(fb, copy, 0, 0, 0, 0, w, h);
    const file = Gio.File.new_for_path(`${OUT}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await Shell.Screenshot.composite_to_stream(texture, 0, 0, w, h, 1.0, null, 0, 0, 1.0, stream);
    stream.close(null);
}

export function icons(dock) {
    const found = [];
    const walk = actor => {
        if ((actor.style_class ?? '').match(/macos-dock-(icon|showapps)\b/)) {
            const r = actor.get_transformed_extents();
            found.push({name: actor.style_class, x: r.get_x(), y: r.get_y(), w: r.get_width(), h: r.get_height()});
            return;
        }
        for (const child of actor.get_children())
            walk(child);
    };
    walk(dock);
    return found;
}

export function glass(dock) {
    let box = null;
    const walk = actor => {
        if ((actor.style_class ?? '').includes('macos-dock-container')) {
            const r = actor.get_transformed_extents();
            box = {x: r.get_x(), y: r.get_y(), w: r.get_width(), h: r.get_height()};
            return;
        }
        for (const child of actor.get_children())
            walk(child);
    };
    walk(dock);
    return box;
}

/** Copy a part of the live frame buffer into a texture of its own (cheap enough to do between frames). */
export function grab(x, y, w, h) {
    const fb = global.stage.peek_stage_views()[0].get_framebuffer();
    const texture = Cogl.Texture2D.new_with_size(fb.get_context(), w, h);
    const copy = Cogl.Offscreen.new_with_texture(texture);
    copy.allocate();
    Cogl.blit_framebuffer(fb, copy, x, y, 0, 0, w, h);
    return {texture, copy, w, h};
}

export async function saveGrab(g, name) {
    const file = Gio.File.new_for_path(`${OUT}/${name}.png`);
    const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
    await Shell.Screenshot.composite_to_stream(g.texture, 0, 0, g.w, g.h, 1.0, null, 0, 0, 1.0, stream);
    stream.close(null);
}
