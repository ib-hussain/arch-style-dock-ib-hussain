import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {say, sleep, shot, liveShot, findDock, prepare, openWindows, pointer, icons, glass, until} from './lib.mjs';

// Auto-hide in the real Shell: reveal (the controller's own reveal(), the path the pressure barrier triggers), hover, conceal, again.
// Run with AUTOHIDE=true and ANIM=1 so the root's slide is a real transition.
const UUID = 'arch-style-dock@ib-hussain';
let seed = Number(GLib.getenv('SEED') ?? 424242);
const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
};

export default async function run() {
    try {
        const ext = await prepare(UUID);
        await openWindows();
        const dock = findDock();
        const controller = ext.stateObj?.dock;
        say(`controller: ${controller ? controller.constructor.name : 'NOT FOUND'}  auto-hide revealed=${controller?.revealed}`);
        let frames = 0;
        global.stage.connect('after-paint', () => { frames++; });
        const move = pointer();
        move(300, 300);
        await sleep(2500);
        say(`hidden: translation_y=${dock.translation_y}`);
        let before = frames;
        await sleep(3000);
        say(`idle 3 s, dock hidden: stage frames ${frames - before}`);

        // find the glass box once, with the dock revealed
        controller.reveal();
        move(960, 1079);
        await until(() => dock.translation_y === 0, 'the dock to be revealed', 5000);
        await sleep(900);
        const box = glass(dock);
        say(`glass ${JSON.stringify(box)}`);
        const list = icons(dock);
        say(`icons ${list.length}`);
        const yMid = box.y + box.h / 2;
        // let it go away again
        move(300, 300);
        await until(() => dock.translation_y === 160, 'the dock to be hidden', 5000);
        await sleep(1500);

        const CYCLES = Number(GLib.getenv('CYCLES') ?? 12);
        for (let i = 0; i < CYCLES; i++) {
            // 1. hidden: nothing may be painted
            before = frames;
            await sleep(1200);
            const hiddenFrames = frames - before;

            // 2. the pointer comes to the edge, the dock is revealed (the slide is a transition when animations are on)
            move(960 + (rnd() - 0.5) * 300, 1079);
            await sleep(40);
            before = frames;
            controller.reveal();
            let seen = [];
            const t0 = GLib.get_monotonic_time();
            while ((GLib.get_monotonic_time() - t0) / 1000 < 900) {
                seen.push(Math.round(dock.translation_y));
                await sleep(20);
            }
            const slideFrames = frames - before;
            const steps = seen.filter((v, k) => k === 0 || v !== seen[k - 1]).length;

            // 3. idle in the revealed state, pointer at the edge
            before = frames;
            await sleep(1000);
            const idleRevealed = frames - before;

            // 4. a random hover on the way up, then settle
            const kind = Math.floor(rnd() * 3);
            const steps2 = 6 + Math.floor(rnd() * 10);
            let x = box.x + rnd() * box.w, y = 1079;
            let last = [x, y];
            for (let s = 0; s < steps2; s++) {
                if (kind === 0) { y = Math.max(yMid, y - 12 - rnd() * 8); x += (rnd() - 0.5) * 20; }
                else if (kind === 1) { const icon = list[Math.floor(rnd() * list.length)]; x = icon.x + icon.w * rnd(); y = icon.y + icon.h * rnd(); }
                else { x += (rnd() - 0.3) * 50; y = yMid + (rnd() - 0.5) * 40; }
                x = Math.max(box.x - 40, Math.min(box.x + box.w + 40, x));
                move(x, y);
                last = [x, y];
                await sleep(10 + Math.floor(rnd() * 30));
            }
            await sleep(900);
            await liveShot(`pair-${i}-live`);
            await shot(`pair-${i}-fresh`);
            say(`pair ${i} kind=${kind} pointer=${Math.round(last[0])},${Math.round(last[1])} translation_y=${dock.translation_y}`);

            // 5. the pointer leaves: the dock conceals itself
            before = frames;
            move(300 + rnd() * 200, 300);
            await until(() => dock.translation_y === 160, 'the dock to conceal', 5000);
            await sleep(700);
            // what is left of it on the screen?
            await liveShot(`hid-${i}-live`);
            await shot(`hid-${i}-fresh`);
            const concealFrames = frames - before;
            say(`cycle ${i}: hidden idle frames ${hiddenFrames}; slide distinct positions ${steps} (${slideFrames} stage frames); revealed idle frames ${idleRevealed}; conceal+settle frames ${concealFrames}`);
        }
        before = frames;
        await sleep(3000);
        say(`idle 3 s after: stage frames ${frames - before}`);
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
