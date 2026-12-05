/* ═══════════════════════════════════════════════════════════════
   Assistant Director — lookAtPicture (GPU TEST H4, 2026-11-14)
   Live: "look at take 2, what do you see?" → the AD said honestly it CAN'T see
   video or stills, so it could not judge its own takes. This is its eye: ONE
   picture — a still by its MediaKey, or a frame of a made shot by time
   (first / middle / last / atSec, grabbed with the editor's own captureFrame) —
   looked at by the vision brain on the director's key, through the SAME
   continuity route (/api/continuity-check mode 'look' → Studio Bridge route(),
   'continuity-eye' tier). Paid → the ask card first (paidWhen, like bibleStatus
   lookAtAll). Saves nothing, changes nothing (READ_ONLY).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types'; import { checkAsked } from './ad-pay-warnings';

const WHICH = ['first', 'middle', 'last'] as const;
/** A grab this close to the end seeks a real frame (the same slack as the frame export's last frame). */
const END_SLACK = 0.05;

/** Pure (tested): the seek time in a take `duration` s long — first 0, middle half way, last / past the end = the last frame. */
export function lookTime(which: string | undefined, atSec: number | undefined, duration: number): number {
    const last = Math.max(0, duration - END_SLACK);
    if (typeof atSec === 'number' && atSec >= 0) return Math.min(last, atSec);
    return which === 'last' ? last : which === 'middle' ? duration / 2 : 0;
}

