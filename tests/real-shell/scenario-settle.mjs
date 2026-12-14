import GLib from 'gi://GLib';
import {say, sleep, shot, liveShot, findDock, prepare, openWindows, pointer, icons, glass} from './lib.mjs';

// Seeded random pointer paths over the dock (slow and fast sweeps, hops between icons, arrivals from the edge), each ending in a rest.
// After every rest the frame buffer as it is (liveShot) is saved next to a fresh full repaint (shot); inside the glass they must agree.
// Env: SEED, CYCLES.
let seed = Number(GLib.getenv('SEED') ?? 20261212);
const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
};

const stats = {frames: 0};
let regions = [];

export default async function run() {
    try {
        await prepare('arch-style-dock@ib-hussain');
        await openWindows();
        const dock = findDock();
        regions = dock.get_children().filter(c => (c.style_class ?? '') === 'macos-dock-blur-region');
        for (const actor of regions)
            say(`blur region effects: ${actor.get_effects().map(e => e.constructor.name + ':' + e.get_name()).join(' > ')}`);
        global.stage.connect('after-paint', () => { stats.frames++; });
        const move = pointer();
        move(300, 300);
        await sleep(1500);
        const box = glass(dock);
        const list = icons(dock);
        const x0 = box.x - 60, x1 = box.x + box.w + 60;
        const yMid = box.y + box.h / 2;
        say(`glass ${JSON.stringify(box)}`);
        const CYCLES = Number(GLib.getenv('CYCLES') ?? 30);
        let before = stats.frames;
        await sleep(3000);
        say(`idle 3 s before: stage frames ${stats.frames - before}`);
        for (let i = 0; i < CYCLES; i++) {
            const kind = Math.floor(rnd() * 5);
            const steps = 6 + Math.floor(rnd() * 14);
            let x = rnd() < 0.5 ? x0 : x1;
            let y = yMid + (rnd() - 0.5) * 50;
            const dir = x === x0 ? 1 : -1;
            let last = [x, y];
            before = stats.frames;
            for (let s = 0; s < steps; s++) {
                if (kind === 0) x += dir * (4 + rnd() * 6);
                else if (kind === 1) x += dir * (20 + rnd() * 30);
                else if (kind === 2) {
                    const icon = list[Math.floor(rnd() * list.length)];
                    x = icon.x + icon.w * rnd();
                    y = icon.y + icon.h * rnd();
                } else if (kind === 3) {
                    y -= 14 + rnd() * 10;
                    if (s > steps / 2) y += 40;
                    x += dir * 6;
                } else x += dir * (10 + rnd() * 25) * (s % 2 === 0 ? 1 : -0.6);
                x = Math.max(5, Math.min(1915, x));
                y = Math.max(5, Math.min(1075, y));
                move(x, y);
                last = [x, y];
                await sleep(10 + Math.floor(rnd() * 30));
            }
            await sleep(900);
            const frames = stats.frames - before;
            await liveShot(`pair-${i}-live`);
            await shot(`pair-${i}-fresh`);
            say(`pair ${i} kind=${kind} pointer=${Math.round(last[0])},${Math.round(last[1])}  stage frames ${frames}`);
        }
        before = stats.frames;
        await sleep(3000);
        say(`idle 3 s after: stage frames ${stats.frames - before}`);
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
