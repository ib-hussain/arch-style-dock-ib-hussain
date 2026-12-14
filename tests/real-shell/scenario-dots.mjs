import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {say, sleep, shot, liveShot, findDock, prepare, pointer, glass, until} from './lib.mjs';

// The running dots: small test apps are pinned, launched, closed and launched again, up to eight running at once, through the
// overview and through disabling and enabling the extension. After each step the actors are checked (one visible 5 px dot under
// the icon of every running app, none under the others) and the frame buffer is saved next to a fresh repaint, so that the
// dots can be looked for in the pixels (check_dots.py) and the glass compared (compare_pairs.py).
const UUID = 'arch-style-dock@ib-hussain';
const PYTHON = '/usr/bin/python3.12';
const HELPER = `${Gio.File.new_for_uri(import.meta.url).get_parent().get_path()}/dockapp.py`;
const APPS = 8;
const appId = n => `org.dockrig.Test${n}.desktop`;
const apps = () => Shell.AppSystem.get_default();

function installApps() {
    const dir = `${GLib.get_user_data_dir()}/applications`;
    GLib.mkdir_with_parents(dir, 0o755);
    for (let n = 1; n <= APPS; n++) {
        GLib.file_set_contents(`${dir}/org.dockrig.Test${n}.desktop`,
            `[Desktop Entry]\nType=Application\nName=Dock Test ${n}\nExec=${PYTHON} ${HELPER} org.dockrig.Test${n}\nIcon=applications-system\nTerminal=false\n`);
    }
}

export default async function run() {
    try {
        await prepare(UUID);
        // disabling and enabling makes a new extension object with a new dock, so ask for the current one every time
        const current = () => Main.extensionManager.lookup(UUID).stateObj.dock;
        const move = pointer();
        move(300, 300);
        installApps();
        await until(() => apps().lookup_app(appId(1)) !== null && apps().lookup_app(appId(APPS)) !== null, 'the test apps to be known');
        const settings = new Gio.Settings({schema_id: 'org.gnome.shell'});
        settings.set_strv('favorite-apps', [appId(1), appId(2), appId(3)]);
        let dock = findDock();
        let pair = 0;
        let failures = 0;

        const running = () => apps().get_running().map(a => a.get_id());
        const runningCount = count => until(() => running().length === count, `${count} running apps`, 30000);
        const start = async n => {
            apps().lookup_app(appId(n)).activate();
            await until(() => running().includes(appId(n)), `${appId(n)} to run`, 30000);
        };
        const close = async n => {
            for (const window of apps().lookup_app(appId(n)).get_windows())
                window.delete(global.get_current_time());
            await until(() => !running().includes(appId(n)), `${appId(n)} to close`, 30000);
        };

        const check = async name => {
            await sleep(1500);
            const items = current().view.items;
            const live = new Set(running());
            const shown = items.filter(item => item.dot?.visible).map(item => item.id).sort();
            const wanted = items.filter(item => live.has(item.id)).map(item => item.id).sort();
            const missing = [...live].filter(id => !items.some(item => item.id === id));
            let geometry = true;
            const centres = [];
            for (const item of items) {
                if (!item.dot) continue;
                const d = item.dot.get_transformed_extents();
                const i = item.icon.get_transformed_extents();
                const cx = d.get_x() + d.get_width() / 2;
                const cy = d.get_y() + d.get_height() / 2;
                if (Math.abs(d.get_width() - 5) > 0.6 || Math.abs(d.get_height() - 5) > 0.6) geometry = false;
                if (Math.abs(cx - (i.get_x() + i.get_width() / 2)) > 1.5) geometry = false;
                if (cy < i.get_y() + i.get_height() - 4) geometry = false;
                centres.push(`${Math.round(cx)},${Math.round(cy)}`);
            }
            const same = JSON.stringify(shown) === JSON.stringify(wanted);
            const ok = same && geometry && missing.length === 0;
            if (!ok) failures++;
            const box = glass(dock);
            await liveShot(`pair-${pair}-live`);
            await shot(`pair-${pair}-fresh`);
            say(`pair ${pair} kind=0 pointer=300,300 box=${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.w)},${Math.round(box.h)} state=${name}`);
            say(`state ${name}: pair=${pair} running=${live.size} items=${items.length} dots=${shown.length} wanted=${wanted.length} same=${same} geometry=${geometry} appsWithoutItem=${missing.length} ${ok ? 'OK' : 'FAIL'} centres=${centres.join(';')}`);
            pair++;
        };

        await check('nothing running');
        await start(1);
        await check('pinned 1 running');
        await start(4);
        await check('+ unpinned 4');
        await start(2);
        await start(3);
        await check('all three pinned running');
        for (const n of [5, 6, 7])
            await start(n);
        await runningCount(7);
        await check('seven running');
        await start(8);
        await check('eight running');

        // a pinned app closed and opened again: its dot goes with the window and comes back with the next one
        for (let i = 0; i < 4; i++) {
            await close(2);
            await check(`pinned 2 closed (${i})`);
            await start(2);
            await check(`pinned 2 running again (${i})`);
        }
        // an unpinned app closed: its icon and dot go
        await close(5);
        await check('unpinned 5 closed');
        await start(5);
        await check('unpinned 5 again');

        // the overview and back
        Main.overview.show();
        await until(() => Main.overview.visible && !Main.overview.animationInProgress, 'the overview to open', 15000);
        await sleep(1000);
        await check('overview');
        Main.overview.hide();
        await until(() => !Main.overview.visible && !Main.overview.animationInProgress, 'the overview to close', 15000);
        await check('after the overview');

        // the extension off and on again with the apps running: a new dock must show the dots of the running apps
        for (let i = 0; i < 2; i++) {
            Main.extensionManager.disableExtension(UUID);
            await sleep(1200);
            Main.extensionManager.enableExtension(UUID);
            await until(() => Main.extensionManager.lookup(UUID).state === 1 && findDock(), 'the dock to come back', 15000);
            dock = findDock();
            await sleep(500);
            await check(`enabled again (${i})`);
        }

        // everything closed
        for (let n = 1; n <= APPS; n++) {
            if (running().includes(appId(n)))
                await close(n);
        }
        await check('all closed');
        say(`dot checks failed: ${failures}`);
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
