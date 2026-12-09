/**
 * Calls a function once per frame, but only while it has something to do.
 *
 * The dock's hover animation is not a fixed Clutter transition: it is a model that is evaluated at the time of each
 * frame (see src/lib/model.ts), so something has to hand it that time. A Clutter.Timeline is driven by the frame
 * clock of the stage view the actor is on, so frames arrive exactly when the compositor wants them and never when
 * nothing is moving: the ticker is started by an input event or a change of state and stops itself on the first frame
 * whose callback returns false. There is no polling timeout anywhere.
 */
import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import { SignalManager } from "./signalManager.js";
/** Keep the timeline short enough that it cannot survive a screen or stage change indefinitely. */
const FRAME_WINDOW_MS = 1000;
export class FrameTicker {
    actor;
    onFrame;
    timeline = null;
    handlerId = 0;
    signals = new SignalManager();
    /** Monotonic time (ms) at which the running timeline was started. */
    origin = 0;
    /** Latest time handed out, so that time never runs backwards across restarts. */
    latest = 0;
    /**
     * @param actor an actor on the stage whose stage view's frame clock drives the ticker
     * @param onFrame called with the frame's time in milliseconds; return true to be called again next frame
     */
    constructor(actor, onFrame) {
        this.actor = actor;
        this.onFrame = onFrame;
    }
    get running() {
        return this.timeline !== null;
    }
    start() {
        // An overview reparent or Shell startup can wake us while the actor has
        // no stage. Clutter refuses to drive a timeline for a detached actor.
        if (this.timeline || !this.actor.get_stage())
            return;
        const timeline = Clutter.Timeline.new_for_actor(this.actor, FRAME_WINDOW_MS);
        this.origin = GLib.get_monotonic_time() / 1000;
        this.handlerId = this.signals.connect(timeline, "new-frame", (_timeline, msecs) => {
            const now = Math.max(this.latest, this.origin + msecs);
            this.latest = now;
            if (!this.onFrame(now))
                this.stop();
            else if (msecs >= FRAME_WINDOW_MS - 32) {
                // A Timeline is not meant to be a 24-day clock. Re-arm it while the actor is on stage.
                this.stop();
                if (this.actor.get_stage())
                    this.start();
            }
        });
        this.timeline = timeline;
        timeline.start();
    }
    stop() {
        const timeline = this.timeline;
        if (!timeline)
            return;
        this.timeline = null;
        this.signals.disconnect(timeline, this.handlerId);
        this.handlerId = 0;
        timeline.stop();
    }
}
