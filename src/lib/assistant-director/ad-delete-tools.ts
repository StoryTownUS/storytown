/**
 * ad-delete-tools — the AD can delete anything the director can (plan rule 14, approved 2026-10-26).
 *
 * ONE action, TWO doors: every tool here calls the SAME function the app's own button / key calls —
 *   deleteFromTimeline   → deleteTimelineItems (the Delete key; views/editor/timeline-delete.ts)
 *   deleteStoryboardShot → project-store deleteShotRow (the shot list's delete)
 *   deleteBibleCard      → bible-actions removeCharacter / removeLocation / removeObject (the Bible's delete)
 *   deleteGap            → the timeline's own closeGap (click the empty space → Delete; registered by the panel)
 *
 * SCENES ARE NOT HERE ON PURPOSE: a scene lives in the script — the storyboard rebuilds scenes from the script, so
 * deleting one in the store would come straight back. AD-T6 (owner's go 2026-11-06): deleteScene removes the scene's
 * LINES from the script instead (ad-scene-delete-tool.ts, the editor's own updateLines).
 *
 * ASK FIRST, ALWAYS: each tool is free ('reversible') but its `destroys` hook returns a plain question
 * every time, so the executor stops with needs-approval and the director clicks the red Delete button
 * on the AD's own ask card (never a browser pop-up, never a yes on the director's behalf).
 *
 * CHANGE-CHECKED: ad-change-check CONFIRMS re-reads the app after each delete (the thing must be gone).
 * Deleting on the timeline LEAVES THE GAP (rule 11) — nothing slides. Deleting a GAP closes it (rule 12).
 */
import type { ADTool, ADToolResult } from './ad-types';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { shotName, storyboardShotName } from './ad-plain-names';
import * as bibleActions from '@/lib/bible-actions';
import { getMuybridgeReader, getTimelineDeleter, getGapCloser } from '@/components/vpb/ltx/muybridge-handle';

const ids = (v: unknown): string[] =>
    (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? v.split(',') : []).map((x) => String(x).trim()).filter(Boolean);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const project = () => useProjectStore.getState().project;

/* ── Timeline: shots (boxes) + clips ─────────────────────────────────────────────── */

/** Pure-ish: the timeline as the director sees it — shots numbered in time order (Shot 1 = earliest). */
export function timelineNames(): { shot: Map<string, string>; clip: Map<string, string> } | null {
    const read = getMuybridgeReader();
    if (!read) return null;
    const snap = read();
    const shot = new Map<string, string>();
    // H-RUN-42: the shot card's own name (one rule — shotName), never its place in a list.
    const segs = useSegments.getState().segments;
    for (const s of snap.segments) shot.set(s.id, `timeline ${shotName(s.id, segs.some((x) => x.id === s.id) ? segs : snap.segments)} (${s.start}–${s.end} s)`);
    const clip = new Map<string, string>();
    for (const c of snap.clips) clip.set(c.id, `the ${c.kind} clip "${c.name}" on ${c.trackName ?? 'a track'} (${c.start}–${c.end} s)`);
    return { shot, clip };
}

