'use client';

import { startJob, reportJob, finishJob, failJob } from '@/stores/job-status-store';
import { sizeKey } from '@/lib/job-status/job-status';
import { useCallback, useRef } from 'react';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { getShotId, getShotPrompt } from '@/lib/shot-display';
import { ShotImageState, ShotVideoState } from '@/lib/imageTypes';
import { getProviderConfig } from '@/lib/providerStore';
import { useProjectStore } from '@/stores/project-store';
import { autoSaveShotVideo } from './use-auto-save';
import { MediaKey } from '@/lib/schema';
import { imageUrlToDataUrl } from '@/lib/image-utils';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { fetchResult } from '@/lib/ai/comfyui-client';

export interface VideoGenerationDeps {
    shotList: ShotDisplayInput[];
    platform: string;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    isLocal: boolean;
    comfyProvider: { id: string; name: string; available: boolean; models: { id: string }[] } | undefined;
    shotStates: ShotImageState[];
    videoStates: ShotVideoState[];
    setVideoStates: React.Dispatch<React.SetStateAction<ShotVideoState[]>>;
    setGeneratingAllVideos: React.Dispatch<React.SetStateAction<boolean>>;
    resolution?: '720p' | '1080p' | '4k';  // M3.3: user-selectable resolution
}

