'use client';

/* Job 15 ingredients — shown? / switchable? BEFORE Job 15 (ShotIngredients adds the missing switches):
   cast+Bible picture yes/✕ remove only · background yes ("Sent:")/no · set no/no · lens picker yes/no (on/off) ·
   lights in Blocking words/no · props chips yes/no · why no/no · script line "In frame" tab yes/no ·
   Composer paragraph yes/no. Now: one "Ingredients" section, click = off/on by id (setShotIngredient). */

import React, { useState, useCallback, useEffect } from 'react';
import { useGenerationState } from '@/hooks/use-generation-state';
import ReactDOM from 'react-dom';
import { ShotCompareOverlay } from './ShotCompareOverlay';
import GenerationProgress from '@/components/shared/GenerationProgress';

import {
    ShotImageState,
    ShotImageStatus,
    ShotVideoState,
    ShotFraming,
    ShotAngle,
} from '@/lib/imageTypes';
import { SubShot } from '@/lib/types';
import type { BibleEntity } from '@/lib/schema';
import { ShotDisplayInput, getShotId, getShotNumber } from '@/lib/shot-display';
import { useI18n } from '@/lib/i18n';
import ShotBottomActions from './ShotBottomActions';
import ShotSequenceControls from './ShotSequenceControls';
import { useBibleCharacters, useBibleLocations, useBibleObjects } from '@/hooks/use-bible-view';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { stillImageHoles } from '@/lib/shot-brief';
import { useOutputTarget } from '@/stores/output-target-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { filmPixels, madeSizeLabel } from '@/lib/image-tools/picture-cell';
import { backfillMediaShapes } from '@/lib/media-shape';
import { useImageEngine } from '@/stores/image-engine-store';
import { SHOT_ASPECTS } from '@/lib/aspect-options';
import { appToast } from '@/hooks/use-app-toast';
import { takeDisplayLabel } from '@/lib/transition-naming';
import ImageEngineSelect from './ImageEngineSelect';
import { placeShots, shotBibleContext, chipSummary, shotCast, shotScriptText, type CharacterShotContext, type ShotCast } from '@/lib/shot-bible-context';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ShotRow } from '@/lib/schema';
import CharacterVersionPopover from './CharacterVersionPopover';
import ShotBlockingWords, { useShotBlocking } from '@/components/coverage/ShotBlockingWords';
import CardFold from './CardFold';
import ShotCardName from './ShotCardName';
import { useMentionMenu } from '@/components/BibleMentions';
import { cardCameraRows, pickCardCamera } from './shot-card-camera';
import ShotIngredients from './ShotIngredients';
import { ShotLineReads } from './ShotLineReads';
import { shotDescriptionState, editShotDescription, writeShotDescription, openStopFix } from '@/lib/shot-description/write';
import { takePrompt, takeModel } from '@/lib/shot-take-prompt';
import { setShotCurrentTake, findTakeRefByUrl, keepShotTake } from '@/lib/shot-picture-edit';
import { getCachedMediaUrl } from '@/lib/media-url-cache';
import { splitCardTakes, type CardTake } from './shot-card-takes';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';

