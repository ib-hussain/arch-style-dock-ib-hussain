import GLib from 'gi://GLib';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class Harness extends Extension {
    enable() {
        const script = GLib.getenv('HARNESS_SCRIPT');
        console.log(`[harness-ext] enabled; script=${script}`);
        this._id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 3000, () => {
            this._id = 0;
            console.log('[harness-ext] importing');
            import(`file://${script}`)
                .then(module => { console.log('[harness-ext] imported'); return module.default(); })
                .catch(e => console.error(`[harness-ext] ${e}\n${e.stack}`));
            return GLib.SOURCE_REMOVE;
        });
    }

    disable() {
        if (this._id)
            GLib.source_remove(this._id);
        this._id = 0;
    }
}
