// Expand Ubuntu Dock's own item actors. App state, menus, drag and drop,
// pressure barriers and overview handling remain owned by Ubuntu Dock.
import Clutter from 'gi://Clutter';

const FOCUS = [
    {scale: 1.1, lift: 0},
    {scale: 1.2, lift: -6},
    {scale: 1.5, lift: -10},
    {scale: 1.2, lift: -6},
    {scale: 1.1, lift: 0},
];

export class ArchMagnification {
    constructor(dash) {
        this.dash = dash;
        this.enabled = false;
        this.focus = -1;
        this.baseWidths = new Map();
        this.motionId = global.stage.connect('captured-event', (_stage, event) => {
            if (event.type() === Clutter.EventType.MOTION && this.enabled)
                this.update(...event.get_coords());
            return Clutter.EVENT_PROPAGATE;
        });
    }

    get items() {
        const apps = this.dash._box.get_children().filter(item =>
            item.child?.icon && !item.animatingOut && item.visible);
        const showApps = this.dash._showAppsIcon;
        const items = showApps.visible ? [...apps, showApps] : apps;
        // Show Apps can be moved to either end in preferences. The focus
        // neighbours must follow their actual visual order.
        return items.sort((a, b) =>
            a.get_transformed_position()[0] - b.get_transformed_position()[0]);
    }

    setEnabled(enabled) {
        if (this.enabled === enabled)
            return;
        this.enabled = enabled;
        if (!enabled)
            this.reset();
    }

    reset() {
        for (const [item] of this.baseWidths) {
            if (!item.get_stage())
                continue;
            item.remove_transition('width');
            item.set_width(-1); // Return size control to the native dash.
            const icon = item.child?.icon ?? item.icon;
            for (const property of ['scale-x', 'scale-y', 'translation-y'])
                icon?.remove_transition(property);
            icon?.set_scale(1, 1);
            if (icon)
                icon.translation_y = 0;
        }
        this.baseWidths.clear();
        this.focus = -1;
    }

    update(x, y) {
        const container = this.dash._dashContainer;
        if (!container.get_stage() || !container.visible) {
            if (this.focus !== -1)
                this.reset();
            return;
        }
        const [left, top] = container.get_transformed_position();
        const [width, height] = container.get_transformed_size();
        if (x < left || x > left + width || y < top - 12 || y > top + height) {
            if (this.focus !== -1)
                this.reset();
            return;
        }

        const items = this.items;
        let focus = -1;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const [itemX] = item.get_transformed_position();
            if (x >= itemX && x < itemX + item.width) {
                focus = i;
                break;
            }
        }
        // Native items move as the dash grows. Keep the current slot until the
        // pointer crosses eight pixels into its neighbour to avoid oscillation.
        if (this.focus >= 0 && items[this.focus]) {
            const previous = items[this.focus];
            const [prevX] = previous.get_transformed_position();
            if (x >= prevX - 8 && x < prevX + previous.width + 8)
                focus = this.focus;
        }
        if (focus === this.focus && this.baseWidths.size === items.length)
            return;
        this.focus = focus;
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const icon = item.child?.icon ?? item.icon;
            if (!icon)
                continue;
            if (!this.baseWidths.has(item))
                this.baseWidths.set(item, item.width || item.get_preferred_width(-1)[1]);
            const near = Math.abs(i - focus);
            const {scale, lift} = focus >= 0 && near <= 2
                ? FOCUS[2 - near]
                : {scale: 1, lift: 0};
            const base = this.baseWidths.get(item);
            item.ease({
                width: base + (focus === i ? 26 : 0),
                duration: 200,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
            icon.set_pivot_point(0.5, 0.5);
            icon.ease({
                scale_x: scale,
                scale_y: scale,
                translation_y: lift,
                duration: 300,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
    }

    destroy() {
        this.reset();
        global.stage.disconnect(this.motionId);
        this.motionId = 0;
    }
}