export const deleteFromTimeline: ADTool = {
    key: 'deleteFromTimeline',
    area: 'muybridge',
    label: 'Delete from the timeline',
    description:
        'Delete shots (boxes) and/or clips from the Muybridge timeline — the SAME delete the Delete key does: a linked shot and ' +
        'its sound piece go together (keepLinks = true deletes only what is named, like Alt+Delete). Locked tracks and shots ' +
        'still making are skipped. The space they leave STAYS (a gap) — nothing slides. Ids come from readTimeline ' +
        '(segments[].id for shots, clips[].id for clips). Name shots to the director as "timeline Shot N". The app asks the ' +
        'director first with a red Delete button — never ask in words as well, and never answer yes for them.',
    classification: 'reversible',
    params: [
        { id: 'shotIds', type: 'string', description: 'Comma-separated shot ids (readTimeline segments[].id).' },
        { id: 'clipIds', type: 'string', description: 'Comma-separated clip ids (readTimeline clips[].id).' },
        { id: 'keepLinks', type: 'boolean', description: 'true = delete only what is named, leave linked sound/shots (Alt+Delete).' },
    ],
    destroys: (args) => {
        const shots = ids(args.shotIds), clips = ids(args.clipIds);
        const names = timelineNames();
        if (!names) return 'Muybridge isn\'t open, so I can\'t see what this would delete. Delete anyway?';
        const what = [...shots.map((id) => names.shot.get(id) ?? `an unknown shot (${id})`), ...clips.map((id) => names.clip.get(id) ?? `an unknown clip (${id})`)];
        if (!what.length) return null; // nothing named → run() refuses loudly, nothing to ask about
        const linked = args.keepLinks ? '' : ' Linked sound and shots go with them.';
        return `Delete ${what.join(', ')} from the timeline?${linked} The space stays as a gap. The timeline's undo brings it back — it can take more than one Ctrl+Z.`;
    },
    run: (args): ADToolResult => {
        const del = getTimelineDeleter();
        const names = timelineNames();
        if (!del || !names) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        const shotIds = ids(args.shotIds), clipIds = ids(args.clipIds);
        if (!shotIds.length && !clipIds.length) return { ok: false, message: 'Nothing named to delete. Read the timeline (readTimeline) and pass shotIds or clipIds.' };
        const unknown = [...shotIds.filter((id) => !names.shot.has(id)), ...clipIds.filter((id) => !names.clip.has(id))];
        if (unknown.length) return { ok: false, message: `Not on the open timeline: ${unknown.join(', ')}. Nothing was deleted. Read the timeline (readTimeline) for the real ids.` };
        const r = del({ shotIds, clipIds, keepLinks: !!args.keepLinks });
        const gone = [...r.removedShotIds.map((id) => names.shot.get(id) ?? id), ...r.deletedClipIds.map((id) => names.clip.get(id) ?? id)];
        const keptShots = shotIds.filter((id) => !r.removedShotIds.includes(id));
        if (!gone.length) {
            return { ok: false, message: `Nothing was deleted${r.lockedClipIds.length ? ` (${plural(r.lockedClipIds.length, 'clip')} on a locked track)` : ''}${keptShots.length ? ` (${plural(keptShots.length, 'shot')} locked or still making)` : ''}. Tell the director plainly.` };
        }
        const skipped = [
            r.lockedClipIds.length ? `${plural(r.lockedClipIds.length, 'clip')} skipped (locked track)` : '',
            keptShots.length ? `${keptShots.map((id) => names.shot.get(id) ?? id).join(', ')} kept (locked or still making)` : '',
        ].filter(Boolean).join('; ');
        return {
            ok: true,
            message: `Deleted ${gone.join(', ')}. The space stays as a gap.${skipped ? ` Not deleted: ${skipped}.` : ''}`,
            data: { removedShotIds: r.removedShotIds, deletedClipIds: r.deletedClipIds, keptShotIds: keptShots, lockedClipIds: r.lockedClipIds },
        };
    },
};

/* ── Storyboard shots ────────────────────────────────────────────────────────────── */

/** "Storyboard Shot 2C (…)" — the board's own code (H-RUN-32: the card said "Storyboard Shot 7" for the board's 2C). */
export function storyboardName(shotId: string): string | null {
    const p = project();
    const name = storyboardShotName(shotId, p);
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!name || !row) return null;
    const words = (row.action ?? '').replace(/\s+/g, ' ').trim().slice(0, 50);
    return `${name}${words ? ` ("${words}${(row.action ?? '').length > 50 ? '…' : ''}")` : ''}`;
}

