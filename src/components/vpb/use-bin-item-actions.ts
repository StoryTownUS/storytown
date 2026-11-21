'use client';
/* The Bin's right-click actions on ONE item — Download · Get Info · Remove from Bin · Move to… · Send to Canvas · Add to timeline — lifted
   out of BinDrawer (ad-drawer-2, 2026-11-15) so the Bin AND the AD chat's media drawer run the SAME handlers behind the
   same BinContextMenu. No copies: both doors call these. Loud errors (toast), identity by id. */
import { useCallback, useState } from 'react';
import type { BinAsset } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { resolveMediaUrls, getCachedMediaUrl } from '@/lib/media-url-cache';
import { useTimelineSinkStore } from '@/components/vpb/ltx/timeline-sink';
import { groupSiblingIds, isComposePart, mediaRole } from '@/lib/bin-grouping';
import { binSlateName } from '@/lib/bin-naming';
import { saveExport } from '@/lib/authorship/app/export-door';
import { appToast } from '@/hooks/use-app-toast';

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
    const role = mediaRole(asset.mediaKey);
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
        thumbnailUrl: getCachedMediaUrl(`thumb:${asset.mediaKey}`) || undefined,
    });
}

export function useBinItemActions() {
    /* Get Info: the item the BinInfoPanel shows (the caller renders the panel). */
    const [infoAsset, setInfoAsset] = useState<BinAsset | null>(null);
    const getInfo = useCallback((asset: BinAsset) => setInfoAsset(asset), []);

    /* Download: the FULL file (a clip's grid URL is its poster thumb), slate name, through the authorship export door. */
    const download = useCallback(async (asset: BinAsset) => {
        // Extension from the media ROLE (key prefix), not `type` — saveExport then fixes it to what the bytes really are.
        const role = mediaRole(asset.mediaKey);
        const ext = role === 'video' ? 'mp4' : role === 'audio' ? 'mp3' : 'png';
        const name = `${binSlateName(asset, useProjectStore.getState().project)}.${ext}`;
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
