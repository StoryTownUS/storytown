'use client';

import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { Shot, SubShot, GeneratedConcept, StoryScene } from '@/lib/types';
import type { Scene } from '@/lib/schema';
import { getShotNumber, type ShotDisplayInput } from '@/lib/shot-display';
import { extractShotCharacters } from '@/lib/extract-shot-characters';
import { useVpbGeneration } from '@/hooks/use-vpb-generation';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
// imageCache removed — legacy dead code
import { formatShotLabel } from '@/lib/shot-label';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { saveShotPictureTake, setShotCurrentTake, findTakeRefByUrl } from '@/lib/shot-picture-edit';
import { getCachedMediaUrl } from '@/lib/media-url-cache';
import { allTakeRefsForShot } from '@/hooks/use-shot-picture-states';
import { shotLightboxVersions } from './vpb/shot-lightbox-versions';

import VpbHeader from './vpb/VpbHeader';

/** Job 23 (t_aa49eba5): the Storyboard top bar (VpbHeader) is hidden — kept, not deleted. */
const SHOW_STORYBOARD_TOP_BAR = false as boolean;
import { useFormatOptions } from '@/hooks/useFormatOptions';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { getProviderById } from '@/lib/studio-bridge/registry';
import VpbShotCard from './vpb/VpbShotCard';
import VpbSubShotCard from './vpb/VpbSubShotCard';
import SceneHeader from './vpb/SceneHeader';
import CinematographerPanel from '@/components/cinematographer/CinematographerPanel';
import { ImageEditLightbox } from '@/components/ImageEditLightbox';
import '@/components/ImageEditLightbox.css';

import '@/styles/brain-picker.css';
// AssetBrowser removed in v0.2
import VpbInsertButton from './vpb/VpbInsertButton';
import { VpbSkeleton } from './ui/Shimmer';
import { getProviderConfig } from '@/lib/providerStore';
// wizard-store import removed — migrated to project-store (5c)
import { useBibleStore } from '@/stores/bible-store';
import { useProjectStore } from '@/stores/project-store';
import { screenplayLinesOf } from '@/lib/screenplay-record';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { scriptSceneOrder } from '@/lib/script-scene-order';
import {
    AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogFooter,
    AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel,
} from '@/components/ui/alert-dialog';
import { registerSceneImageClearer, createSceneImageClearerDoor, type SceneImageClearResult } from '@/hooks/vpb-scene-clear-door';
import { snapshotDeletedShot } from '@/hooks/vpb-shot-delete-door';
import { mayUndo, rivalsOf, isTypingTarget, markUndoable } from '@/lib/undo/undo-order';
import { askConfirm } from '@/components/ui/confirm-host';
import { notifyNoImageEngine } from '@/lib/image-engine';
import { resolveImageEngine } from '@/components/vpb/ImageEngineSelect';
import { pickedModelOptions } from '@/lib/picture-settings';
import { useImageEngine } from '@/stores/image-engine-store';

interface VisualPromptBuilderProps {
    shotList: Shot[];
    conceptTitle: string;
    concept?: GeneratedConcept;
    platform: string;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
    locationContext?: string;
    visualTone?: string;
    timeOfDay?: string;
    messageType?: string;
    municipalityName?: string;
    onStateSync?: (data: { shotStates: unknown[]; videoStates: unknown[] }) => void;
    onShotListChange?: (shots: Shot[]) => void;
    /** Cards/List switch from ReviewPage — drawn at the left of the header row (one line). */
    viewSwitch?: React.ReactNode;
}

