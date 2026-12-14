import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {say, sleep, shot, liveShot, findDock, prepare, openWindows, pointer, icons, glass, until} from './lib.mjs';

const UUID = 'arch-style-dock@ib-hussain';

export default async function run() {
    try {
        const ext = await prepare(UUID);
        const windows = await openWindows();
        const editor = windows.find(w => (w.get_wm_class() ?? '').includes('TextEditor'));
        let dock = findDock();
        const move = pointer();
        move(300, 300);
        await sleep(1500);
        const box = glass(dock);
        say(`glass ${JSON.stringify(box)}`);
        let k = 0;
        let frames = 0;
        global.stage.connect('after-paint', () => { frames++; });
        const pair = async (label, ptr = [300, 300]) => {
            await liveShot(`pair-${k}-live`);
            await shot(`pair-${k}-fresh`);
            say(`pair ${k} kind=9 pointer=${ptr[0]},${ptr[1]} ${label}`);
            k++;
        };
        const idle = async (ms, label) => {
            const before = frames;
            await sleep(ms);
            say(`idle ${ms} ms (${label}): stage frames ${frames - before}`);
        };
        const countDocks = () => {
            const names = [];
            const walk = a => { if ((a.name ?? '').startsWith('macos-dock')) names.push(a.name); for (const c of a.get_children()) walk(c); };
            walk(Main.layoutManager.uiGroup);
            return names.filter(n => n === 'macos-dock').length + '/' + names.length;
        };

        await pair('idle, pointer away');
        await idle(2000, 'start');

        // 1. the overview, three times
        for (let i = 0; i < 3; i++) {
            Main.overview.show();
            await until(() => Main.overview.visible && !Main.overview.animationInProgress, 'the overview to open', 10000);
            await sleep(600);
            await shot(`overview-${i}`);
            Main.overview.hide();
            await until(() => !Main.overview.visible, 'the overview to close', 10000);
            await sleep(900);
            await pair(`after overview ${i}`);
            await idle(1500, `after overview ${i}`);
        }

        // 2. a window dragged across the dock
        if (editor) {
            editor.unmaximize(Meta.MaximizeFlags.BOTH);
            await sleep(800);
            for (let i = 0; i < 24; i++) {
                editor.move_resize_frame(true, 300 + i * 40, 700 + (i % 3) * 20, 700, 520);
                await sleep(30);
            }
            await sleep(700);
            await pair('after a window was dragged over the dock');
            await idle(1500, 'after the drag');
            editor.move_resize_frame(true, 40, 40, 700, 520);
            await sleep(700);
            await pair('window moved away');
            editor.maximize(Meta.MaximizeFlags.BOTH);
            await sleep(1500);
            await pair('window maximised again');
            await idle(1500, 'maximised again');
        }

        // 3. the blur switched off and on again at run time
        const settings = ext.stateObj.getSettings();
        for (let i = 0; i < 3; i++) {
            settings.set_boolean('blur', false);
            await sleep(700);
            say(`blur off: effects on the first blur box = [${dock.get_children().filter(c => c.style_class === 'macos-dock-blur-region')[0].get_effects().map(e => e.constructor.name).join(', ')}]`);
            await pair(`blur off ${i}`);
            settings.set_boolean('blur', true);
            await sleep(900);
            say(`blur on: effects on the first blur box = [${dock.get_children().filter(c => c.style_class === 'macos-dock-blur-region')[0].get_effects().map(e => e.constructor.name).join(', ')}]`);
            await pair(`blur on ${i}`);
            await idle(1500, `blur on ${i}`);
        }

        // 4. disable and enable again, the pointer over an icon
        const list = icons(dock);
        for (let i = 0; i < 3; i++) {
            const icon = list[1 + (i % 2)];
            move(icon.x + icon.w / 2, icon.y + icon.h / 2);
            await sleep(700);
            Main.extensionManager.disableExtension(UUID);
            await sleep(900);
            say(`disabled (${i}): state=${Main.extensionManager.lookup(UUID).state} docks/actors=${countDocks()}`);
            Main.extensionManager.enableExtension(UUID);
            await until(() => Main.extensionManager.lookup(UUID).state === 1 && findDock(), 'the dock to come back', 10000);
            await sleep(1500);
            dock = findDock();
            say(`enabled (${i}): state=${Main.extensionManager.lookup(UUID).state} docks/actors=${countDocks()}`);
        }
        move(300, 300);
        await sleep(1500);
        await pair('after disable/enable x3');
        await idle(2000, 'after disable/enable');
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
