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

import type { ADTool } from './ad-types';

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
        "which ('first', 'middle' — the default, 'last') or atSec (seconds into the take). Nothing is saved (to keep a " +
        'frame as a picture, use exportShotFrame). A PAID look by your AI brain on the director\'s key — the director ' +
        'gets an ask card first. Say only what the look reports; never describe a take you have not looked at.',
    classification: 'reversible',
    params: [
        { id: 'mediaKey', type: 'string', description: 'A still to look at (its MediaKey).' },
        { id: 'segmentId', type: 'string', description: 'Or: a made shot (readTimeline) — its current take is looked at.' },
        { id: 'which', type: 'enum', options: [...WHICH], description: "With segmentId: 'first', 'middle' (default) or 'last' frame." },
        { id: 'atSec', type: 'number', description: 'With segmentId: the frame at this many seconds into the take.' },
        { id: 'question', type: 'string', description: 'What to look for (e.g. "is the dog wearing a red cape?"). Default: what is in it and would it work in the film.' },
    ],
    paidWhen: () => true,
    ask: (args) => (typeof args.segmentId === 'string' && args.segmentId
        ? `Look at the ${typeof args.atSec === 'number' ? `frame at ${args.atSec} s` : `${String(args.which || 'middle')} frame`} of this shot's take and say what is in it?`
        : 'Look at this picture and say what is in it?'),
    run: async (args) => {
        const question = typeof args.question === 'string' ? args.question.trim() : '';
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
        const [{ probeMediaKey }, { resolveMediaUrl }, { captureFrame }, { shotName }] = await Promise.all([
            import('./ad-media-probe'), import('@/lib/media-url-cache'), import('@/components/vpb/ltx/clip-ai'), import('./ad-plain-names')]);
        const probe = await probeMediaKey(key, 'video').catch(() => null);
        if (!probe?.opens || !(probe.durationS && probe.durationS > 0)) return { ok: false, message: `Shot ${segmentId}'s take would not open, so I could not grab a frame — nothing was looked at.` };
        const t = lookTime(which, atSec, probe.durationS);
        const url = await resolveMediaUrl(key);
        if (!url) return { ok: false, message: `Shot ${segmentId}'s take could not be opened — nothing was looked at.` };
        let frame: Blob;
        try { frame = await captureFrame(url, t, 'video'); } catch (e) {
            return { ok: false, message: `I couldn't grab the frame at ${t.toFixed(2)} s of shot ${segmentId}: ${e instanceof Error ? e.message : String(e)}` };
        }
        const name = shotName(segmentId, useSegments.getState().segments);
        const r = await lookWithEye({ blob: frame }, `${name}'s take at ${t.toFixed(2)} s of ${probe.durationS.toFixed(2)} s${probe.width ? ` (${probe.width}×${probe.height})` : ''}`, question);
        return r.ok
            ? { ok: true, message: r.message, data: { segmentId, atSec: t, seconds: probe.durationS, width: probe.width, height: probe.height, seen: r.seen, answer: r.answer, model: r.model } }
            : { ok: false, message: r.message };
    },
};
