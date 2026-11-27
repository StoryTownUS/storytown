/* ═══════════════════════════════════════════════════════════════
   takePictureOff — the image editor's Delete: take ONE picture off the shot / Bible card that shows it.
   THE BIN KEEPS IT (owner 2026-11-25, storyboard-cleanup): no Bin item is removed, no stored file is deleted —
   nothing is lost; the picture is still in the Bin to use again.

   The editor only knows the image it shows (a URL), so we identify the picture by its
   CONTENT FINGERPRINT (sha256 of its bytes), the same id the Bin uses for "one file, stored once":
     · storyboard shots whose takes hold it  → that take leaves the shot (imageVersions / meta / hidden list);
                                               a Bin item filed under that shot is un-filed (it stays in the Bin)
                                               so it does not come back as a take
     · Bible cards whose main image / takes show it → that take removed
   If the removed take was the current one, the PREVIOUS take becomes current (else the next one).
   Identity by fingerprint/key, never by array position. Failures are LOUD (thrown).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { fingerprintOf } from '@/lib/media-store';
import { sha256Hex } from '@/lib/media-dedupe';
import { getCachedMediaUrl } from '@/lib/media-url-cache';

export interface TakePictureOffResult { shots: number; bibleTakes: number }

/** The take that shows after `gone` leaves `versions`: the one before the current, else the next. */
function previousTake(versions: string[], current: string | undefined, gone: Set<string>): string | undefined {
    const keep = versions.filter((k) => !gone.has(k));
    const i = current ? versions.indexOf(current) : -1;
    if (i < 0) return keep[keep.length - 1];
    return versions.slice(0, i).filter((k) => !gone.has(k)).pop() ?? keep[0];
}

export async function takePictureOff(url: string): Promise<TakePictureOffResult> {
    const store = useProjectStore.getState();
    const project = store.project;
    if (!project) throw new Error('no project is open');

    const hash = await sha256Hex(await (await fetch(url)).blob());
    let shots = 0;
    let bibleTakes = 0;

    // A stored key "is this picture" if its fingerprint matches, or it is what the editor showed.
    const sameKey = async (key: string | undefined): Promise<boolean> => {
        if (!key) return false;
        if (getCachedMediaUrl(key) === url) return true;
        return (await fingerprintOf(key).catch(() => null)) === hash; // stored-once pointer, or an older plain file's bytes
    };

    // 1 · Storyboard shots
    for (const r of project.shotRows) {
        const m = r.media ?? {};
        const filed = (project.binAssets ?? []).filter((a) => a.shotRowId === r.id);
        const gone = new Set<string>();
        for (const k of new Set([...(m.versions ?? []), ...(m.imageVersions ?? []), m.imageRef, ...filed.map((a) => a.mediaKey)])) {
            if (k && await sameKey(k)) gone.add(k);
        }
        if (!gone.size) continue;
        const versions = m.imageVersions ?? [];
        const imageRef = m.imageRef && gone.has(m.imageRef) ? previousTake(versions, m.imageRef, gone) : m.imageRef;
        store.updateShotRow(r.id, {
            media: {
                ...m,
                imageRef,
                imageVersions: versions.filter((k) => !gone.has(k)),
                ...(m.versions ? { versions: m.versions.filter((k) => !gone.has(k)) } : {}),
                ...(m.imageVersionMeta ? { imageVersionMeta: m.imageVersionMeta.filter((x) => !gone.has(x.ref)) } : {}),
                ...(m.hiddenImageTakes ? { hiddenImageTakes: m.hiddenImageTakes.filter((k) => !gone.has(k)) } : {}),
            },
        });
        for (const a of filed) if (gone.has(a.mediaKey)) store.updateBinAsset(a.id, { shotRowId: undefined });
        shots++;
    }

    // 2 · Bible cards: drop that take; if it was the main image, the newest remaining (= previous) take shows.
    for (const e of project.bibleEntities) {
        const ref = e.media?.imageRef;
        const versions = e.media?.imageVersions ?? [];
        const keep: string[] = [];
        for (const v of versions) {
            if (await sameKey(v)) bibleTakes++; else keep.push(v);
        }
        const mainGoes = await sameKey(ref) || (!ref && !!e.imageUrl && e.imageUrl === url);
        if (!mainGoes && keep.length === versions.length) continue;
        if (mainGoes && ref) bibleTakes++;
        const meta = (e.media?.imageVersionMeta ?? []).filter(m => keep.includes(m.ref));
        let imageRef = mainGoes ? undefined : ref;
        let imageUrl = mainGoes ? undefined : e.imageUrl;
        if (mainGoes && keep.length) {
            imageRef = keep.pop() as string;
            imageUrl = getCachedMediaUrl(imageRef);
        }
        store.updateBibleEntity(e.id, {
            imageUrl,
            media: { ...(e.media ?? {}), imageRef, imageVersions: keep, imageVersionMeta: meta.filter(m => m.ref !== imageRef) },
        });
    }

    return { shots, bibleTakes };
}
