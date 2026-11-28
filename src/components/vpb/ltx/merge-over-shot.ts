/* merge-over (owner 2026-11-27): the Merge-over background = a shot the director names ("Shot 1J", "1J", or its id).
   Names come from the ONE shot-name rule (ad-plain-names `shotLabelOf`) — never a second naming. */
import { useSegments } from '@/stores/segment-store';
import { shotLabelOf } from '@/lib/assistant-director/ad-plain-names';

/** Shots on the timeline that can be a background (they have a clip), with the name the app shows. */
export function backgroundShots(exceptSegmentId?: string | null): Array<{ segmentId: string; name: string }> {
    const segs = useSegments.getState().segments;
    return segs.filter((s) => s.clipId && s.id !== exceptSegmentId)
        .map((s) => ({ segmentId: s.id, name: `Shot ${shotLabelOf(s.id, segs) ?? s.id}` }));
}

export function findShotByWords(words: string): { ok: true; segmentId: string; name: string } | { ok: false; error: string } {
    const w = words.trim().replace(/^shot\s+/i, '').toLowerCase();
    if (!w) return { ok: false, error: 'which shot is the background? Name it (e.g. "Shot 1J").' };
    const all = backgroundShots();
    const hit = all.find((s) => s.segmentId.toLowerCase() === w || s.name.replace(/^Shot\s+/, '').toLowerCase() === w);
    if (hit) return { ok: true, ...hit };
    return { ok: false, error: `there is no shot "${words.trim()}" with a clip on the timeline. Shots: ${all.map((s) => s.name).join(', ') || 'none'}.` };
}
