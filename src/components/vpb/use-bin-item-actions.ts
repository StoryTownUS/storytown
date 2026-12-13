'use client';
/* The Bin's right-click actions on ONE item — Download · Get Info · Remove from Bin · Move to… · Send to Canvas · Add to timeline — lifted
   out of BinDrawer (ad-drawer-2, 2026-11-15) so the Bin AND the AD chat's media drawer run the SAME handlers behind the
   same BinContextMenu. No copies: both doors call these. Loud errors (toast), identity by id. */
import { useCallback, useState } from 'react';
import type { BinAsset } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { resolveMediaUrls, getCachedMediaUrl, getCachedMimeType } from '@/lib/media-url-cache';
import { useTimelineSinkStore } from '@/components/vpb/ltx/timeline-sink';
import { groupSiblingIds, isComposePart } from '@/lib/bin-grouping';
import { binAssetKind } from '@/lib/bin-store';
import { binDownloadName } from './ltx/take-label';
import { mediaWhereMap } from './ltx/muybridge-handle';
import { binSlateName } from '@/lib/bin-naming';
import { saveExport } from '@/lib/authorship/app/export-door';
import { appToast } from '@/hooks/use-app-toast';
import { isSet3dFile, set3dDownloadName, set3dFilesOfLocation, set3dPartsOf, setPartOf, SET_PART_WORDS, thumbKeyOf } from '@/lib/bin-set3d';
import { openLocationSetViewer } from '@/components/coverage/set-viewer-actions';

/** Send to Canvas (the app shell's door, also the Bin's): mark it used, then ONE event the canvas branches on. */
export function sendBinAssetToCanvas(asset: BinAsset, url: string): void {
    useProjectStore.getState().updateBinAsset(asset.id, { usedOnTimeline: true });
    window.dispatchEvent(new CustomEvent('gallery:send-to-canvas', {
        detail: { imageUrl: url, label: asset.label || 'Bin Import', mediaKey: asset.mediaKey, mediaType: asset.type === 'audio' ? 'audio' : undefined },
    }));
}

/** Add to timeline (the Bin's door, also the AD drawer's — ad-drawer-5): the FULL file (a clip's grid URL is its poster
 *  thumb) onto the LTX timeline AT THE PLAYHEAD (Premiere's Overwrite, drawer-6), video → V1, sound → A1. Resolves to the
 *  plain line "Put on V1 at 00:00:04:14.". Loud: a picture, no file, or no timeline open → throws. */
export async function addBinAssetToTimeline(asset: BinAsset): Promise<string> {
    // bin-labels: the FILE's kind (an Upscale MP4 keyed 'finishing:…' was refused here as "a picture").
    const kind = binAssetKind(asset, getCachedMimeType);
    const role = kind === 'still' ? 'image' : kind;
    if (role === 'image') throw new Error('A picture can\'t go on the timeline by itself — make a video from it.');
    const sink = useTimelineSinkStore.getState().addToTimeline;
    if (!sink) throw new Error('The timeline is not open — open Muybridge, then try again. Nothing was added.');
    const url = (await resolveMediaUrls([asset.mediaKey])).get(asset.mediaKey);
    if (!url) throw new Error('Its file is not in the media vault, so it was not put on the timeline.');
    return sink({
        videoUrl: url,
        mediaKey: asset.mediaKey,   // durable — url is a session blob:
        label: binSlateName(asset, useProjectStore.getState().project),
        kind: role === 'audio' ? 'audio' : 'video',
        thumbnailUrl: getCachedMediaUrl(thumbKeyOf(asset.mediaKey)) || undefined,
    });
}

/* ── bin-3d-sets (2026-11-29): a 3D set card's own actions. ONE copy for the Bin AND the AD drawer. ── */

function setLocationOf(asset: BinAsset) {
    const loc = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === asset.entityId);
    if (!loc) throw new Error('This 3D set\'s location is not in the Story Bible any more.');
    return loc;
}

/** Double-click / "Open the set" = the SAME openLocationSetViewer as the Bible's "Open the set" and the AD's openLocationSet. */
export function openBinSet(asset: BinAsset): void {
    try {
        if (!asset.entityId) throw new Error('This 3D set is not tied to a location.');
        openLocationSetViewer(asset.entityId);
    } catch (err) {
        appToast.error('The 3D set did not open.', err instanceof Error ? err.message : String(err), 'Bin');
    }
}

/** "Show in Story Bible": the location's card opens on the Bible page — the SAME openCard + one-shot hand-off the AD's
 *  openBibleCard and the storyboard's "Open card ↗" use. `go` = the caller's page jump (navigateTo('story-bible')). */
export function showBinSetInBible(asset: BinAsset, go: () => void): void {
    try {
        const loc = setLocationOf(asset);
        void import('@/stores/bible-view-store').then(({ useBibleViewStore }) => useBibleViewStore.getState().openCard(loc.id));
        // Only when the Bible is not on screen (there a leftover hand-off would reopen it later — same rule as openBibleCard).
        if (!window.location.pathname.startsWith('/bible')) {
            try { sessionStorage.setItem('st-open-bible-card', JSON.stringify({ id: loc.id, type: loc.type })); } catch { /* storage off: the card is open in the store; the Bible still opens */ }
        }
        go();
    } catch (err) {
        appToast.error("Couldn't show it in the Story Bible", err instanceof Error ? err.message : String(err), 'Bin');
    }
}