export const deleteStoryboardShot: ADTool = {
    key: 'deleteStoryboardShot',
    area: 'storyboard',
    label: 'Delete a storyboard shot',
    description:
        'Delete one STORYBOARD shot (a row in the shot list / a card in Visualize) — the same delete as the shot list\'s ' +
        'button; its picture goes too. Not a timeline shot (use deleteFromTimeline for those). Id from readProject ' +
        '(shotRows[].id) or readPlayOrder. Name it by its board code ("Storyboard Shot 2C"). The app asks the director first with a red Delete button.',
    classification: 'reversible',
    params: [{ id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (shotRows[].id).' }],
    destroys: (args) => {
        const name = storyboardName(String(args.shotId ?? '').trim());
        return name ? `Delete ${name}? Its picture goes with it. Ctrl+Z brings both back (if the picture doesn't show at once, reopen the storyboard).` : null; // unknown → run() refuses loudly
    },
    run: (args): ADToolResult => {
        const id = String(args.shotId ?? '').trim();
        const name = storyboardName(id);
        if (!name) return { ok: false, message: `"${id}" is not a storyboard shot in this project. Nothing was deleted. Read the project (readProject) for the real ids.` };
        useProjectStore.getState().deleteShotRow(id);
        return { ok: true, message: `Deleted ${name}.`, data: { shotId: id, name } };
    },
};

/* ── Bible cards ─────────────────────────────────────────────────────────────────── */

export const deleteBibleCard: ADTool = {
    key: 'deleteBibleCard',
    area: 'bible',
    label: 'Delete a Bible card',
    description:
        'Delete one Bible card (a character, location or object) — the same delete as the Bible\'s own; it is also taken off ' +
        'every shot and scene that used it. Id from readProject / bibleStatus (bibleEntities[].id). The app asks the director ' +
        'first with a red Delete button.',
    classification: 'reversible',
    params: [{ id: 'cardId', type: 'string', required: true, description: 'The Bible card id (bibleEntities[].id).' }],
    destroys: (args) => {
        const id = String(args.cardId ?? '').trim();
        const e = project()?.bibleEntities.find((b) => b.id === id);
        if (!e) return null;
        const used = (project()?.shotRows ?? []).filter((r) => r.characterIds?.includes(id) || r.locationId === id || r.propIds?.includes(id)).length;
        return `Delete the ${e.type} card "${e.name}"?${used ? ` It is taken off ${plural(used, 'shot')} that use it.` : ''} Ctrl+Z brings it back.`;
    },
    run: (args): ADToolResult => {
        const id = String(args.cardId ?? '').trim();
        const e = project()?.bibleEntities.find((b) => b.id === id);
        if (!e) return { ok: false, message: `"${id}" is not a Bible card in this project. Nothing was deleted. Read the project for the real ids.` };
        if (e.type !== 'character' && e.type !== 'location' && e.type !== 'object') return { ok: false, errorKind: 'wrong-target', message: `"${e.name}" is not a character, place or prop card. Nothing was deleted.` };
        if (e.type === 'character') bibleActions.removeCharacter(id);
        else if (e.type === 'location') bibleActions.removeLocation(id);
        else bibleActions.removeObject(id);
        return { ok: true, message: `Deleted the ${e.type} card "${e.name}".`, data: { cardId: id, name: e.name, type: e.type } };
    },
};

/* ── Gaps (rule 12: DaVinci-style delete gap) ─────────────────────────────────────── */

export interface TimelineGap { trackId: string; trackName: string; start: number; end: number }
const GAP_EPS = 0.05;

/** Pure: the empty spaces BETWEEN two clips on the same track (what the director can click + Delete). */
export function findGaps(clips: ReadonlyArray<{ trackId: string | null; trackName: string | null; start: number; end: number }>): TimelineGap[] {
    const byTrack = new Map<string, typeof clips[number][]>();
    for (const c of clips) if (c.trackId) byTrack.set(c.trackId, [...(byTrack.get(c.trackId) ?? []), c]);
    const out: TimelineGap[] = [];
    for (const [trackId, list] of byTrack) {
        const sorted = [...list].sort((a, b) => a.start - b.start);
        let reach = sorted[0]?.end ?? 0;
        for (const c of sorted.slice(1)) {
            if (c.start - reach > GAP_EPS) out.push({ trackId, trackName: c.trackName ?? 'a track', start: reach, end: c.start });
            reach = Math.max(reach, c.end);
        }
    }
    return out.sort((a, b) => a.start - b.start || a.trackName.localeCompare(b.trackName));
}

function gapsNow(): TimelineGap[] | null {
    const read = getMuybridgeReader();
    return read ? findGaps(read().clips) : null;
}
/** The gaps matching the ask: track (name or id) + start/end within a twentieth of a second. */
function matchGaps(args: Record<string, unknown>): TimelineGap[] | null {
    const all = gapsNow();
    if (!all) return null;
    const track = String(args.track ?? '').trim().toLowerCase();
    const start = Number(args.start), end = Number(args.end);
    return all.filter((g) => (!track || g.trackId.toLowerCase() === track || g.trackName.toLowerCase() === track)
        && Math.abs(g.start - start) <= GAP_EPS && Math.abs(g.end - end) <= GAP_EPS);
}
const gapName = (g: TimelineGap) => `the gap on ${g.trackName} from ${g.start} to ${g.end} s`;

export const deleteGap: ADTool = {
    key: 'deleteGap',
    area: 'muybridge',
    label: 'Delete a gap',
    description:
        'Close an empty space between two clips on the timeline — the same as clicking the gap and pressing Delete: ' +
        'everything that starts after the gap slides left by its length. Gaps have no id: pass the track (name like "V1" or ' +
        'id) and the gap\'s start and end in seconds, read from readTimeline (the space between one clip\'s end and the next ' +
        'clip\'s start on that track). If two gaps match, ask the director which one. The app asks first with a red Delete button.',
    classification: 'reversible',
    params: [
        { id: 'track', type: 'string', required: true, description: 'Track name (e.g. "V1", "A1") or track id.' },
        { id: 'start', type: 'number', required: true, description: 'Where the gap starts (s) = the earlier clip\'s end.' },
        { id: 'end', type: 'number', required: true, description: 'Where the gap ends (s) = the next clip\'s start.' },
    ],
    destroys: (args) => {
        const m = matchGaps(args);
        if (!m) return 'Muybridge isn\'t open, so I can\'t see that gap. Close it anyway?';
        if (m.length !== 1) return null; // none / ambiguous → run() refuses loudly
        return `Close ${gapName(m[0])}? Everything after it slides left by ${+(m[0].end - m[0].start).toFixed(3)} s. Ctrl+Z can't fully take this back: the clips slide back only on the second press, and the shot boxes stay where they slid.`;
    },
    run: (args): ADToolResult => {
        const close = getGapCloser(), m = matchGaps(args);
        if (!close || !m) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        if (m.length === 0) {
            const near = (gapsNow() ?? []).slice(0, 8).map(gapName).join('; ') || 'none';
            return { ok: false, message: `No gap there. Nothing was closed. The gaps on the timeline now: ${near}.` };
        }
        if (m.length > 1) return { ok: false, message: `${m.length} gaps match (${m.map(gapName).join('; ')}). Ask the director which one — do not guess.` };
        const g = m[0], r = close({ trackId: g.trackId, start: g.start, end: g.end });
        if (!r.ok) return { ok: false, message: `The gap was not closed: ${r.reason}. Tell the director plainly.` };
        return { ok: true, message: `Closed ${gapName(g)}; everything after it moved left by ${+(g.end - g.start).toFixed(3)} s.`, data: { trackId: g.trackId, trackName: g.trackName, start: g.start, end: g.end } };
    },
};

/* ── Storyboard: clear a scene's pictures (2026-10-26) ─────────────────────────────────
   ONE ACTION, TWO DOORS: getSceneImageClearer() is the SAME function the scene header's Clear button calls
   (VisualPromptBuilder clearSceneWithAsk via hooks/vpb-scene-clear-door). That function asks the director
   ITSELF with StoryTown's red "Clear" box, so this tool has NO `destroys` — a second question would double-ask.
   TRAP: success is the door's {ok:true, cleared>0} read back AFTER React commits — never "I asked it to". */
export const clearScenePictures: ADTool = {
    key: 'clearScenePictures',
    area: 'storyboard',
    label: "Clear a scene's pictures",
    description:
        "Take every picture off one scene's storyboard shots — exactly the scene header's Clear button. The shots and " +
        'their words stay; only the pictures (every version) come off. The app asks the director first with its own ' +
        'red Clear box — never ask in words as well, never answer for them. One Ctrl+Z puts them all back. Give the ' +
        "scene id (readProject scenes[].id) or any storyboard shot id in that scene. The storyboard must be open " +
        '(openSection storyboard). Nothing is made or spent.',
    classification: 'reversible',
    params: [
        { id: 'sceneId', type: 'string', required: false, description: 'The scene id (readProject scenes[].id).' },
        { id: 'shotId', type: 'string', required: false, description: 'Or: any storyboard shot id in that scene (shotRows[].id).' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const p = project();
        let sceneId = String(args.sceneId ?? '').trim();
        const shotId = String(args.shotId ?? '').trim();
        if (!sceneId && shotId) sceneId = (p?.shotRows ?? []).find((r) => r.id === shotId)?.sceneId ?? '';
        if (!sceneId) return { ok: false, message: 'Which scene? Give its id (readProject scenes[].id) or a shot id in it. Nothing was cleared.' };
        if (!(p?.scenes ?? []).some((s) => s.id === sceneId)) return { ok: false, message: `"${sceneId}" is not a scene in this project. Nothing was cleared.` };
        const { getSceneImageClearer } = await import('@/hooks/vpb-scene-clear-door');
        const clear = getSceneImageClearer();
        if (!clear) return { ok: false, message: 'The storyboard is not open, so I can’t clear its pictures. Open it first (openSection storyboard), then ask again.' };
        let r;
        try { r = await clear(sceneId); } catch (e) {
            return { ok: false, message: `Clear failed: ${e instanceof Error ? e.message : String(e)}` };
        }
        if (!r.ok) return { ok: false, message: r.message };
        if (!r.cleared) return { ok: false, message: 'The storyboard did not clear any picture.' };
        return { ok: true, message: `Cleared ${plural(r.cleared, 'picture')} from that scene. One Ctrl+Z puts them back.`, data: { sceneId, cleared: r.cleared, shotIds: r.shotIds } };
    },
};

export const AD_DELETE_TOOLS: readonly ADTool[] = [deleteFromTimeline, deleteStoryboardShot, deleteBibleCard, deleteGap, clearScenePictures];