const EMPTY_LINES: ScreenplayLine[] = [];
const EMPTY_ROWS: ShotRow[] = [];
const NO_CAST: ShotCast = { linked: [], fromScript: [], all: [], byCamera: false, inFrame: [], edge: [], offFrame: [] };
const EMPTY_SCENES: Array<{ id: string; heading?: string; order?: number }> = [];
import {
    DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';


interface VpbShotCardProps {
    shot: ShotDisplayInput;
    index: number;
    state: ShotImageState;
    /** Scene-aware label: "1A", "2C", etc. */
    shotLabel: string;
    vState?: ShotVideoState;
    cssAspect: string;
    generatingAll: boolean;
    generatingAllVideos?: boolean;
    hasActiveProvider: boolean;
    /** Name of the active image provider — same choice the storyboard top bar
     *  (VpbHeader providerOverrideId) uses. Display-only here; no new model list. */
    activeProviderName?: string;
    regenFeedback: string;
    showRegenInput: boolean;
    conceptTitle: string;
    onGenerateImage: (shotIndex: number, overridePrompt?: string) => void;
    onGenerateVideo?: (shotIndex: number) => void;
    onUpdateStatus: (shotIndex: number, status: ShotImageStatus) => void;
    onUpdateFraming: (shotIndex: number, framing: ShotFraming) => void;
    onUpdateAngle: (shotIndex: number, angle: ShotAngle) => void;
    onToggleRegenInput: (shotIndex: number) => void;
    onRegenFeedbackChange: (shotIndex: number, value: string) => void;
    onOpenLightbox: (url: string, shotIndex: number) => void;
    onUpdateShotStates: React.Dispatch<React.SetStateAction<ShotImageState[]>>;
    onUpdateVideoStates?: React.Dispatch<React.SetStateAction<ShotVideoState[]>>;
    onDownloadImage: (dataUrl: string, filename: string) => void;
    // Shot management
    // t_cf997935: these three now receive the card's own index as an argument so the
    // callback identity in VisualPromptBuilder can be ONE useCallback shared across
    // every card instead of a fresh inline closure per card per render (which defeated
    // this component's React.memo for the whole grid on every parent re-render).
    onDragStart?: (e: React.DragEvent, index: number) => void;
    onDragEnd?: () => void;
    onReorderDrop?: (fromIndex: number, toIndex: number) => void;
    onRemoveShot?: (index: number) => void;
    // Sequence split
    onSplitSequence?: (shotIndex: number, direction?: string) => Promise<SubShot[] | null>;
    onUpdateShot?: (shotIndex: number, updates: Partial<ShotDisplayInput>) => void;
    // Pin as reference
    pinnedRefs?: Array<{ type: 'location'; label: string; dataUrl: string }>;
    onPinAsReference?: (shotIndex: number) => void;
    // Break apart versions
    onBreakApart?: (shotIndex: number) => void;
}

/** Entity color per the Design System: character orange, location green, prop purple. */
const ENTITY_COLOR: Record<string, string> = {
    character: '#fb923c',
    location: '#34d399',
    object: '#a78bfa',
};

function VpbShotCardInner({
    shot, index: i, state, shotLabel, cssAspect,
    generatingAll, hasActiveProvider,
    onGenerateImage, onUpdateStatus,
    onOpenLightbox, onUpdateShotStates,
    // onDownloadImage / onPinAsReference: still in the props (host passes them) — used by the image editor top bar now (Job 27).
    onDragStart, onDragEnd, onReorderDrop, onRemoveShot,
    onSplitSequence, onUpdateShot,
    pinnedRefs,
    onBreakApart,
}: VpbShotCardProps) {
    const { t } = useI18n();
    const [showVersionPicker, setShowVersionPicker] = useState(false);
    const [isDragOver, setIsDragOver] = useState(false);
    // ─── Shot description state ───
    const [descState, setDescState] = useState<Awaited<ReturnType<typeof shotDescriptionState>> | null>(null);
    const [isEditingDesc, setIsEditingDesc] = useState(false);
    const [descText, setDescText] = useState('');
    const [isWritingDesc, setIsWritingDesc] = useState(false);

    // ─── Bible data for Smart Words + @ mentions + "+ from Bible" chip ───
    const bibleChars = useBibleCharacters();
    const bibleLocs = useBibleLocations();
    const bibleObjs = useBibleObjects();

    // ─── ShotRow (the single source for cast chips + camera pickers + per-shot overrides) ───
    const shotId = getShotId(shot);
    const shotRow = useProjectStore(s => s.project?.shotRows.find(sr => sr.id === shotId));
    const bibleEntities = useProjectStore(s => s.project?.bibleEntities ?? NO_ENTITIES) as BibleEntity[];
    const updateShotRow = useProjectStore(s => s.updateShotRow);

    // ─── Shared top-bar values (Model · Resolution · Aspect) — read-only display here,
    //     EXCEPT aspect, which the shot can override via shotRow.aspectRatioOverride. ───
    const outputResolution = useOutputTarget(s => s.target);
    const outputAspect = useOutputAspect(s => s.aspect);

    // ─── Load shot description state (re-read when an ingredient is switched: the facts change) ───
    const ingredientsOffKey = (shotRow?.ingredientsOff ?? []).join('|');
    useEffect(() => {
        if (!shotId) { setDescState(null); return; }
        shotDescriptionState(shotId).then(setDescState);
    }, [shotId, ingredientsOffKey]);

    // ─── Shot description text (from the shotRow) ───
    const descTextSaved = shotRow?.shotDescription?.text ?? '';
    const descIsStale = descState?.state === 'stale';

    // ─── Handlers for shot description ───
    const handleEditDesc = useCallback(async (text: string) => {
        if (!shotId || !shotRow) return;
        try {
            await editShotDescription(shotId, text);
            setDescText(text);
            // Refresh state after edit
            const refreshed = await shotDescriptionState(shotId);
            setDescState(refreshed);
        } catch (err) {
            appToast.error(`Failed to save description: ${err instanceof Error ? err.message : String(err)}`, 'vpb-shot-card');
        }
    }, [shotId, shotRow]);

    const handleWriteDesc = useCallback(async () => {
        if (!shotId || !shotRow) return;
        setIsWritingDesc(true);
        try {
            const w = await writeShotDescription(shotId);
            if (!w.ok) appToast.error(w.message, 'vpb-shot-card');
            // Refresh state after write
            const refreshed = await shotDescriptionState(shotId);
            setDescState(refreshed);
            // Text will be read from shotRow.shotDescription.text via descTextSaved
        } catch (err) {
            appToast.error(`Failed to write description: ${err instanceof Error ? err.message : String(err)}`, 'vpb-shot-card');
        } finally {
            setIsWritingDesc(false);
        }
    }, [shotId, shotRow]);

    // Job 27: "Extract characters" moved to src/lib/extract-shot-characters.ts (image editor top bar).

    const allAssets = [
        ...bibleChars.map((c: { name: string; imageUrl?: string }) => ({ type: 'character' as const, label: c.name, dataUrl: c.imageUrl || '' })),
        ...bibleChars.flatMap((c: { name: string; looks?: Array<{ id: string; name: string; imageUrl?: string }> }) =>
            (c.looks || []).filter(lk => lk.imageUrl).map(lk => ({
                type: 'character' as const,
                label: `${c.name} · ${lk.name}`,
                displayLabel: `${c.name} · ${lk.name}`,
                dataUrl: lk.imageUrl!,
            }))
        ),
        ...bibleLocs.map((l: { name: string; imageUrl?: string }) => ({ type: 'location' as const, label: l.name, dataUrl: l.imageUrl || '' })),
        ...bibleLocs.flatMap((l: { name: string; angles?: Array<{ label: string; imageUrl?: string }> }) =>
            (l.angles || []).filter(a => a.imageUrl).map(a => ({
                type: 'location' as const,
                label: l.name,
                displayLabel: `${l.name} — ${a.label}`,
                dataUrl: a.imageUrl!,
            }))
        ),
        ...bibleLocs.flatMap((l: { name: string; looks?: Array<{ id: string; name: string; imageUrl?: string }> }) =>
            (l.looks || []).filter(lk => lk.imageUrl).map(lk => ({
                type: 'location' as const,
                label: `${l.name} · ${lk.name}`,
                displayLabel: `${l.name} · ${lk.name}`,
                dataUrl: lk.imageUrl!,
            }))
        ),
        ...bibleObjs.map((o: { name: string; imageUrl?: string }) => ({ type: 'object' as const, label: o.name, dataUrl: o.imageUrl || '' })),
        ...bibleObjs.flatMap((o: { name: string; looks?: Array<{ id: string; name: string; imageUrl?: string }> }) =>
            (o.looks || []).filter(lk => lk.imageUrl).map(lk => ({
                type: 'object' as const,
                label: `${o.name} · ${lk.name}`,
                displayLabel: `${o.name} · ${lk.name}`,
                dataUrl: lk.imageUrl!,
            }))
        ),
        ...(pinnedRefs || []).map(p => ({ type: 'location' as const, label: p.label, dataUrl: p.dataUrl })),
    ];

    const nameInputRef = React.useRef<HTMLInputElement>(null);

    // ─── @ mention list (lives in the description box) — the shared BibleMentions list ───
    const handleMentionSelect = (asset: typeof allAssets[0]) => {
        // Bind entity → ShotRow by id (durable; no blob storage — see house laws).
        const entity = bibleEntities.find(e => e.type !== 'lora' && e.name.toLowerCase() === asset.label.toLowerCase());
        if (entity && shotRow) {
            linkEntityToShotRow(entity);
        }
    };

    /** Link a Bible entity to this ShotRow by id. Loud on failure, never silent. */
    const linkEntityToShotRow = useCallback((entity: BibleEntity) => {
        if (!shotRow) return;
        try {
            const updates: Record<string, unknown> = {};
            if (entity.type === 'character' && !shotRow.characterIds.includes(entity.id)) {
                updates.characterIds = [...shotRow.characterIds, entity.id];
            } else if (entity.type === 'location') {
                updates.locationId = entity.id;
            } else if (entity.type === 'object') {
                updates.propIds = [...(shotRow.propIds || []), entity.id];
            }
            if ((shotRow.castExcludeIds || []).includes(entity.id)) {
                updates.castExcludeIds = (shotRow.castExcludeIds || []).filter(id => id !== entity.id);
            }
            if (Object.keys(updates).length > 0) {
                updateShotRow(shotRow.id, updates);
            }
        } catch (err) {
            appToast.error('Could not link Bible entity to this shot', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    }, [shotRow, updateShotRow]);

    const unlinkEntityFromShotRow = useCallback((entity: BibleEntity) => {
        if (!shotRow) return;
        try {
            // found by the script (not hand-linked) → remember the user took it off this shot
            const handLinked = shotRow.characterIds.includes(entity.id) || shotRow.locationId === entity.id || (shotRow.propIds || []).includes(entity.id);
            if (!handLinked) {
                updateShotRow(shotRow.id, { castExcludeIds: [...new Set([...(shotRow.castExcludeIds || []), entity.id])] });
                return;
            }
            if (entity.type === 'character') {
                updateShotRow(shotRow.id, { characterIds: shotRow.characterIds.filter(id => id !== entity.id) });
            } else if (entity.type === 'location') {
                updateShotRow(shotRow.id, { locationId: undefined });
            } else if (entity.type === 'object') {
                updateShotRow(shotRow.id, { propIds: (shotRow.propIds || []).filter(id => id !== entity.id) });
            }
        } catch (err) {
            appToast.error('Could not unlink Bible entity from this shot', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    }, [shotRow, updateShotRow]);

    // ─── Derived state ───
    const hasImage = !!state.image;
    const isApproved = state.status === 'approved';
    const isGenerating = state.status === 'generating';

    const historyCount = (state.imageHistory || []).length;
    // TAKES RULE: the picker shows visible takes; "Keep selected" hides the rest (never deletes).
    const cardTakes = splitCardTakes(state, shotRow?.media, getCachedMediaUrl);
    const activeVersionIndex = state.activeVersion >= 0 ? state.activeVersion : historyCount;
    const versionLetter = historyCount > 0
        ? String.fromCharCode(65 + activeVersionIndex)
        : '';
    // A/B Compare state
    const [compareMode, setCompareMode] = useState<{ imageA: { url: string; label: string }; imageB: { url: string; label: string } } | null>(null);

    // ─── Finding #23: shared generation state hook ───
    const gen = useGenerationState(isGenerating);
    const { genStartedAt } = gen;

    // ─── The shot name (subjectDescription) — edited inline in the heading (Job 26) ───
    const [localDesc, setLocalDesc] = React.useState(shot.subjectDescription || '');
    const hasFocus = React.useRef(false);
    React.useEffect(() => {
        if (!hasFocus.current) {
            setLocalDesc(shot.subjectDescription || '');
        }
    }, [shot.subjectDescription]);

    const mentionItems = React.useMemo(
        () => allAssets.map((a, idx) => ({ ...a, key: `${a.type}-${a.label}-${idx}`, thumb: a.dataUrl || undefined })),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [bibleChars, bibleLocs, bibleObjs, pinnedRefs],
    );
    const mention = useMentionMenu({ items: mentionItems, value: localDesc, setValue: setLocalDesc, onPick: (a) => handleMentionSelect(a) });

    const handleLocalDescChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setLocalDesc(e.target.value);
        mention.track(e.target);
    };

    // Job 26: the card's "Ask the AD" button is gone (owner: people already ask the AD in chat).
    // The AD's own door — useADConversationStore.focusShot — is untouched.

    const descHoles = React.useMemo(() => stillImageHoles(localDesc), [localDesc]);

    // ─── Handlers ───
    const handleTryAgain = () => {
        if (state.image) {
            onUpdateShotStates((prev) =>
                prev.map((s) =>
                    s.shotIndex === i
                        ? {
                            ...s,
                            imageHistory: [...(s.imageHistory || []), s.image!],
                            activeVersion: -1,
                        }
                        : s
                )
            );
        }
        onGenerateImage(i);
    };

    // Step 4 (owner 2026-11-16, Silvana S18): Generate saves the card's name, then makes the picture from the shot's
    // PACKAGE through the Prompt Composer (the hook's gate). The name box is never sent as the prompt (it was: an
    // "overridePrompt" that skipped the Composer — the old-prompt door), and nothing on the card is wiped.
    const handleCommitAndGenerate = () => {
        commitName();
        onGenerateImage(i);
    };

    const handleRestoreVersion = (versionIndex: number) => {
        // Update the card's local view state
        onUpdateShotStates((prev) =>
            prev.map((s) => (s.shotIndex === i ? { ...s, activeVersion: versionIndex } : s))
        );
        // ALSO update the project shot row's media.imageRef (the AD's source of truth)
        // Problem 2 fix: find the ref by URL IDENTITY, not array position
        const shotId = state.shotRowId ?? shot.id;
        if (shotId) {
            const p = useProjectStore.getState().project;
            const shotRow = p?.shotRows.find((r) => r.id === shotId);
            const clickedUrl = state.imageHistory?.[versionIndex]?.url;
            
            if (shotRow?.media?.imageVersions && clickedUrl) {
                try {
                    // Find the ref whose cached URL matches the clicked URL
                    const takeRef = findTakeRefByUrl(
                        shotRow.media.imageVersions,
                        clickedUrl,
                        getCachedMediaUrl
                    );
                    if (takeRef) {
                        setShotCurrentTake(shotId, takeRef);
                    } else {
                        // No ref found matching this URL - loud error
                        appToast.warning(
                            `Couldn't make this take current for the AD: no matching ref found for this version.`,
                            'vpb-shot-card'
                        );
                    }
                } catch (err) {
                    appToast.warning(
                        `Couldn't make this take current for the AD: ${err instanceof Error ? err.message : String(err)}`,
                        'vpb-shot-card'
                    );
                }
            }
        }
    };

    // ─── TAKES RULE (owner 2026-11-08): Keep selected HIDES the other takes, never deletes ───
    // ONE function, two doors: keepShotTake / setShotCurrentTake (AD setShotTake calls the same one).
    const handleKeepSelected = () => {
        const sid = state.shotRowId ?? shot.id;
        const history = state.imageHistory || [];
        const selectedUrl = state.activeVersion >= 0 && history[state.activeVersion]
            ? history[state.activeVersion].url
            : state.image?.url;
        const row = sid ? useProjectStore.getState().project?.shotRows.find((r) => r.id === sid) : undefined;
        const ref = selectedUrl && row?.media?.imageVersions
            ? findTakeRefByUrl(row.media.imageVersions, selectedUrl, getCachedMediaUrl)
            : undefined;
        if (!sid || !ref) {
            appToast.error("Couldn't keep this take", 'This take is not saved on the shot yet, so nothing was hidden. Try again once it has saved.', 'vpb-shot-card');
            return;
        }
        try {
            const { hidden } = keepShotTake(sid, ref);
            appToast.success('Kept this take', `${hidden.length} older take${hidden.length === 1 ? '' : 's'} hidden, none deleted — Older takes brings them back.`, 'vpb-shot-card');
        } catch (err) {
            appToast.error("Couldn't keep this take", err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    };

    const handleBringBackTake = (take: CardTake) => {
        const sid = state.shotRowId ?? shot.id;
        if (!sid || !take.ref) {
            appToast.error("Couldn't bring this take back", 'No saved take matches this picture.', 'vpb-shot-card');
            return;
        }
        try {
            setShotCurrentTake(sid, take.ref);
        } catch (err) {
            appToast.error("Couldn't bring this take back", err instanceof Error ? err.message : String(err), 'vpb-shot-card');
            return;
        }
        onUpdateShotStates((prev) =>
            prev.map((s) => (s.shotIndex === i ? { ...s, activeVersion: take.versionIndex } : s))
        );
    };

    const handleShowCurrentVersion = () => {
        onUpdateShotStates((prev) =>
            prev.map((s) => (s.shotIndex === i ? { ...s, activeVersion: -1 } : s))
        );
        // ALSO update the project shot row's media.imageRef for the current image
        // so going back to "current" resets the AD's take too
        const shotId = state.shotRowId ?? shot.id;
        if (shotId && state.image?.url) {
            const p = useProjectStore.getState().project;
            const shotRow = p?.shotRows.find((r) => r.id === shotId);
            if (shotRow?.media?.imageVersions) {
                try {
                    const takeRef = findTakeRefByUrl(
                        shotRow.media.imageVersions,
                        state.image.url,
                        getCachedMediaUrl
                    );
                    if (takeRef) {
                        setShotCurrentTake(shotId, takeRef);
                    }
                    // If no ref found, silently accept - current image may be a fresh generation not yet saved
                } catch (err) {
                    // Loud (house law): otherwise the AD edits a different take than the one on screen.
                    appToast.warning(
                        `Couldn't make this take current for the AD: ${err instanceof Error ? err.message : String(err)}`,
                        'vpb-shot-card'
                    );
                }
            }
        }
    };

    // ─── Bible asset drop handlers ───
    const handleAssetDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        const types = Array.from(e.dataTransfer.types);
        if (types.indexOf('application/x-bible-asset') >= 0) {
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'copy';
            if (!isDragOver) setIsDragOver(true);
        }
    };
    const handleAssetDragLeave = (e: React.DragEvent) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDragOver(false);
    };
    const handleAssetDrop = (e: React.DragEvent) => {
        e.preventDefault();
        const types = Array.from(e.dataTransfer.types);
        if (types.indexOf('application/x-bible-asset') < 0) {
            const fromRaw = e.dataTransfer.getData('text/plain');
            const fromIndex = parseInt(fromRaw, 10);
            if (!isNaN(fromIndex) && fromIndex !== i && onReorderDrop) {
                onReorderDrop(fromIndex, i);
            }
            return;
        }
        e.stopPropagation();
        setIsDragOver(false);
        try {
            const raw = e.dataTransfer.getData('application/x-bible-asset');
            if (!raw) return;
            const asset = JSON.parse(raw) as { type: string; label: string; dataUrl: string };
            const entity = bibleEntities.find(e2 => e2.type !== 'lora' && e2.name.toLowerCase() === asset.label.toLowerCase());
            if (entity) {
                linkEntityToShotRow(entity);
            } else {
                appToast.warning(`"${asset.label}" isn't a known Bible entity — drop skipped`, 'vpb-shot-card');
            }
        } catch (err) {
            appToast.error('Could not attach dropped Bible asset', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    };

    // ─── Cast chips: who/what is in the shot. The SCRIPT proposes (names in the lines the shot
    //     covers, @mentions in its text) and the user decides (hand links, ✕ removals) — Axon v1.16,
    //     shotCast() in src/lib/shot-bible-context.ts. Characters first, then the place, then props. ───
    const screenplayLines = useScreenplayStore(s => s.document?.lines) ?? EMPTY_LINES;
    const allShotRows = useProjectStore(s => s.project?.shotRows) ?? EMPTY_ROWS;
    const projectScenes = useProjectStore(s => s.project?.scenes) ?? EMPTY_SCENES;
    const projectCoverage = useProjectStore(s => s.project?.coverage);
    const cast = React.useMemo(
        // t_f7da2c22: chips = the same in-frame cast the picture sends (the camera decides, names are the fallback)
        () => shotRow ? shotCast(shotRow, screenplayLines, bibleEntities, { coverage: projectCoverage, scenes: projectScenes, shotRows: allShotRows }) : NO_CAST,
        [shotRow, screenplayLines, bibleEntities, projectCoverage, projectScenes, allShotRows],
    );
    const TYPE_ORDER: Record<string, number> = { character: 0, location: 1, object: 2 };
    const castEntities: BibleEntity[] = cast.all
        .map(id => bibleEntities.find(e => e.id === id))
        .filter((e): e is BibleEntity => !!e && e.type in TYPE_ORDER)
        .sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type]);
    const unlinkedEntities = bibleEntities.filter(e => !castEntities.some(c => c.id === e.id) && (e.type === 'character' || e.type === 'location' || e.type === 'object'));

    // ─── Camera row: Size · Angle · Lens = the Coverage camera (Job 26): same rows, same setShotCamera ───
    const cameraPicks = React.useMemo(
        () => cardCameraRows(shotRow),
        [shotRow?.shotFraming, shotRow?.cameraAngle, shotRow?.focalLength], // eslint-disable-line react-hooks/exhaustive-deps
    );

    // ─── Job 26 folds: Blocking + Sent/Not sent read ONCE (the render's own calls) ───
    const blockingRead = useShotBlocking(shotId);
    const blockingOk = blockingRead && !('error' in blockingRead) ? blockingRead : null;
    const hasBlockingText = !!blockingRead && ('error' in blockingRead || !!blockingRead.text);
    const hasSentLines = !!blockingOk && !!(blockingOk.sent || blockingOk.stale || blockingOk.notSent);
    const blockingWarning = blockingRead && 'error' in blockingRead ? "Blocking can't be read" : null;
    const sentWarning = blockingOk?.stale ? `Not sent: ${blockingOk.stale}`
        : blockingOk?.notSent ? `Not sent: ${blockingOk.notSent.replace(/^Coverage:\s*/, '')}` : null;
    const ingredientsOff = shotRow?.ingredientsOff?.length ?? 0;
    const hasDescription = !!descState && descState.state !== 'blocked';

    // ─── Settings line: Model · Resolution · Aspect — shared top-bar values; aspect can
    //     be overridden per-shot via shotRow.aspectRatioOverride (orange dot + clear). ───
    const hasAspectOverride = !!shotRow?.aspectRatioOverride;
    const displayAspect = shotRow?.aspectRatioOverride || outputAspect || '16:9';
    // Step 4b (owner law: REAL pixels, never "1080p"): the size the picked engine makes at this shot's shape — the
    // same pixels the confirm shows (filmPixels → sendPixels). Re-read when the picture engine changes.
    const pictureEngineId = useImageEngine(s => s.byCapability['text-to-image']);
    const plannedLabel = React.useMemo(() => filmPixels(outputResolution, displayAspect), [outputResolution, displayAspect, pictureEngineId]);
    // KR3-9: the selected picture's REAL pixels once it is made; the planned size only before ("will make …").
    const pictureKey = shotRow?.media?.imageRef;
    const madeShape = useProjectStore(s => (pictureKey ? s.project?.mediaShapes?.[pictureKey] : undefined));
    React.useEffect(() => { if (pictureKey && !madeShape) void backfillMediaShapes([pictureKey]); }, [pictureKey, madeShape]);
    const resolutionLabel = pictureKey ? madeSizeLabel([madeShape], plannedLabel, false) : madeSizeLabel([], plannedLabel, true);

    // ─── Bible → shot context (Axon's bridge, src/lib/shot-bible-context.ts) — which
    //     scene/montage slot this shot sits in, the Bible's paragraph + worn look for
    //     each linked character, and the reference images/prompt lines generation uses. ───
    const shotPlace = React.useMemo(
        () => placeShots(allShotRows, screenplayLines, projectScenes).get(shotId) ?? {},
        [allShotRows, screenplayLines, projectScenes, shotId],
    );
    const projectId = useProjectStore(s => s.project?.id);
    const bibleCtx = React.useMemo(
        () => shotRow ? shotBibleContext(shotRow, shotPlace, bibleEntities, cast.all, projectId) : null,
        [shotRow, shotPlace, bibleEntities, cast.all, projectId],
    );
    const bibleCharByEntityId = React.useMemo(() => {
        const m = new Map<string, CharacterShotContext>();
        bibleCtx?.characters.forEach(c => m.set(c.entityId, c));
        return m;
    }, [bibleCtx]);

    // ─── v1.19 Character pill → "which version" + "pictures sent" popover ───
    const [openCharPopover, setOpenCharPopover] = useState<{ entityId: string; rect: { left: number; bottom: number } } | null>(null);
    const sceneLabelForPopover = bibleCtx?.sceneKey ? `Sc.${bibleCtx.sceneKey.slice(2)}` : undefined;

    // ─── v1.19 "Used for the picture" tab — compares the description box against the
    //     script's OWN words for this shot right now (shotScriptText, shot-bible-context.ts). ───
    const scriptTextNow = React.useMemo(() => shotRow ? shotScriptText(shotRow, screenplayLines) : '', [shotRow, screenplayLines]);
    // Headdev: a description that differs from the script is NORMAL (you or the AD wrote it for the picture).
    // The notice is only for "the script moved on since this description was written": descKeptFor holds the
    // script text at the last time the description was saved/kept. No baseline (older shots) → no alarm.
    const descMatchesScript = !scriptTextNow || scriptTextNow.trim() === (shotRow?.subjectDescription || '').trim();
    const showScriptChangedNotice = !!scriptTextNow && !descMatchesScript
        && shotRow?.descKeptFor !== undefined && shotRow.descKeptFor !== scriptTextNow;
    /** remember which script text this description was written against */
    const stampDesc = () => { if (shotRow && scriptTextNow !== shotRow.descKeptFor) updateShotRow(shotRow.id, { descKeptFor: scriptTextNow }); };

    /** Job 26: the heading name saves exactly like the old "In frame" box did. */
    const commitName = () => {
        if (localDesc && localDesc !== (shot.subjectDescription || '')) {
            onUpdateShot?.(i, { subjectDescription: localDesc });
            stampDesc();
        }
        hasFocus.current = false;
        setTimeout(() => mention.close(), 150);
    };

    const handleUpdateFromScript = () => {
        if (!shotRow || !scriptTextNow) return;
        try {
            setLocalDesc(scriptTextNow);
            onUpdateShot?.(i, { subjectDescription: scriptTextNow });
            updateShotRow(shotRow.id, { descKeptFor: scriptTextNow });
        } catch (err) {
            appToast.error("Could not update this shot's In frame text from the script", err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    };
    const handleKeepDesc = () => {
        if (!shotRow) return;
        try {
            updateShotRow(shotRow.id, { descKeptFor: scriptTextNow });
        } catch (err) {
            appToast.error('Could not dismiss the script-changed notice', err instanceof Error ? err.message : String(err), 'vpb-shot-card');
        }
    };

    return (
        <>
        {/* Compare overlay — portal to body */}
        {compareMode && typeof window !== 'undefined' && ReactDOM.createPortal(
            <ShotCompareOverlay
                imageA={compareMode.imageA}
                imageB={compareMode.imageB}
                shotNumber={getShotNumber(shot)}
                onClose={() => setCompareMode(null)}
            />,
            document.body
        )}
        {/* @ mention list — the shared BibleMentions list (portal to body) */}
        {mention.menu}
        <div
            className={`vpb-shot-card vpb-shot-${state.status}${isDragOver ? ' vpb-shot-drop-target' : ''}`}
            draggable={!!onDragStart}
            onDragStart={onDragStart ? (e) => onDragStart(e, i) : undefined}
            onDragEnd={onDragEnd}
            onDragOver={handleAssetDragOver}
            onDragLeave={handleAssetDragLeave}
            onDrop={handleAssetDrop}
            style={{
                '--card-i': i,
                // v1.19.3 fade-in order = place in its scene, from the label's letter (1A → 0, 1B → 1 …)
                '--card-pos': Math.max(0, ((shotLabel || '').match(/[A-Z]$/i)?.[0]?.toUpperCase().charCodeAt(0) ?? 65) - 65),
            } as React.CSSProperties}
        >
            {/* ─── Header: Drag Handle + Shot # + Version + Remove ─── */}
            <div className="vpb-shot-header">
                <div className="vpb-shot-header-left" style={{ minWidth: 0, flex: 1 }}>
                    {onDragStart && (
                        <span className="vpb-drag-handle" title="Drag to reorder">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" opacity="0.4">
                                <circle cx="8" cy="4" r="2" /><circle cx="16" cy="4" r="2" />
                                <circle cx="8" cy="12" r="2" /><circle cx="16" cy="12" r="2" />
                                <circle cx="8" cy="20" r="2" /><circle cx="16" cy="20" r="2" />
                            </svg>
                        </span>
                    )}
                    <span className="vpb-shot-number" style={{ fontVariantNumeric: 'tabular-nums' }}>{shotLabel}</span>
                    {/* Job 26: the shot name lives in the heading (was the "In frame" box under the picture) */}
                    <ShotCardName
                        value={localDesc}
                        inputRef={nameInputRef}
                        onChange={(e) => { hasFocus.current = true; handleLocalDescChange(e); }}
                        onCommit={commitName}
                        onCancel={() => { setLocalDesc(shot.subjectDescription || ''); mention.close(); hasFocus.current = false; }}
                        onKeyDown={(e) => {
                            if (mention.onKeyDown(e)) return;
                            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                e.preventDefault();
                                if ((localDesc || shot.subjectDescription || '').trim()) handleCommitAndGenerate();
                            }
                        }}
                    />
                    {versionLetter && (
                        <span
                            className="vpb-version-badge"
                            onClick={() => setShowVersionPicker(!showVersionPicker)}
                            title="Browse previous versions"
                        >
                            {takeDisplayLabel(activeVersionIndex)}
                        </span>
                    )}
                </div>
                <div className="vpb-shot-header-right">
                    {onRemoveShot && (
                        <button
                            className="vpb-shot-remove-btn"
                            onClick={(e) => { e.stopPropagation(); onRemoveShot(i); }}
                            title="Remove this shot"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                        </button>
                    )}
                </div>
            </div>

            {/* ─── Cast chips — who/what the Bible linked into this shot, by id ─── */}
            <div className="vpb-shot-cast">
                {castEntities.map((entity) => {
                    const color = ENTITY_COLOR[entity.type] || '#8a8a92';
                    // Bible worn-look dot + tooltip (D): only characters carry a wardrobe/makeup
                    // look here; locations/props show the plain chip.
                    const bc = entity.type === 'character' ? bibleCharByEntityId.get(entity.id) : undefined;
                    const lookColor = bc?.looks[0]?.color;
                    const fromScript = !cast.linked.includes(entity.id);
                    const chipTitle = (bc ? chipSummary(bc, bibleCtx!) : entity.name) + (fromScript ? (cast.byCamera && entity.type === 'character' ? ' · in frame (the camera sees them)' : ' · found in the script') : '');
                    // v1.19: characters only (bc is set) get the "which version" popover.
                    const hasOwnChoice = !!bc && (bc.lookOverride || bc.refsCustom);
                    return (
                        <span key={entity.id} className="vpb-cast-chip" style={{ '--chip-color': color } as React.CSSProperties} title={chipTitle}>
                            {bc ? (
                                <button
                                    className="vpb-cast-chip-clickable"
                                    data-cvp-trigger
                                    onClick={(e) => {
                                        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                                        setOpenCharPopover((cur) => cur?.entityId === entity.id ? null : { entityId: entity.id, rect: { left: r.left, bottom: r.bottom } });
                                    }}
                                    title={chipTitle}
                                >
                                    {entity.imageUrl
                                        ? <img src={entity.imageUrl} alt={entity.name} className="vpb-cast-chip-img" />
                                        : <span className="vpb-cast-chip-img vpb-cast-chip-img--empty" style={{ color }} />}
                                    {lookColor && (
                                        <span
                                            className="vpb-cast-chip-dot"
                                            style={{ width: 7, height: 7, borderRadius: '50%', background: lookColor, flex: '0 0 auto', display: 'inline-block' }}
                                        />
                                    )}
                                    <span className="vpb-cast-chip-label" style={{ color }}>{entity.name}</span>
                                    {hasOwnChoice && <span className="vpb-cast-chip-own" title="This shot overrides the scene's default" />}
                                </button>
                            ) : (
                                <>
                                    {entity.imageUrl
                                        ? <img src={entity.imageUrl} alt={entity.name} className="vpb-cast-chip-img" />
                                        : <span className="vpb-cast-chip-img vpb-cast-chip-img--empty" style={{ color }} />}
                                    <span className="vpb-cast-chip-label" style={{ color }}>{entity.name}</span>
                                </>
                            )}
                            <button
                                className="vpb-cast-chip-remove"
                                title={fromScript ? `Take ${entity.name} off this shot (the script mentions them; this keeps them off)` : `Unlink ${entity.name} from this shot`}
                                onClick={() => unlinkEntityFromShotRow(entity)}
                            >✕</button>
                            {bc && openCharPopover?.entityId === entity.id && shotRow && typeof window !== 'undefined' && ReactDOM.createPortal(
                                <CharacterVersionPopover
                                    character={bc}
                                    shotRow={shotRow}
                                    shotLabel={shotLabel}
                                    sceneLabel={sceneLabelForPopover}
                                    anchorRect={openCharPopover.rect}
                                    onUpdateShotRow={updateShotRow}
                                    onClose={() => setOpenCharPopover(null)}
                                    faceUrl={entity.imageUrl}
                                />,
                                document.body
                            )}
                        </span>
                    );
                })}
                {/* Bible notes (D): one small ⓘ on the chip row when the Bible has something
                    honest to say about this shot (unresolved scene link, montage fallback, …). */}
                {!!bibleCtx?.notes.length && (
                    <span
                        className="vpb-cast-notes-indicator"
                        title={bibleCtx.notes.join(' ')}
                        style={{ opacity: 0.55, fontSize: 12, marginLeft: 2, cursor: 'help' }}
                    >ⓘ</span>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <button className="vpb-cast-add-chip" title="Link an existing Bible character, location or prop">+ from Bible</button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="st-ctx">
                        {unlinkedEntities.length === 0 && (
                            <DropdownMenuLabel>No other Bible entities yet</DropdownMenuLabel>
                        )}
                        {(['character', 'location', 'object'] as const).map((type, idx) => {
                            const entities = unlinkedEntities.filter(e => e.type === type);
                            if (entities.length === 0) return null;
                            return (
                                <React.Fragment key={type}>
                                    {idx > 0 && <DropdownMenuSeparator className="st-ctx-sep" />}
                                    <DropdownMenuLabel style={{ color: ENTITY_COLOR[type] }}>
                                        {type === 'object' ? 'Props' : type === 'character' ? 'Characters' : 'Locations'}
                                    </DropdownMenuLabel>
                                    {entities.map(entity => (
                                        <DropdownMenuItem key={entity.id} className="st-ctx-item" onSelect={() => linkEntityToShotRow(entity)}>
                                            {entity.imageUrl && <img src={entity.imageUrl} alt="" style={{ width: 18, height: 18, borderRadius: 3, objectFit: 'cover', marginRight: 6 }} />}
                                            {entity.name}
                                        </DropdownMenuItem>
                                    ))}
                                </React.Fragment>
                            );
                        })}
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            {/* Version thumbnails — shown when the badge is clicked */}
            {
                historyCount > 0 && showVersionPicker && (
                    <div className="vpb-version-picker">
                        {cardTakes.visible.map((t) => (
                            <button
                                key={t.ref ?? t.url}
                                className={`vpb-version-thumb ${state.activeVersion === t.versionIndex ? 'active' : ''}`}
                                onClick={() => (t.versionIndex >= 0 ? handleRestoreVersion(t.versionIndex) : handleShowCurrentVersion())}
                                title={t.versionIndex >= 0 ? `View version ${takeDisplayLabel(t.labelIndex)}` : 'View current version'}
                            >
                                <img src={t.url} alt={t.versionIndex >= 0 ? `Version ${takeDisplayLabel(t.labelIndex)}` : 'Current version'} />
                                <span>{takeDisplayLabel(t.labelIndex)}</span>
                            </button>
                        ))}
                        <button
                            className="vpb-version-clear"
                            title="Keep the selected take and hide the others — nothing is deleted; Older takes brings them back"
                            onClick={handleKeepSelected}
                        >
                            Keep selected
                        </button>
                        {onBreakApart && historyCount >= 1 && (
                            <button
                                onClick={() => onBreakApart(i)}
                                title="Split each version into its own shot card"
                                style={{ alignSelf: 'center', marginLeft: 2, padding: '4px 8px', fontSize: 11, opacity: 0.6, background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 4, cursor: 'pointer', color: 'inherit', whiteSpace: 'nowrap' }}
                            >
                                ✂️ Break apart
                            </button>
                        )}
                        {historyCount >= 1 && state.image && (
                            <button
                                className="vpb-version-compare-btn"
                                onClick={() => {
                                    const history = state.imageHistory || [];
                                    const selectedIdx = state.activeVersion >= 0 ? state.activeVersion : history.length - 1;
                                    const selectedImg = history[selectedIdx];
                                    if (selectedImg && state.image) {
                                        setCompareMode({
                                            imageA: { url: selectedImg.url, label: `Version ${takeDisplayLabel(selectedIdx)}` },
                                            imageB: { url: state.image.url, label: `Current (${takeDisplayLabel(historyCount)})` },
                                        });
                                    }
                                }}
                                title="Side-by-side compare selected vs. current"
                            >
                                ⚖️ Compare
                            </button>
                        )}
                    </div>
                )
            }

            {/* TAKES RULE: takes hidden by "Keep selected" — never deleted; one click makes one current again */}
            {cardTakes.hidden.length > 0 && (
                <Collapsible className="vpb-older-takes">
                    <CollapsibleTrigger className="vpb-older-takes-toggle" title="Takes hidden by Keep selected — click one to make it current">
                        Older takes ({cardTakes.hidden.length})
                    </CollapsibleTrigger>
                    <CollapsibleContent className="vpb-older-takes-list">
                        {cardTakes.hidden.map((t) => (
                            <button
                                key={t.ref ?? t.url}
                                className="vpb-version-thumb"
                                onClick={() => handleBringBackTake(t)}
                                title={`Make take ${takeDisplayLabel(t.labelIndex)} current`}
                            >
                                <img src={t.url} alt={`Older take ${takeDisplayLabel(t.labelIndex)}`} />
                                <span>{takeDisplayLabel(t.labelIndex)}</span>
                            </button>
                        ))}
                    </CollapsibleContent>
                </Collapsible>
            )}

            {/* Reference image thumbnails (if any uploaded via @mention) */}
            {
                (state.referenceImages || []).length > 0 && (
                    <div className="vpb-ref-strip">
                        {state.referenceImages!.map((ref, ri) => (
                            <div key={ri} className="vpb-ref-chip">
                                {ref.dataUrl
                                    ? <img src={ref.dataUrl} alt={ref.label} className="vpb-ref-chip-img" />
                                    : <span className="vpb-ref-chip-img" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.06)', fontSize: 13 }}>👤</span>}
                                <button
                                    className="vpb-ref-chip-remove"
                                    onClick={() => {
                                        onUpdateShotStates((prev) =>
                                            prev.map((s) =>
                                                s.shotIndex === i
                                                    ? { ...s, referenceImages: s.referenceImages?.filter((_, idx) => idx !== ri) }
                                                    : s
                                            )
                                        );
                                    }}
                                >✕</button>
                            </div>
                        ))}
                    </div>
                )
            }

            {/* ─── Image Area ─── */}
            {(() => {
                const history = state.imageHistory || [];
                const displayImage = state.activeVersion >= 0 && history[state.activeVersion]
                    ? history[state.activeVersion]
                    : state.image;
                return (
                    <div className="vpb-shot-image-area" style={{ '--shot-aspect': cssAspect } as React.CSSProperties}
                        onClick={() => { if (displayImage && !isGenerating) onOpenLightbox(displayImage.url, i); }}
                    >
                        {isGenerating && (
                            <GenerationProgress
                                status="running"
                                targetId={shotRow?.id ?? state.shotRowId}
                                startedAt={genStartedAt ?? undefined}
                                accentColor="#5eead4"
                            />
                        )}
                        {!isGenerating && generatingAll && !hasImage && !isApproved && (
                            <GenerationProgress
                                status="queued"
                                statusText="waits for the shots before it (Generate all)"
                                accentColor="#5eead4"
                            />
                        )}
                        {displayImage && !isGenerating && (
                            <>
                                <img
                                    src={displayImage.url}
                                    alt={`Shot ${shotLabel}`}
                                    className="vpb-shot-image"
                                    title="Click to view full size"
                                />
                                {/* Job 27: Download · Pin as reference · Extract characters live in the image editor
                                    top bar now (click the picture) — not on the picture. Same functions. */}
                            </>
                        )}
                        {!displayImage && !isGenerating && (
                            <div className="vpb-shot-placeholder">
                                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3">
                                    <rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" />
                                </svg>
                            </div>
                        )}
                        {isApproved && (
                            <span className="vpb-img-status-badge vpb-img-status-approved">✓</span>
                        )}
                    </div>
                );
            })()}

            {/* ─── Job 26: under the picture — script notice + holes (short), then the folded sections ─── */}
            <div className="vpb-desc-wrap" style={{ position: 'relative', padding: '6px 12px 4px' }}>
                {/* v1.19 "Script changed" notice — the name (shotRow.subjectDescription) no longer matches the script's
                    own words for this shot (shotScriptText); Update/Keep. Only shown when it applies. */}
                {shotRow && showScriptChangedNotice && (
                    <div className="vpb-desc-tab">
                        <span>Script changed</span>
                        <button className="vpb-desc-tab-link" onClick={handleUpdateFromScript}>Update</button>
                        <button className="vpb-desc-tab-link" onClick={handleKeepDesc}>Keep</button>
                    </div>
                )}
                {descHoles.length > 0 && (
                    <div
                        title="A storyboard frame is one frozen moment. Ask the AD in chat to turn these into something visible."
                        style={{ marginTop: 2, fontSize: 11, color: '#e8a84c', opacity: 0.85, cursor: 'default' }}
                    >
                        Can&apos;t show in a still: {descHoles.join(', ')}
                    </div>
                )}
                {/* STEP 7 (Coverage): the blocking words this picture is sent with, word for word */}
                {hasBlockingText && (
                    <CardFold
                        foldKey={`${shotId}:blocking`}
                        title={hasDescription ? 'Blocking (facts for the description)' : 'Blocking (sent to the image model)'}
                        warning={blockingWarning}
                    >
                        <ShotBlockingWords shotId={shotId} hasDescription={hasDescription} part="blocking" read={blockingRead} />
                    </CardFold>
                )}
                {hasSentLines && (
                    <CardFold foldKey={`${shotId}:sent`} title="Sent / Not sent" warning={sentWarning}>
                        <ShotBlockingWords shotId={shotId} part="sent" read={blockingRead} />
                    </CardFold>
                )}
                {/* S24: a ▶ per selected line read of the dialogue this shot covers (play only) */}
                {shotId && <ShotLineReads shotId={shotId} />}
                {/* Job 15: every ingredient, plain text; a click switches it off/on (same function as the AD tool) */}
                {shotId && shotRow && (
                    <CardFold foldKey={`${shotId}:ingredients`} title={`Ingredients${ingredientsOff ? ` · ${ingredientsOff} off` : ''}`}>
                        <ShotIngredients shotId={shotId} bare />
                    </CardFold>
                )}
                {/* ─── Prompt Composer paragraph (sent to the image model) ─── */}
                {descState && descState.state !== 'blocked' && (
                    <CardFold
                        foldKey={`${shotId}:composer`}
                        title="Prompt Composer (sent to the image model)"
                        warning={descIsStale ? 'out of date — run it again' : null}
                    >
                        <div style={{ fontSize: 11, lineHeight: 1.45 }}>
                            {descIsStale && (
                                <div style={{ color: '#e8a84c', marginBottom: 6 }}>The Prompt Composer paragraph is out of date: run it again.</div>
                            )}
                            {isEditingDesc ? (
                                <textarea
                                    value={descText}
                                    onChange={(e) => setDescText(e.target.value)}
                                    onBlur={() => { setIsEditingDesc(false); handleEditDesc(descText); }}
                                    autoFocus
                                    style={{ width: '100%', minHeight: 60, fontSize: 11, padding: 6, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 4, color: '#fff', resize: 'vertical' }}
                                />
                            ) : (
                                <div
                                    onClick={() => { setDescText(descTextSaved); setIsEditingDesc(true); }}
                                    style={{ cursor: 'text', padding: 6, background: 'rgba(255,255,255,0.03)', borderRadius: 4, minHeight: 40 }}
                                    title="Click to edit"
                                >
                                    {descTextSaved || <em style={{ opacity: 0.5 }}>No description text</em>}
                                </div>
                            )}
                        </div>
                    </CardFold>
                )}
                {/* Step 4: the package is missing something → the plain stop (+ its fix); else the Composer button */}
                {descState?.state === 'blocked' && (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#e8a84c' }}>
                        {descState.reason}
                        {descState.fix && (
                            <button onClick={() => openStopFix(descState.fix!)} style={{ marginLeft: 6, fontSize: 11, background: 'transparent', border: '1px solid rgba(255,200,100,0.3)', borderRadius: 4, padding: '1px 8px', cursor: 'pointer', color: '#e8a84c' }}>
                                {descState.fix.label}
                            </button>
                        )}
                    </div>
                )}
                {descState && (descState.state === 'missing' || descState.state === 'stale') && (
                    <div style={{ marginTop: 6, fontSize: 11 }}>
                        <button
                            onClick={handleWriteDesc}
                            disabled={isWritingDesc || !shotRow}
                            style={{ fontSize: 11, background: 'transparent', border: '1px solid rgba(255,200,100,0.3)', borderRadius: 4, padding: '2px 10px', cursor: shotRow && !isWritingDesc ? 'pointer' : 'not-allowed', color: '#e8a84c', opacity: shotRow && !isWritingDesc ? 1 : 0.5 }}
                            title={shotRow ? "Run the Prompt Composer now (Generate runs it too) — it's the last step before the picture." : "No shot row to write a description for"}
                        >
                            {isWritingDesc ? 'Writing…' : 'Prompt Composer'}
                        </button>
                    </div>
                )}
                {/* Prompt sent with the current take */}
                {shotRow?.media && shotRow.media.imageRef && (() => {
                    // t_88288b47: the model the RESPONSE says answered (not the one asked for).
                    const tm = takeModel(shotRow.media, shotRow.media.imageRef);
                    return (
                        <CardFold foldKey={`${shotId}:prompt-sent`} title="Prompt sent" warning={tm?.warning || null}>
                            <div style={{ fontSize: 11, lineHeight: 1.4 }}>
                                <div style={{ whiteSpace: 'pre-wrap' }}>
                                    {takePrompt(shotRow.media, shotRow.media.imageRef) || <em style={{ opacity: 0.5 }}>not saved for this take</em>}
                                </div>
                                {tm?.answered && <div style={{ marginTop: 4, opacity: 0.7 }}>Model that answered: {tm.answered}</div>}
                                {tm?.warning && <div style={{ marginTop: 2, color: '#e8a84c' }}>{tm.warning}</div>}
                            </div>
                        </CardFold>
                    );
                })()}
            </div>

            {/* ─── Camera row: Size · Angle · Lens = the Coverage camera (Job 26) — the SAME ShotRow fields and the
                SAME action (setShotCamera) as Coverage's camera card: a change here moves the Coverage camera ─── */}
            <div className="vpb-camera-row">
                {cameraPicks.map(row => (
                    <DropdownMenu key={row.id}>
                        <DropdownMenuTrigger asChild>
                            <button className="vpb-camera-pick" data-camera-pick={row.id}>
                                <span className="vpb-camera-pick-label">{row.label}</span>
                                <span className="vpb-camera-pick-value">{row.valueLabel}</span>
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="st-ctx">
                            {row.choices.map(opt => (
                                <DropdownMenuItem key={opt.value} className="st-ctx-item" onSelect={() => pickCardCamera(shotRow?.id, row.id, opt.value)}>
                                    {opt.label}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                ))}
            </div>

            {/* ─── Settings line: Model · Resolution · Aspect — shared top-bar values.
                Model: clicking opens the SAME Select list as the top bar / image editor
                (ImageEngineSelect, src/stores/image-engine-store.ts). Aspect: per-shot
                override stays local to the card (orange dot + clear). ─── */}
            <div className="vpb-settings-line">
                <ImageEngineSelect capability="text-to-image" compact className="vpb-settings-engine" />
                <i>·</i>
                <span title="The picture's real size in pixels (film resolution is set in the top bar)">{resolutionLabel}</span>
                <i>·</i>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <span className="vpb-settings-aspect" title="Aspect ratio — click to override for this shot only">
                            {displayAspect}
                            {hasAspectOverride && <span className="vpb-settings-own" title="This shot only" />}
                        </span>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="st-ctx">
                        {SHOT_ASPECTS.map(a => (
                            <DropdownMenuItem key={a.v} className="st-ctx-item" onSelect={() => shotRow && updateShotRow(shotRow.id, { aspectRatioOverride: a.v })}>
                                {a.label}
                            </DropdownMenuItem>
                        ))}
                        {hasAspectOverride && (
                            <>
                                <DropdownMenuSeparator className="st-ctx-sep" />
                                <DropdownMenuItem className="st-ctx-item" onSelect={() => shotRow && updateShotRow(shotRow.id, { aspectRatioOverride: undefined })}>
                                    Use storyboard default
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>

            {/* ─── Prompt Log — hover the version badge area; one click to see what was sent ─── */}
            {state.image?.promptUsed && (
                <details className="vpb-prompt-log">
                    <summary className="vpb-prompt-log-toggle">
                        <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>
                        Prompt sent
                        <span className="vpb-prompt-log-meta">{state.image.provider} · {state.image.model}</span>
                    </summary>
                    <div className="vpb-prompt-log-body">
                        <p className="vpb-prompt-log-text">{state.image.promptUsed}</p>
                        {state.image.revisedPrompt && state.image.revisedPrompt !== state.image.promptUsed && (
                            <p className="vpb-prompt-log-revised">
                                <span>↳ revised by model:</span> {state.image.revisedPrompt}
                            </p>
                        )}
                        <button
                            className="vpb-prompt-log-copy"
                            onClick={(e) => {
                                e.preventDefault();
                                navigator.clipboard.writeText(state.image!.promptUsed);
                                (e.currentTarget as HTMLButtonElement).textContent = 'Copied!';
                                setTimeout(() => { (e.currentTarget as HTMLButtonElement).textContent = 'Copy'; }, 1500);
                            }}
                        >Copy</button>
                    </div>
                </details>
            )}

            {state.error && <div className="vpb-shot-error">{state.error}</div>}

            {/* ─── Sequence Controls ─── */}
            <ShotSequenceControls
                shot={shot}
                index={i}
                onSplitSequence={onSplitSequence}
                onUpdateShot={onUpdateShot}
            />

            {/* ─── ONE action area: before an image → Generate; after → Try again · Edit ↗ · Approve ─── */}
            {!hasImage && !isGenerating ? (
                <div className="vpb-bottom-actions">
                    <button
                        className="vpb-action-btn vpb-action-generate-full"
                        onClick={handleCommitAndGenerate}
                        disabled={generatingAll}
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" /></svg>
                        <span>{t('shot.generate')}</span>
                    </button>
                </div>
            ) : (
                <ShotBottomActions
                    shot={shot}
                    index={i}
                    state={state}
                    hasActiveProvider={hasActiveProvider}
                    generatingAll={generatingAll}
                    onGenerateImage={handleCommitAndGenerate}
                    onUpdateStatus={onUpdateStatus}
                    onTryAgain={handleTryAgain}
                    onOpenLightbox={state.image ? () => onOpenLightbox(state.image!.url, i) : undefined}
                />
            )}

        </div >
        </>
    );
}

import { memo } from 'react';
const NO_ENTITIES: never[] = []; // stable empty — a fresh [] in a store selector loops React forever

// Finding #23: default shallow compare, no custom comparator.
// The custom comparator (Finding #22) was the root cause of the animation race.
// Default shallow compare is safe and correctly re-renders on any prop change.
export default memo(VpbShotCardInner);