export const lookAtPicture: ADTool = {
    key: 'lookAtPicture',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'Look at a picture or a frame of a take',
    description:
        'LOOK at one picture with your vision brain and answer a question about what is REALLY in it — to judge a take ' +
        '(is the subject right, is anything broken, does it match the words) before you say anything about it. ' +
        'Either a still: mediaKey (listBin, exportShotFrame, a picture card), or a frame of a MADE shot: segmentId + ' +
        "which ('first', 'middle' — the default, 'last') or atSec (seconds into the take). Or shot (\"1A\") = the Check button on a shot's picture: who is in it left to right and which side the doors and windows are, against what the shot expects (\"looks mirrored\"). Nothing is saved (to keep a " +
        'frame as a picture, use exportShotFrame). A PAID look by your AI brain on the director\'s key — the director ' +
        'gets an ask card first. Say only what the look reports; never describe a take you have not looked at.',
    classification: 'reversible',
    params: [
        { id: 'mediaKey', type: 'string', description: 'A still to look at (its MediaKey).' },
        { id: 'segmentId', type: 'string', description: 'Or: a made shot (readTimeline) — its current take is looked at.' },
        { id: 'which', type: 'enum', options: [...WHICH], description: "With segmentId: 'first', 'middle' (default) or 'last' frame." },
        { id: 'atSec', type: 'number', description: 'With segmentId: the frame at this many seconds into the take.' },
        { id: 'shot', type: 'string', description: 'Or: a storyboard shot ("1A") — its picture is checked against the shot. Pass it alone.' }, { id: 'question', type: 'string', description: 'What to look for (e.g. "is the dog wearing a red cape?"). Default: what is in it and would it work in the film.' },
    ],
    paidWhen: () => true,
    ask: (args) => (typeof args.shot === 'string' && args.shot.trim() ? `Check ${args.shot.trim()}'s picture: who is in it left to right, and which side the doors and windows are?` : typeof args.segmentId === 'string' && args.segmentId
        ? `Look at the ${typeof args.atSec === 'number' ? `frame at ${args.atSec} s` : `${String(args.which || 'middle')} frame`} of this shot's take and say what is in it?`
        : 'Look at this picture and say what is in it?'),
    run: async (args) => {
        const check = await checkAsked(args); if (check) return check; const question = typeof args.question === 'string' ? args.question.trim() : '';
        const mediaKey = typeof args.mediaKey === 'string' ? args.mediaKey.trim() : '';
        const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
        if (/^(blob:|data:)/.test(mediaKey)) return { ok: false, message: 'That is a display URL, not a picture — pass the durable MediaKey (listBin gives it).' };
        if (!mediaKey && !segmentId) return { ok: false, message: 'What should I look at? Give a mediaKey (a still) or a segmentId (a made shot).' };
        const which = typeof args.which === 'string' && args.which ? args.which.trim().toLowerCase() : 'middle';
        if (!(WHICH as readonly string[]).includes(which)) return { ok: false, message: `which must be "first", "middle" or "last" — got "${which}".` };
        const atSec = args.atSec == null || args.atSec === '' ? undefined : Number(args.atSec);
        if (atSec !== undefined && !(atSec >= 0)) return { ok: false, message: `atSec must be a time in seconds (0 or more) — got "${String(args.atSec)}".` };
        const { lookWithEye } = await import('./ad-continuity');
        if (mediaKey) {
            // cutout-as-take (G4): a VIDEO key (a cut-out, a take from listBin) opens as a video — its frame is looked at.
            const { probeMediaKey } = await import('./ad-media-probe');
            const vid = await probeMediaKey(mediaKey, 'video').catch(() => null);
            if (vid?.opens && vid.durationS && vid.durationS > 0) {
                const g = await grabFrame(mediaKey, lookTime(which, atSec, vid.durationS), 'the video');
                if ('error' in g) return { ok: false, message: g.error };
                const r = await lookWithEye({ blob: g.frame }, `the video at ${g.t.toFixed(2)} s of ${vid.durationS.toFixed(2)} s${vid.width ? ` (${vid.width}×${vid.height})` : ''}`, question);
                return r.ok ? { ok: true, message: r.message, data: { mediaKey, atSec: g.t, seconds: vid.durationS, seen: r.seen, answer: r.answer, model: r.model } } : { ok: false, message: r.message };
            }
            const r = await lookWithEye({ mediaKey }, 'the picture', question);
            return r.ok ? { ok: true, message: r.message, data: { mediaKey, seen: r.seen, answer: r.answer, model: r.model } } : { ok: false, message: r.message };
        }
        // A frame of the shot's CURRENT take: its saved file (by key), the editor's own frame grab at the asked time.
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { ok: false, message: `There is no shot "${segmentId}". Use readTimeline for the shot ids.` };
        if (!seg.clipId) return { ok: false, message: `Shot ${segmentId} isn't made yet — there is no take to look at.` };
        const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const key = getClipKeyReader()?.(seg.clipId)?.mediaKey;
        if (!key) return { ok: false, message: `Shot ${segmentId}'s take has no saved file I can open (or Muybridge isn't open) — nothing was looked at.` };
        const [{ probeMediaKey }, { shotName }] = await Promise.all([import('./ad-media-probe'), import('./ad-plain-names')]);
        const probe = await probeMediaKey(key, 'video').catch(() => null);
        if (!probe?.opens || !(probe.durationS && probe.durationS > 0)) return { ok: false, message: `Shot ${segmentId}'s take would not open, so I could not grab a frame — nothing was looked at.` };
        const g = await grabFrame(key, lookTime(which, atSec, probe.durationS), `shot ${segmentId}'s take`);
        if ('error' in g) return { ok: false, message: g.error };
        const { frame, t } = g;
        const name = shotName(segmentId, useSegments.getState().segments);
        const r = await lookWithEye({ blob: frame }, `${name}'s take at ${t.toFixed(2)} s of ${probe.durationS.toFixed(2)} s${probe.width ? ` (${probe.width}×${probe.height})` : ''}`, question);
        return r.ok
            ? { ok: true, message: r.message, data: { segmentId, atSec: t, seconds: probe.durationS, width: probe.width, height: probe.height, seen: r.seen, answer: r.answer, model: r.model } }
            : { ok: false, message: r.message };
    },
};