export default function VisualPromptBuilder(props: VisualPromptBuilderProps) {
    const { shotList, conceptTitle, concept, onToast, onShotListChange } = props;

    // ponytail: the VPB-ORDER trace lived here and logged once per scene on every
    // render — ~500 console lines a minute, enough to bury real warnings. Deleted.

    // ─── A1: Format override — DURABLE so the chosen aspect survives remount/reload
    // (was ephemeral useState → "portrait kept coming back"). Declared BEFORE the hook
    // so the top selector's aspect flows into generation, not just display. ───
    const aspectRatioOverride = useOutputAspect(s => s.aspect);
    const setAspectRatioOverride = useOutputAspect(s => s.setAspect);
    const [resolutionOverride, setResolutionOverride] = useState<string | null>(null);

    const vpb = useVpbGeneration({ ...props, aspectRatioOverride });
    
    // Ref to hold the unified clear function - shared between door registration and SceneHeader button
    const clearSceneWithAskRef = useRef<(sceneId: string) => Promise<SceneImageClearResult>>(null);
    
    // Ctrl+Z undo for storyboard (clear OR delete)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            const isCtrlOrCmd = e.ctrlKey || e.metaKey;
            const isZ = e.key.toLowerCase() === 'z';
            if (isCtrlOrCmd && isZ && !e.shiftKey && !e.altKey) {
                const target = e.target as HTMLElement | null;
                if (target && isTypingTarget(target)) return;
                if (mayUndo('storyboard', rivalsOf('storyboard'))) {
                    e.preventDefault();
                    // Unified stack - just check if it has items
                    if (vpb.storyboardUndoStack && vpb.storyboardUndoStack.current.length > 0) {
                        const topStep = vpb.storyboardUndoStack.current[vpb.storyboardUndoStack.current.length - 1];
                        if (topStep.kind === 'delete') {
                            vpb.undoDeleteShot();
                        } else if (topStep.kind === 'clear') {
                            vpb.undoClearScene();
                        }
                    }
                }
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [vpb.undoClearScene, vpb.undoDeleteShot, vpb.storyboardUndoStack]);
    const [cardZoom] = useState(2); // 0-4 zoom levels
    const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
    const [dragSourceIndex, setDragSourceIndex] = useState<number | null>(null);
    const [, setImportingStorytown] = useState(false);
    const [assetBrowserOpen] = useState(false);
    const [assetBrowserWidth] = useState(280);
    // ─── Pinned shot refs (session-only) ───
    const [pinnedRefs, setPinnedRefs] = useState<Array<{ type: 'location'; label: string; dataUrl: string }>>([]);
    const importFileRef = useRef<HTMLInputElement>(null);

    // A1: Resolve manifest-driven format options from the active provider
    const activeManifest = vpb.activeProvider ? getProviderById(vpb.activeProvider.id) : undefined;
    const effectiveAspectRatio = aspectRatioOverride || vpb.aspectRatio;
    const effectiveCssAspect = aspectRatioOverride ? aspectRatioOverride.replace(':', '/') : vpb.cssAspect;
    const formatOptions = useFormatOptions(
        activeManifest?.aspectRatios,
        // Video sizes the engine really makes (videoControls) before the manifest-wide list (which also
        // holds picture/other-model sizes — Higgsfield's said 1080p, Cinema Studio refuses it).
        (activeManifest?.videoControls?.resolutions ?? activeManifest?.resolutions)?.map(String),
        effectiveAspectRatio,
    );

    // ─── Cinematographer state ───
    const [cinematographingSceneId] = useState<string | null>(null);
    const [cinePanel, setCinePanel] = useState<{ sceneId: string; number: number } | null>(null);

    // ─── Delete confirmation state ───
    const [pendingDeleteIndex, setPendingDeleteIndex] = useState<number | null>(null);

    // ─── Scene grouping state ───
    const [collapsedScenes, setCollapsedScenes] = useState<Record<string, boolean>>({});

    // Read scenes from project-store (SSoT), falling back to concept.scenes (wizard-store).
    // Project-store scenes use the canonical Scene type; we adapt to StoryScene for SceneHeader.
    const projectStoreScenes = useProjectStore((s) => s.project?.scenes) ?? [];
    // ── Single-source store mutators (Editing Model invariant) ──
    const storeAddShotRow = useProjectStore((s) => s.addShotRow);
    const storeDeleteShotRow = useProjectStore((s) => s.deleteShotRow);
    const storeReorderShotsInScene = useProjectStore((s) => s.reorderShotsInScene);
    // Rule 1: Never subscribe to s.project — callbacks read from getState() at call-time.
    const conceptScenes = concept?.scenes || [];

    // v1.8: the screenplay RECORD's typed lines — read-only, straight from the project.
    // SceneHeader slices this by scene-heading line instead of re-splitting/re-guessing text.
    const conceptScreenplayLines = useMemo(() => screenplayLinesOf(concept), [concept]);

    // t_4f2f05b1: STORYBOARD SCENES = THE SHOT LIST'S SCENES. The screenplay store's
    // document lines are the authoritative script — walk its scene headings in order
    // (scriptSceneOrder) and number project scenes by THAT order, exactly like the shot
    // list (ShotListPanel.tsx matchedScenes). Scenes that no longer match any heading
    // in the current script (leftovers from an earlier draft) are orphans.
    const documentLines = useScreenplayStore((s) => s.document?.lines) ?? [];
    const scriptOrder = useMemo(
        () => scriptSceneOrder(projectStoreScenes, documentLines),
        [projectStoreScenes, documentLines],
    );
    // sceneId → 1-based script scene number (real scenes only)
    const scriptSceneNumberMap = useMemo(() => {
        const m = new Map<string, number>();
        for (const { scene, number } of scriptOrder.ordered) m.set(scene.id, number);
        return m;
    }, [scriptOrder]);
    const orphanSceneIdSet = useMemo(
        () => new Set(scriptOrder.orphans.map((s) => s.id)),
        [scriptOrder],
    );

    // Adapt project-store Scene[] → StoryScene[] (SceneHeader uses StoryScene).
    // Ordered: real script-matched scenes first (script order), then orphans (project order) —
    // sceneGroups below renders orphans inside one collapsed "not in the script anymore" group.
    const adaptedScenes = useMemo((): StoryScene[] => {
        if (projectStoreScenes.length > 0) {
            // Build a lookup from concept.scenes for fields only on StoryScene
            const conceptMap = new Map<string, StoryScene>();
            for (const cs of conceptScenes) conceptMap.set(cs.id, cs);

            const orphanOrder = new Map<string, number>();
            scriptOrder.orphans.forEach((s, i) => orphanOrder.set(s.id, i));
            // Job 3: a LOOSE scene (Muybridge Coverage & Blocking / a location's plan) is hidden until "Attach to scene".
            const sortedPs = projectStoreScenes.filter((s) => !s.loose).sort((a, b) => {
                const aNum = scriptSceneNumberMap.get(a.id) ?? (scriptOrder.ordered.length + 1 + (orphanOrder.get(a.id) ?? 0));
                const bNum = scriptSceneNumberMap.get(b.id) ?? (scriptOrder.ordered.length + 1 + (orphanOrder.get(b.id) ?? 0));
                return aNum - bNum;
            });

            return sortedPs.map((ps): StoryScene => {
                const legacy = conceptMap.get(ps.id);
                return {
                    id: ps.id,
                    location: ps.location || legacy?.location || '',
                    timeOfDay: ps.timeOfDay || legacy?.timeOfDay || '',
                    characters: legacy?.characters || [],
                    summary: legacy?.summary || ps.dramaticPurpose || '',
                    dramaticPurpose: ps.dramaticPurpose || legacy?.dramaticPurpose || '',
                    emotionalTone: ps.emotionalTone || legacy?.emotionalTone || '',
                    props: legacy?.props || [],
                    beatRefs: legacy?.beatRefs || [],
                    beats: legacy?.beats || [],
                    dialogue: legacy?.dialogue,
                    color: ps.color || legacy?.color,
                    notes: legacy?.notes,
                    lighting: legacy?.lighting,
                };
            });
        }
        return conceptScenes;
    }, [projectStoreScenes, conceptScenes, scriptOrder, scriptSceneNumberMap]);

    // Local scene overrides (color, notes, etc.) — layered on top of adapted scenes
    const [sceneOverrides, setSceneOverrides] = useState<Record<string, Partial<StoryScene>>>({});
    const scenes = useMemo((): StoryScene[] => {
        if (Object.keys(sceneOverrides).length === 0) return adaptedScenes;
        return adaptedScenes.map(s => {
            const override = sceneOverrides[s.id];
            return override ? { ...s, ...override } : s;
        });
    }, [adaptedScenes, sceneOverrides]);

    // Group shots by sceneId — memoized for perf. t_4f2f05b1: orphan scenes (leftovers from
    // an earlier draft, no longer matching any heading in the script) are NOT hidden —
    // their shots render after the real scenes inside ONE collapsed virtual group.
    const ORPHAN_GROUP_ID = '__orphans';
    const sceneGroups = useMemo(() => {
        if (scenes.length === 0) return null; // flat mode — no scenes
        const groups: { scene: StoryScene; shots: { shot: Shot; globalIndex: number }[] }[] = [];
        const sceneMap = new Map<string, StoryScene>();
        for (const s of scenes) sceneMap.set(s.id, s);

        // Group shots by their sceneId
        const buckets = new Map<string, { shot: Shot; globalIndex: number }[]>();
        const ungrouped: { shot: Shot; globalIndex: number }[] = [];
        shotList.forEach((shot, i) => {
            if (shot.sceneId && sceneMap.has(shot.sceneId)) {
                if (!buckets.has(shot.sceneId)) buckets.set(shot.sceneId, []);
                buckets.get(shot.sceneId)!.push({ shot, globalIndex: i });
            } else {
                ungrouped.push({ shot, globalIndex: i });
            }
        });

        // Real (script-matched) scenes first, in script order
        const orphanShots: { shot: Shot; globalIndex: number }[] = [];
        let orphanSceneCount = 0;
        for (const scene of scenes) {
            const bucket = buckets.get(scene.id);
            if (!bucket || bucket.length === 0) continue;
            if (orphanSceneIdSet.has(scene.id)) {
                orphanShots.push(...bucket);
                orphanSceneCount++;
            } else {
                groups.push({ scene, shots: bucket });
            }
        }

        // ONE collapsed group for every orphan scene's shots, after the real scenes
        if (orphanShots.length > 0) {
            groups.push({
                scene: {
                    id: ORPHAN_GROUP_ID,
                    location: `Not in the script anymore · ${orphanSceneCount} scene${orphanSceneCount !== 1 ? 's' : ''}, ${orphanShots.length} shot${orphanShots.length !== 1 ? 's' : ''}`,
                    timeOfDay: '', characters: [], summary: "These came from an earlier draft. Move a shot into a scene or delete it.",
                    dramaticPurpose: '', emotionalTone: '', props: [], beatRefs: [], beats: [],
                },
                shots: orphanShots,
            });
        }

        // Append ungrouped shots as a virtual scene
        if (ungrouped.length > 0) {
            groups.push({
                scene: { id: '__ungrouped', location: 'Ungrouped Shots', timeOfDay: '', characters: [], summary: '', dramaticPurpose: '', emotionalTone: '', props: [], beatRefs: [], beats: [] },
                shots: ungrouped,
            });
        }

        return groups;
    }, [scenes, shotList, orphanSceneIdSet]);
    
    // Register the scene image clearer door for the AD — uses sceneGroups, so must be after it
    useEffect(() => {
        // Unified clear function with askConfirm - used by both the SceneHeader button and the AD door
        const clearSceneWithAsk = async (sceneId: string): Promise<SceneImageClearResult> => {
            // Find the scene group for this sceneId
            if (!sceneGroups) {
                return { ok: false, message: `Unknown scene: ${sceneId}` };
            }
            const groupIndex = sceneGroups.findIndex(g => g.scene.id === sceneId);
            const group = groupIndex >= 0 ? sceneGroups[groupIndex] : undefined;
            if (!group) {
                return { ok: false, message: `Unknown scene: ${sceneId}` };
            }
            
            // Get shots with images for this scene
            const shotsWithImages = group.shots.filter(s => {
                const st = vpb.shotStateById.get(s.shot.shotId || '');
                return !!st?.image?.url;
            });
            
            if (shotsWithImages.length === 0) {
                // Info-level toast, not an error
                onToast?.('Scene has no pictures to clear', 'info');
                return { ok: false, message: 'Scene has no images to clear' };
            }
            
            // Build readable scene label (same as SceneHeader)
            const sceneNum = groupIndex + 1;
            const location = (group.scene.location || 'UNKNOWN LOCATION').toUpperCase();
            const timeLabel = (group.scene.timeOfDay || 'mixed').replace('-', ' ');
            const slugLine = `${location} — ${timeLabel}`;
            
            // Ask for confirmation with readable scene info
            const confirmed = await askConfirm({
                title: `Clear ${shotsWithImages.length} picture${shotsWithImages.length === 1 ? '' : 's'} in Scene ${sceneNum} — ${slugLine}?`,
                message: 'Every version of these pictures comes off. Ctrl+Z puts them back.',
                danger: true,
                okLabel: 'Clear'
            });
            
            if (!confirmed) {
                // Silent - user said no
                return { ok: false, message: 'Nothing cleared — you said no.' };
            }
            
            // Clear the images
            const shotIdsToClear = shotsWithImages.map(s => s.shot.shotId!);
            vpb.clearSceneImages(shotIdsToClear);
            
            // TRUE AFTER-CHECK: wait for React to commit, then re-read through the ref
            await new Promise(r => setTimeout(r, 0));
            const stillHaveImages = group.shots.filter(s => {
                const url = vpb.readShotImageUrl(s.shot.shotId || '');
                return !!url;
            });
            const actuallyCleared = shotsWithImages.filter(s => !stillHaveImages.find(x => x.shot.shotId === s.shot.shotId));
            
            // If cleared === 0 after a yes, that's a real failure - loud error
            if (actuallyCleared.length === 0) {
                onToast?.('Clear did not take — the pictures are still there.', 'error');
                return { ok: false, message: 'Clear did not take — the pictures are still there.' };
            }
            
            return {
                ok: true,
                cleared: actuallyCleared.length,
                shotIds: actuallyCleared.map(s => s.shot.shotId!)
            };
        };
        
        clearSceneWithAskRef.current = clearSceneWithAsk;
        
        const clearer = createSceneImageClearerDoor(clearSceneWithAsk);
        registerSceneImageClearer(clearer);
        return () => {
            // Unregister on unmount
            registerSceneImageClearer(null);
        };
    }, [vpb.clearSceneImages, vpb.shotStateById, vpb.readShotImageUrl, sceneGroups, onToast]);


    // ─── t_cf997935: Progressive per-scene mounting ───
    // All 58 cards were building (+ GenerationProgress/Bible lookups/etc per card) in one
    // React commit before the first paint — ~2.3s of JS with the browser never idle.
    // Fix: a scene's cards mount only once that scene's container has been near the
    // viewport (IntersectionObserver, rootMargin ~800px so scrolling never outruns it).
    // Once mounted, STAYS mounted (sticky Set) — generation state/local textareas live
    // inside the cards, so unmounting on scroll-away would lose in-flight work.
    // Collapsed scenes already skip rendering their cards entirely (isCollapsed check
    // below, pre-existing) — this layers on top for the common case: everything expanded.
    const firstSceneId = sceneGroups?.[0]?.scene.id;
    const [mountedSceneIds, setMountedSceneIds] = useState<Set<string>>(
        () => new Set(firstSceneId ? [firstSceneId] : []),
    );
    // If the shot list loads/changes after first mount (new project, import), make sure
    // we still have SOME scene mounted rather than showing only placeholders forever —
    // a scene only needs to be revealed once to join the sticky set.
    useEffect(() => {
        if (firstSceneId && !mountedSceneIds.has(firstSceneId)) {
            setMountedSceneIds(prev => new Set(prev).add(firstSceneId));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [firstSceneId]);
    const sceneGroupElRefs = useRef<Map<string, HTMLDivElement>>(new Map());
    const sceneObserverRef = useRef<IntersectionObserver | null>(null);
    useEffect(() => {
        if (typeof IntersectionObserver === 'undefined') {
            // No IO support (SSR/old env) — mount everything rather than show placeholders forever.
            if (sceneGroups) setMountedSceneIds(new Set(sceneGroups.map(g => g.scene.id)));
            return;
        }
        const observer = new IntersectionObserver((entries) => {
            const newlyVisible = entries.filter(e => e.isIntersecting).map(e => (e.target as HTMLElement).dataset.sceneGroupId).filter(Boolean) as string[];
            if (newlyVisible.length === 0) return;
            setMountedSceneIds(prev => {
                let changed = false;
                const next = new Set(prev);
                for (const id of newlyVisible) {
                    if (!next.has(id)) { next.add(id); changed = true; }
                }
                return changed ? next : prev;
            });
        }, { root: null, rootMargin: '800px 0px', threshold: 0 });
        sceneObserverRef.current = observer;
        // Observe every scene group element currently registered (ref callback below
        // populates this map as groups render; re-run this effect when the group list
        // changes shape so new/removed scenes get (un)observed).
        for (const el of sceneGroupElRefs.current.values()) observer.observe(el);
        return () => observer.disconnect();
    }, [sceneGroups?.map(g => g.scene.id).join(',')]);
    // Ref callback: register a scene group's DOM node and observe it immediately
    // (covers scenes that render after the observer effect already ran).
    const registerSceneGroupEl = useCallback((sceneId: string, el: HTMLDivElement | null) => {
        const map = sceneGroupElRefs.current;
        if (el) {
            map.set(sceneId, el);
            sceneObserverRef.current?.observe(el);
        } else {
            const prev = map.get(sceneId);
            if (prev && sceneObserverRef.current) sceneObserverRef.current.unobserve(prev);
            map.delete(sceneId);
        }
    }, []);
    // t_cf997935 #2: scroll-to-a-shot paths found in the vpb/non-canvas lane — grepped
    // scrollIntoView / data-shot-id / scrollToShot across src/components/vpb/* and this
    // file: NONE jump to a storyboard card today. "Open card ↗" (CharacterVersionPopover)
    // navigates to the Bible tab and opens a Bible card by id (sessionStorage hand-off),
    // not a storyboard shot. The AD's "Ask the AD"/focusShot opens the AD overlay with a
    // shot focus chip — it does not scroll the storyboard either. (The deleted
    // ShotChatPanel only scrolled its own message list.) So there is currently no
    // "jump to shot card N in the storyboard" feature to preserve. If one is added later,
    // it must call revealScene(sceneId) below BEFORE scrollIntoView so the target scene is
    // mounted first — exposed here for that future caller.

    // Compute scene-aware shot labels: "1A", "1B", "2A", etc.
    // Source of truth: script scene order (scriptSceneNumberMap), shared with ShotListPanel.
    // Orphan-scene shots get a flat "old-N" label instead of a scene letter.
    const projectScenes = useProjectStore((s) => s.project?.scenes) ?? [];
    const shotLabelMap = useMemo(() => {
        const labelMap = new Map<number, string>(); // globalIndex → label

        if (projectScenes.length > 0) {
            // Group shots by sceneId and compute letter within each scene
            const shotsByScene = new Map<string, number[]>(); // sceneId → [globalIndex, ...]
            shotList.forEach((shot, i) => {
                const sid = shot.sceneId;
                if (sid && (scriptSceneNumberMap.has(sid) || orphanSceneIdSet.has(sid))) {
                    if (!shotsByScene.has(sid)) shotsByScene.set(sid, []);
                    shotsByScene.get(sid)!.push(i);
                }
            });

            for (const [sceneId, indices] of shotsByScene) {
                const sceneNum = scriptSceneNumberMap.get(sceneId);
                if (sceneNum !== undefined) {
                    indices.forEach((globalIdx, shotOrder) => {
                        labelMap.set(globalIdx, formatShotLabel(sceneNum, shotOrder));
                    });
                }
            }

            // Orphan-scene shots: flat "old-N" labels, numbered by shotList order across
            // ALL orphan scenes (matches the single collapsed group they render inside).
            let oldCounter = 0;
            shotList.forEach((shot, i) => {
                if (shot.sceneId && orphanSceneIdSet.has(shot.sceneId)) {
                    oldCounter++;
                    labelMap.set(i, `old-${oldCounter}`);
                }
            });

            // Any shots without a valid sceneId get a flat fallback
            shotList.forEach((_shot, i) => {
                if (!labelMap.has(i)) {
                    labelMap.set(i, String(i + 1));
                }
            });
        } else {
            // Flat mode — no scenes, just use index
            shotList.forEach((_, i) => {
                labelMap.set(i, String(i + 1));
            });
        }
        return labelMap;
    }, [projectScenes, shotList, scriptSceneNumberMap, orphanSceneIdSet]);

    // t_4f2f05b1: header "N shots" must equal the shot list's count for scenes IN the
    // script; orphans (leftover-draft scenes) are shown separately, never folded in.
    const { realShotCount, orphanShotCount } = useMemo(() => {
        let real = 0, orphan = 0;
        for (const shot of shotList) {
            if (shot.sceneId && orphanSceneIdSet.has(shot.sceneId)) orphan++;
            else real++;
        }
        return { realShotCount: real, orphanShotCount: orphan };
    }, [shotList, orphanSceneIdSet]);

    // Pin handler — must be after shotLabelMap
    const handlePinAsReference = useCallback((shotIndex: number) => {
        const state = vpb.shotStates.find(s => s.shotIndex === shotIndex);
        if (!state?.image?.url) return;
        const label = `Shot ${shotLabelMap.get(shotIndex) || shotIndex + 1}`;
        // Toggle: if already pinned, remove it
        setPinnedRefs(prev => {
            const existing = prev.findIndex(p => p.label === label);
            if (existing >= 0) {
                console.log('[VPB] Unpinned:', label);
                return prev.filter((_, idx) => idx !== existing);
            }
            console.log('[VPB] Pinned:', label);
            return [...prev, { type: 'location' as const, label, dataUrl: state.image!.url }];
        });
    }, [vpb.shotStates, shotLabelMap]);

    // ─── Job 27: the storyboard picture's actions now live in the image editor top bar ───
    // Same functions the card's icons called: lib/extract-shot-characters (was the card's
    // handleExtractCharacters), handlePinAsReference above, vpb.downloadImage. Only built when the
    // editor is showing a SHOT (Pin / Extract need one).
    const [extractingShotChars, setExtractingShotChars] = useState(false);
    const lightboxShot = vpb.lightboxUrl ? shotList[vpb.lightboxShotIndex] : undefined;
    const lightboxShotActions = useMemo(() => {
        if (!lightboxShot || !vpb.lightboxUrl) return undefined;
        const idx = vpb.lightboxShotIndex;
        const url = vpb.lightboxUrl;
        const shotLabel = shotLabelMap.get(idx) || String(idx + 1);
        return {
            extracting: extractingShotChars,
            onExtractCharacters: async () => {
                if (extractingShotChars) return;
                setExtractingShotChars(true);
                try {
                    await extractShotCharacters({ imageUrl: url, shotNumber: getShotNumber(lightboxShot), worldContext: conceptTitle });
                } finally {
                    setExtractingShotChars(false);
                }
            },
            pinned: pinnedRefs.some(p => p.label === `Shot ${shotLabel}`),
            onPinAsReference: () => handlePinAsReference(idx),
            onDownload: () => {
                const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
                vpb.downloadImage(url, `${slug}_shot_${shotLabel}.png`);
            },
        };
    }, [lightboxShot, vpb.lightboxUrl, vpb.lightboxShotIndex, vpb.downloadImage, shotLabelMap, extractingShotChars, pinnedRefs, handlePinAsReference, conceptTitle]);

    // ─── t_cf997935: stable per-card callbacks ───
    // These used to be inline arrows created fresh INSIDE the per-card .map() in the
    // JSX below — a new function identity for every one of the 58 cards on every
    // render of VisualPromptBuilder, which defeated VpbShotCard's React.memo entirely
    // (shallow prop comparison always saw "changed" callbacks). None of them close over
    // the card's own index/shot — they all take it as a parameter — so one stable
    // useCallback can be shared by every card instead.
    const handleGenerateImage = useCallback((shotIndex: number, overridePrompt?: string) => {
        vpb.generateShotImage(shotIndex, overridePrompt);
    }, [vpb.generateShotImage]);
    // The AD makes a shot's picture through THIS generator (Bible pictures as references), by shot
    // id — never by position, never a loose image (Alejandro, 2026-10-15). One generator, two doors.
    const vpbShotStatesRef = useRef(vpb.shotStates);
    useEffect(() => { vpbShotStatesRef.current = vpb.shotStates; }, [vpb.shotStates]);
    useEffect(() => {
        const onMake = (e: Event) => {
            const id = (e as CustomEvent<{ shotId: string }>).detail?.shotId;
            const idx = shotList.findIndex((s) => (s as { shotId?: string }).shotId === id);
            if (idx < 0) {
                window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: id, ok: false, message: "That shot isn't on the storyboard." } }));
                return;
            }
            void Promise.resolve(vpb.generateShotImage(idx)).then(
                // generateShotImage reports its own failure on the card (state.error) instead of
                // throwing — read it a beat later so the AD can say the actual reason in the chat.
                () => setTimeout(() => {
                    const st = vpbShotStatesRef.current.find((s) => s.shotIndex === idx);
                    window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', {
                        detail: st?.status === 'error' ? { shotId: id, ok: false, message: st.error || "The shot's picture didn't come back." } : { shotId: id, ok: true },
                    }));
                }, 400),
                (err) => window.dispatchEvent(new CustomEvent('storytown:shot-picture-result', { detail: { shotId: id, ok: false, message: err instanceof Error ? err.message : String(err) } })),
            );
        };
        window.addEventListener('storytown:make-shot-picture', onMake);
        return () => window.removeEventListener('storytown:make-shot-picture', onMake);
    }, [shotList, vpb.generateShotImage]);
    const handleOpenLightbox = useCallback((url: string, shotIndex: number) => {
        vpb.setLightboxUrl(url);
        vpb.setLightboxShotIndex(shotIndex);
    }, [vpb.setLightboxUrl, vpb.setLightboxShotIndex]);
    const handleToggleRegenInput = useCallback((idx: number) => {
        vpb.setShowRegenInput(prev => ({ ...prev, [idx]: !prev[idx] }));
    }, [vpb.setShowRegenInput]);
    const handleRegenFeedbackChange = useCallback((idx: number, val: string) => {
        vpb.setRegenFeedback(prev => ({ ...prev, [idx]: val }));
    }, [vpb.setRegenFeedback]);

    // ─── Scene cascade handler ───
    const updateProjectScene = useProjectStore((s) => s.updateScene);
    const handleUpdateScene = useCallback((sceneId: string, updates: Partial<StoryScene>) => {
        // 1. Update local overrides (immediate UI)
        setSceneOverrides(prev => ({ ...prev, [sceneId]: { ...(prev[sceneId] || {}), ...updates } }));

        // 2. Write compatible fields to project-store (SSoT persistence)
        const projectUpdates: Partial<Omit<Scene, 'id' | 'createdAt'>> = {};
        if (updates.location !== undefined) projectUpdates.location = updates.location;
        if (updates.timeOfDay !== undefined) projectUpdates.timeOfDay = updates.timeOfDay;
        if (updates.color !== undefined) projectUpdates.color = updates.color;
        if (updates.dramaticPurpose !== undefined) projectUpdates.dramaticPurpose = updates.dramaticPurpose;
        if (updates.emotionalTone !== undefined) projectUpdates.emotionalTone = updates.emotionalTone;
        if (Object.keys(projectUpdates).length > 0) {
            updateProjectScene(sceneId, projectUpdates);
        }

        // 3. Cascade to shots in this scene
        const affectedIndices = shotList
            .map((shot, i) => shot.sceneId === sceneId ? i : -1)
            .filter(i => i >= 0);

        if (affectedIndices.length === 0) return;

        const updatedShots = [...shotList];
        for (const idx of affectedIndices) {
            const shot = updatedShots[idx];
            const oldScene = scenes.find(s => s.id === sceneId);
            if (!oldScene) continue;

            // Cascade location change — best-effort text replacement in visual prompt
            if (updates.location && oldScene.location && shot.visualPrompt) {
                updatedShots[idx] = {
                    ...shot,
                    setting: updates.location,
                    visualPrompt: shot.visualPrompt.replace(
                        new RegExp(oldScene.location.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
                        updates.location
                    ),
                };
            }
        }
        onShotListChange?.(updatedShots);
    }, [scenes, shotList, onShotListChange, updateProjectScene]);

    // ── Auto-trigger DISABLED — users should review storyboard before generating images ──
    // To re-enable: uncomment the useEffect block below
    // useEffect(() => {
    //     if (shotList.length > 0 && vpb.generatedCount === 0 && !vpb.generatingAll && !vpb.loadingProviders && !autoTriggeredRef.current && (vpb.activeProvider || isMockMode)) {
    //         autoTriggeredRef.current = true;
    //         vpb.generateAllShots();
    //     }
    // }, [shotList.length, vpb.generatedCount, vpb.generatingAll, vpb.loadingProviders, vpb.activeProvider, isMockMode]);

    // ── Auto-advance to Muybridge DISABLED — user clicks Next manually after review ──
    // useEffect(() => {
    //     if (shotList.length > 0 && vpb.generatedCount === shotList.length && !vpb.generatingAll) {
    //         useWizardStore.getState().setCurrentStep(7);
    //     }
    // }, [vpb.generatedCount, shotList.length, vpb.generatingAll]);

    // ─── Split into Sequence handler ───
    const handleSplitSequence = useCallback(async (shotIndex: number, direction?: string): Promise<SubShot[] | null> => {
        const shot = shotList[shotIndex];
        if (!shot) return null;
        try {
            const response = await fetch('/api/split-sequence', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    parentShot: {
                        beatLabel: shot.beatLabel,
                        beatType: shot.beatType,
                        scriptText: shot.scriptText,
                        voiceover: shot.voiceover,
                        action: shot.action,
                        subjectDescription: shot.subjectDescription,
                        setting: shot.setting,
                        emotion: shot.emotion,
                        visualPrompt: shot.visualPrompt,
                        durationSeconds: shot.durationSeconds,
                        grammarLock: shot.grammarLock,
                    },
                    direction,
                }),
            });
            if (!response.ok) throw new Error('Failed to split sequence');
            const data = await response.json();
            onToast?.(`Split into ${data.subShots.length} sub-shots`, 'success');
            return data.subShots as SubShot[];
        } catch (err) {
            console.error('Split sequence error:', err);
            onToast?.('Failed to split into sequence', 'error');
            return null;
        }
    }, [shotList, onToast]);

    // ─── Update shot fields handler ───
    const handleUpdateShot = useCallback((shotIndex: number, updates: Partial<ShotDisplayInput>) => {
        const updated = shotList.map((s, i) => (i === shotIndex ? { ...s, ...updates } as Shot : s));
        onShotListChange?.(updated);
    }, [shotList, onShotListChange]);

    // ─── Generate image for a single sub-shot ───
    const handleGenerateSubShot = useCallback(async (shotIndex: number, subIndex: number) => {
        const shot = shotList[shotIndex];
        if (!shot?.sequence?.[subIndex]) return;
        if (!vpb.activeProvider) { notifyNoImageEngine(onToast); return; } // Job 36: loud
        const sub = shot.sequence[subIndex];

        // Mark as generating
        const updSeq = shot.sequence.map((s, si) =>
            si === subIndex ? { ...s, imageStatus: 'generating' as const } : s
        );
        handleUpdateShot(shotIndex, { sequence: updSeq });

        try {
            // BRIDGE-S5d: the picker decides local vs cloud (same rule as generateShotImage);
            // every road sends the WHOLE key bag — no provider→one-key map, no hand-picked keys.
            const chosenEngine = resolveImageEngine('text-to-image');
            const useLocal = chosenEngine ? chosenEngine.local && vpb.isLocal : vpb.isLocal;
            if (chosenEngine?.local && !vpb.isLocal) {
                throw new Error(`${chosenEngine.modelName} (your computer) isn't reachable — start ComfyUI or pick a cloud model in the Model menu.`);
            }

            const model = vpb.activeProvider.models[0];

            // 1) Compile the prompt to inject Bibles, styles, framing, and grammar locks
            const bibles = useBibleStore.getState().productionBibles;
            const subFraming = sub.grammarLock?.framing || shot.grammarLock?.framing;
            const subAngle = sub.grammarLock?.angle || shot.grammarLock?.angle;

            const compileRes = await fetch('/api/compile-prompt', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    shot: { ...shot, ...sub },
                    shotIndex,
                    providerId: vpb.activeProvider.id,
                    bibles: bibles || null,
                    visualTone: props.visualTone,
                    timeOfDay: props.timeOfDay,
                    platform: props.platform,
                    hasReferenceImages: false, // sub-shots don't have distinct local reference arrays yet
                    referenceCount: 0,
                    modelId: model?.id,
                    framingOverride: subFraming,
                    angleOverride: subAngle,
                }),
            });

            let prompt = sub.visualPrompt || `${sub.subjectDescription}, ${sub.action}, ${sub.setting}, ${sub.emotion}`;
            if (compileRes.ok) {
                const compileData = await compileRes.json();
                if (compileData.prompt) {
                    prompt = compileData.prompt;
                }
            }

            let data: { url: string };
            if (useLocal) {
                // ComfyUI / local box — its own road (the Bridge has no "your own GPU server" job).
                const res = await fetch('/api/generate-image', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    body: JSON.stringify({
                        shotPrompt: prompt,
                        visualStyle: DEFAULT_VISUAL_STYLE,
                        config: {
                            provider: vpb.activeProvider.id,
                            model: model?.id || '',
                            size: vpb.aspectRatio,
                        },
                        providerKeys: getProviderConfig(),
                    }),
                });
                const localData = await res.json();
                // ── Usage tracking: record sub-shot image cost ──
                recordUsageFromResponse(localData);
                if (!res.ok) throw new Error(localData.error || 'Failed to generate sub-shot image');
                data = localData;
            } else {
                // Cloud: the Studio Bridge with the picked model + the whole key bag; the Bridge picks.
                const preferredProvider = chosenEngine?.providerId || undefined;
                const pickedOptions = pickedModelOptions(chosenEngine, chosenEngine ? useImageEngine.getState().promptByModel[chosenEngine.providerId] : undefined);
                const res = await fetch('/api/studio-bridge', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    body: JSON.stringify({
                        request: {
                            type: 'image',
                            capability: 'text-to-image',
                            prompt,
                            aspectRatio: vpb.aspectRatio,
                            ...(pickedOptions ? { providerOptions: pickedOptions } : {}),
                        },
                        preferredProvider,
                        providerKeys: getProviderConfig(),
                    }),
                });
                const bridgeData = await res.json();
                // ── Usage tracking: record sub-shot image cost ──
                recordUsageFromResponse(bridgeData);
                if (!res.ok) throw new Error(bridgeData.error || `Failed to generate sub-shot image (${res.status})`);
                // Lost-clip fix follow-up (t_2185e90a, Hole #3): HTTP 200 {pending:true, ...}
                // means the job is still running and already billed — never a quiet "no image".
                if (bridgeData.pending) throw new Error(bridgeData.message);
                const outUrl = bridgeData.outputBase64 ? `data:image/png;base64,${bridgeData.outputBase64}`
                    : (bridgeData.cdnUrl || bridgeData.outputUrl || bridgeData.url || '');
                if (!outUrl) throw new Error('Studio Bridge returned no image data');
                data = { url: outUrl };
            }

            // Get fresh shot data to avoid stale closure
            const freshShot = shotList[shotIndex];
            if (!freshShot?.sequence) return;
            const doneSeq = freshShot.sequence.map((s, si) =>
                si === subIndex ? { ...s, imageUrl: data.url, imageStatus: 'generated' as const } : s
            );
            handleUpdateShot(shotIndex, { sequence: doneSeq });
            onToast?.(`Sub-shot ${shot.shotNumber}${String.fromCharCode(97 + subIndex)} generated!`, 'success');
        } catch (err) {
            const freshShot = shotList[shotIndex];
            if (!freshShot?.sequence) return;
            const errSeq = freshShot.sequence.map((s, si) =>
                si === subIndex ? { ...s, imageStatus: 'error' as const } : s
            );
            handleUpdateShot(shotIndex, { sequence: errSeq });
            onToast?.(`Sub-shot generation failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
            console.error('Sub-shot gen error:', err);
        }
    }, [shotList, vpb.activeProvider, vpb.aspectRatio, vpb.isLocal, handleUpdateShot, onToast]);

    // ─── Shot list mutation handlers ───
    const handleInsertShot = useCallback((atIndex: number, newShot: Shot, referenceImageUrl?: string, _framing?: number, _angle?: number) => {
        // ── Single-source: write to project-store, view derives from it ──
        // Determine which scene this shot belongs to (from the shot at the insert position)
        const neighborShot = shotList[atIndex] || shotList[atIndex - 1];
        const _project = useProjectStore.getState().project;
        const sceneId = neighborShot?.sceneId || _project?.scenes[0]?.id || '';
        if (!sceneId) {
            onToast?.('Cannot insert: no scene found', 'error');
            return;
        }

        // Write to the box — addShotRow creates a permanent ID
        storeAddShotRow(sceneId, newShot.action || newShot.beatLabel || '', {
            source: 'user',
            status: 'draft',
            screenplaySyncStatus: 'detached',
            beatLabel: newShot.beatLabel,
            beatType: newShot.beatType,
            prompt: newShot.visualPrompt || '',
            durationSeconds: newShot.durationSeconds || 3,
        });

        // Q2: NO vpb.insertShot() — state auto-syncs from the updated shotList prop
        // via ID matching in the init effect. The new shot gets a fresh idle state.

        // Note: reference image / framing / angle overrides for the newly inserted shot
        // will need to be applied after the next render cycle when the new shot appears
        // in shotList with its shotRowId. For now we just toast.

        onToast?.(`Shot ${atIndex + 1} inserted${referenceImageUrl ? ' (with reference)' : ''}`, 'success');
    }, [shotList, storeAddShotRow, onToast]);

    const handleRemoveShot = useCallback((atIndex: number) => {
        if (shotList.length <= 1) {
            onToast?.('Cannot remove the last shot', 'warning');
            return;
        }
        // ── Single-source: delete from project-store by shotRowId ──
        const shotRowId = shotList[atIndex]?.shotId;
        if (shotRowId) {
            // TRAP (2026-10-26): snapshot BEFORE deleting — after deleteShotRow the ShotRow is gone.
            // Capture the full ShotRow from project-store and the image state from vpb.
            const project = useProjectStore.getState().project;
            const shotRow = project?.shotRows.find(sr => sr.id === shotRowId);
            const imageState = vpb.shotStates.find(s => s.shotRowId === shotRowId) || null;
            
            if (shotRow) {
                // Push onto the unified undo stack as a 'delete' step
                const snapshot = snapshotDeletedShot(shotRow, imageState);
                vpb.storyboardUndoStack.current.push({ kind: 'delete', snapshot });
                markUndoable('storyboard');
            }
            
            // Delete with keepMedia:true — the undo step holds the key until it drops off the stack
            storeDeleteShotRow(shotRowId, { keepMedia: true });
        }
        // Q2: NO vpb.removeShot() — state auto-syncs. Deleted shot's state drops out.
        onToast?.(`Shot removed`, 'info');
    }, [shotList, storeDeleteShotRow, onToast, vpb]);

    // ─── Break Apart: split versions into separate cards ───
    // Q2: DEFERRED — this handler used legacy patterns (vpb.insertShot, onShotListChange)
    // that were removed. Needs rewrite to create new ShotRows in project-store with
    // each version's image. For now, disabled with a user-facing message.
    const handleBreakApart = useCallback((_shotIndex: number) => {
        onToast?.('Break Apart is temporarily disabled during the identity refactor', 'info');
    }, [onToast]);

    const handleReorderShot = useCallback((fromIndex: number, toIndex: number) => {
        if (fromIndex === toIndex) return;
        console.log(`[Q2-REORDER] handleReorderShot: ${fromIndex} → ${toIndex}`);
        // ── Single-source: compute new order and write to project-store ──
        const movedShot = shotList[fromIndex];
        const sceneId = movedShot?.sceneId;
        console.log(`[Q2-REORDER] movedShot.shotId=${movedShot?.shotId}, sceneId=${sceneId}`);
        if (sceneId) {
            const _project = useProjectStore.getState().project;
            if (_project) {
            // Build the new ordered ID list for this scene
            const sceneShots = shotList
                .map((s, i) => ({ shotId: s.shotId, index: i, sceneId: s.sceneId }))
                .filter(s => s.sceneId === sceneId);
            const orderedIds = sceneShots.map(s => s.shotId).filter(Boolean) as string[];
            console.log(`[Q2-REORDER] before:`, [...orderedIds]);
            // Apply the reorder — capture target position BEFORE removing source.
            // Without this, downward drags undershoot by one (classic off-by-one:
            // after removing the source, every index below it shifts down by 1).
            const fromLocal = orderedIds.indexOf(movedShot.shotId!);
            const targetShot = shotList[toIndex];
            const toLocalBeforeRemoval = orderedIds.indexOf(targetShot?.shotId!);
            if (fromLocal >= 0) {
                const [moved] = orderedIds.splice(fromLocal, 1);
                // Use pre-removal target index as insertion point.
                // This works for both directions:
                //   Down: target shifted left by 1, so inserting at original = after target ✓
                //   Up:   target didn't shift, inserting at original = before target ✓
                const insertAt = toLocalBeforeRemoval < 0 ? orderedIds.length : toLocalBeforeRemoval;
                orderedIds.splice(insertAt, 0, moved);
                console.log(`[Q2-REORDER] after:`, [...orderedIds]);
                storeReorderShotsInScene(sceneId, orderedIds);
                // Verify store updated
                setTimeout(() => {
                    const rows = useProjectStore.getState().project?.shotRows;
                    if (rows) {
                        const orders = rows.filter((r: any) => r.sceneId === sceneId).map((r: any) => ({ id: r.id.slice(-6), order: r.order }));
                        console.log(`[Q2-REORDER] store orders after:`, orders);
                    }
                }, 50);
            } else {
                console.warn(`[Q2-REORDER] fromLocal not found!`);
            }
            }
        } else {
            console.warn(`[Q2-REORDER] SKIPPED — sceneId=${sceneId}`);
        }
        // Q2: NO vpb.reorderShot() — state auto-syncs by shotRowId.
        onToast?.(`Shot moved from ${fromIndex + 1} → ${toIndex + 1}`, 'info');
    }, [shotList, storeReorderShotsInScene, onToast]);

    // ─── Drag & Drop handlers ───
    const handleDragStart = useCallback((e: React.DragEvent, index: number) => {
        setDragSourceIndex(index);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(index));
        // Add visual feedback after a tick (so the drag image captures the original)
        requestAnimationFrame(() => {
            const el = (e.target as HTMLElement).closest('.vpb-shot-card');
            el?.classList.add('vpb-dragging');
        });
    }, []);

    const handleDragEnd = useCallback(() => {
        setDragSourceIndex(null);
        setDragOverIndex(null);
        document.querySelectorAll('.vpb-dragging').forEach(el => el.classList.remove('vpb-dragging'));
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent, index: number) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragSourceIndex !== null && index !== dragSourceIndex) {
            setDragOverIndex(index);
        }
    }, [dragSourceIndex]);

    const handleDrop = useCallback((e: React.DragEvent, toIndex: number) => {
        e.preventDefault();
        const fromIndex = parseInt(e.dataTransfer.getData('text/plain'), 10);
        if (!isNaN(fromIndex) && fromIndex !== toIndex) {
            const destSceneId = shotList[toIndex]?.sceneId;
            const srcSceneId = shotList[fromIndex]?.sceneId;
            const crossScene = destSceneId !== srcSceneId;

            if (crossScene) {
                // Cross-scene move: update sceneId on the moved shot, then reorder
                const movedShotId = shotList[fromIndex]?.shotId;
                if (movedShotId && destSceneId) {
                    const updateShotRow = useProjectStore.getState().updateShotRow;
                    updateShotRow(movedShotId, { sceneId: destSceneId } as any);
                    const destShots = shotList
                        .filter(s => s.sceneId === destSceneId)
                        .map(s => s.shotId)
                        .filter(Boolean) as string[];
                    const targetShotId = shotList[toIndex]?.shotId;
                    const insertAt = destShots.indexOf(targetShotId!);
                    if (insertAt >= 0) {
                        destShots.splice(insertAt, 0, movedShotId);
                    } else {
                        destShots.push(movedShotId);
                    }
                    storeReorderShotsInScene(destSceneId, destShots);
                }
                // Q2: NO vpb.reorderShot() — state auto-syncs by shotRowId
            } else {
                handleReorderShot(fromIndex, toIndex);
            }
        }
        setDragSourceIndex(null);
        setDragOverIndex(null);
    }, [handleReorderShot, shotList, storeReorderShotsInScene]);

    // t_cf997935: stable wrappers for VpbShotCard's onReorderDrop/onRemoveShot — these
    // used to be built inline per-card (`(fromIndex) => { handleReorderShot(fromIndex, i); ...}`,
    // `() => setPendingDeleteIndex(i)`), closing over the card's own index `i`. VpbShotCard
    // now passes its own index back to the callback instead, so one shared useCallback works.
    const handleCardReorderDrop = useCallback((fromIndex: number, toIndex: number) => {
        handleReorderShot(fromIndex, toIndex);
        setDragSourceIndex(null);
        setDragOverIndex(null);
    }, [handleReorderShot]);
    const handleCardRemoveShot = useCallback((index: number) => {
        setPendingDeleteIndex(index);
    }, []);


    // ─── Toggle a platform target ───

    // ─── Generate for selected platforms ───

    // ─── Export Everything handler ───

    // ─── Stitch Video handler ───

    // ─── Export .storytown ZIP (portable, cross-machine) ───

    // ─── Import .storytown ZIP (restore from any machine) ───
    const handleImportStorytownFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setImportingStorytown(true);
        try {
            const formData = new FormData();
            formData.append('file', file);
            const res = await fetch('/api/project/import', { method: 'POST', body: formData });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Import failed');
            if (data.shotImages?.length) {
                vpb.setShotStates((prev) =>
                    prev.map((s) => {
                        const restored = (data.shotImages as Array<{ shotIndex: number; url: string | null }>).find((img) => img.shotIndex === s.shotIndex);
                        if (restored?.url) return { ...s, status: 'generated' as const, image: { url: restored.url, promptUsed: '', provider: 'imported', model: 'imported', timestamp: Date.now() } };
                        return s;
                    })
                );
            }
            const m = data.manifest;
            onToast?.(`✅ "${m?.name || 'Project'}" imported — ${data.shotImages?.filter((i: { url: string | null }) => i.url).length || 0} images restored!`, 'success');
        } catch (err) {
            onToast?.(`Import failed: ${err instanceof Error ? err.message : 'Unknown'}`, 'error');
        } finally {
            setImportingStorytown(false);
            if (importFileRef.current) importFileRef.current.value = '';
        }
    };

    // ─── Cinematographer handler ───
    // Calls /api/cinematography and applies grammarLock to each shot in-place.
    // Auto-extracts bibles if they don't exist yet (one-click UX).
    if (vpb.loadingProviders) {
        return <VpbSkeleton />;
    }

    // Job 36: no early return when there is no image engine — the saved project always
    // shows. Only MAKING a picture needs an engine (those actions toast NO_IMAGE_ENGINE_MESSAGE).

    return (
        <>
            <div className="vpb-container" style={{ marginRight: assetBrowserOpen ? assetBrowserWidth : 0, transition: 'margin-right 0.2s ease' }}>
                {/* Job 23 (t_aa49eba5, owner 2026-11-01): the Storyboard top bar is not rendered any more —
                    Model + Film live in every scene banner (SceneHeader) and the "not in script" warning
                    rides on the first scene banner. Code + props kept (SHOW_STORYBOARD_TOP_BAR = false). */}
                {SHOW_STORYBOARD_TOP_BAR && <VpbHeader
                    viewSwitch={props.viewSwitch}
                    isLocal={vpb.isLocal}
                    activeProviderName={vpb.activeProvider?.name || 'None'}
                    aspectRatio={effectiveAspectRatio}
                    conceptTitle={conceptTitle}
                    approvedCount={vpb.approvedCount}
                    totalShots={realShotCount}
                    orphanShots={orphanShotCount}
                    providers={vpb.providers}
                    providerOverrideId={vpb.providerOverrideId}
                    modelOverrideId={vpb.modelOverrideId}
                    onProviderOverride={vpb.setProviderOverride}
                    availableAspectRatios={formatOptions.aspectRatios}
                    availableResolutions={formatOptions.resolutions}
                    currentResolution={resolutionOverride || formatOptions.defaultResolution}
                    onAspectChange={(ar) => setAspectRatioOverride(ar)}
                    onResolutionChange={(r) => setResolutionOverride(r)}
                />}




                {/* Batch action toolbar removed per user request */}


                {/* Hidden file input for .storytown import */}
                <input
                    ref={importFileRef}
                    type="file"
                    accept=".storytown,.zip"
                    style={{ display: 'none' }}
                    onChange={handleImportStorytownFile}
                />

                {/* Export progress bar */}
                {vpb.exportProgress && (
                    <div className="vpb-export-progress">
                        <div className="vpb-export-progress-fill" style={{ width: `${vpb.exportProgress.percent}%` }} />
                    </div>
                )}

                {/* Stitched video result */}
                {vpb.stitchedVideoUrl && (
                    <div className="vpb-stitch-result">
                        <video src={vpb.stitchedVideoUrl} controls controlsList="nodownload" className="vpb-stitch-video" />
                        <button
                            className="vpb-btn"
                            onClick={() => {
                                const a = document.createElement('a');
                                a.href = vpb.stitchedVideoUrl!;
                                const slug = conceptTitle.replace(/\s+/g, '_').toLowerCase();
                                a.download = `${slug}_final.mp4`;
                                document.body.appendChild(a);
                                a.click();
                                document.body.removeChild(a);
                            }}
                        >
                            ⬇ Download Final Video
                        </button>
                    </div>
                )}

                {cinePanel && (
                    <CinematographerPanel
                        sceneId={cinePanel.sceneId}
                        sceneNumber={cinePanel.number}
                        heading={projectStoreScenes.find(s => s.id === cinePanel.sceneId)?.heading ?? ''}
                        labelOf={(id, idx) => { const gi = shotList.findIndex(s => s.shotId === id); return gi >= 0 ? (shotLabelMap.get(gi) ?? String(idx + 1)) : String(idx + 1); }}
                        onClose={() => setCinePanel(null)}
                    />
                )}
                {/* Shot Grid — scene-grouped or flat */}
                <div className="vpb-shot-grid" style={{ '--card-zoom': [0.65, 0.84, 1, 1.22, 1.45][cardZoom] } as React.CSSProperties}>
                    {sceneGroups ? (
                        /* ── Scene-grouped view ── */
                        sceneGroups.map((group, gi) => {
                            const isOrphanGroup = group.scene.id === ORPHAN_GROUP_ID;
                            // Orphan group is collapsed by default; real scenes default open.
                            const isCollapsed = group.scene.id in collapsedScenes
                                ? !!collapsedScenes[group.scene.id]
                                : isOrphanGroup;
                            return (
                                <div
                                    className={`vpb-scene-group${group.scene.color ? ' vpb-scene-group--tagged' : ''}${isOrphanGroup ? ' vpb-scene-group--orphans' : ''}`}
                                    key={`scene-${group.scene.id}`}
                                    data-scene-group-id={group.scene.id}
                                    ref={(el) => registerSceneGroupEl(group.scene.id, el)}
                                    style={group.scene.color ? { '--scene-color': group.scene.color } as React.CSSProperties : undefined}
                                >
                                    {isOrphanGroup ? (
                                        <div
                                            className="scene-header vpb-orphan-header"
                                            onClick={() => setCollapsedScenes(prev => ({ ...prev, [group.scene.id]: !isCollapsed }))}
                                            style={{ cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 12px' }}
                                            title={isCollapsed ? 'Expand' : 'Collapse'}
                                        >
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                                <svg
                                                    width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                                                    style={{ transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 0.2s', flexShrink: 0 }}
                                                >
                                                    <polyline points="6 9 12 15 18 9" />
                                                </svg>
                                                <span style={{ fontWeight: 600, opacity: 0.85 }}>{group.scene.location}</span>
                                            </div>
                                            <span style={{ fontSize: '0.75em', opacity: 0.6, paddingLeft: 20 }}>{group.scene.summary}</span>
                                        </div>
                                    ) : (
                                    <SceneHeader
                                        scene={group.scene}
                                        sceneIndex={gi}
                                        notInScriptCount={gi === 0 ? orphanShotCount : undefined}
                                        shotCount={group.shots.length}
                                        collapsed={isCollapsed}
                                        screenplayText={concept?.screenplay}
                                        screenplayLines={conceptScreenplayLines}
                                        onToggleCollapse={() => setCollapsedScenes(prev => ({ ...prev, [group.scene.id]: !isCollapsed }))}
                                        onUpdateScene={(updates) => handleUpdateScene(group.scene.id, updates)}
                                        onRunSceneCinematographer={group.scene.id === '__orphans' ? undefined : () => {
                                            // v1.17: the free cinematographer — proposes, the user ticks (the old
                                            // /api/cinematography AI route was removed in April; it can only fail)
                                            setCinePanel({ sceneId: group.scene.id, number: scriptSceneNumberMap.get(group.scene.id) ?? gi + 1 });
                                        }}
                                        onGenerateScene={() => {
                                            const indices = group.shots.map(s => s.globalIndex);
                                            vpb.generateSceneShots(indices);
                                        }}
                                        onClearScene={async () => {
                                            // Use the unified clear function (same as the AD door)
                                            if (clearSceneWithAskRef.current) {
                                                const result = await clearSceneWithAskRef.current(group.scene.id);
                                                if (!result.ok && result.message !== 'Nothing cleared — you said no.') {
                                                    console.error('Clear scene failed:', result.message);
                                                }
                                            }
                                        }}
                                        isCinematographing={cinematographingSceneId === `scene-${group.shots[0]?.globalIndex}`}
                                        hasSceneImages={group.shots.some(s => {
                                            const st = vpb.shotStateById.get(s.shot.shotId || '');
                                            return !!st?.image?.url;
                                        })}
                                    />
                                    )}
                                    {!isCollapsed && (
                                        <div className="vpb-scene-cards-grid">
                                            {!mountedSceneIds.has(group.scene.id) ? (
                                                /* t_cf997935: scene not yet near the viewport — render lightweight
                                                   placeholders at the real card's footprint so page height/scroll
                                                   position don't jump once the IntersectionObserver mounts the real
                                                   cards. No generation state exists yet for an unmounted scene, so
                                                   there's nothing to lose by deferring. */
                                                group.shots.map(({ globalIndex: i }) => (
                                                    <div key={`shot-placeholder-${i}`} className="vpb-shot-card vpb-shot-card--placeholder" aria-hidden="true" />
                                                ))
                                            ) : (
                                            group.shots.map(({ shot, globalIndex: i }) => {
                                                const state = vpb.shotStateById.get(shot.shotId || '') || { shotIndex: i, shotRowId: shot.shotId, status: 'idle' as const, image: null, error: null, imageHistory: [], activeVersion: -1, framing: 3, angle: 2 };
                                                const vState = vpb.videoStateById.get(shot.shotId || '') || { shotIndex: i, shotRowId: shot.shotId, status: 'idle' as const, videoUrl: null, error: null, durationSeconds: 0 };
                                                const hasSubs = shot.sequence && shot.sequence.length > 0;
                                                return (
                                                    <React.Fragment key={`shot-group-${i}`}>
                                                        {dragOverIndex === i && dragSourceIndex !== null && dragSourceIndex !== i && (
                                                            <div className="vpb-drop-indicator" />
                                                        )}
                                                        <div
                                                            className={`vpb-reorder-target${dragOverIndex === i && dragSourceIndex !== null && dragSourceIndex !== i ? ' vpb-reorder-over' : ''}`}
                                                            onDragOver={(e) => handleDragOver(e, i)}
                                                            onDrop={(e) => handleDrop(e, i)}
                                                        >
                                                            <VpbShotCard
                                                                shot={shot}
                                                                index={i}
                                                                state={state}
                                                                shotLabel={shotLabelMap.get(i) || String(i + 1)}
                                                                vState={vState}
                                                                cssAspect={effectiveCssAspect}
                                                                generatingAll={vpb.generatingAll}
                                                                generatingAllVideos={vpb.generatingAllVideos}
                                                                hasActiveProvider={!!vpb.activeProvider}
                                                                activeProviderName={vpb.activeProvider?.name}
                                                                regenFeedback={vpb.regenFeedback[i] || ''}
                                                                showRegenInput={!!vpb.showRegenInput[i]}
                                                                conceptTitle={conceptTitle}
                                                                onGenerateImage={handleGenerateImage}
                                                                onGenerateVideo={vpb.generateShotVideo}
                                                                onUpdateStatus={vpb.updateShotStatus}
                                                                onUpdateFraming={vpb.updateShotFraming}
                                                                onUpdateAngle={vpb.updateShotAngle}
                                                                onToggleRegenInput={handleToggleRegenInput}
                                                                onRegenFeedbackChange={handleRegenFeedbackChange}
                                                                onOpenLightbox={handleOpenLightbox}
                                                                onUpdateShotStates={vpb.setShotStates}
                                                                onUpdateVideoStates={vpb.setVideoStates}
                                                                onDownloadImage={vpb.downloadImage}
                                                                onDragStart={handleDragStart}
                                                                onDragEnd={handleDragEnd}
                                                                onReorderDrop={handleCardReorderDrop}
                                                                onRemoveShot={handleCardRemoveShot}
                                                                onSplitSequence={handleSplitSequence}
                                                                onUpdateShot={handleUpdateShot}
                                                                pinnedRefs={pinnedRefs}
                                                                onPinAsReference={handlePinAsReference}
                                                                onBreakApart={handleBreakApart}
                                                            />
                                                            {hasSubs && shot.sequence!.map((sub, si) => (
                                                                <VpbSubShotCard
                                                                    key={`sub-${i}-${si}`}
                                                                    sub={sub}
                                                                    parentShotNumber={shotLabelMap.get(i) || String(i + 1)}
                                                                    subIndex={si}
                                                                    cssAspect={effectiveCssAspect}
                                                                    hasActiveProvider={!!vpb.activeProvider}
                                                                    onGenerate={() => handleGenerateSubShot(i, si)}
                                                                    onOpenLightbox={(url) => { vpb.setLightboxUrl(url); vpb.setLightboxShotIndex(i); }}
                                                                    onUpdateGrammar={(grammar) => {
                                                                        const updSeq = shot.sequence!.map((s, idx) =>
                                                                            idx === si ? { ...s, grammarLock: grammar } : s
                                                                        );
                                                                        handleUpdateShot(i, { sequence: updSeq });
                                                                    }}
                                                                    onApprove={() => {
                                                                        const updSeq = shot.sequence!.map((s, idx) =>
                                                                            idx === si ? { ...s, imageStatus: 'approved' as const } : s
                                                                        );
                                                                        handleUpdateShot(i, { sequence: updSeq });
                                                                    }}
                                                                    onRegenerate={() => {
                                                                        if (!vpb.activeProvider) { notifyNoImageEngine(onToast); return; } // Job 36: never wipe the picture first
                                                                        const updSeq = shot.sequence!.map((s, idx) =>
                                                                            idx === si ? { ...s, imageUrl: undefined, imageStatus: 'idle' as const } : s
                                                                        );
                                                                        handleUpdateShot(i, { sequence: updSeq });
                                                                        setTimeout(() => handleGenerateSubShot(i, si), 100);
                                                                    }}
                                                                    onDelete={() => {
                                                                        const remaining = shot.sequence!.filter((_, idx) => idx !== si);
                                                                        handleUpdateShot(i, { sequence: remaining.length > 0 ? remaining : undefined });
                                                                    }}
                                                                />
                                                            ))}
                                                        </div>
                                                        <VpbInsertButton
                                                            atIndex={i + 1}
                                                            neighborBefore={shot}
                                                            neighborAfter={shotList[i + 1]}
                                                            neighborBeforeImageUrl={state.image?.url || null}
                                                            onInsert={handleInsertShot}
                                                        />
                                                    </React.Fragment>
                                                );
                                            })
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    ) : (
                        /* ── Flat view (no scenes) ── */
                        shotList.map((shot, i) => {
                            const state = vpb.shotStateById.get(shot.shotId || '') || { shotIndex: i, shotRowId: shot.shotId, status: 'idle' as const, image: null, error: null, imageHistory: [], activeVersion: -1, framing: 3, angle: 2 };
                            const vState = vpb.videoStateById.get(shot.shotId || '') || { shotIndex: i, shotRowId: shot.shotId, status: 'idle' as const, videoUrl: null, error: null, durationSeconds: 0 };
                            const hasSubs = shot.sequence && shot.sequence.length > 0;
                            return (
                                <React.Fragment key={`shot-group-${i}`}>
                                    {dragOverIndex === i && dragSourceIndex !== null && dragSourceIndex !== i && (
                                        <div className="vpb-drop-indicator" />
                                    )}
                                    <div
                                        className={`vpb-reorder-target${dragOverIndex === i && dragSourceIndex !== null && dragSourceIndex !== i ? ' vpb-reorder-over' : ''}`}
                                        onDragOver={(e) => handleDragOver(e, i)}
                                        onDrop={(e) => handleDrop(e, i)}
                                    >
                                        <VpbShotCard
                                            shot={shot}
                                            index={i}
                                            state={state}
                                            shotLabel={shotLabelMap.get(i) || String(i + 1)}
                                            vState={vState}
                                            cssAspect={effectiveCssAspect}
                                            generatingAll={vpb.generatingAll}
                                            generatingAllVideos={vpb.generatingAllVideos}
                                            hasActiveProvider={!!vpb.activeProvider}
                                            regenFeedback={vpb.regenFeedback[i] || ''}
                                            showRegenInput={!!vpb.showRegenInput[i]}
                                            conceptTitle={conceptTitle}
                                            onGenerateImage={vpb.generateShotImage}
                                            onGenerateVideo={vpb.generateShotVideo}
                                            onUpdateStatus={vpb.updateShotStatus}
                                            onUpdateFraming={vpb.updateShotFraming}
                                            onUpdateAngle={vpb.updateShotAngle}
                                            onToggleRegenInput={handleToggleRegenInput}
                                            onRegenFeedbackChange={handleRegenFeedbackChange}
                                            onOpenLightbox={handleOpenLightbox}
                                            onUpdateShotStates={vpb.setShotStates}
                                            onUpdateVideoStates={vpb.setVideoStates}
                                            onDownloadImage={vpb.downloadImage}
                                            onDragStart={handleDragStart}
                                            onDragEnd={handleDragEnd}
                                            onReorderDrop={handleCardReorderDrop}
                                            onRemoveShot={handleRemoveShot}
                                            onSplitSequence={handleSplitSequence}
                                            onUpdateShot={handleUpdateShot}
                                            pinnedRefs={pinnedRefs}
                                            onPinAsReference={handlePinAsReference}
                                            onBreakApart={handleBreakApart}
                                        />
                                        {hasSubs && shot.sequence!.map((sub, si) => (
                                            <VpbSubShotCard
                                                key={`sub-${i}-${si}`}
                                                sub={sub}
                                                parentShotNumber={shotLabelMap.get(i) || String(i + 1)}
                                                subIndex={si}
                                                cssAspect={effectiveCssAspect}
                                                hasActiveProvider={!!vpb.activeProvider}
                                                onGenerate={() => handleGenerateSubShot(i, si)}
                                                onOpenLightbox={(url) => { vpb.setLightboxUrl(url); vpb.setLightboxShotIndex(i); }}
                                                onUpdateGrammar={(grammar) => {
                                                    const updSeq = shot.sequence!.map((s, idx) =>
                                                        idx === si ? { ...s, grammarLock: grammar } : s
                                                    );
                                                    handleUpdateShot(i, { sequence: updSeq });
                                                }}
                                                onApprove={() => {
                                                    const updSeq = shot.sequence!.map((s, idx) =>
                                                        idx === si ? { ...s, imageStatus: 'approved' as const } : s
                                                    );
                                                    handleUpdateShot(i, { sequence: updSeq });
                                                }}
                                                onRegenerate={() => {
                                                    if (!vpb.activeProvider) { notifyNoImageEngine(onToast); return; } // Job 36: never wipe the picture first
                                                    const updSeq = shot.sequence!.map((s, idx) =>
                                                        idx === si ? { ...s, imageUrl: undefined, imageStatus: 'idle' as const } : s
                                                    );
                                                    handleUpdateShot(i, { sequence: updSeq });
                                                    setTimeout(() => handleGenerateSubShot(i, si), 100);
                                                }}
                                                onDelete={() => {
                                                    const remaining = shot.sequence!.filter((_, idx) => idx !== si);
                                                    handleUpdateShot(i, { sequence: remaining.length > 0 ? remaining : undefined });
                                                }}
                                            />
                                        ))}
                                    </div>
                                    <VpbInsertButton
                                        atIndex={i + 1}
                                        neighborBefore={shot}
                                        neighborAfter={shotList[i + 1]}
                                        neighborBeforeImageUrl={state.image?.url || null}
                                        onInsert={handleInsertShot}
                                    />
                                </React.Fragment>
                            );
                        })
                    )}
                </div>
            </div>

            {/* Delete Shot Confirmation Dialog */}
            <AlertDialog open={pendingDeleteIndex !== null} onOpenChange={(open) => { if (!open) setPendingDeleteIndex(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete Shot {pendingDeleteIndex !== null ? (shotLabelMap.get(pendingDeleteIndex) || pendingDeleteIndex + 1) : ''}?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {pendingDeleteIndex !== null && shotList[pendingDeleteIndex]
                                ? `"${shotList[pendingDeleteIndex].beatLabel}" — Ctrl+Z brings it back.`
                                : 'Ctrl+Z brings it back.'}
                        </AlertDialogDescription>
                        {/* Thumbnail preview so user can see which shot they're deleting */}
                        {pendingDeleteIndex !== null && (() => {
                            const st = vpb.shotStates.find(s => s.shotIndex === pendingDeleteIndex);
                            const previewImg = st && st.activeVersion >= 0 && st.imageHistory?.[st.activeVersion]
                                ? st.imageHistory[st.activeVersion]
                                : st?.image;
                            return previewImg?.url ? (
                                <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0' }}>
                                    <img
                                        src={previewImg.url}
                                        alt={`Shot ${shotLabelMap.get(pendingDeleteIndex!) || pendingDeleteIndex! + 1} preview`}
                                        style={{ width: 160, height: 100, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(248, 113, 113, 0.3)' }}
                                    />
                                </div>
                            ) : null;
                        })()}
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => {
                            if (pendingDeleteIndex !== null) {
                                const beatLabel = shotList[pendingDeleteIndex]?.beatLabel;
                                handleRemoveShot(pendingDeleteIndex);
                                setPendingDeleteIndex(null);
                                if (beatLabel) onToast?.(`Deleted shot "${beatLabel}"`, 'info');
                            }
                        }}>
                            Delete
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            {/* Lightbox — with brush tool for editing + prev/next arrows */}
            {vpb.lightboxUrl && (() => {
                // Job 31: the editor shows THIS shot's own takes (the card picker's list, by shot id), and is keyed
                // by the shot so the ‹ › arrows open the next shot FRESH — never piling other shots' pictures up.
                const lbState = vpb.shotStates.find(s => s.shotIndex === vpb.lightboxShotIndex);
                const lbRowId = lbState?.shotRowId;
                const lbRow = lbRowId ? useProjectStore.getState().project?.shotRows.find(r => r.id === lbRowId) : undefined;
                const lbVersions = shotLightboxVersions(lbState, lbRow?.media, getCachedMediaUrl);
                return (
                <ImageEditLightbox
                    key={lbRowId ?? `shot-${vpb.lightboxShotIndex}`}
                    imageUrl={vpb.lightboxUrl}
                    priorVersions={lbVersions.urls}
                    versionTags={lbVersions.tools}
                    recordedTakes={lbRow ? allTakeRefsForShot(lbRow, useProjectStore.getState().project?.binAssets).length : undefined}
                    label={`Shot ${shotLabelMap.get(vpb.lightboxShotIndex) || vpb.lightboxShotIndex + 1}`}
                    shotActions={lightboxShotActions}
                    onClose={() => vpb.setLightboxUrl(null)}
                    onPrev={() => {
                        // Find previous shot with an image
                        const currentIdx = vpb.lightboxShotIndex;
                        for (let i = currentIdx - 1; i >= 0; i--) {
                            const st = vpb.shotStates.find(s => s.shotIndex === i);
                            const img = st && st.activeVersion >= 0 && st.imageHistory?.[st.activeVersion]
                                ? st.imageHistory[st.activeVersion]
                                : st?.image;
                            if (img?.url) {
                                vpb.setLightboxShotIndex(i);
                                vpb.setLightboxUrl(img.url);
                                return;
                            }
                        }
                    }}
                    onNext={() => {
                        // Find next shot with an image
                        const currentIdx = vpb.lightboxShotIndex;
                        const maxIdx = vpb.shotStates.length;
                        for (let i = currentIdx + 1; i < maxIdx; i++) {
                            const st = vpb.shotStates.find(s => s.shotIndex === i);
                            const img = st && st.activeVersion >= 0 && st.imageHistory?.[st.activeVersion]
                                ? st.imageHistory[st.activeVersion]
                                : st?.image;
                            if (img?.url) {
                                vpb.setLightboxShotIndex(i);
                                vpb.setLightboxUrl(img.url);
                                return;
                            }
                        }
                    }}
                    counter={`${vpb.shotStates.filter(s => s.image?.url).findIndex(s => s.shotIndex === vpb.lightboxShotIndex) + 1} / ${vpb.shotStates.filter(s => s.image?.url).length}`}
                    onImageEdited={async (newUrl, recipe) => {
                        const idx = vpb.lightboxShotIndex;
                        const shotState = vpb.shotStates.find(s => s.shotIndex === idx);
                        const rowId = shotState?.shotRowId;

                        // Picking a kept version in the strip = make THAT take the shot's current one (same as the
                        // card's version picker). Never saves a duplicate take.
                        if (recipe?.isSelection) {
                            vpb.setShotStates((prev) => prev.map((s) => {
                                if (s.shotIndex !== idx) return s;
                                if (s.image?.url === newUrl) return { ...s, activeVersion: -1 };
                                const vi = (s.imageHistory || []).findIndex(h => h.url === newUrl);
                                return vi >= 0 ? { ...s, activeVersion: vi } : s;
                            }));
                            const versions = rowId ? useProjectStore.getState().project?.shotRows.find(r => r.id === rowId)?.media?.imageVersions : undefined;
                            const ref = versions ? findTakeRefByUrl(versions, newUrl, getCachedMediaUrl) : undefined;
                            if (rowId && ref) {
                                try { setShotCurrentTake(rowId, ref); } catch (err) {
                                    onToast?.(`Couldn't make this take current: ${err instanceof Error ? err.message : String(err)}`, 'error');
                                }
                            } else {
                                onToast?.("Showing that version, but couldn't find its saved take to make it the shot's current one.", 'error');
                            }
                            vpb.setLightboxUrl(newUrl);
                            return;
                        }
                        // The take records the tool that made it ("Take C (inpaint)") so the strip can tag it later.
                        const madeWith = (recipe?.recipe as { tool?: unknown } | undefined)?.tool;
                        const how = typeof madeWith === 'string' && madeWith.trim() ? madeWith.trim().toLowerCase() : 'edited';
                        
                        // Save the edited picture to the vault
                        if (rowId) {
                            try {
                                const response = await fetch(newUrl);
                                if (!response.ok) {
                                    throw new Error(`Couldn't save the edited picture (${response.status}).`);
                                }
                                const blob = await response.blob();
                                await saveShotPictureTake(rowId, blob, how);
                            } catch (err) {
                                // Loud error — no silent catch
                                const msg = err instanceof Error ? err.message : 'Failed to save the edited picture.';
                                console.error('[VPB] saveShotPictureTake failed:', msg);
                                onToast?.(msg, 'error');
                            }
                        } else {
                            onToast?.("Couldn't save the edited picture: this shot isn't linked to a storyboard row.", 'error');
                        }
                        
                        vpb.setShotStates((prev) =>
                            prev.map((s) =>
                                s.shotIndex === idx
                                    ? {
                                        ...s,
                                        // Keep the old picture as a version (old takes are KEPT), new one is current.
                                        imageHistory: s.image && s.image.url !== newUrl ? [...(s.imageHistory || []), s.image] : (s.imageHistory || []),
                                        activeVersion: -1,
                                        image: s.image
                                            ? { ...s.image, url: newUrl, timestamp: Date.now() }
                                            : { url: newUrl, promptUsed: '', provider: 'gemini-edit', model: 'gemini-3.1-flash-image-preview', timestamp: Date.now() },
                                    }
                                    : s
                            )
                        );
                        vpb.setLightboxUrl(newUrl);
                    }}
                    onDelete={() => {
                        // Clear the shot's image so it returns to idle
                        const idx = vpb.lightboxShotIndex;
                        vpb.setShotStates((prev) =>
                            prev.map((s) =>
                                s.shotIndex === idx
                                    ? { ...s, status: 'idle' as const, image: null }
                                    : s
                            )
                        );
                        vpb.setLightboxUrl(null);
                    }}
                />
                );
            })()}

            {/* AssetBrowser removed in v0.2 */}
        </>
    );
}
