// Run only under the isolated harness. The five launchers reproduce the
// archRicePack favourites without launching or depending on those apps.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {glass, liveShot, pointer, prepare, say, sleep, until} from './lib.mjs';

// A successful registration alone cannot prove which font Pango chose.
function checkFonts(label) {
    const text = label.clutter_text;
    const run = text.get_layout().get_iter().get_run_readonly();
    const regular = run.item.analysis.font.describe();
    const bold = text.get_pango_context().load_font(
        Pango.FontDescription.from_string('San Francisco Display Bold 16px')).describe();
    for (const [face, weight] of [[regular, Pango.Weight.NORMAL], [bold, Pango.Weight.BOLD]]) {
        if (face.get_family() !== 'San Francisco Display' || face.get_weight() !== weight)
            throw new Error(`Expected San Francisco Display weight ${weight}, got ${face.to_string()}`);
    }
    say(`tooltip font ${regular.to_string()}, bold face ${bold.to_string()}`);
}

async function pinLaunchers(dock) {
    const entries = [
        ['Files', 'org.gnome.Nautilus'], ['Ptyxis', 'org.gnome.Ptyxis'],
        ['Visual Studio Code', 'code'], ['Audacious', 'audacious'], ['Google Chrome', 'google-chrome'],
    ];
    const dir = GLib.get_user_data_dir() + '/applications';
    const ids = entries.map(([name, icon], i) => {
        const id = `org.dockrig.Glass${i}.desktop`;
        GLib.file_set_contents(`${dir}/${id}`,
            `[Desktop Entry]\nType=Application\nName=${name}\nExec=/usr/bin/true\nIcon=${icon}\n`);
        return id;
    });
    const apps = Shell.AppSystem.get_default();
    if (!await until(() => ids.every(id => apps.lookup_app(id)), 'test launchers'))
        throw new Error('Could not register the test launchers');
    new Gio.Settings({schema_id: 'org.gnome.shell'}).set_strv('favorite-apps', ids);
    if (!await until(() => dock.view.items.length === 7, 'seven dock items'))
        throw new Error('Expected Show Apps, five test icons and the Bin');
}

export default async function run() {
    let background;
    try {
        const ext = await prepare('arch-style-dock@ib-hussain');
        const dock = ext.stateObj.dock;
        const move = pointer();
        move(100, 200);
        const theme = GLib.getenv('DOCK_THEME_CSS');
        if (theme) {
            Main.setThemeStylesheet(theme);
            Main.loadTheme();
        }
        const icons = GLib.getenv('DOCK_ICON_THEME');
        if (icons) new Gio.Settings({schema_id: 'org.gnome.desktop.interface'}).set_string('icon-theme', icons);
        await pinLaunchers(dock);
        await sleep(1200);
        const width = global.screen_width, height = global.screen_height;
        background = new St.Widget({width, height, reactive: false});
        Main.uiGroup.insert_child_below(background, dock.x11Input ?? dock.view.root);
        const stripes = new St.Widget({width, height, reactive: false});
        background.add_child(stripes);
        for (let x = Math.round(width / 2) - 360; x < width / 2 + 360; x += 12) {
            stripes.add_child(new St.Widget({
                x, y: height - 170, width: 6, height: 170, reactive: false,
                style: 'background-color: #f7efda;',
            }));
        }

        const centres = dock.model.currentGeometry.items.map(item => Math.round(item.centreX));
        let pair = 0;
        // Also run on the pre-change build, whose schema lacks smooth-zoom.
        const modes = dock.settings.settings_schema.has_key('smooth-zoom') ? [false, true] : [false];
        for (const smooth of modes) {
            if (modes.length === 2) dock.settings.set_boolean('smooth-zoom', smooth);
            for (const bg of ['stripes', 'white', '#21252e']) {
                stripes.visible = bg === 'stripes';
                background.set_style(`background-color: ${stripes.visible ? '#294967' : bg};`);
                for (const index of [-1, 0, 3, 6]) {
                    const x = centres[index] ?? 100, y = height - 45;
                    move(x, y);
                    await sleep(1000);
                    if (!await until(() => !dock.ticker.running, 'zoom to settle', 2000))
                        throw new Error('Unsettled hover');
                    const label = dock.view.tooltip.visible ? dock.view.tooltipLabel.text : 'none';
                    const expected = dock.view.items[index]?.label ?? 'none';
                    if (label !== expected) throw new Error(`Expected ${expected}, got ${label}`);
                    if (index === 3 && bg === 'stripes' && GLib.getenv('DOCK_CHECK_FONTS') === '1')
                        checkFonts(dock.view.tooltipLabel);
                    await liveShot(`pair-${pair}-live`);
                    global.stage.queue_redraw();
                    await sleep(400);
                    await liveShot(`pair-${pair}-fresh`);
                    const box = glass(dock.view.root);
                    const bounds = [box.x, box.y, box.w, box.h].map(Math.round).join(',');
                    say(`pair ${pair++} kind=0 pointer=${x},${y} box=${bounds} ${bg} smooth=${smooth} ${label}`);
                }
            }
            move(100, 200);
            await sleep(750);
        }
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    } finally {
        background?.destroy();
        global.context.terminate();
    }
}
