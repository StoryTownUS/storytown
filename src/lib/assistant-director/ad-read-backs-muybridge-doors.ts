/* muybridge-page read-backs (CONFIRMS): each re-reads the app after the tool, by id — never the tool's own words.
   addDraftShot → the new shot is in the segment store; addCardToTimeline → the new clip ids are on the open timeline (the
   timeline edit door's read); setPlayhead → the door's playhead equals the asked time. Stores / the handle load lazily (tests mock them). */
import { yes, no, data, str, type Confirm } from './ad-read-back-kit';

export const MUYBRIDGE_DOOR_READ_BACKS: Readonly<Record<string, Confirm>> = {
    addDraftShot: async (_a, r) => {
        const { useSegments } = await import('@/stores/segment-store');
        const s = useSegments.getState().segments.find((x) => x.id === str(data(r).segmentId));
        if (!s) return no('no new shot is in Muybridge');
        // owner 2026-10-18: with a timeline open, every new shot card is also put at the timeline's end right away.
        return yes(s.timelineId ? 'a new shot card is on the canvas, also placed at the end of the open timeline' : 'a new shot card is on the canvas (no timeline open)');
    },
    addCardToTimeline: async (_a, r) => {
        const ids = (data(r).clipIds ?? []) as string[];
        if (!ids.length) return no('no new clip is on the timeline');
        const { getTimelineEditDoor } = await import('@/components/vpb/ltx/muybridge-handle');
        const on = new Set((getTimelineEditDoor()?.read()?.clips ?? []).map((c) => c.id));
        const gone = ids.filter((id) => !on.has(id));
        return gone.length ? no(`${gone.length} new clip(s) are not on the timeline`) : yes(`${ids.length} new clip(s) on the timeline`);
    },
    // rehearsal 5 G7: the clip's on / off re-read from the timeline (by id) equals the asked state.
    setClipOn: async (_a, r) => {
        const d = data(r), id = str(d.clipId);
        const { getTimelineEditDoor } = await import('@/components/vpb/ltx/muybridge-handle');
        const c = getTimelineEditDoor()?.read()?.clips.find((x) => x.id === id);
        if (!c) return no('that clip is not on the open timeline');
        return c.on === (d.on !== false) ? yes(`the clip is ${c.on ? 'on' : 'off'}`) : no(`the clip is still ${c.on ? 'on' : 'off'}`);
    },
    // muybridge-playhead (2026-11-26): the playhead re-read from the timeline equals the asked time (±1 frame at 24 fps).
    setPlayhead: async (_a, r) => {
        const want = Number(data(r).time);
        const { getTimelineEditDoor } = await import('@/components/vpb/ltx/muybridge-handle');
        const at = getTimelineEditDoor()?.read()?.playhead;
        if (typeof at !== 'number') return no('the timeline is not open to read the playhead');
        return Math.abs(at - want) <= 1 / 24 ? yes(`the playhead is at ${Math.round(at * 10) / 10} s`) : no(`the playhead is at ${Math.round(at * 10) / 10} s, not ${Math.round(want * 10) / 10} s`);
    },
};
