/**
 * Calls a function once per frame, but only while it has something to do.
 *
 * The dock's hover animation is not a fixed Clutter transition: it is a model that is evaluated at the time of each
 * frame (see src/lib/model.ts), so something has to hand it that time. A Clutter.Timeline is driven by the frame
 * clock of the stage view the actor is on, so frames arrive exactly when the compositor wants them and never when
 * nothing is moving: the ticker is started by an input event or a change of state and stops itself on the first frame
 * whose callback returns false. There is no polling timeout anywhere.
 *
 * Frames are wanted from `start()` until `stop()` (or until the callback has nothing more to do), and they run while
 * the actor is mapped. The shell takes the dock off the stage and puts it back when it moves it into and out of the
 * overview, and when the extension is disabled, and Mutter logs "Timelines with detached actors are not supported" for
 * a timeline that is playing at the moment its actor is detached. Clutter unmaps an actor, and says so with
 * `notify::mapped`, before it detaches it, so the ticker follows that notification: its timeline is paused as the
 * actor is unmapped and started again when the actor is mapped, for as long as frames are still wanted. This holds
 * whatever pointer-crossing events the shell sends to the actor's children on the way, which can ask for frames
 * (`start()`) while the actor itself is still mapped.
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
    frameHandlerId = 0;
    /** Connected for as long as frames are wanted (see the top of the file). */
    mappedHandlerId = 0;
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
    /** Whether a timeline is playing now (frames are wanted but wait while the actor is not mapped). */
    get running() {
        return this.timeline !== null;
    }
    /** Ask for frames. Harmless when they are already coming or when the actor is not mapped yet. */
    start() {
        if (this.mappedHandlerId === 0) {
            this.mappedHandlerId = this.signals.connect(this.actor, "notify::mapped", () => {
                if (this.actor.mapped)
                    this.play();
                else
                    this.pause();
            });
        }
        this.play();
    }
    /** Frames are no longer wanted. */
    stop() {
        if (this.mappedHandlerId !== 0) {
            this.signals.disconnect(this.actor, this.mappedHandlerId);
            this.mappedHandlerId = 0;
        }
        this.pause();
    }
    play() {
        // During reparenting a queued crossing can arrive before a mapping
        // notification. A timeline needs a stage to supply its frame clock.
        if (this.timeline || !this.actor.mapped || !this.actor.get_stage())
            return;
        const timeline = Clutter.Timeline.new_for_actor(this.actor, FRAME_WINDOW_MS);
        this.origin = GLib.get_monotonic_time() / 1000;
        this.frameHandlerId = this.signals.connect(timeline, "new-frame", (_timeline, msecs) => {
            const now = Math.max(this.latest, this.origin + msecs);
            this.latest = now;
            if (!this.onFrame(now))
                this.stop();
            else if (msecs >= FRAME_WINDOW_MS - 32) {
                // A Timeline is not meant to be a 24-day clock: carry on in a new one.
                this.pause();
                this.play();
            }
        });
        this.timeline = timeline;
        timeline.start();
    }
    pause() {
        const timeline = this.timeline;
        if (!timeline)
            return;
        this.timeline = null;
        this.signals.disconnect(timeline, this.frameHandlerId);
        this.frameHandlerId = 0;
        timeline.stop();
    }
}
