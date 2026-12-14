import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {say, sleep, shot, liveShot, findDock, prepare, openWindows, pointer, glass, grab, saveGrab} from './lib.mjs';

// A nearly invisible actor (3/255 black, 40x40) slides across the dock glass: every frame is a partial paint that
// meets the blur boxes and has no redraw of its own for them. What the glass looks like in every frame is saved.
export default async function run() {
    try {
        await prepare('arch-style-dock@ib-hussain');
        await openWindows();
        const dock = findDock();
        const move = pointer();
        move(300, 300);
        await sleep(1500);
        const box = glass(dock);
        say(`glass ${JSON.stringify(box)}`);
        let frames = 0;
        let recording = false;
        const taken = [];
        global.stage.connect('after-paint', () => {
            frames++;
            if (recording) taken.push(grab(Math.floor(box.x) - 4, Math.floor(box.y) - 4, Math.ceil(box.w) + 8, Math.ceil(box.h) + 8));
        });

        const overlay = new St.Widget({style: 'background-color: rgb(0,0,0);', width: 40, height: 40, opacity: 3, reactive: false});
        Main.layoutManager.uiGroup.add_child(overlay);
        overlay.set_position(box.x - 20, box.y + 10);

        // the baseline: the settled glass
        recording = true;
        await sleep(300);
        recording = false;
        const baseline = taken.length;
        say(`baseline frames: ${baseline}`);

        const DURATION = Number(GLib.getenv('DURATION') ?? 900);
        // the shell has animations off in this headless session, so ease() would jump: drive the slide with a timeline
        const slide = async (from, to) => {
            const timeline = new Clutter.Timeline({duration: DURATION, actor: overlay});
            timeline.connect('new-frame', (t, ms) => { overlay.translation_x = from + (to - from) * Math.min(1, ms / DURATION); });
            timeline.start();
            await sleep(DURATION + 100);
            timeline.stop();
        };
        recording = true;
        await slide(0, box.w);
        await slide(box.w, 0);
        const moving = taken.length;
        await sleep(600);
        recording = false;
        say(`recorded ${taken.length} frames (${baseline} baseline, ${moving - baseline} while moving, ${taken.length - moving} settled afterwards)`);
        for (let i = 0; i < taken.length; i++)
            await saveGrab(taken[i], `frame-${String(i).padStart(3, '0')}`);
        await liveShot('final-live');
        await shot('final-fresh');
        overlay.destroy();
        say(`stage frames while recording: ${frames}`);
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