/** Generate a single shot's video from its image. */
export function useVideoGeneration(deps: VideoGenerationDeps) {
    const {
        shotList, platform, onToast, isLocal, comfyProvider,
        shotStates, videoStates, setVideoStates, setGeneratingAllVideos,
        resolution: selectedResolution,
    } = deps;

    // ─── Lazy video hydration (on-demand, not on page load) ───
    // A1b: keyed by shotRowId (string), not positional index
    const hydratingVideos = useRef<Set<string>>(new Set());

    const generateShotVideo = useCallback(async (shotIndex: number) => {
        const imgState = shotStates[shotIndex];
        if (!imgState?.image?.url) {
            onToast?.('Generate an image first before creating video.', 'warning');
            return;
        }
        const shot = shotList[shotIndex];

        // A1b: capture the clicked shot's permanent id ONCE. All state/persist below matches by
        // this id, never by shotIndex — the array can lag shotList during the async call.
        const capturedRowId = getShotId(shot) || `legacy-${shotIndex}`;

        // A1b: write by id, not position — preserves shotRowId on every state object
        setVideoStates((prev) =>
            prev.map((v) => v.shotRowId === capturedRowId
                ? { ...v, status: 'generating' as const, error: null }
                : v)
        );
        const jobId = `sbv:${capturedRowId}`;
        let jobSent = false;

        try {
            // M3.3-fix: Use the shared normalizer for ALL URL types (blob:/data:/http:).
            // The old split(',') approach broke on blob: URLs (no comma → undefined base64).
            const imageDataUri = await imageUrlToDataUrl(imgState.image.url);
            const [header, base64Data] = imageDataUri.split(',');
            const mimeMatch = header.match(/data:([^;]+)/);
            const mimeType = mimeMatch?.[1] || 'image/png';

            const motionPrompt = videoStates.find(v => v.shotRowId === capturedRowId)?.motionPrompt
                || 'Cinematic camera movement, smooth and professional.';
            const videoPrompt = [
                getShotPrompt(shot), motionPrompt, `Emotion: ${shot.emotion}`,
            ].filter(Boolean).join('. ');

            const vidAspect = platform === 'vertical' ? '9:16' : '16:9';
            const dur = shot.durationSeconds ?? 4;

            // VIDEO-GRID: THE video decider (videoCell) picks the engine, the door's real length + size, and the
            // price. The user's pick is the local box when ComfyUI is the active engine (the best GPU engine for
            // this job); otherwise best available. Either way NAMED on the line below before the money moves.
            // No key can run it → a loud refusal, nothing spent.
            const { videoCell, videoCellLine, ranAnotherCell } = await import('@/components/vpb/ltx/video-cell');
            let want: string | undefined;
            if (isLocal && comfyProvider) {
                const [{ rankModels }, { CAPABILITY_MAP }, { userKeySet }, { bestRow }] = await Promise.all([
                    import('@/lib/capability-map'), import('@/lib/menu-models'), import('@/lib/capability-keys'),
                    import('@/components/vpb/ltx/segment-provider-pick')]);
                const gpu = rankModels(CAPABILITY_MAP, 'image-to-video', userKeySet(), dur).filter(r => r.model.manifestId === 'comfyui');
                const top = bestRow(gpu) ?? gpu[0];
                want = top ? `comfyui|${top.model.modelId}` : 'your GPU';
            }
            const cell = await videoCell({ job: 'image-to-video', want,
                seconds: dur, resolution: selectedResolution || '1080p', aspect: vidAspect });
            if ('error' in cell) throw new Error(cell.error);
            onToast?.(`Shot ${shotIndex + 1}: ${videoCellLine(cell)} — making it now.`, 'info');
            const durationSeconds = cell.send.seconds;
            // Honest job progress: this storyboard clip in the ONE job list (time + the user's own usual time).
            const jobSize = sizeKey({ ...cell.send });
            startJob({ id: jobId, kind: 'video', engine: cell.words, what: `Storyboard shot ${shotIndex + 1} (clip)`,
                target: { kind: 'storyboard-shot', id: capturedRowId, page: 'storyboard' },
                estimate: { channel: 'video', ...(cell.modelId ? { model: cell.modelId } : {}), size: jobSize } });
            jobSent = true;

            const res = await fetch('/api/generate-video', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    imageBase64: base64Data, imageMimeType: mimeType,
                    prompt: videoPrompt,
                    // The send is the decider's: its door, its model, its exact length/size/shape.
                    aspectRatio: cell.send.aspect, resolution: cell.send.resolution, durationSeconds: cell.send.seconds,
                    ...(cell.send.fps ? { fps: cell.send.fps } : {}),
                    provider: cell.bridgeId, modelId: cell.modelId,
                    providerKeys: getProviderConfig(),
                }),
            });

            const data = await res.json();
            // ── Usage tracking: record video generation cost ──
            recordUsageFromResponse(data, { size: jobSize });
            if (!res.ok) throw new Error(data.error || `${cell.words} failed`);
            reportJob(jobId, { phase: 'saving', note: 'downloading, saving and checking the clip' });
            // A different provider answered than the line showed → loud; the take is labelled with what really ran.
            const swap = ranAnotherCell(cell, data.provider);
            if (swap) onToast?.(swap, 'error');

            // ═══════════════════════════════════════════════════════════
            // #45 — URL-Fetch-Once: single fetch → single blob → reuse
            //
            // The server returns a URL (tiny JSON). We fetch the binary
            // ONCE, create ONE blob, and reuse it for:
            //   1. Playback (ObjectURL → <video>)
            //   2. IndexedDB persist (putMedia)
            //   3. Disk auto-save (autoSaveShotVideo)
            //
            // SECURITY: Never persist keyed Veo URLs (?key=). The keyed
            // URL is used only for this transient fetch — only the blob
            // goes to IndexedDB / state / disk.
            // ═══════════════════════════════════════════════════════════

            const rawUrl: string = data.videoUrl;
            let videoBlob: Blob;

            // ── Fetch the video binary exactly ONCE ──
            const fetchVideoBlob = async (url: string, attempt = 0): Promise<Blob> => {
                const MAX_FETCH_RETRIES = 2;
                try {
                    let fetchUrl: string;
                    if (url.startsWith('data:')) {
                        // Legacy: data URI from ltx-direct sync binary (rare)
                        fetchUrl = url;
                    } else if (url.includes('generativelanguage.googleapis.com')) {
                        // Veo: self-authenticating URL (?key= embedded) — fetch directly
                        fetchUrl = url;
                    } else if (url.startsWith('http')) {
                        // All other providers: proxy through our server (CORS-safe)
                        fetchUrl = `/api/proxy-media?url=${encodeURIComponent(url)}`;
                    } else {
                        fetchUrl = url;
                    }
                    console.log(`[vpb-video-gen] Shot ${shotIndex}: fetching video (attempt ${attempt + 1})${fetchUrl !== url ? ` via proxy` : ''}`);
                    const blobRes = await fetchResult(fetchUrl, url);
                    if (!blobRes.ok) throw new Error(`Video fetch failed: HTTP ${blobRes.status}`);
                    return await blobRes.blob();
                } catch (err) {
                    if (attempt < MAX_FETCH_RETRIES) {
                        const backoff = (attempt + 1) * 2000;
                        console.warn(`[vpb-video-gen] Shot ${shotIndex}: video fetch failed (attempt ${attempt + 1}), retrying in ${backoff}ms...`, err);
                        await new Promise(r => setTimeout(r, backoff));
                        return fetchVideoBlob(url, attempt + 1);
                    }
                    throw new Error(`Video download failed after ${MAX_FETCH_RETRIES + 1} attempts. The provider URL may have expired. Try re-generating.`);
                }
            };

            videoBlob = await fetchVideoBlob(rawUrl);
            console.log(`[vpb-video-gen] Shot ${shotIndex}: blob ready (${Math.round(videoBlob.size / 1024)}KB, ${videoBlob.type || 'video/mp4'})`);

            // ── Create ObjectURL for playback — reuse the ONE blob ──
            const blobUrl = URL.createObjectURL(videoBlob);
            finishJob(jobId);

            // A1b: write by id, preserving shotRowId so entry stays in videoStateById map
            setVideoStates((prev) =>
                prev.map((v) => v.shotRowId === capturedRowId
                    ? {
                        ...v,
                        shotRowId: capturedRowId,
                        status: 'generated' as const,
                        videoUrl: blobUrl,
                        error: null,
                        durationSeconds: data.durationSeconds || durationSeconds,
                        provider: data.provider,
                    }
                    : v)
            );

            // ── Persist to IndexedDB — reuse the SAME blob (no re-fetch) ──
            try {
                const { putMediaToBin } = await import('@/lib/bin-media');
                const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
                const { useProjectStore } = await import('@/stores/project-store');
                const pStore = useProjectStore.getState();
                const projectId = pStore.project?.id;
                const shotId = capturedRowId;
                
                if (projectId) {
                    const takeId = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
                    const mediaKey = MediaKey.shotVideoVersion(projectId, shotId, takeId);
                    
                    const existingRow = pStore.project?.shotRows.find(r => r.id === shotId);
                    const existingVideoVersions = existingRow?.media?.videoVersions ?? [];
                    const existingVideoMeta = existingRow?.media?.videoVersionMeta ?? [];
                    
                    // Store the SAME blob — no re-fetch
                    await putMediaToBin(videoBlob, {
                        mediaKey,
                        type: 'shot',
                        label: `${existingRow?.beatLabel || 'Shot'} — Video Take ${String.fromCharCode(65 + existingVideoVersions.length)}`,
                        shotRowId: shotId,
                    });
                    
                    // Seed runtime URL cache with the blob URL (NOT the keyed provider URL)
                    setCachedMediaUrl(mediaKey, blobUrl);
                    
                    pStore.updateShotRow(shotId, {
                        media: {
                            ...existingRow?.media,
                            videoRef: mediaKey,
                            videoVersions: [...existingVideoVersions, mediaKey],
                            videoVersionMeta: [...existingVideoMeta, {
                                ref: mediaKey,
                                generatedAt: Date.now(),
                                provider: data.provider,
                                label: `Take ${String.fromCharCode(65 + existingVideoVersions.length)}`,
                            }],
                        },
                    });
                    
                    console.log(`[media-store] ✅ Video ${shotIndex} (${capturedRowId}) → ${mediaKey} (take ${String.fromCharCode(65 + existingVideoVersions.length)})`);
                }
            } catch (mediaErr) {
                console.warn('[media-store] Non-fatal: failed to persist video:', mediaErr);
            }

            // Auto-save video to project folder on disk — reuse blob URL
            const projName = useProjectStore.getState().project?.name;
            if (projName) {
                autoSaveShotVideo(projName, shotIndex, blobUrl);
            }

            onToast?.(`Video clip for Shot ${shotIndex + 1} ready!`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Video generation failed';
            failJob(jobId, msg, jobSent ? 'unknown' : 'no');
            // A1b: error write by id
            setVideoStates((prev) =>
                prev.map((v) => v.shotRowId === capturedRowId
                    ? { ...v, status: 'error' as const, error: msg }
                    : v)
            );
            onToast?.(msg, 'error');
        }
    }, [shotStates, shotList, platform, onToast, videoStates, isLocal, comfyProvider, setVideoStates, selectedResolution]);

    const generateAllVideos = useCallback(async () => {
        setGeneratingAllVideos(true);
        for (let i = 0; i < shotList.length; i++) {
            const imgState = shotStates[i];
            const vidState = videoStates[i];
            if (imgState?.image?.url && (!vidState || vidState.status !== 'generated')) {
                await generateShotVideo(i);
            }
        }
        setGeneratingAllVideos(false);
        onToast?.('All video clips generated!', 'success');
    }, [shotList, shotStates, videoStates, generateShotVideo, onToast, setGeneratingAllVideos]);

    // A1b: hydrateVideoForShot — fully identity-based
    const hydrateVideoForShot = useCallback(async (shotIndex: number) => {
        const shot = shotList[shotIndex];
        const rowId = getShotId(shot);
        if (!rowId) return;

        // Skip if already hydrating this id
        if (hydratingVideos.current.has(rowId)) return;

        // Skip if already hydrated
        const existing = videoStates.find(v => v.shotRowId === rowId);
        if (existing?.status === 'generated' && existing.videoUrl) return;
        
        try {
            const { useProjectStore: projStore } = await import('@/stores/project-store');
            const project = projStore.getState().project;
            if (!project) return;
            
            // A1b: find row by id, not by index — shotRows order ≠ shotList order
            const row = project.shotRows.find(r => r.id === rowId);
            if (!row?.media?.videoRef) return;
            
            hydratingVideos.current.add(rowId);
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const url = await resolveMediaUrl(row.media.videoRef);
            
            if (url) {
                // A1b: write by id, preserving shotRowId
                setVideoStates((prev) =>
                    prev.map((v) => v.shotRowId === rowId
                        ? {
                            ...v,
                            shotRowId: rowId,
                            status: 'generated' as const,
                            videoUrl: url,
                            error: null,
                            provider: 'media-store',
                            durationSeconds: v.durationSeconds || 0,
                        }
                        : v)
                );
                console.log(`[media-store] ✅ Lazy-hydrated video for shot ${shotIndex} (${rowId})`);
            }
        } catch (e) {
            console.warn(`[media-store] Video hydration failed for shot ${shotIndex} (${rowId}):`, e);
        } finally {
            hydratingVideos.current.delete(rowId);
        }
    }, [shotList, videoStates, setVideoStates]);

    return { generateShotVideo, generateAllVideos, hydrateVideoForShot };
}