/** One frame of a saved video (by key) at `t` s — the editor's own captureFrame. */
async function grabFrame(key: string, t: number, what: string): Promise<{ frame: Blob; t: number } | { error: string }> {
    const [{ resolveMediaUrl }, { captureFrame }] = await Promise.all([import('@/lib/media-url-cache'), import('@/components/vpb/ltx/clip-ai')]);
    const url = await resolveMediaUrl(key);
    if (!url) return { error: `${what} could not be opened — nothing was looked at.` };
    try { return { frame: await captureFrame(url, t, 'video'), t }; } catch (e) {
        return { error: `I couldn't grab the frame at ${t.toFixed(2)} s of ${what}: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/** cutout-as-take (owner 2026-11-27, G4): the COMPOSITE program frame — every visible track drawn as the monitor shows it
 *  (media-export-door programFrame = web-export's own drawing) — looked at by the SAME eye as lookAtPicture. */
export async function lookAtProgram(t: number, question: string): Promise<{ ok: boolean; message: string; data?: Record<string, unknown> }> {
    const { getMediaExportDoor, getTimelineEditDoor } = await import('@/components/vpb/ltx/muybridge-handle');
    const door = getMediaExportDoor();
    if (!door?.programFrame) return { ok: false, message: 'Muybridge is not open, so the timeline\'s picture cannot be drawn — nothing was looked at.' };
    // rehearsal 5 G4: the director's monitor goes to the moment the AD looks at, so they see the same picture.
    getTimelineEditDoor()?.setPlayhead(t);
    let f: Awaited<ReturnType<NonNullable<typeof door.programFrame>>>;
    try { f = await door.programFrame(t); } catch (e) {
        return { ok: false, message: `I couldn't draw the timeline's picture at ${t.toFixed(2)} s: ${e instanceof Error ? e.message : String(e)} — nothing was looked at.` };
    }
    const { lookWithEye } = await import('./ad-continuity');
    const r = await lookWithEye({ blob: f.blob }, `the timeline's program picture at ${t.toFixed(2)} s (${f.width}×${f.height}; tracks drawn bottom to top — ${f.clipNames.join('; ')})`, question);
    return r.ok
        ? { ok: true, message: r.message, data: { atSec: t, width: f.width, height: f.height, layers: f.clipNames, seen: r.seen, answer: r.answer, model: r.model } }
        : { ok: false, message: r.message };
}

export const lookAtTimelineFrame: ADTool = {
    key: 'lookAtTimelineFrame',
    reads: true,
    area: 'muybridge',
    label: 'Look at the timeline\'s picture at a time',
    description:
        'LOOK at what the timeline really SHOWS at one moment — the composite program picture with every visible track drawn ' +
        'the way the monitor draws it (a see-through layer over the scene below, opacity, fades, titles) — and answer a ' +
        'question about it. Give atSec (timeline seconds) or segmentId (the middle of that shot\'s clip). Use it to check a ' +
        'keyed clip, a layer, a title — anything where one clip alone is not the picture. A PAID look by your AI brain on the ' +
        'director\'s key — the director gets an ask card first. Saves nothing, changes nothing.',
    classification: 'reversible',
    params: [
        { id: 'atSec', type: 'number', description: 'The time on the timeline, in seconds.' },
        { id: 'segmentId', type: 'string', description: 'Or: a shot (readTimeline) — the middle of its clip is looked at.' },
        { id: 'question', type: 'string', description: 'What to look for (e.g. "does Leo show over the bedroom with no green left?").' },
    ],
    paidWhen: () => true,
    ask: (args) => `Look at the timeline's picture ${typeof args.atSec === 'number' ? `at ${args.atSec} s` : 'in the middle of this shot'} and say what is in it?`,
    run: async (args) => {
        const question = typeof args.question === 'string' ? args.question.trim() : '';
        const segmentId = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
        let t = args.atSec == null || args.atSec === '' ? undefined : Number(args.atSec);
        if (t !== undefined && !(t >= 0)) return { ok: false, message: `atSec must be a time in seconds (0 or more) — got "${String(args.atSec)}".` };
        if (t === undefined) {
            if (!segmentId) return { ok: false, message: 'Which moment? Give atSec (timeline seconds) or a segmentId.' };
            const { getMuybridgeReader } = await import('@/components/vpb/ltx/muybridge-handle');
            const { useSegments } = await import('@/stores/segment-store');
            const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
            const clip = seg?.clipId ? getMuybridgeReader()?.().clips.find((c) => c.id === seg.clipId) : undefined;
            if (!clip) return { ok: false, message: `Shot "${segmentId}" has no clip on the open timeline — readTimeline lists the shots.` };
            t = clip.start + (clip.end - clip.start) / 2;
        }
        return lookAtProgram(t, question);
    },
};