/** "Download files": each file of this build with a plain name ("Rosie's Diner 3D set.spz" …), through the export door. */
export async function downloadBinSetFiles(asset: BinAsset): Promise<void> {
    const { getMedia } = await import('@/lib/media-store');
    let name = 'the 3D set';
    try {
        name = setLocationOf(asset).name;
        const parts = set3dPartsOf(useProjectStore.getState().project?.binAssets ?? [], asset);
        if (!parts.length) throw new Error('no files found in the Bin');
        for (const p of parts) {
            const part = setPartOf(p.mediaKey)!;
            const blob = await getMedia(p.mediaKey);
            if (!blob?.size) throw new Error(`its ${SET_PART_WORDS[part]} is not in the media vault`);
            await saveExport(blob, set3dDownloadName(name, part), { binAssetId: p.id });
        }
    } catch (err) {
        appToast.error('Download failed', `${name} 3D set: ${err instanceof Error ? err.message : String(err)}`, 'Bin');
    }
}

/** "Remove 3D set": asks first, then removes EVERY Bin file of the location's set and the location forgets it (its
 *  set facts + the set file links), so the viewer / 3D Blocking really stop — never a Bin-only removal that still
 *  works behind the scenes. Read back loud. Returns true when removed. */
export async function removeBinSet(asset: BinAsset): Promise<boolean> {
    try {
        const loc = setLocationOf(asset);
        const { confirmModal } = await import('@/components/ConfirmModal');
        const ok = await confirmModal({
            title: `Remove the 3D set of ${loc.name}?`,
            message: `The 3D set viewer and 3D Blocking for ${loc.name} will stop working until you build the set again `
                + '(a new build costs credits again). Its Main picture and other pictures stay.',
            confirmLabel: 'Remove 3D set',
            danger: true,
        });
        if (!ok) return false;
        const st = useProjectStore.getState();
        for (const a of set3dFilesOfLocation(st.project?.binAssets ?? [], loc.id)) st.removeBinAsset(a.id);
        const media = { ...(loc.media ?? {}) };
        for (const k of ['worldRef', 'colliderRef', 'panoramaRef'] as const) if (media[k] && isSet3dFile({ mediaKey: media[k]! })) delete media[k];
        st.updateBibleEntity(loc.id, { set3d: undefined, media });
        const now = useProjectStore.getState().project;
        const back = now?.bibleEntities.find((e) => e.id === loc.id);
        if (set3dFilesOfLocation(now?.binAssets ?? [], loc.id).length || back?.set3d || back?.media?.worldRef) {
            throw new Error(`Tried to remove the 3D set of ${loc.name}, but part of it is still there.`);
        }
        appToast.success(`Removed the 3D set of ${loc.name}.`);
        return true;
    } catch (err) {
        appToast.error("Couldn't remove the 3D set", err instanceof Error ? err.message : String(err), 'Bin');
        return false;
    }
}

export function useBinItemActions() {
    /* Get Info: the item the BinInfoPanel shows (the caller renders the panel). */
    const [infoAsset, setInfoAsset] = useState<BinAsset | null>(null);
    const getInfo = useCallback((asset: BinAsset) => setInfoAsset(asset), []);

    /* Download: the FULL file (a clip's grid URL is its poster thumb), slate name, through the authorship export door. */
    const download = useCallback(async (asset: BinAsset) => {
        if (asset.type === 'set3d') return downloadBinSetFiles(asset);   // bin-3d-sets: every file, plain names
        // bin-labels (owner 2026-12-08): a plain, readable name ("Leo test – Shot 1A – Take 4 – Kling O3 4K Edit – 4420x1872.mp4",
        // take-label `binDownloadName`); extension from the FILE's kind — saveExport then fixes it to what the bytes really are.
        const kind = binAssetKind(asset, getCachedMimeType);
        const ext = kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : 'png';
        const name = binDownloadName(asset, mediaWhereMap().get(asset.mediaKey), useProjectStore.getState().project?.name, ext);
        try {
            const url = (await resolveMediaUrls([asset.mediaKey])).get(asset.mediaKey);
            if (!url) throw new Error('the file is not in the media vault');
            const res = await fetch(url);
            if (!res.ok) throw new Error(`could not read the file (${res.status})`);
            await saveExport(await res.blob(), name, { binAssetId: asset.id });
        } catch (err) {
            appToast.error('Download failed', `${name}: ${err instanceof Error ? err.message : String(err)}`, 'Bin');
        }
    }, []);

    /* Remove from Bin: §9b safety — index-only removal, the shared blob is NEVER deleted. */
    const remove = useCallback((asset: BinAsset) => {
        if (asset.type === 'set3d') { void removeBinSet(asset); return; }   // bin-3d-sets: asks first, unlinks the location too
        const store = useProjectStore.getState();
        if (!store.removeBinAsset) { appToast.error("Couldn't remove it from the Bin", 'removeBinAsset unavailable', 'Bin'); return; }
        store.removeBinAsset(asset.id);
    }, []);

    /* Move to…: the WHOLE asset (all its takes) — "one home per asset"; siblings from the Bin's own list (compose parts out, like the grid). */
    const moveToFolder = useCallback((assetId: string, folderId: string | undefined) => {
        const store = useProjectStore.getState();
        for (const id of groupSiblingIds((store.project?.binAssets ?? []).filter((a) => !isComposePart(a)), assetId)) store.moveBinAssetToFolder(id, folderId);
    }, []);

    return { infoAsset, setInfoAsset, getInfo, download, remove, moveToFolder };
}
