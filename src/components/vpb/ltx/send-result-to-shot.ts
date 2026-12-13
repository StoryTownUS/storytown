/* rehearsal 3 #3 (2026-11-28): a clip tool whose result lands only in the Bin (perfTransfer — Wan Animate Replace and
   the other performance-transfer engines) gets the SAME "Send to timeline" every tool card has: a NEW VERSION of the
   shot its source clip came from, through the ONE `addSegmentVersion` door (muybridge-handle.ts). Nothing new is made.
   The source is the Bin item's own lineage (`recipe.params.sourceRef` / `sourceKey`, written by adPerfTransfer). */

import { makerModelName } from './take-label';
export interface ShotLike { id: string; clipId?: string | null; versions?: ReadonlyArray<{ mediaKey: string }> }

/** The shot a source ref came from: its id, its clip's id, or a media key its clip plays / once played. */
export function shotOfSource(
    ref: { sourceRef?: string; sourceKey?: string },
    shots: readonly ShotLike[],
    clipKeyOf: (clipId: string) => { mediaKey: string | null; takes?: ReadonlyArray<{ key: string | null }> } | null | undefined,
): ShotLike | null {
    const r = ref.sourceRef?.trim();
    if (r) {
        const byId = shots.find((s) => s.id === r || `segment-${s.id}` === r || s.clipId === r);
        if (byId) return byId;
    }
    const keys = [ref.sourceKey, r].filter((k): k is string => !!k);
    if (!keys.length) return null;
    return shots.find((s) => {
        if (s.versions?.some((v) => keys.includes(v.mediaKey))) return true;
        const c = s.clipId ? clipKeyOf(s.clipId) : null;
        return !!c && (keys.includes(c.mediaKey ?? '') || !!c.takes?.some((t) => !!t.key && keys.includes(t.key)));
    }) ?? null;
}

export interface SendBinResultDeps {
    readBin(): ReadonlyArray<{ id: string; mediaKey: string; label?: string; lineage?: { recipe?: { tool?: string; engine?: string; params?: Record<string, unknown> } } }>;
    shots(): readonly ShotLike[];
    clipKeyOf: Parameters<typeof shotOfSource>[2];
    addSegmentVersion(segmentId: string, opts: { mediaKey: string; name: string; madeBy: string }): Promise<{ ok: true } | { ok: false; error: string }>;
}
export type SendBinResult = { ok: true; segmentId: string; mediaKey: string } | { ok: false; error: string };

/** rehearsal 4: `shotId` = the shot the director / AD names — used when the Bin item records none (a result made before
 *  provenance existed). A recorded shot always wins; naming a DIFFERENT one is refused (never a silent swap). */
export async function sendBinResultToShot(binAssetId: string, deps: SendBinResultDeps, shotId?: string): Promise<SendBinResult> {
    const a = deps.readBin().find((x) => x.id === binAssetId);
    if (!a) return { ok: false, error: `There is no Bin item "${binAssetId}".` };
    const p = a.lineage?.recipe?.params ?? {};
    const recorded = shotOfSource({ sourceRef: typeof p.sourceRef === 'string' ? p.sourceRef : undefined, sourceKey: typeof p.sourceKey === 'string' ? p.sourceKey : undefined }, deps.shots(), deps.clipKeyOf);
    const named = shotId?.trim() ? deps.shots().find((s) => s.id === shotId.trim()) ?? null : null;
    if (shotId?.trim() && !named) return { ok: false, error: `There is no shot "${shotId}" on the timeline — read the timeline for its shots.` };
    if (recorded && named && recorded.id !== named.id) return { ok: false, error: `"${a.label ?? binAssetId}" was made from another shot's clip, so it goes back to that shot, not this one. Send it without naming a shot, or place it with placeMediaOnTimeline.` };
    const shot = recorded ?? named;
    if (!shot) return { ok: false, error: `"${a.label ?? binAssetId}" doesn't say which shot's clip it was made from (or that shot is gone). Name the shot it belongs to (Send to shot…), or put it on the timeline with placeMediaOnTimeline.` };
    const engine = a.lineage?.recipe?.engine ?? (a.label?.split(' — ')[0] || 'Bin clip');
    // take-recipe: the take says WHO made it — the Bin item's own recipe model name (bin labels' rule), else the engine words.
    const made = (typeof p.modelName === 'string' && p.modelName.trim()) || makerModelName(a.lineage?.recipe?.engine, typeof p.modelId === 'string' ? p.modelId : undefined) || engine;
    const r = await deps.addSegmentVersion(shot.id, { mediaKey: a.mediaKey, name: engine, madeBy: made });
    if (r.ok === false) return { ok: false, error: r.error };
    // read-back: the shot now carries a version with exactly this media
    if (!deps.shots().find((s) => s.id === shot.id)?.versions?.some((v) => v.mediaKey === a.mediaKey)) return { ok: false, error: 'The shot did not take the new version — nothing changed on the timeline.' };
    return { ok: true, segmentId: shot.id, mediaKey: a.mediaKey };
}

/** The live deps (the AD's sendToolCardToTimeline({binAssetId})). */
export async function liveSendBinResultDeps(): Promise<SendBinResultDeps> {
    const [{ readBinAssets }, h, { useSegments }] = await Promise.all([import('@/lib/bin-store'), import('./muybridge-handle'), import('@/stores/segment-store')]);
    return {
        readBin: () => readBinAssets() as ReturnType<SendBinResultDeps['readBin']>,
        shots: () => useSegments.getState().segments,
        clipKeyOf: (id) => h.getClipKeyReader()?.(id),
        addSegmentVersion: h.addSegmentVersion,
    };
}
