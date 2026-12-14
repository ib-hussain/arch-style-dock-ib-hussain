import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {say, sleep, shot, liveShot, prepare, openWindows, pointer} from './lib.mjs';

// Control without the extension: does the headless Shell's software cursor leave a ghost of its old sprite behind?
export default async function run() {
    try {
        await prepare('harness@test');
        await openWindows();
        const move = pointer();
        move(300, 300);
        await sleep(1500);
        const spots = [[1104, 1045], [1125, 1044], [860, 1016], [946, 1051], [1041, 1028], [700, 700], [1500, 500]];
        let n = 0;
        for (const [x, y] of spots) {
            // walk in from the side like the scenario did, then leave for the far corner
            for (let k = 0; k < 6; k++) { move(x - 60 + k * 12, y - 20 + k * 4); await sleep(25); }
            move(x, y);
            await sleep(700);
            move(300 + (n * 37) % 200, 300);
            await sleep(700);
            await liveShot(`pair-${n}-live`);
            await shot(`pair-${n}-fresh`);
            say(`pair ${n} kind=0 pointer=${300 + (n * 37) % 200},300 spot=${x},${y}`);
            n++;
        }
        say('scenario complete');
    } catch (e) {
        say(`ERROR ${e}\n${e.stack}`);
    }
    global.context.terminate();
}
