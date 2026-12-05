'use client';
import { startJob, reportJob, finishJob, failJob } from '@/stores/job-status-store';
import { askConfirm } from '@/components/ui/confirm-host';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useGenerationState } from '@/hooks/use-generation-state';
import GenerationProgress from '@/components/shared/GenerationProgress';
import { useBibleStore } from '@/stores/bible-store';
import { useProjectStore } from '@/stores/project-store';
import { useBibleView } from '@/hooks/use-bible-view';
import * as bibleActions from '@/lib/bible-actions';
import { Button } from '@/components/ui/button';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';
import type { CharacterBible, LocationBible, ObjectBible } from '@/lib/agents/types';
import type { GeneratedConcept } from '@/lib/types';
import type { VisualStyle } from '@/lib/imageTypes';
import { FILM_STOCKS, COLOR_GRADES, GRAINS, ERAS, LOOK_CLEAR, setLookStyle } from '@/lib/bible-look';
import { LOOK_PRESETS, matchesLookPreset } from '@/lib/imageTypes';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { CAMERA_BODY_OPTIONS, LENS_TYPE_OPTIONS } from '@/lib/camera-vocabulary';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import { ImageEditor } from '@/components/ImageEditor';
import '@/components/ImageEditLightbox.css';
import { appToast } from '@/hooks/use-app-toast';
import { persistBibleImage as persistBibleImageShared, type PersistBibleImageMeta } from '@/lib/bible-media';
import MoodBoard, { getSavedReferences } from '@/components/lab/MoodBoard';
import BibleDock from '@/components/bible/BibleDock';
import DeepExtractPanel from '@/components/bible/DeepExtractPanel';
import BackgroundCastPanel from '@/components/bible/BackgroundCastPanel';
import { CAST_TIERS, CAST_TIER_WORDS, castTierOf, isBackgroundGroup, speakingNames, type CastTier } from '@/lib/background-cast';
import { isVoiceOnly, offScreenKind, offScreenKinds, screenLineCounts, OFF_SCREEN_WORDS, type OffScreenKind } from '@/lib/character-kind';
import { useBibleViewStore, openCardOf } from '@/stores/bible-view-store';
import { MainPictureSetLine } from '@/components/bible/LocationSetLine';
import { TrainActorLine } from '@/components/bible/TrainActorLine';
import BiblePictureVersions from '@/components/bible/BiblePictureVersions';
import { CharacterVoiceLine } from '@/components/bible/CharacterVoiceLine';
import ScreenplayViewer from '@/components/bible/ScreenplayViewer';
import ContinuityStrip from '@/components/bible/ContinuityStrip';
import { DepartmentDesk, saveDeptBoard } from '@/components/bible/DepartmentDesk';
import { CharacterProfileBlock, CastRefs } from '@/components/bible/CharacterProfile';
import BodyRow from '@/components/bible/BodyRow';
import { currentProfile } from '@/lib/script-to-card';
import type { DeptKind } from '@/lib/department-board';
import { characterPresence, castNumbers, storyDayPerScene, storyDaysAcross, deptMarksByScene } from '@/lib/character-breakdown';
import { resolveMarks } from '@/lib/script-breakdown';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { MediaKey } from '@/lib/schema';
import { newCharacterBible, newLocationBible, newPropBible } from '@/lib/bible-new-entry';
import { useMediaUrl } from '@/hooks/use-media-url';
import { recordUsageFromResponse } from '@/lib/fetchAI';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import '@/styles/bible-studio.css';
import { readAppZoom, toZoomedPx, freeRoomPx } from './flipCardRoom';

// Stable reference for empty bibleEntities — avoids new-array-per-render infinite loop in useSyncExternalStore
const EMPTY_BIBLE_ENTITIES: never[] = [];

interface BibleStudioProps {
    concept: GeneratedConcept;
    onToast?: (msg: string, type: 'success' | 'info' | 'warning' | 'error') => void;
}

// Card position on canvas
interface CardPos { x: number; y: number; }

type CardType = 'character' | 'location' | 'prop' | 'note';


const EMPTY_LINES: import('@/lib/screenplay-model').ScreenplayLine[] = [];

// Right-click context menu state
interface ContextMenuState { x: number; y: number; canvasX: number; canvasY: number; }


// ── Scene name extractor from concept scenes ──
function getSceneLabels(concept: GeneratedConcept): Map<string, string> {
    const map = new Map<string, string>();
    (concept.scenes || []).forEach((s, i) => {
        const loc = (s.location || '').replace(/^(INT\.|EXT\.|INT\/EXT\.)\s*/i, '').trim();
        map.set(s.id || `scene-${i}`, loc || `Sc ${i + 1}`);
    });
    return map;
}

// ── Continuity prop lane (data-driven, story-agnostic) ──
// Model B: a prop has its own state timeline (stateKeyframes) and is referenced
// onto the character. Reads ONLY real extracted data (ProductionBibles.trackedProps).
// No story is hardcoded — returns [] until extraction populates props.
function continuityPropsFor(
    trackedProps?: import('@/lib/agents/types').TrackedProp[],
): import('@/components/bible/ContinuityStrip').StripProp[] {
    if (!trackedProps || trackedProps.length === 0) return [];
    return trackedProps.map(p => {
        const byScene: Record<string, { note?: string }> = {};
        (p.stateKeyframes || []).forEach(k => {
            if (k.startSceneId) byScene[k.startSceneId] = { note: k.label };
        });
        return { id: p.id, name: p.name, byScene };
    });
}

// ── Continuity Form lane (data-driven, story-agnostic) ──
// Tracks a character's fundamental FORM when the script says it changes. Reads ONLY
// real extracted continuity data (continuity.keyframes, laneKind 'form'). No story
// is hardcoded — returns [] otherwise.
function continuityFormFor(
    continuity?: import('@/lib/agents/types').ContinuityStrip,
    scenes?: { id: string; label: string }[],
): Array<{ startCol: number; span: number; value: string; changed?: boolean; sceneId?: string }> {
    const kfs = (continuity?.keyframes || []).filter(k => k.laneKind === 'form');
    if (kfs.length === 0 || !scenes || scenes.length === 0) return [];
    const colOf = (sceneId?: string) => {
        const i = scenes.findIndex(s => s.id === sceneId);
        return i < 0 ? 1 : i + 1;
    };
    const pts = kfs
        .map(k => ({ col: colOf(k.startSceneId), value: k.label, sceneId: k.startSceneId }))
        .sort((a, b) => a.col - b.col);
    return pts.map((p, i) => ({
        startCol: p.col,
        span: (pts[i + 1]?.col ?? scenes.length + 1) - p.col,
        value: p.value,
        changed: true,
        sceneId: p.sceneId,
    }));
}

// ── Build the image-tool briefing panel from a character ──
// SINGLE SOURCE OF TRUTH: the `fields` shown in the panel ARE the descriptors that compose
// promptBase. What you see in the panel is exactly what is sent to the model — nothing hidden,
// nothing phantom. Only VISUAL fields are included; narrative fields (role, personality,
// psychological profile) are story metadata an image model can't use, so they are neither
// shown here nor sent.
function bibleContextPanel(
    char: { name: string; role?: string; appearance?: { gender?: string; age?: string; hair?: string; clothing?: string; distinguishing?: string }; personality?: string; psychologicalProfile?: string },
    _extra?: { lane?: string; sceneLabel?: string },
    profileText?: string,
    castRefs?: Array<{ mediaKey: string; label: string }>,
): { title: string; fields: Array<{ label: string; value: string }>; promptBase: string; refs?: Array<{ mediaKey: string; label: string }> } {
    // v1.14: the card's ONE paragraph is the identity — what you read on the card is exactly what's sent.
    if (profileText?.trim()) {
        const text = profileText.trim();
        return {
            title: `${char.name} — sent to model`,
            fields: [{ label: 'Who', value: text }],
            promptBase: `${char.name}. ${text}`,
            refs: castRefs?.length ? castRefs : undefined,
        };
    }
    const a = char.appearance || {};
    // "timeless" is a story concept, not a visual age — exclude it (from BOTH panel and prompt).
    const ageVisual = a.age && a.age.trim().toLowerCase() !== 'timeless' ? a.age.trim() : '';
    // Each descriptor = { label for the panel row, value, and the phrase used in the prompt }.
    const descriptors: Array<{ label: string; value: string; phrase: string }> = [];
    descriptors.push({ label: 'Subject', value: char.name, phrase: char.name });
    if (a.gender) descriptors.push({ label: 'Gender', value: a.gender, phrase: a.gender });
    if (ageVisual) descriptors.push({ label: 'Age', value: ageVisual, phrase: ageVisual });
    if (a.hair) descriptors.push({ label: 'Hair', value: a.hair, phrase: `${a.hair} hair` });
    if (a.distinguishing) descriptors.push({ label: 'Distinguishing', value: a.distinguishing, phrase: a.distinguishing });
    if (a.clothing) descriptors.push({ label: 'Wardrobe', value: a.clothing, phrase: `wearing ${a.clothing}` });
    const fields = descriptors.map(d => ({ label: d.label, value: d.value }));
    // promptBase = the visual descriptors joined; the Describe box supplies the CHANGE.
    const promptBase = descriptors.map(d => d.phrase).join(', ') + '.';
    return { title: `${char.name} — sent to model`, fields, promptBase, refs: castRefs?.length ? castRefs : undefined };
}

// ── Type icon (SVG, scales perfectly at all zoom levels) ──
function TypeIcon({ type }: { type: CardType }) {
    if (type === 'character') return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.35">
            <circle cx="12" cy="7" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
        </svg>
    );
    if (type === 'location') return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.35">
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" /><circle cx="12" cy="9" r="2.5" />
        </svg>
    );
    return (
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" opacity="0.35">
            <rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" />
        </svg>
    );
}

// ── Cast tier word on the card front: plain text, click to pick Principal / Supporting / Background ──
function TierWord({ tier, onPick }: { tier: CastTier; onPick?: (t: CastTier) => void }) {
    const [open, setOpen] = useState(false);
    const stop = (e: React.SyntheticEvent) => e.stopPropagation(); // never drags or opens the card
    useEffect(() => {
        if (!open) return;
        const close = () => setOpen(false);
        window.addEventListener('pointerdown', close);
        return () => window.removeEventListener('pointerdown', close);
    }, [open]);
    return (
        <span className="bible-card-tier-wrap" onPointerDown={stop} onMouseDown={stop} onDoubleClick={stop} onContextMenu={stop}>
            <button type="button" className={`bible-card-tier tier-${tier}`} title="Who they are in the film — click to change"
                aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); if (onPick) setOpen((o) => !o); }}>
                {CAST_TIER_WORDS[tier]}
            </button>
            {open && (
                <span className="bible-card-tier-menu st-ctx" role="menu">
                    {CAST_TIERS.map((t) => (
                        <button key={t} type="button" role="menuitemradio" aria-checked={t === tier}
                            className={`bible-card-tier-opt${t === tier ? ' on' : ''}`}
                            onClick={(e) => { e.stopPropagation(); setOpen(false); if (t !== tier) onPick?.(t); }}>
                            {CAST_TIER_WORDS[t]}
                        </button>
                    ))}
                </span>
            )}
        </span>
    );
}

// ── Individual Thumbnail Card (front-only, double-click to open detail panel) ──
function BibleCard({
    cardId, type, name, imageUrl, onSelect, isGenerating,
    tier, onTier, offScreen,
}: {
    cardId?: string;
    /** KLOTHO-A2: an off-screen person (character-kind offScreenKinds) — "Voice only" / "In a photo only" /
     *  "Mentioned only" instead of a tier. */
    offScreen?: OffScreenKind;
    /** Cast tier word next to the name; click it to change (ONE door: bibleActions.setCastTier). */
    tier?: CastTier; onTier?: (t: CastTier) => void;
    type: CardType; name: string; imageUrl?: string;
    frontContent?: React.ReactNode;
    sceneIds: string[]; sceneLabelMap: Map<string, string>;
    onSelect: () => void;
    onGenerate?: () => void;
    isGenerating?: boolean;
    onExtractIndividuals?: () => void;
    isExtracting?: boolean;
}) {
    // Finding #23: shared generation state hook — same hook Storyboard mounts
    const gen = useGenerationState(isGenerating ?? false);

    return (
        <div
            className={`bible-card-thumb st-card-glow${imageUrl ? ' has-image' : ''}`}
            data-cardtype={type}
            data-card-id={cardId}
            style={{ pointerEvents: 'auto', position: 'relative' }}
            onDoubleClick={e => { e.stopPropagation(); onSelect(); }}
        >
            <div className="bible-card-image">
                {/* Being made — the ONE honest look (job list by this entry's id; time + usual time, never a fake %) */}
                {isGenerating && <GenerationProgress status="running" targetId={cardId} startedAt={gen.genStartedAt ?? undefined} size="compact" />}
                {/* Image or placeholder */}
                {imageUrl
                    ? <img src={imageUrl} alt={name} draggable={false} />
                    : <div className="bible-card-image-placeholder"><TypeIcon type={type} /></div>
                }
            </div>
            <div className="bible-card-bottom">
            <div className="bible-card-name-row">
                <span className="bible-card-name" title={name}>{name}</span>
                {offScreen ? <span className="bible-card-tier" data-voice-only="" data-off-screen={offScreen} title="Off screen — never on the floor plan. Open the card to switch to On screen.">{OFF_SCREEN_WORDS[offScreen]}</span>
                    : tier && <TierWord tier={tier} onPick={onTier} />}
                {/* No buttons on the card: double-click opens the details (the owner 2026-10-09).
                    Re-generate lives in the details/editor; splitting a group photo is the editor's Extras tool. */}
            </div>
            {/* Card face = name + actions only (the owner 2026-10-09). Details live in the side panel. */}
            </div>
        </div>
    );
}



// ── Panel field helper — must be module-level to prevent remounting on each render ──
function BdpField({ label, value, onChange, multiline = false, placeholder = '' }: {
    label: string; value: string; onChange: (v: string) => void; multiline?: boolean; placeholder?: string;
}) {
    const setFocused = useBibleStore.getState().setIsInputFocused;
    return (
        <div className="bdp-field">
            <span className="bdp-label">{label}</span>
            {multiline ? (
                <textarea className="bdp-input bdp-textarea" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} rows={3}
                    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
            ) : (
                <input className="bdp-input" type="text" value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)}
                    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} />
            )}
        </div>
    );
}

// ── Bible Detail Panel ──
type BibleDetailPanelProps = {
    selectedCard: { id: string; type: 'character' | 'location' | 'object' } | null;
    characters: import('@/lib/agents/types').CharacterBible[];
    locations: import('@/lib/agents/types').LocationBible[];
    objects: import('@/lib/agents/types').ObjectBible[];
    updateCharacterBible: (id: string, p: Partial<import('@/lib/agents/types').CharacterBible>) => void;
    updateLocationBible:  (id: string, p: Partial<import('@/lib/agents/types').LocationBible>) => void;
    updateObjectBible:    (id: string, p: Partial<import('@/lib/agents/types').ObjectBible>) => void;
    removeCharacterBible: (id: string) => void;
    removeLocationBible:  (id: string) => void;
    removeObjectBible:    (id: string) => void;
    addLocationZone:      (locId: string, zone: import('@/lib/agents/types').LocationAngle) => void;
    updateLocationZone:   (locId: string, zoneId: string, p: Partial<import('@/lib/agents/types').LocationAngle>) => void;
    removeLocationZone:   (locId: string, zoneId: string) => void;
    setCanonicalZone:     (locId: string, zoneId: string) => void;
    generateOneImage:     (type: 'character' | 'location' | 'object', id: string) => void;
    /** Set the entity's canonical image from an uploaded file (durable, no generation). */
    onSetEntityImage?: (type: 'character' | 'location' | 'object', id: string, dataUrl: string, meta?: { recipe?: unknown; isSelection?: boolean }) => void;
    /** Durable-save a continuity/look generation to the Bin (tagged). Returns the MediaKey. */
    onSaveLookImage?: (args: { entityId: string; entityName: string; imageUrl: string; lane?: string; sceneId?: string; sceneLabel?: string }) => Promise<string | null>;
    /** Open the look creator (Edit tool seeded with the base image) for a character. */
    onAddLook?: (entityId: string, baseUrl: string) => void;
    /** Update a look's fields (name / scene binding / per-look overrides). */
    onUpdateLook?: (entityId: string, lookId: string, updates: { name?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; emotional?: string }) => void;
    /** Remove a look. */
    onRemoveLook?: (entityId: string, lookId: string) => void;
    /** Add a look from an EXISTING Bin asset (dragged in) — no generation. */
    onAddLookFromAsset?: (entityId: string, asset: { mediaKey?: string; imageUrl?: string; label?: string }) => void;
    /** Scenes for the look→scene binding dropdown. */
    scenes?: { id: string; label: string }[];
    generatingCards: Set<string>;
    sceneLabelMap: Map<string, string>;
    onClose: () => void;
    onOpenLightbox: (url: string) => void;
    providerConfig: { openaiKey?: string };
    onDuplicateCharacter?: (charId: string) => void;
    /** Right-click → "Image editor": open this card's image editor straight away (id of the card). */
    editorRequest?: string | null;
    onEditorRequestHandled?: () => void;
};

/* v1.13.2 in-place editing: the card shows its facts and you edit them right there (no duplicate form).
   Click → type → Enter / click away saves; Esc cancels. */

function EditText({ value, placeholder, onSave, multiline, className, title }: {
    value: string; placeholder?: string; onSave: (v: string) => void; multiline?: boolean; className?: string; title?: string;
}) {
    const [editing, setEditing] = useState(false);
    const done = (v: string) => { setEditing(false); if (v.trim() !== value) onSave(v.trim()); };
    if (editing) {
        return multiline
            ? <textarea autoFocus className={`bdp-edit-in ${className ?? ''}`} defaultValue={value} placeholder={placeholder} rows={Math.min(6, Math.max(2, Math.ceil(value.length / 60)))}
                onBlur={(e) => done(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.target as HTMLTextAreaElement).blur(); }} />
            : <input autoFocus className={`bdp-edit-in ${className ?? ''}`} defaultValue={value} placeholder={placeholder}
                onBlur={(e) => done(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); setEditing(false); } }} />;
    }
    return (
        <span className={`bdp-edit ${className ?? ''}${value ? '' : ' empty'}`} role="button" tabIndex={0} title={title ?? 'Click to edit'}
            onClick={() => setEditing(true)} onKeyDown={(e) => { if (e.key === 'Enter') setEditing(true); }}>
            {value || placeholder}
        </span>
    );
}

/** One location Reference Photo. New photos are MediaKeys (resolved from the media store); older ones may be
 *  plain http/data URLs and show as-is. */
function LocationRefPic({ refValue, alt }: { refValue: string; alt: string }) {
    const isUrl = /^(data:|blob:|https?:|\/)/.test(refValue);
    const resolved = useMediaUrl(isUrl ? null : refValue);
    const src = isUrl ? refValue : resolved;
    if (!src) return <div style={{ width: '100%', height: 60, borderRadius: 8, background: 'rgba(255,255,255,0.04)' }} />;
    return <img src={src} alt={alt} style={{ width: '100%', display: 'block', objectFit: 'cover', maxHeight: 80, borderRadius: 8 }} />;
}

export function BibleDetailPanel({
    selectedCard, characters, locations, objects,
    updateCharacterBible, updateLocationBible, updateObjectBible,
    removeCharacterBible, removeLocationBible, removeObjectBible,
    addLocationZone, updateLocationZone, removeLocationZone, setCanonicalZone, onSetEntityImage, onSaveLookImage, onAddLook, onUpdateLook, onRemoveLook, onAddLookFromAsset, scenes,
    generatingCards, sceneLabelMap,
    onClose, onOpenLightbox, providerConfig, onDuplicateCharacter, editorRequest, onEditorRequestHandled,
}: BibleDetailPanelProps) {
    const open = !!selectedCard;

    const char = selectedCard?.type === 'character' ? characters.find(c => c.id === selectedCard.id) ?? null : null;
    const loc  = selectedCard?.type === 'location'  ? locations.find(l => l.id === selectedCard.id)  ?? null : null;
    const obj  = selectedCard?.type === 'object'    ? objects.find(o => o.id === selectedCard.id)    ?? null : null;
    const entity = char || loc || obj;
    const entityId   = selectedCard?.id ?? '';
    const entityType = selectedCard?.type;
    const isGenerating = generatingCards.has(entityId);
    const imageUrl = char?.imageUrl || loc?.imageUrl || obj?.imageUrl;

    /* v1.12: the character at a glance + the department desks — counted from the
       screenplay RECORD and the writer's own marks / story days. Nothing guessed. */
    const [deskDept, setDeskDept] = useState<DeptKind | null>(null);
    useEffect(() => { setDeskDept(null); }, [entityId]);
    const spLines = useScreenplayStore((s) => s.document?.lines) ?? EMPTY_LINES;
    const spDoc = useProjectStore((s) => {
        const p = s.project;
        return p?.concepts?.find((c) => c.id === p.selectedConceptId)?.screenplayDoc;
    });
    const glance = useMemo(() => {
        if (!char) return null;
        const presence = characterPresence(spLines, char.name);
        const perScene = storyDayPerScene(spLines, spDoc?.storyDays);
        const cast = castNumbers(spLines, characters.map((c) => c.name)).get(char.name.trim().toUpperCase());
        const marks = deptMarksByScene(spLines, resolveMarks(spDoc?.breakdownMarks, spLines), char.name);
        return { presence, perScene, cast, days: storyDaysAcross(perScene, presence.sceneIdx), marks };
    }, [char, spLines, spDoc, characters]);
    /** What the card already says — seeds Look 1 the same way from the desk or the strip. */
    const deptBoards = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId)?.departments);
    // (select exact fields — the store updates a character in place, the whole object never changes identity)
    const savedProfile = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId)?.profile);
    const castRef = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId)?.castRef);
    // Who they are in the film — the director's pick, else the script's guess (speaks → principal, silent → background)
    const savedTier = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId)?.castTier);
    // H-RUN-19: a background GROUP is a crowd, not a person — it has no tier (never "Principal").
    const groupSize = useProjectStore((s) => {
        const e = s.project?.bibleEntities?.find((x) => x.id === entityId);
        return e && isBackgroundGroup(e) ? (e.headcount ?? e.seats?.length ?? 0) : null;
    });
    // KLOTHO-A: THE off-screen rule (character-kind) — no wardrobe desks, no tier; the voice stays.
    // KLOTHO-A2: a person seen only in a photo KEEPS the face (the photo needs it); voice / mentioned have none.
    const projScenes = useProjectStore((s) => s.project?.scenes);
    const savedEntity = useProjectStore((s) => s.project?.bibleEntities?.find((e) => e.id === entityId));
    const offKind = !!char && groupSize === null ? offScreenKind(savedEntity, projScenes) : null;
    const voiceOnly = !!offKind;
    const noFace = offKind === 'voice' || offKind === 'mentioned';
    const scriptSaysVoice = !!char && groupSize === null && isVoiceOnly(savedEntity && { ...savedEntity, onScreen: undefined }, projScenes);
    const tierWord = useMemo(() => {
        if (!char) return null;
        if (groupSize !== null) return 'Background group';
        if (offKind) return OFF_SCREEN_WORDS[offKind];
        return CAST_TIER_WORDS[castTierOf({ castTier: savedTier, name: char.name, id: entityId }, speakingNames(spLines), screenLineCounts(projScenes).present)];
    }, [char, savedTier, spLines, groupSize, offKind, projScenes, entityId]);
    /** v1.14: the one-paragraph description — what every image prompt for this character starts from */
    const profileText = useMemo(() => {
        void savedProfile;
        return currentProfile(useProjectStore.getState().project?.bibleEntities?.find((e) => e.id === entityId)).text ?? '';
    }, [savedProfile, entityId, char?.personality, char?.psychologicalProfile, char?.appearance?.hair]);
    const castRefKeys = useMemo(() => (castRef?.refs ?? []).map((r) => ({ mediaKey: r.mediaKey, label: r.label || castRef?.actor || 'cast' })), [castRef]);
    const briefing = (lane?: string, sceneLabel?: string) => (char ? bibleContextPanel(char, { lane, sceneLabel }, profileText, castRefKeys) : undefined);
    const deptSeed = useMemo(() => (char ? {
        wardrobe: char.appearance?.clothing,
        makeup: [char.appearance?.hair && `hair: ${char.appearance.hair}`, char.appearance?.distinguishing].filter(Boolean).join(' · '),
    } : undefined), [char?.appearance?.clothing, char?.appearance?.hair, char?.appearance?.distinguishing, char]);

    // Drag a Bin asset onto the looks strip to add it as a look.
    const [looksDragOver, setLooksDragOver] = useState(false);
    // Details form collapsed by default — lead with the visual (hero + timeline).
    const [detailsOpen, setDetailsOpen] = useState(false);
    // Which look tile is expanded to show its per-look override fields (one at a time).
    const [expandedLookId, setExpandedLookId] = useState<string | null>(null);

    // Identity face workstation (reuse the robust image lightbox for the main image)
    const [identityWs, setIdentityWs] = useState<{ imageUrl: string; prompt: string } | null>(null);
    // Every earlier saved take of this entity, so the editor's versions strip shows them all
    // (dogfood 2026-10-08: a reopened editor showed only the current image — older takes looked lost).
    const [identityPrior, setIdentityPrior] = useState<string[]>([]);
    // Opened straight from the card's right-click menu → the Details panel stays hidden, and
    // closing the editor goes straight back to the board.
    const [editorDirect, setEditorDirect] = useState(false);

    /* ── v1.15 the card FLIPS open: the details are the back of the card on the table.
       Double-click a card → it turns over and grows to the middle of the screen (the table
       dims behind it). ✕ / Esc / click the table → it flips back into its place. The top bar
       drags it. Reduced-motion: plain fade. ── */
    const flipRef = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState({ x: 0, y: 0 });
    // The card's width is the user's: drag either side edge (owner 2026-10-30). Remembered across cards and reloads;
    // CSS still caps it to the room left of a docked AD, so it can never sit under the AD.
    const [cardW, setCardW] = useState<number | null>(() => {
        if (typeof window === 'undefined') return null;
        const n = Number(window.localStorage.getItem('storytown-bible-card-w'));
        return Number.isFinite(n) && n >= 420 ? n : null;
    });
    const startResize = (side: 1 | -1) => (e: React.MouseEvent) => {
        e.preventDefault(); e.stopPropagation();
        const el = flipRef.current; if (!el) return;
        // Screen px (clientX, rect, innerWidth, --ad-dock-w) → the card's own CSS px: the card sits in the app zoom (job 29).
        const z = readAppZoom(el.closest('.pipeline-zoom-wrapper'));
        const sx = e.clientX, w0 = toZoomedPx(el.getBoundingClientRect().width, z);
        let w = w0;
        // The card is centred, so one edge moving by d grows it by 2d (both sides move — like dragging a centred window).
        const dock = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ad-dock-w')) || 0;
        const most = Math.max(420, freeRoomPx(window.innerWidth, dock, z) - 48); // what's free now — so shrinking back responds at once
        const onMove = (ev: MouseEvent) => { w = Math.min(most, Math.max(420, w0 + side * 2 * toZoomedPx(ev.clientX - sx, z))); setCardW(w); };
        const onUp = () => {
            window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); document.body.style.cursor = '';
            window.localStorage.setItem('storytown-bible-card-w', String(Math.round(w)));
        };
        document.body.style.cursor = 'ew-resize';
        window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
    };
    const closingRef = useRef(false);
    const reduceMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const cardRect = (id: string) => {
        if (typeof document === 'undefined' || !id) return null;
        const el = document.querySelector(`[data-card-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id}"]`);
        const r = el?.getBoundingClientRect();
        return r && r.width > 0 && r.bottom > 0 && r.top < window.innerHeight ? r : null;
    };
    const flipFrames = (from: DOMRect | null, to: DOMRect): Keyframe[] => {
        if (!from || reduceMotion()) return [{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }];
        const dx = from.left + from.width / 2 - (to.left + to.width / 2);
        const dy = from.top + from.height / 2 - (to.top + to.height / 2);
        return [
            { transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height}) perspective(1400px) rotateY(88deg)`, opacity: 0.35 },
            { transform: `translate(${dx * 0.35}px, ${dy * 0.35}px) scale(${0.35 + 0.65 * 0.75}) perspective(1400px) rotateY(30deg)`, opacity: 0.9, offset: 0.55 },
            { transform: 'none', opacity: 1 },
        ];
    };
    const shown = open && !editorDirect;
    // The close animation holds its last frame (fill: forwards) until React has actually hidden
    // the card; only THEN is it cancelled. Cancelling in onfinish (before the re-render) showed
    // one full frame of the open card — the "pops back for a second" glitch (v1.16).
    const closeAnimRef = useRef<Animation | null>(null);
    useEffect(() => { setDrag({ x: 0, y: 0 }); closingRef.current = false; }, [entityId]);
    React.useLayoutEffect(() => {
        if (!shown) { closeAnimRef.current?.cancel(); closeAnimRef.current = null; return; }
        closeAnimRef.current?.cancel(); closeAnimRef.current = null;
        const el = flipRef.current;
        if (!el || typeof el.animate !== 'function') return;
        el.animate(flipFrames(cardRect(entityId), el.getBoundingClientRect()), { duration: reduceMotion() ? 140 : 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [shown, entityId]);
    const closeFlip = useCallback(() => {
        const el = flipRef.current;
        if (closingRef.current) return;
        if (!el || typeof el.animate !== 'function') { onClose(); return; }
        closingRef.current = true;
        const frames = flipFrames(cardRect(entityId), el.getBoundingClientRect()).slice().reverse().map((f) => ({ ...f, offset: f.offset !== undefined ? 1 - (f.offset as number) : undefined }));
        const a = el.animate(frames, { duration: reduceMotion() ? 120 : 340, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
        closeAnimRef.current = a;
        a.onfinish = () => { closingRef.current = false; onClose(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [entityId, onClose]);
    // Esc closes the card — unless something on top of it (desk, image editor, a menu) is open
    useEffect(() => {
        if (!shown) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            if (document.querySelector('.dd-backdrop, .iel-backdrop, [role="menu"], [data-radix-popper-content-wrapper]')) return;
            const t = e.target as HTMLElement | null;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            closeFlip();
        };
        // capture phase (the panel stops bubbling); anything open ON TOP of the card (desk, image editor,
        // a menu) is checked right now, before it closes — so one Esc closes one layer.
        const first = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (document.querySelector('.dd-backdrop, .iel-backdrop, [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]')) return;
            setTimeout(() => onKey(e), 0);
        };
        window.addEventListener('keydown', first, true);
        return () => window.removeEventListener('keydown', first, true);
    }, [shown, closeFlip]);
    const startDrag = (e: React.MouseEvent) => {
        if ((e.target as HTMLElement).closest('button, input, textarea, select, a, [role="button"], [contenteditable="true"]')) return;
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY, start = drag;
        // drag.x/y are the card's CSS px (inside the app zoom); mouse/screen px are divided by the zoom (job 29).
        const z = readAppZoom(flipRef.current?.closest('.pipeline-zoom-wrapper') ?? null);
        const onMove = (ev: MouseEvent) => {
            const nx = start.x + toZoomedPx(ev.clientX - sx, z), ny = start.y + toZoomedPx(ev.clientY - sy, z);
            // Moving it never tucks it under a docked AD: the free room is the screen minus the AD drawer.
            const dock = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ad-dock-w')) || 0;
            const half = toZoomedPx(flipRef.current?.getBoundingClientRect().width ?? 0, z) / 2;
            const room = freeRoomPx(window.innerWidth, dock, z) / 2;
            const lim = { x: Math.max(0, room - half - 8), y: toZoomedPx(window.innerHeight, z) / 2 - 40 };
            setDrag({ x: Math.max(-lim.x, Math.min(lim.x, nx)), y: Math.max(-lim.y, Math.min(lim.y, ny)) });
        };
        const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); document.body.style.cursor = ''; };
        document.body.style.cursor = 'grabbing';
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    };
    useEffect(() => {
        if (!editorRequest || editorRequest !== entityId || !entity) return;
        const url = (char?.imageUrl || loc?.imageUrl || obj?.imageUrl) || '';
        setIdentityWs({
            imageUrl: url,
            prompt: url ? '' : char
                ? `Headshot portrait of ${char.name}. ${char.appearance?.gender || ''} ${char.appearance?.age || ''}, ${char.appearance?.hair || ''} hair.`.replace(/\s+/g, ' ').trim()
                : entity.name,
        });
        setEditorDirect(true);
        onEditorRequestHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [editorRequest, entityId, entity]);
    useEffect(() => {
        if (!identityWs) { setIdentityPrior([]); return; }
        let alive = true;
        (async () => {
            try {
                const ent = useProjectStore.getState().project?.bibleEntities.find(e => e.id === entityId);
                const rawRefs = ent?.media?.imageVersions ?? [];
                if (!rawRefs.length) return;
                // One thumbnail per distinct PICTURE: drop repeats of the same bytes (and of the
                // current image), then save the cleaned list so the card stops carrying copies.
                const { fingerprintOf: getContentHash } = await import('@/lib/media-store');
                const seen = new Set<string>();
                const curHash = ent?.media?.imageRef ? await getContentHash(ent.media.imageRef) : null;
                if (curHash) seen.add(curHash);
                const refs: string[] = [];
                for (const r of rawRefs) {
                    const h = await getContentHash(r);
                    if (h && seen.has(h)) continue;
                    if (h) seen.add(h);
                    refs.push(r);
                }
                if (refs.length !== rawRefs.length && ent) {
                    const meta = (ent.media?.imageVersionMeta ?? []).filter(m => refs.includes(m.ref));
                    useProjectStore.getState().updateBibleEntity(entityId, { media: { ...(ent.media ?? {}), imageVersions: refs, imageVersionMeta: meta } });
                }
                if (!refs.length) return;
                const { resolveMediaUrl } = await import('@/lib/media-url-cache');
                const urls = (await Promise.all(refs.map(r => resolveMediaUrl(r).catch(() => null)))).filter((u): u is string => !!u);
                if (alive) setIdentityPrior(urls);
            } catch (err) {
                appToast.warning(`Couldn't load earlier versions: ${err instanceof Error ? err.message : 'unknown error'}`, 'Bible');
            }
        })();
        return () => { alive = false; };
    }, [identityWs, entityId]);

    // (v1.15: the old side panel's drag-to-resize is gone — the card opens centred at ~70% of the screen)

    // Scene-ordinal lookup for a look's sceneId → its position + label, so looks lay out
    // as a left-to-right TIMELINE (position = scene) instead of a flat strip. Kills the
    // "Any scene" fallback: the anchor is shown as a badge, re-anchor via the small dial.
    const sceneOrder = (sid?: string) => {
        if (!sid) return Number.MAX_SAFE_INTEGER;   // unpinned looks sort to the end
        const i = (scenes || []).findIndex(s => s.id === sid);
        return i < 0 ? Number.MAX_SAFE_INTEGER - 1 : i;
    };
    const sceneLabelFor = (sid?: string) => (scenes || []).find(s => s.id === sid)?.label;

    // Shared Looks TIMELINE — Main first, then looks ordered by their scene anchor. Each
    // look wears its Sc.N badge; the completion meter shows how many are imaged. Used by
    // characters, props AND locations (locations pass their state-looks here as "When").
    const renderLooksStrip = (
        _entityName: string,
        looks: Array<{ id: string; name: string; imageUrl?: string; sceneId?: string; wardrobe?: string; makeup?: string; hair?: string; emotional?: string }> | undefined,
        placeholderType: 'character' | 'location' | 'prop',
        opts?: { title?: string; hint?: string; baseline?: { wardrobe?: string; makeup?: string; hair?: string } },
    ) => {
        const ordered = [...(looks || [])].sort((a, b) => sceneOrder(a.sceneId) - sceneOrder(b.sceneId));
        const imaged = ordered.filter(l => l.imageUrl).length;
        const total = ordered.length;
        const pct = total > 0 ? Math.round((imaged / total) * 100) : 0;
        return (
        <div className="bdp-timeline-block">
            <div className="bdp-section-title bdp-track-title">
                {opts?.title ?? 'Looks across the film'}
                <span className="bdp-track-hint">{opts?.hint ?? 'each pinned to its scene'}</span>
            </div>
            <div
                className={`bdp-timeline${looksDragOver ? ' is-dragover' : ''}`}
                onDragOver={e => { if (e.dataTransfer.types.includes('application/x-bin-asset')) { e.preventDefault(); setLooksDragOver(true); } }}
                onDragLeave={() => setLooksDragOver(false)}
                onDrop={e => {
                    setLooksDragOver(false);
                    const raw = e.dataTransfer.getData('application/x-bin-asset');
                    if (!raw) return;
                    e.preventDefault();
                    try {
                        const p = JSON.parse(raw) as { mediaKey?: string; imageUrl?: string; label?: string };
                        onAddLookFromAsset?.(entityId, { mediaKey: p.mediaKey, imageUrl: p.imageUrl, label: p.label });
                    } catch { /* malformed payload */ }
                }}
            >
                {/* MAIN card — the canonical image, anchored at the head of the timeline */}
                <div className="bdp-tl-slot">
                    <div className="bdp-tl-scenetag bdp-tl-scenetag--main">Main</div>
                    <div className="bdp-look-card bdp-look-card--main">
                        <div className="bdp-look-card__media" onClick={() => imageUrl && onOpenLightbox(imageUrl)} title="Main image — click to edit">
                            {imageUrl
                                ? <img src={imageUrl} alt="Main" onContextMenu={e => e.preventDefault()} />
                                : <div className="bdp-look-card__placeholder"><TypeIcon type={placeholderType} /></div>}
                        </div>
                        {entityType && onSetEntityImage && (
                            <button
                                className="bdp-look-card__replace"
                                title="Use your own photo as this image — no generation"
                                onClick={() => {
                                    const inp = document.createElement('input');
                                    inp.type = 'file'; inp.accept = 'image/*';
                                    inp.onchange = () => {
                                        const file = inp.files?.[0];
                                        if (!file || !entityType) return;
                                        const reader = new FileReader();
                                        reader.onload = ev => { const url = ev.target?.result as string; if (url) onSetEntityImage(entityType, entityId, url); };
                                        reader.readAsDataURL(file);
                                    };
                                    inp.click();
                                }}
                            >{imageUrl ? 'Replace' : 'Upload'}</button>
                        )}
                    </div>
                    {/* t_9d12e52e: the 3D set line sits right under a location's Main picture */}
                    <MainPictureSetLine type={placeholderType} entityId={entityId} />
                    {/* Training Studio (Pro, 2026-11-12): a character's door to train this actor */}
                    <TrainActorLine type={placeholderType} entityId={entityId} />
                </div>
                {ordered.map(look => {
                    const label = sceneLabelFor(look.sceneId);
                    return (
                    <div key={look.id} className="bdp-tl-slot">
                        <Select
                            value={look.sceneId || '__any'}
                            onValueChange={v => onUpdateLook?.(entityId, look.id, { sceneId: v === '__any' ? undefined : v })}
                        >
                            <SelectTrigger
                                className={`bdp-tl-scenetag${look.sceneId ? '' : ' bdp-tl-scenetag--unpinned'}`}
                                title={label ? `Pinned to ${label}` : 'Pin this look to a scene'}
                            >
                                <SelectValue>{label || 'Any scene'}</SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="__any">Any scene</SelectItem>
                                {(scenes || []).map(s => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        <div className="bdp-look-card">
                            <button className="bdp-look-card__x" onClick={() => onRemoveLook?.(entityId, look.id)} title="Remove look">✕</button>
                            <div className="bdp-look-card__media" onClick={() => look.imageUrl && onOpenLightbox(look.imageUrl)} title="Click to edit this look">
                                {look.imageUrl
                                    ? <img src={look.imageUrl} alt={look.name} onContextMenu={e => e.preventDefault()} />
                                    : <div className="bdp-look-card__placeholder"><TypeIcon type={placeholderType} /></div>}
                            </div>
                            <input
                                className="bdp-look-card__name"
                                value={look.name}
                                placeholder="look name…"
                                onChange={e => onUpdateLook?.(entityId, look.id, { name: e.target.value })}
                            />
                            {/* Per-look overrides — what CHANGED this scene vs. the base card.
                                Inherits base values as faint placeholders; store only the delta. */}
                            <button
                                className={`bdp-look-overrides-toggle${expandedLookId === look.id ? ' open' : ''}`}
                                onClick={() => setExpandedLookId(id => id === look.id ? null : look.id)}
                            >
                                <span className="bdp-caret">▸</span> What changed here
                            </button>
                            {expandedLookId === look.id && (
                                <div className="bdp-look-overrides">
                                    <label className="bdp-ovr-field">
                                        <span>Wardrobe</span>
                                        <input value={look.wardrobe || ''} placeholder={opts?.baseline?.wardrobe || 'same as base'}
                                            onChange={e => onUpdateLook?.(entityId, look.id, { wardrobe: e.target.value })} />
                                    </label>
                                    <label className="bdp-ovr-field">
                                        <span>Makeup / FX</span>
                                        <input value={look.makeup || ''} placeholder={opts?.baseline?.makeup || 'same as base'}
                                            onChange={e => onUpdateLook?.(entityId, look.id, { makeup: e.target.value })} />
                                    </label>
                                    <label className="bdp-ovr-field">
                                        <span>Hair</span>
                                        <input value={look.hair || ''} placeholder={opts?.baseline?.hair || 'same as base'}
                                            onChange={e => onUpdateLook?.(entityId, look.id, { hair: e.target.value })} />
                                    </label>
                                    <label className="bdp-ovr-field">
                                        <span>State / mood</span>
                                        <input value={look.emotional || ''} placeholder="e.g. exhausted, triumphant"
                                            onChange={e => onUpdateLook?.(entityId, look.id, { emotional: e.target.value })} />
                                    </label>
                                </div>
                            )}
                        </div>
                    </div>
                    );
                })}
                {/* ADD slot — glowing "quest" tile at the end of the timeline */}
                <div className="bdp-tl-slot">
                    <div className="bdp-tl-scenetag bdp-tl-scenetag--ghost">New</div>
                    <button
                        className="bdp-look-add"
                        disabled={!imageUrl}
                        title={imageUrl ? 'Create a new look from the base image' : 'Generate or upload a base image first'}
                        onClick={() => imageUrl && onAddLook?.(entityId, imageUrl)}
                    >
                        <span className="bdp-look-add__plus">+</span>
                        <span className="bdp-look-add__label">Add look</span>
                    </button>
                </div>
            </div>
            {total > 0 && (
                <div className="bdp-meter">
                    <span className="bdp-meter__label">Looks imaged</span>
                    <span className="bdp-meter__bar"><i style={{ width: `${pct}%` }} /></span>
                    <span className="bdp-meter__count">{imaged} of {total}</span>
                </div>
            )}
        </div>
        );
    };

    // v1.15: rendered straight into <body> — the Visualize carousel moves its pages with a transform,
    // which would carry a fixed card off-screen.
    if (typeof document === 'undefined') return null;
    return createPortal((
        <>
        {shown && <div className="bdp-flip-backdrop" onMouseDown={(e) => { e.stopPropagation(); closeFlip(); }} onWheel={(e) => e.stopPropagation()} />}
        <div ref={flipRef} className={`bdp-panel bdp-flip${shown ? ' open' : ''}`} style={{ translate: `calc(-50% + ${drag.x}px) calc(-50% + ${drag.y}px)`, ...(cardW ? { ['--bdp-card-w' as string]: `${cardW}px` } : {}) }}
            role="dialog" aria-label={entity ? `${entity.name} — card` : undefined}
            onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
            {open && entity && (
                <>
                    <div className="bdp-resize-handle bdp-resize-handle--left" onMouseDown={startResize(-1)} title="Drag to make the card wider or narrower" />
                    <div className="bdp-resize-handle" onMouseDown={startResize(1)} title="Drag to make the card wider or narrower" />
                    {/* Header — who this is in the film (generation lives in the image editor) */}
                    <div className="bdp-header bdp-flip-handle" onMouseDown={startDrag} title="Drag to move the card">
                        <div className="bdp-header-left">
                            <span className="bdp-type-dot" data-cardtype={entityType} />
                            {char
                                ? <EditText className="bdp-entity-name" value={char.name} placeholder="Name" title="Click to rename"
                                    onSave={v => { if (v.trim()) updateCharacterBible(entityId, { name: v.trim() }); }} />
                                : <span className="bdp-entity-name">{entity.name}</span>}
                            {char && (glance?.cast || tierWord) && (
                                <span className="bdp-cast-tag" title="Cast number: #1 is in the most scenes. Right-click the card to set Principal, Supporting or Background.">
                                    {glance?.cast ? `Cast #${glance.cast}` : ''}{glance?.cast && tierWord ? ' · ' : ''}{tierWord ?? ''}
                                </span>
                            )}
                        </div>
                        <div className="bdp-header-actions">
                            {isGenerating && <span className="bdp-gen-note">Generating…</span>}
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <button className="bdp-icon-btn" title="More" aria-label="More">⋯</button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="bdp-more-menu" style={{ zIndex: 2000 }}>
                                    {entityType === 'character' && onDuplicateCharacter && (
                                        <DropdownMenuItem onSelect={() => onDuplicateCharacter(entityId)}>Duplicate character</DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem onSelect={async () => {
                                        if (!(await askConfirm({ message: `Remove ${entity.name} from the Bible? Ctrl+Z brings it back.`, okLabel: 'Remove', danger: true }))) return;
                                        if (entityType === 'character') removeCharacterBible(entityId);
                                        else if (entityType === 'location') removeLocationBible(entityId);
                                        else removeObjectBible(entityId);
                                        onClose();
                                    }}>Remove from the Bible</DropdownMenuItem>
                                </DropdownMenuContent>
                            </DropdownMenu>
                            <button className="bdp-close-btn" onClick={() => closeFlip()} aria-label="Close" title="Close (Esc)">✕</button>
                        </div>
                    </div>
                    {char && glance && (
                        <div className="bdp-glance">
                            {glance.presence.sceneIdx.length > 0 ? (<>
                                <span>{glance.presence.sceneIdx.length} of {Math.max(scenes?.length ?? 0, glance.presence.sceneIdx.length)} scene{glance.presence.sceneIdx.length === 1 ? '' : 's'}</span>
                                <span>{glance.presence.lineCount} line{glance.presence.lineCount === 1 ? '' : 's'}</span>
                                {glance.days.length > 0 && <span>Story day{glance.days.length > 1 ? 's' : ''} {glance.days.length > 2 ? `${glance.days[0]} → ${glance.days[glance.days.length - 1]}` : glance.days.join(' · ')}</span>}
                                {glance.presence.firstSceneIdx !== undefined && <span>First seen Sc {glance.presence.firstSceneIdx + 1}</span>}
                            </>) : <span>Not found in the screenplay yet</span>}
                        </div>
                    )}

                    {/* Fields */}
                    <div className="bdp-fields">

                        {/* CHARACTER */}
                        {char && (<>
                            <div className="bdp-role-line">{groupSize !== null ? `Background group · ${groupSize} ${groupSize === 1 ? 'person' : 'people'}` : tierWord ? `${tierWord} · Character` : 'Character'}
                                {/* KLOTHO-A: the script decides voice only / on screen; ONE hand switch (saved by id, click again to undo) */}
                                {(voiceOnly || (scriptSaysVoice && savedEntity?.onScreen === true)) && (
                                    <Button size="sm" variant="ghost" className="ml-2 h-5 px-1.5 text-xs" data-on-screen-toggle=""
                                        title={voiceOnly ? 'They really appear: give them a body (face, wardrobe, floor plan)' : 'Back to what the script says: off screen'}
                                        onClick={() => { try { bibleActions.setOnScreen(entityId, voiceOnly ? true : undefined); } catch (err) { appToast.error('The switch did not save.', err instanceof Error ? err.message : String(err), 'Story Bible'); } }}>
                                        {voiceOnly ? 'On screen' : 'Off screen'}
                                    </Button>
                                )}
                            </div>

                            {/* Identity zone — main face image (left) + info (right), like the mockup */}
                            <div className="bdp-identity">
                                {!noFace && <button
                                    className="bdp-identity-face"
                                    title={char.imageUrl ? 'Edit / regenerate main image' : 'Generate main image'}
                                    onClick={() => {
                                        // ALWAYS open the workstation — never auto-generate. User sets the
                                        // prompt, uploads a reference, picks headshot vs full, etc.
                                        setIdentityWs({
                                            imageUrl: char.imageUrl || '',
                                            prompt: char.imageUrl ? '' : `Headshot portrait of ${char.name}. ${profileText}`.replace(/\s+/g, ' ').trim(),
                                        });
                                    }}
                                >
                                    {char.imageUrl
                                        ? <img src={char.imageUrl} alt={char.name} />
                                        : <span className="bdp-identity-face__ph">{isGenerating ? '…' : '＋ face'}</span>}
                                </button>}
                                <div className="bdp-identity-info">
                                    {/* v1.14: who they are — ONE paragraph, from the script, the same text the image prompt uses */}
                                    <CharacterProfileBlock entityId={entityId} />
                                </div>
                            </div>
                            {/* BIBLE CARD VERSIONS: ONE strip per card, under the main picture (every kind) — never inside renderLooksStrip */}
                            <BiblePictureVersions entityId={entityId} />
                            {!noFace && <CastRefs entityId={entityId} name={char.name} />}
                            {/* One Story Bible: the entry's own Wardrobe + Inner life — the SAME fields Characters & Places
                                shows in the Writer's Room (bible-actions writeEntry); wardrobe is what the picture maker sends. */}
                            {groupSize === null && (
                                <div className="bdp-entry-words" data-entry-words={entityId}>
                                    {!voiceOnly && <div className="bdp-field"><span className="bdp-label">Wardrobe</span>
                                        <EditText multiline value={char.appearance?.clothing ?? ''} placeholder="What they wear…" title="Click to edit — sent with every picture of them"
                                            onSave={(v) => { try { bibleActions.writeEntry(entityId, { wardrobe: v }); } catch (err) { appToast.error('The wardrobe was not saved.', err instanceof Error ? err.message : String(err), 'Story Bible'); } }} />
                                    </div>}
                                    <div className="bdp-field"><span className="bdp-label">Inner life</span>
                                        <EditText multiline value={char.psychologicalProfile ?? ''} placeholder="Motivation, fears, contradictions…"
                                            onSave={(v) => { try { bibleActions.writeEntry(entityId, { innerLife: v }); } catch (err) { appToast.error('The inner life was not saved.', err instanceof Error ? err.message : String(err), 'Story Bible'); } }} />
                                    </div>
                                    <CharacterVoiceLine entityId={entityId} />
                                    {/* previs-1b-bodies: their body in the 3D room (from the age / looks words unless set by hand) */}
                                    {!voiceOnly && <div className="bdp-field"><span className="bdp-label">Body</span><BodyRow personId={entityId} /></div>}
                                </div>
                            )}

                            {/* Old per-scene look tiles REPLACED by the sequence-tied ContinuityStrip below.
                                (renderLooksStrip retained for location/object cards until they migrate.) */}

                            {!voiceOnly && <ContinuityStrip
                                entityName={char.name}
                                entityColor="#fb923c"
                                looks={char.looks}
                                scenes={scenes}
                                baseline={{ wardrobe: char.appearance?.clothing, hair: char.appearance?.hair }}
                                storyDays={glance?.perScene}
                                deptMarks={glance?.marks}
                                onOpenDept={(d) => setDeskDept(d)}
                                deptBoards={deptBoards}
                                deptSeed={deptSeed}
                                onDeptBoard={(d, next) => saveDeptBoard(entityId, d, next)}
                                formLane={continuityFormFor(char.continuity, scenes)}
                                props={continuityPropsFor(undefined /* TrackedProp travel — wired when extraction populates ProductionBibles.trackedProps */)}
                                buildContextPanel={(lane, sceneLabel) => briefing(lane, sceneLabel)!}
                                onLookImage={(sceneId, lane, url) => {
                                    // House law: EVERY continuity keyframe generation lands durably in the Bin.
                                    const sceneLabel = sceneId ? sceneLabelMap.get(sceneId) : undefined;
                                    void onSaveLookImage?.({ entityId, entityName: char.name, imageUrl: url, lane, sceneId, sceneLabel });
                                }}
                            />}

                        </>)}

                        {/* LOCATION */}
                        {loc && (<>
                            <div className="bdp-role-line">{loc.environment && loc.environment !== 'mixed' ? `${loc.environment} · ` : ''}Location</div>
                            {(() => {
                                const chips = [
                                    loc.timeOfDay && { k: 'Time', v: loc.timeOfDay },
                                    loc.environment && loc.environment !== 'mixed' && { k: 'Type', v: loc.environment },
                                    loc.weather && { k: 'Mood', v: loc.weather },
                                ].filter(Boolean) as { k: string; v: string }[];
                                return chips.length > 0 && (
                                    <div className="bdp-chips">
                                        {chips.map(c => <span key={c.k} className="bdp-chip"><span className="bdp-chip__k">{c.k}</span> <b>{c.v}</b></span>)}
                                    </div>
                                );
                            })()}
                            {(loc.keyFeatures || []).length > 0 && (
                                <div className="bdp-bio">{(loc.keyFeatures || []).join(', ')}</div>
                            )}

                            {/* WHEN — states across the film (temporal), on the scene timeline */}
                            {renderLooksStrip(loc.name, loc.looks, 'location', { title: 'When — states across the film', hint: 'how it changes over time' })}
                            <BiblePictureVersions entityId={entityId} />

                            {/* WHERE — zones (spatial): spots within this place */}
                            <div className="bdp-section-title bdp-track-title">
                                Where — zones <span className="bdp-track-hint">spots within this place</span>
                            </div>
                            {(loc.angles || []).length > 0 && (
                                <div className="zone-library-grid">
                                    {(loc.angles || []).map(zone => (
                                        <div key={zone.id} className={`zone-chip ${zone.canonicalView ? 'zone-chip--anchor' : ''}`}>
                                            <div className="zone-chip-thumb">
                                                {zone.imageUrl ? <img src={zone.imageUrl} alt={zone.label} /> : <span className="zone-chip-placeholder">🏞</span>}
                                            </div>
                                            <input className="zone-chip-label" value={zone.label} onChange={e => updateLocationZone(entityId, zone.id, { label: e.target.value })} />
                                            {(zone.spatialKeywords || []).length > 0 && (
                                                <div className="zone-chip-keywords">
                                                    {zone.spatialKeywords.slice(0, 3).map(kw => <span key={kw} className="zone-chip-kw">{kw}</span>)}
                                                </div>
                                            )}
                                            <div className="zone-chip-controls">
                                                <button className={`zone-anchor-btn ${zone.canonicalView ? 'active' : ''}`} onClick={() => setCanonicalZone(entityId, zone.canonicalView ? '' : zone.id)}>⭐</button>
                                                <button className="zone-remove-btn" onClick={() => removeLocationZone(entityId, zone.id)}>✕</button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <button className="bdp-upload-btn" style={{ marginBottom: 8 }} onClick={async () => {
                                const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
                                inp.onchange = async () => {
                                    const files = Array.from(inp.files || []); if (!files.length) return;
                                    await Promise.all(files.map(async (file: File) => {
                                        const dataUrl = await new Promise<string>(res => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsDataURL(file); });
                                        const tempId = `zone-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                                        addLocationZone(entityId, { id: tempId, label: '…analyzing', imageUrl: dataUrl, cameraPosition: '', framingType: 'wide', spatialKeywords: [], uploadedByUser: true });
                                        const fallbackLabel = file.name.replace(/\.[^.]+$/, '');
                                        const read = async (): Promise<void> => {
                                            try {
                                                const resp = await fetch('/api/analyze-location-image', { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify({ imageBase64: dataUrl, locationName: loc.name, llmKeys: getLLMKeyBag(), brain: getSelectedBrain() }) });
                                                const a = await resp.json().catch(() => ({}));
                                                if (resp.ok) { saySwitched(a); updateLocationZone(entityId, tempId, { label: a.suggestedLabel || 'Zone', spatialKeywords: a.spatialKeywords || [], framingType: a.framingType || 'wide', cameraPosition: a.cameraPosition || '', cameraVector: a.cameraVector }); }
                                                else {
                                                    // ai-switch-offer: the AI can't answer → [Use X] re-reads THIS zone picture; else the plain reason, said.
                                                    const said = offerFromBody(a, 'The zone picture could not be read', () => { void read(); });
                                                    if (!said) console.error('[BibleStudio] the zone picture could not be read:', a.error ?? resp.status);
                                                    updateLocationZone(entityId, tempId, { label: fallbackLabel });
                                                }
                                            } catch (e) { console.error('[BibleStudio] the zone picture could not be read:', e); updateLocationZone(entityId, tempId, { label: fallbackLabel }); }
                                        };
                                        await read();
                                    }));
                                };
                                inp.click();
                            }}>
                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                Add zone
                            </button>

                            <button className={`bdp-details-toggle${detailsOpen ? ' open' : ''}`} onClick={() => setDetailsOpen(o => !o)}>
                                <span className="bdp-caret">▸</span> Edit details — time of day, atmosphere, key features
                            </button>
                            {detailsOpen && (<div className="bdp-details-body">
                            <div className="bdp-section-title">Details</div>
                            <BdpField label="Name" value={loc.name} onChange={v => updateLocationBible(entityId, { name: v })} />
                            <BdpField label="Time of Day" value={loc.timeOfDay || ''} onChange={v => updateLocationBible(entityId, { timeOfDay: v })} placeholder="Golden hour, Dawn…" />
                            <BdpField label="Atmosphere / Weather" value={loc.weather || ''} onChange={v => updateLocationBible(entityId, { weather: v })} multiline />
                            <BdpField label="Key Features" value={(loc.keyFeatures || []).join(', ')} onChange={v => updateLocationBible(entityId, { keyFeatures: v.split(',').map((s: string) => s.trim()).filter(Boolean) })} multiline />
                            <BdpField label="Extras / Background" value={loc.extras || ''} onChange={v => updateLocationBible(entityId, { extras: v })} multiline />

                            <div className="bdp-field">
                                <span className="bdp-label">Reference Photos <span style={{fontWeight:400,opacity:0.5}}>(up to 5 — guide the model)</span></span>
                                {/* Existing photos grid */}
                                {(loc.referenceImageUrls || (loc.referenceImageUrl ? [loc.referenceImageUrl] : [])).length > 0 && (
                                    <div className="bdp-ref-img-grid">
                                        {(loc.referenceImageUrls || (loc.referenceImageUrl ? [loc.referenceImageUrl] : [])).map((url, idx) => (
                                            <div key={idx} className="bdp-ref-img-wrap" style={{position:'relative'}}>
                                                <LocationRefPic refValue={url} alt={`Ref ${idx+1}`} />
                                                <button className="bdp-ref-remove" onClick={() => {
                                                    const current = loc.referenceImageUrls || (loc.referenceImageUrl ? [loc.referenceImageUrl] : []);
                                                    const updated = current.filter((_,i) => i !== idx);
                                                    updateLocationBible(entityId, { referenceImageUrls: updated, referenceImageUrl: updated[0] });
                                                }}>✕</button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {/* Upload button — shown when < 5 photos */}
                                {(loc.referenceImageUrls || (loc.referenceImageUrl ? [loc.referenceImageUrl] : [])).length < 5 && (
                                    <button className="bdp-upload-btn" style={{marginTop:6}} onClick={() => {
                                        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
                                        inp.onchange = async () => {
                                            // House law (durable media): each photo is stored as a file (putMediaToBin +
                                            // MediaKey); the Bible keeps the keys, never a data:/blob: URL.
                                            const files = Array.from(inp.files || []);
                                            const current = loc.referenceImageUrls || (loc.referenceImageUrl ? [loc.referenceImageUrl] : []);
                                            const pid = useProjectStore.getState().project?.id;
                                            if (!pid) { appToast.error('Open a project first.'); return; }
                                            const newUrls: string[] = [...current];
                                            try {
                                                const { putMediaToBin } = await import('@/lib/bin-media');
                                                const stamp = Date.now();
                                                for (const [i, file] of files.slice(0, 5 - current.length).entries()) {
                                                    const mediaKey = MediaKey.bibleReference(pid, `${entityId}:ref-${stamp}-${i}`);
                                                    await putMediaToBin(file, { mediaKey, type: 'bible', label: `${loc.name} — reference`, entityId });
                                                    newUrls.push(mediaKey);
                                                }
                                            } catch (err) {
                                                appToast.error(`Couldn't save the reference photo: ${err instanceof Error ? err.message : String(err)}`);
                                            }
                                            if (newUrls.length > current.length) updateLocationBible(entityId, { referenceImageUrls: newUrls, referenceImageUrl: newUrls[0] });
                                        };
                                        inp.click();
                                    }}>
                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                        Add reference photos
                                    </button>
                                )}
                            </div>

                            {(loc.shotIds || []).length > 0 && (<>
                                <div className="bdp-section-title">Appears In</div>
                                <div className="bible-card-scenes" style={{ padding: 0, marginBottom: 8 }}>
                                    {(loc.shotIds || []).map(sid => <span key={sid} className="bible-card-scene-badge">{sceneLabelMap.get(sid) || sid}</span>)}
                                </div>
                            </>)}
                            </div>)}
                        </>)}

                        {/* PROP */}
                        {obj && (<>
                            {renderLooksStrip(obj.name, obj.looks, 'prop')}
                            <BiblePictureVersions entityId={entityId} />
                            <div className="bdp-section-title">Details</div>
                            <BdpField label="Name" value={obj.name} onChange={v => updateObjectBible(entityId, { name: v })} />
                            <BdpField label="Description" value={obj.description || ''} onChange={v => updateObjectBible(entityId, { description: v })} multiline />
                            <BdpField label="Visual Details" value={obj.visualDetails || ''} onChange={v => updateObjectBible(entityId, { visualDetails: v })} multiline />
                            <BdpField label="Significance" value={obj.significance || ''} onChange={v => updateObjectBible(entityId, { significance: v })} multiline />
                            <BdpField label="Current State" value={obj.currentState || ''} onChange={v => updateObjectBible(entityId, { currentState: v })} />
                            <div className="bdp-field">
                                <span className="bdp-label">Reference Photo <span style={{fontWeight:400,opacity:0.5}}>(guides the model)</span></span>
                                {obj.referenceImageUrl ? (
                                    <div style={{position:'relative'}}>
                                        <LocationRefPic refValue={obj.referenceImageUrl} alt="Prop ref" />
                                        <button className="bdp-ref-remove" style={{position:'absolute',top:6,right:6,background:'rgba(239,68,68,0.8)',color:'#fff',border:'none',borderRadius:4,width:20,height:20,cursor:'pointer',fontSize:11}} onClick={() => updateObjectBible(entityId, { referenceImageUrl: undefined })}>✕</button>
                                    </div>
                                ) : (
                                    <button className="bdp-upload-btn" onClick={() => {
                                        const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
                                        // House law (durable media) — the location reference-photo pattern above: putMediaToBin + keep the KEY.
                                        inp.onchange = async () => {
                                            const file = inp.files?.[0]; if (!file) return;
                                            const pid = useProjectStore.getState().project?.id;
                                            if (!pid) { appToast.error('Open a project first.'); return; }
                                            try {
                                                const { putMediaToBin } = await import('@/lib/bin-media');
                                                const mediaKey = MediaKey.bibleReference(pid, `${entityId}:ref-${Date.now()}`);
                                                await putMediaToBin(file, { mediaKey, type: 'bible', label: `${obj.name} — reference`, entityId });
                                                updateObjectBible(entityId, { referenceImageUrl: mediaKey });
                                            } catch (err) {
                                                appToast.error(`Couldn't save the prop reference photo: ${err instanceof Error ? err.message : String(err)}`);
                                            }
                                        };
                                        inp.click();
                                    }}>
                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                                        Upload prop reference photo
                                    </button>
                                )}
                            </div>
                            {(obj.shotIds || []).length > 0 && (<>
                                <div className="bdp-section-title">Appears In</div>
                                <div className="bible-card-scenes" style={{ padding: 0, marginBottom: 8 }}>
                                    {(obj.shotIds || []).map(sid => <span key={sid} className="bible-card-scene-badge">{sceneLabelMap.get(sid) || sid}</span>)}
                                </div>
                            </>)}
                        </>)}

                    </div>
                </>
            )}

            {/* v1.12 Department desk — Wardrobe / Makeup & Hair for this character */}
            {char && deskDept && glance && !voiceOnly && (
                <DepartmentDesk
                    entityId={entityId}
                    name={char.name}
                    dept={deskDept}
                    onDeptChange={setDeskDept}
                    onClose={() => setDeskDept(null)}
                    scenes={scenes ?? []}
                    storyDays={glance.perScene}
                    presence={glance.presence.sceneIdx}
                    marks={glance.marks}
                    lines={spLines}
                    seed={deptSeed ?? {}}
                    buildContextPanel={(sceneLabel) => briefing(deskDept, sceneLabel)}
                />
            )}

            {/* Identity face workstation — the SAME image tool MuyBridge uses (ImageEditor, context=bible) */}
            {identityWs && (
                <ImageEditor
                    sourceUrl={identityWs.imageUrl}
                    context="bible"
                    label={`${entity?.name || 'Character'} · main image`}
                    initialPrompt={identityWs.prompt}
                    initialMode={identityWs.imageUrl ? 'recreate' : 'describe'}
                    contextPanel={briefing()}
                    priorVersions={identityPrior}
                    onResult={(newUrl, meta) => { if (entityType) onSetEntityImage?.(entityType, entityId, newUrl, meta); }}
                    onClose={() => { setIdentityWs(null); if (editorDirect) { setEditorDirect(false); onClose(); } }}
                />
            )}
        </div>
        </>
    ), document.body);
}

// ── Draggable Card Wrapper ──
function DraggableCard({
    id, initialX, initialY, children, onPositionChange, canvasScale,
}: {
    id: string; initialX: number; initialY: number;
    children: React.ReactNode;
    onPositionChange: (id: string, x: number, y: number) => void;
    canvasScale: number;
}): React.ReactElement {
    const [pos, setPos] = useState({ x: initialX, y: initialY });
    const dragRef = useRef<{ startX: number; startY: number; startCardX: number; startCardY: number } | null>(null);
    const isDragging = useRef(false);

    // Sync position when parent overrides (e.g. auto-arrange)
    useEffect(() => {
        setPos({ x: initialX, y: initialY });
    }, [initialX, initialY]);

    const onMouseDown = (e: React.MouseEvent) => {
        // Skip interactive children
        if ((e.target as HTMLElement).closest('[contenteditable="true"], button, textarea, input')) return;
        // Do NOT preventDefault — it suppresses the browser synthetic click event
        isDragging.current = false;
        dragRef.current = { startX: e.clientX, startY: e.clientY, startCardX: pos.x, startCardY: pos.y };

        const onMove = (me: MouseEvent) => {
            if (!dragRef.current) return;
            const dx = (me.clientX - dragRef.current.startX) / canvasScale;
            const dy = (me.clientY - dragRef.current.startY) / canvasScale;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) isDragging.current = true;
            if (isDragging.current) {
                setPos({ x: dragRef.current!.startCardX + dx, y: dragRef.current!.startCardY + dy });
            }
        };
        const onUp = (me: MouseEvent) => {
            if (dragRef.current && isDragging.current) {
                const dx = (me.clientX - dragRef.current.startX) / canvasScale;
                const dy = (me.clientY - dragRef.current.startY) / canvasScale;
                const nx = dragRef.current.startCardX + dx;
                const ny = dragRef.current.startCardY + dy;
                setPos({ x: nx, y: ny });
                onPositionChange(id, nx, ny);
            }
            dragRef.current = null;
            isDragging.current = false;
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    };

    return (
        <div
            className="bible-card-wrapper"
            style={{ left: pos.x, top: pos.y }}
            onMouseDown={onMouseDown}
        >
            {children}
        </div>
    );
}


// ════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ════════════════════════════════════════════════════════════

export default function BibleStudio({ concept, onToast }: BibleStudioProps) {
    // ── READS: derived from project-store (no bible-store) ──
    const productionBibles = useBibleView();

    // ── WRITES: direct to project-store via adapter ──
    const addCharacterBible = bibleActions.addCharacter;
    const addLocationBible = bibleActions.addLocation;
    const addObjectBible = bibleActions.addObject;
    const updateCharacterBible = bibleActions.updateCharacter;
    const updateLocationBible = bibleActions.updateLocation;
    const updateObjectBible = bibleActions.updateObject;
    const removeCharacterBible = bibleActions.removeCharacter;
    const removeLocationBible = bibleActions.removeLocation;
    const removeObjectBible = bibleActions.removeObject;
    const addLocationZone = bibleActions.addLocationZone;
    const updateLocationZone = bibleActions.updateLocationZone;
    const removeLocationZone = bibleActions.removeLocationZone;
    const setCanonicalZone = bibleActions.setCanonicalZone;

    // ── Visual Style: canonical source = project-store ──
    const visualStyle = useProjectStore(s => s.project?.visualStyle ?? DEFAULT_VISUAL_STYLE);
    // bible-page (2026-11-26): the chip tables + the write live in lib/bible-look (the AD's setLookPreset / setLookRows call the SAME setLookStyle).
    const updateStyle = (partial: Partial<VisualStyle>) => {
        try { setLookStyle(partial); }
        catch (err) { appToast.error('The film look was not saved.', err instanceof Error ? err.message : String(err), 'Story Bible'); }
    };

    // ── BRIDGE-S3 (2026-11-06): no more key-box engine choice here — that silently
    // picked the ENGINE (Google vs fal) by which key happened to be set, bypassing
    // the Studio Bridge's own priority. providerId/modelId are always null now:
    // the fetch sends providerKeys (the whole bag) with NO preferredProvider, and
    // the server's route() call decides. ──
    const resolveProvider = useCallback(() => {
        return { providerId: null as string | null, modelId: null as string | null, name: 'Bridge-routed by your key' };
    }, []);

    // ── Style panel open/close ──
    const [showStylePanel, setShowStylePanel] = useState(false);
    const stylePanelRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!showStylePanel) return;
        const handler = (e: MouseEvent) => {
            if (stylePanelRef.current && !stylePanelRef.current.contains(e.target as Node))
                setShowStylePanel(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showStylePanel]);

    // Canvas pan + zoom state
    const [pan, setPan] = useState({ x: 60, y: 60 });
    const [scale, setScale] = useState(1);
    const spaceHeld = useRef(false);
    const isPanning = useRef(false);
    const panStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
    const canvasRef = useRef<HTMLDivElement>(null);

     const sceneLabelMap = getSceneLabels(concept);

    // Scene list for the look→scene binding — MUST use the SAME `sc${i+1}` id scheme
    // that Deep Extraction writes onto look.sceneId (segmentIntoScenes ordinal), or the
    // dropdown can't match the stored id and silently falls back to "Any scene".
    const screenplayLines = useScreenplayStore((s) => s.document?.lines ?? EMPTY_BIBLE_ENTITIES);
    const anchorScenes = useMemo(() => {
        const segs = segmentIntoScenes(screenplayLines as import('@/lib/screenplay-model').ScreenplayLine[]);
        return segs.map((sc, i) => {
            const loc = (sc.heading || '').replace(/^(INT\.|EXT\.|INT\/EXT\.|I\/E\.)\s*/i, '').trim();
            return { id: `sc${i + 1}`, label: `Sc.${i + 1}${loc ? ' · ' + loc : ''}` };
        });
    }, [screenplayLines]);

    // ── Read from project-store (source of truth) with bible-store fallback ──
    const projectBibleEntities = useProjectStore((s) => s.project?.bibleEntities) ?? EMPTY_BIBLE_ENTITIES;
    const derivedBibles = useMemo(() => {
        if (projectBibleEntities.length > 0) return bibleEntitiesToProductionBibles(projectBibleEntities);
        return null;
    }, [projectBibleEntities]);

    const characters = derivedBibles?.characters ?? productionBibles?.characters ?? [];
    const locations  = derivedBibles?.locations  ?? productionBibles?.locations  ?? [];
    const objects    = derivedBibles?.objects    ?? productionBibles?.objects    ?? [];

    const [generatingAll, setGeneratingAll] = useState(false);

    // ── Bible image hydration: resolve IDB blobs for stale/expired URLs on mount ──
    // After page refresh / hard nav, blob: URLs die and CDN URLs may have expired.
    // This effect replaces them with fresh blob URLs from media-store (IDB).
    useEffect(() => {
        const allEntities = [...characters, ...locations, ...objects];
        if (allEntities.length === 0) return;

        let cancelled = false;
        (async () => {
            try {
                // Speed card (t_9e393d67): this ran on EVERY mount of the Bible (it was mounted hidden on every page)
                // and made a NEW blob: URL + a separate store write per card, one IDB read at a time: dozens of
                // project writes spread over seconds, each re-rendering everything that reads the project, and a
                // leaked blob per card per visit. Now: the shared URL cache (same picture = same URL, made once),
                // all cards resolved in parallel, and only the cards whose URL actually changed are written,
                // in one synchronous batch (one re-render).
                const { resolveMediaUrl } = await import('@/lib/media-url-cache');
                const pStore = useProjectStore.getState();
                const projectId = pStore.project?.id;
                if (!projectId || cancelled) return;

                const resolved = await Promise.all(allEntities.map(async (entity) => {
                    // Find the matching bible entity in project-store to get media.imageRef
                    const projEntity = pStore.project?.bibleEntities.find(e => e.id === entity.id);
                    const imageRef = projEntity?.media?.imageRef;
                    // ponytail: a blob: URL dies with the page that made it, so a stored one may be stale —
                    // re-resolve (the cache hands back the live one made this session).
                    // Skip if no image was ever generated
                    if (!entity.imageUrl && !imageRef) return null;
                    // Try to resolve from IDB using the actual stored imageRef key
                    const url = await resolveMediaUrl(imageRef || MediaKey.bibleImage(projectId, entity.id));
                    return url ? { id: entity.id, url } : null;
                }));
                if (cancelled) return;
                const now = useProjectStore.getState().project?.bibleEntities ?? [];
                const changed = resolved.filter((r): r is { id: string; url: string } =>
                    !!r && now.find((e) => e.id === r.id)?.imageUrl !== r.url);
                for (const { id, url } of changed) useProjectStore.getState().updateBibleEntity(id, { imageUrl: url });
            } catch (e) {
                console.warn('[Bible Hydration] Non-fatal:', e);
            }
        })();
        return () => { cancelled = true; };
    // Run once when entities are first available
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [characters.length, locations.length, objects.length]);

    // ─── Convert any image URL to base64 data URL (required by vision API) ───

    // ─── Extract individuals from a group character card ───

    // ── Generate Single Card Image ──
    const [generatingCards, setGeneratingCards] = useState<Set<string>>(new Set());

    // ── Bible image save: ONE shared helper (src/lib/bible-media.ts) — no local copy. ──
    // It handles version history, "pick a version" re-pointing, recipes, and loud failures.
    const persistBibleImage = useCallback(
        (entityType: string, entityId: string, newImageUrl: string, meta?: PersistBibleImageMeta) =>
            persistBibleImageShared(entityType, entityId, newImageUrl, meta),
        [],
    );

    // ── Convert remote CDN URLs to local blob URLs for instant display ──
    // Without this, fal.ai CDN URLs stream progressively ("fax machine" effect).
    const toBlobUrl = useCallback(async (url: string): Promise<string> => {
        if (!url || url.startsWith('blob:') || url.startsWith('data:')) return url;
        try {
            const resp = await fetch(url);
            const blob = await resp.blob();
            return URL.createObjectURL(blob);
        } catch {
            return url; // Fallback to CDN URL if conversion fails
        }
    }, []);

    const generateOneImage = useCallback(async (cardType: 'character' | 'location' | 'object', cardId: string) => {
        console.log(`[generateOneImage] Entry point: cardType=${cardType}, cardId=${cardId}`);
        if (generatingCards.has(cardId)) {
            console.log(`[generateOneImage] Early return: ${cardId} is already generating.`);
            return;
        }
        const { providerId, modelId } = resolveProvider();
        console.log(`[generateOneImage] Resolved provider: providerId=${providerId}, modelId=${modelId}`);
        // BRIDGE-S3: fail fast with the Bridge's own message when NO key can run this,
        // instead of letting the server's hand-written "need a Google or fal key" fire.
        {
            const { buildKeyBag } = await import('@/lib/ai/key-bag');
            const { canRun, missingKeyMessage } = await import('@/lib/studio-bridge/key-access');
            const bag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
            if (!canRun('text-to-image', bag)) {
                onToast?.(missingKeyMessage('text-to-image', bag), 'error');
                return;
            }
        }
        
        // leo-script-read: an empty character card is said plainly first (Bell), then it goes on — the same sentence the AD gets
        {
            const { bell } = await import('@/stores/error-log-store');
            const card = useProjectStore.getState().project?.bibleEntities.find((x) => x.id === cardId);
            const warn = card ? bibleActions.noLookYet(card) : null;
            if (warn) bell(warn, 'warning', undefined, 'Story Bible');
        }
        setGeneratingCards(prev => new Set(prev).add(cardId));
        // Honest job progress: this Bible picture in the ONE job list (time + the user's own usual time).
        const jobName = [...characters, ...locations, ...objects].find(x => x.id === cardId)?.name ?? 'a Story Bible card';
        startJob({ id: `bible:${cardId}`, kind: 'picture', engine: modelId || providerId || 'the picture engine', what: `${jobName}'s picture`,
            target: { kind: 'bible-entry', id: cardId, page: 'bible' }, estimate: { channel: 'image', ...(modelId ? { model: modelId } : {}) } });
        let jobSent = false;
        try {
            const charArg    = cardType === 'character' ? characters.filter(c => c.id === cardId) : [];
            const locArg     = cardType === 'location'  ? locations.filter(l => l.id === cardId)  : [];
            const objArg     = cardType === 'object'    ? objects.filter(o => o.id === cardId)    : [];
            
            const requestBody = {
                characters: charArg,
                locations: locArg,
                objects: objArg,
                worldContext: concept.title,
                visualStyle,
                providerId,
                modelId,
                // No size sent: bible-auto-roll makes it at the picture model's TOP size (shape-not-resolution).
                // providerKeys lets the bridge pick Google vs fal.
                providerKeys: getProviderConfig(),
            };
            jobSent = true;
            console.log(`[generateOneImage] Pre-fetch: fetching from /api/bible-auto-roll`);
            console.log(`[generateOneImage] Request payload:`, JSON.stringify(requestBody, null, 2));
            const res = await fetch('/api/bible-auto-roll', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify(requestBody),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || errData.message || `Image generation failed (HTTP ${res.status})`);
            }
            const data = await res.json();
            reportJob(`bible:${cardId}`, { phase: 'saving', note: 'saving the picture to your media' });
            // ── Usage tracking: record single-card bible generation cost ──
            recordUsageFromResponse(data);
            console.log('[generateOneImage] Response status:', res.status);
            console.log('[generateOneImage] Response body:', JSON.stringify(data, null, 2));

            for (const r of (data.characters || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    console.log('[generateOneImage] Updating entity', r.id, 'with imageUrl:', blobUrl.slice(0, 60));
                    updateCharacterBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('character', r.id, r.imageUrl); // persist + version history
                }
            }
            for (const r of (data.locations || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    console.log('[generateOneImage] Updating entity', r.id, 'with imageUrl:', blobUrl.slice(0, 60));
                    updateLocationBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('location', r.id, r.imageUrl);
                }
            }
            for (const r of (data.objects || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    console.log('[generateOneImage] Updating entity', r.id, 'with imageUrl:', blobUrl.slice(0, 60));
                    updateObjectBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('object', r.id, r.imageUrl);
                }
            }
            finishJob(`bible:${cardId}`);
        } catch (err) {
            failJob(`bible:${cardId}`, err instanceof Error ? err.message : 'unknown error', jobSent ? 'unknown' : 'no');
            onToast?.(`Image generation failed: ${err instanceof Error ? err.message : 'unknown error'}`, 'error');
        } finally {
            setGeneratingCards(prev => { const s = new Set(prev); s.delete(cardId); return s; });
        }
    }, [generatingCards, resolveProvider, characters, locations, objects, concept.title, visualStyle,
        updateCharacterBible, updateLocationBible, updateObjectBible, onToast, persistBibleImage, toBlobUrl]);

    // ── Generate All Images ──
    const generateAllImages = useCallback(async () => {
        if (generatingAll) return;
        const { providerId, modelId } = resolveProvider();
        {
            const { buildKeyBag } = await import('@/lib/ai/key-bag');
            const { canRun, missingKeyMessage } = await import('@/lib/studio-bridge/key-access');
            const bag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
            if (!canRun('text-to-image', bag)) {
                onToast?.(missingKeyMessage('text-to-image', bag), 'error');
                return;
            }
        }

        // ── FIX 1: Register all card IDs for per-card loading animation ──
        const allCardIds = [
            ...characters.map(c => c.id),
            ...locations.map(l => l.id),
            ...objects.map(o => o.id),
        ];
        setGeneratingCards(prev => {
            const s = new Set(prev);
            allCardIds.forEach(id => s.add(id));
            return s;
        });
        setGeneratingAll(true);
        onToast?.('Generating images for all cards…', 'info');
        try {
            const res = await fetch('/api/bible-auto-roll', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    characters,
                    locations,
                    objects,
                    worldContext: concept.title,
                    visualStyle,
                    providerId,
                    modelId,
                    providerKeys: getProviderConfig(),
                }),
            });
            if (!res.ok) {
                const errData = await res.json().catch(() => ({}));
                throw new Error(errData.error || errData.message || `Image generation failed (HTTP ${res.status})`);
            }
            const data = await res.json();
            // ── Usage tracking: record batch bible generation cost ──
            recordUsageFromResponse(data);

            for (const r of (data.characters || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    updateCharacterBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('character', r.id, r.imageUrl);
                }
            }
            for (const r of (data.locations || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    updateLocationBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('location', r.id, r.imageUrl);
                }
            }
            for (const r of (data.objects || []) as { id: string; imageUrl: string | null }[]) {
                if (r.imageUrl) {
                    const blobUrl = await toBlobUrl(r.imageUrl);
                    updateObjectBible(r.id, { imageUrl: blobUrl });
                    persistBibleImage('object', r.id, r.imageUrl);
                }
            }
            const total = (data.characters?.length ?? 0) + (data.locations?.length ?? 0) + (data.objects?.length ?? 0);
            onToast?.(`${total} images generated`, 'success');
        } catch (err) {
            onToast?.(`Image generation failed: ${err instanceof Error ? err.message : 'unknown error'}`, 'error');
        } finally {
            // Clear all per-card generating indicators
            setGeneratingCards(prev => {
                const s = new Set(prev);
                allCardIds.forEach(id => s.delete(id));
                return s;
            });
            setGeneratingAll(false);
        }
    }, [generatingAll, resolveProvider, characters, locations, objects, concept.title, visualStyle,
        updateCharacterBible, updateLocationBible, updateObjectBible, onToast, persistBibleImage, toBlobUrl]);

    // AI sidebar

    // Right-click context menu
    const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
    // Right-click ON a card → that card's own menu (Details · Image editor), not the board menu.
    const [cardMenu, setCardMenu] = useState<{ x: number; y: number; id: string; type: 'character' | 'location' | 'object' } | null>(null);
    // Cast tiers (owner 2026-10-30): the word next to each person's name; click it to promote/demote. The
    // arrange menu's Show rows hide tiers (a view only — bible-view-store). Right-click stays for actions.
    const tierLines = useScreenplayStore((s) => s.document?.lines) ?? EMPTY_LINES;
    const tierEntities = useProjectStore((s) => s.project?.bibleEntities);
    const hiddenTiers = useBibleViewStore((s) => s.hiddenTiers);
    const tierScenes = useProjectStore((s) => s.project?.scenes);
    const offKinds = useMemo(() => offScreenKinds(tierEntities, tierScenes), [tierEntities, tierScenes]);
    const tierById = useMemo(() => {
        const spoken = speakingNames(tierLines);
        // KLOTHO-A: a voice-only person has no tier (listed under Voices); tiers count on-screen tech lines
        const onScreen = screenLineCounts(tierScenes).present;
        const m = new Map<string, CastTier>();
        for (const e of tierEntities ?? []) if (e.type === 'character' && !isBackgroundGroup(e) && !offKinds.has(e.id)) m.set(e.id, castTierOf(e, spoken, onScreen));
        return m;
    }, [tierLines, tierEntities, tierScenes, offKinds]);
    const isHiddenByTier = (id: string) => { const t = tierById.get(id); return !!t && hiddenTiers.includes(t); };
    const hiddenCount = characters.filter((c) => isHiddenByTier(c.id)).length;
    // The picture tool request lives in bible-view-store (by id): the card menu's "Image editor" and the "Make its
    // picture" door (bible-actions makeItsPicture — Make box, canvas) are one door.
    const editorRequest = useBibleViewStore((s) => s.pictureToolId);
    const setEditorRequest = useBibleViewStore((s) => s.openPictureTool);
    const studioRef = useRef<HTMLDivElement>(null);

    // Sticky notes on canvas
    const [notes, setNotes] = useState<Array<{ id: string; text: string }>>([]);

    // Card positions (id → {x, y})
    const [positions, setPositions] = useState<Map<string, CardPos>>(new Map());


    // Selected card — drives the detail panel
    // t_3611f197: ONE door — the open card lives in bible-view-store (by entity id), so double-click here and the
    // AD's openBibleCard make the SAME openCard call. The type is read from which list holds the id.
    const openCardId = useBibleViewStore((s) => s.openCardId);
    const openCard = useBibleViewStore((s) => s.openCard);
    const selectedCard = useMemo(() => openCardOf(openCardId, { characters, locations, objects }), [openCardId, characters, locations, objects]);
    const setSelectedCard = useCallback((c: { id: string; type: 'character' | 'location' | 'object' } | null) => openCard(c?.id ?? null), [openCard]);
    // v1.19 "Open card ↗" from a storyboard pill: open that card's flip on arrival (one-shot hand-off, by id).
    useEffect(() => {
        try {
            const raw = sessionStorage.getItem('st-open-bible-card');
            if (!raw) return;
            sessionStorage.removeItem('st-open-bible-card');
            const req = JSON.parse(raw) as { id: string; type: 'character' | 'location' | 'object' };
            if (req?.id) setSelectedCard(req);
        } catch (err) {
            console.warn('[BibleStudio] open-card hand-off failed', err);
        }
    }, []);

    // Standalone lightbox URL — for inpaint/edit from inside the detail panel
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

    // ── Character LOOKS — create/iterate a new look in the Edit tool, land it durably ──
    const [lookEditState, setLookEditState] = useState<{ entityId: string; baseUrl: string } | null>(null);
    const persistCharacterLook = useCallback(async (entityId: string, imageUrl: string, name: string) => {
        try {
            const { putMediaToBin } = await import('@/lib/bin-media');
            const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
            const pStore = useProjectStore.getState();
            const projectId = pStore.project?.id;
            if (!projectId) return;
            const lookId = `look-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
            const mediaKey = `bible-look:${projectId}:${entityId}:${lookId}`;
            const blob = await fetch(imageUrl).then(r => r.blob());
            await putMediaToBin(blob, { mediaKey, type: 'bible', label: name, entityId });
            const blobUrl = URL.createObjectURL(blob);
            setCachedMediaUrl(mediaKey, blobUrl);
            pStore.addCharacterLook(entityId, { id: lookId, name, imageRef: mediaKey, imageUrl: blobUrl, createdAt: Date.now() });
        } catch (err) {
            console.error('[BibleStudio] persistCharacterLook failed:', err);
        }
    }, []);

    // ── Durable-save a continuity/look/face generation to the Bin, tagged for organization ──
    // House law: EVERY creation lands in the Bin as a durable MediaKey (never a blob: URL).
    // Tags drive Bin organization: character name + lane (wardrobe/makeup/hair/state/form/prop).
    const persistLookImage = useCallback(async (args: {
        entityId: string;
        entityName: string;
        imageUrl: string;
        lane?: string;           // continuity lane kind
        sceneId?: string;
        sceneLabel?: string;
        provider?: string;
    }): Promise<string | null> => {
        const { entityId, entityName, imageUrl, lane, sceneId, sceneLabel, provider } = args;
        try {
            if (!imageUrl) return null;
            const { putMediaToBin } = await import('@/lib/bin-media');
            const { setCachedMediaUrl } = await import('@/lib/media-url-cache');
            const pStore = useProjectStore.getState();
            const projectId = pStore.project?.id;
            if (!projectId) throw new Error('No active project — cannot save to Bin');
            const mediaKey = `look-img:${entityId}:${sceneId || 'main'}:${crypto.randomUUID().slice(0, 8)}`;
            const blob = await fetch(imageUrl).then(r => r.blob());
            // Tags: character name + lane + prop flag (lowercased, deduped). Drives Bin filters.
            const tagSet = new Set<string>();
            if (entityName) tagSet.add(entityName.trim().toLowerCase());
            if (lane) tagSet.add(lane.toLowerCase());
            if (lane === 'prop') tagSet.add('prop');
            const label = `${entityName}${lane ? ' · ' + lane : ''}${sceneLabel ? ' · ' + sceneLabel : ''}`;
            await putMediaToBin(blob, {
                mediaKey,
                type: 'bible',
                label,
                entityId,
                tags: Array.from(tagSet),
                lineage: { recipe: { tool: 'bible-look', params: { lane, sceneId }, engine: provider || 'unknown', timestamp: Date.now() } },
            });
            const blobUrl = URL.createObjectURL(blob);
            setCachedMediaUrl(mediaKey, blobUrl);
            return mediaKey;
        } catch (err) {
            console.error('[BibleStudio] persistLookImage failed:', err);
            appToast.error(`Couldn't save image to Bin: ${err instanceof Error ? err.message : 'unknown error'}`);
            return null;
        }
    }, []);

    // Mood Board overlay
    const [showMoodBoard, setShowMoodBoard] = useState(false);
    const [showDeepExtract, setShowDeepExtract] = useState(false);
    // Screenplay reference viewer (read-only, slides from left)
    const [showScreenplay, setShowScreenplay] = useState(false);
    const moodBoardHasRefs = typeof window !== 'undefined' && getSavedReferences().length > 0;

    // Assign default positions for new cards — use deterministic grid slot
    const getOrAssignPos = (id: string, fallbackIndex: number): CardPos => {
        if (positions.has(id)) return positions.get(id)!;

        const CARD_W = 240;
        const CARD_H = 300;
        const MARGIN_X = 80;
        const MARGIN_Y = 80;
        const COLS = 4;

        // Use deterministic fallbackIndex for layout to prevent cards stacking
        // on top of each other due to async `setPositions` batching during render.
        const col = fallbackIndex % COLS;
        const row = Math.floor(fallbackIndex / COLS);
        
        const newPos = { x: MARGIN_X + col * CARD_W, y: MARGIN_Y + row * CARD_H };
        
        // Enqueue the position so dragging works later
        setPositions(p => new Map(p).set(id, newPos));
        return newPos;
    };

    // ── Keyboard: spacebar for pan mode + Escape to close context menu ──
    useEffect(() => {
        const down = (e: KeyboardEvent) => {
            // When a Bible input/textarea has focus, yield ALL keyboard control
            if (useBibleStore.getState().isInputFocused) return;
            
            if (e.code === 'Space' && !e.repeat) {
                const tag = (e.target as HTMLElement).tagName;
                const editable = (e.target as HTMLElement).isContentEditable;
                if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !editable) {
                    e.preventDefault();
                    spaceHeld.current = true;
                    if (canvasRef.current) canvasRef.current.parentElement?.classList.add('space-held');
                }
            }
            // Z = zoom in, Shift+Z or X = zoom out (skip when typing in an input)
            if ((e.key === 'z' || e.key === 'Z') && !e.metaKey && !e.ctrlKey) {
                const tag = (e.target as HTMLElement).tagName;
                if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !(e.target as HTMLElement).isContentEditable) {
                    e.preventDefault();
                    if (e.shiftKey) {
                        setScale(s => Math.max(0.3, s * 0.85));
                    } else {
                        setScale(s => Math.min(2.5, s * 1.15));
                    }
                }
            }
        };
        const up = (e: KeyboardEvent) => {
            if (e.code === 'Space') { spaceHeld.current = false; if (canvasRef.current) canvasRef.current.parentElement?.classList.remove('space-held'); }
            if (e.key === 'Escape') setContextMenu(null);
        };
        window.addEventListener('keydown', down);
        window.addEventListener('keyup', up);
        return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
    }, []);

    // #65: Pan via mouse drag on canvas background (same grammar as Muybridge ReactFlow)
    // Space+drag still works as an accelerator (even when clicking on cards).
    const handleCanvasMouseDown = (e: React.MouseEvent) => {
        // If Space is held, always pan (even on cards)
        // Otherwise, only pan if clicking the canvas background itself
        const target = e.target as HTMLElement;
        const isCanvasBg = target.classList.contains('bible-canvas') || target.classList.contains('bible-studio');
        if (!spaceHeld.current && !isCanvasBg) return;
        isPanning.current = true;
        panStart.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
        if (canvasRef.current?.parentElement) canvasRef.current.parentElement.classList.add('is-panning');
        const onMove = (me: MouseEvent) => {
            if (!isPanning.current) return;
            setPan({ x: panStart.current.panX + (me.clientX - panStart.current.x), y: panStart.current.panY + (me.clientY - panStart.current.y) });
        };
        const onUp = () => {
            isPanning.current = false;
            if (canvasRef.current?.parentElement) canvasRef.current.parentElement.classList.remove('is-panning');
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    };

    // #65: Scroll/pinch → zoom at cursor (same as Muybridge ReactFlow)
    const handleWheel = (e: React.WheelEvent) => {
        // Don't intercept if user is scrolling inside a text field
        const tag = (e.target as HTMLElement).tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement).isContentEditable) return;
        e.preventDefault();
        const studioEl = studioRef.current;
        if (!studioEl) return;
        const rect = studioEl.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
        const newScale = Math.max(0.15, Math.min(3, scale * zoomFactor));
        const ratio = newScale / scale;
        setPan(p => ({
            x: cursorX - ratio * (cursorX - p.x),
            y: cursorY - ratio * (cursorY - p.y),
        }));
        setScale(newScale);
    };

    // ── Add new card (accepts optional canvas coords from right-click) ──
    const addChar = (canvasX?: number, canvasY?: number) => {
        const ch: CharacterBible = newCharacterBible();
        addCharacterBible(ch);
        if (canvasX !== undefined && canvasY !== undefined)
            setPositions(p => new Map(p).set(ch.id, { x: canvasX, y: canvasY }));
        onToast?.('Character added to Bible Studio', 'success');
    };
    const duplicateChar = (charId: string) => {
        const source = characters.find(c => c.id === charId);
        if (!source) return;
        const newId = `char-${Date.now()}`;
        const clone: CharacterBible = {
            ...source,
            id: newId,
            name: `${source.name} — Copy`,
            shotIds: [],
        };
        addCharacterBible(clone);
        // Position near the original
        const srcPos = positions.get(charId);
        if (srcPos) setPositions(p => new Map(p).set(newId, { x: srcPos.x + 30, y: srcPos.y + 30 }));
        setSelectedCard({ id: newId, type: 'character' });
        onToast?.(`Duplicated "${source.name}" → "${clone.name}"`, 'success');
    };
    const addLoc = (environment: 'interior' | 'exterior' = 'exterior', canvasX?: number, canvasY?: number) => {
        const loc: LocationBible = newLocationBible(environment);
        addLocationBible(loc);
        if (canvasX !== undefined && canvasY !== undefined)
            setPositions(p => new Map(p).set(loc.id, { x: canvasX, y: canvasY }));
        onToast?.(`${environment === 'interior' ? 'Interior' : 'Exterior'} location added`, 'success');
    };
    const addProp = () => {
        const obj: ObjectBible = newPropBible();
        addObjectBible(obj);
        onToast?.('Prop added to Bible Studio', 'success');
    };

    // ── Add sticky note on canvas ──
    const addNote = (canvasX: number, canvasY: number) => {
        const id = `note-${Date.now()}`;
        setNotes(n => [...n, { id, text: 'Double-click to edit…' }]);
        setPositions(p => new Map(p).set(id, { x: canvasX, y: canvasY }));
        onToast?.('Note added', 'info');
    };

    // ── Add a new angle from the most recently added location ──
    const addAngle = (canvasX: number, canvasY: number) => {
        const lastLoc = locations[locations.length - 1];
        if (!lastLoc) { addLoc('exterior', canvasX, canvasY); return; }
        const newLoc: LocationBible = {
            id: `loc-angle-${Date.now()}`,
            name: `${lastLoc.name} — New Angle`,
            angles: [], environment: lastLoc.environment,
            timeOfDay: lastLoc.timeOfDay, keyFeatures: [...(lastLoc.keyFeatures || [])],
            shotIds: [],
        };
        addLocationBible(newLoc);
        setPositions(p => new Map(p).set(newLoc.id, { x: canvasX, y: canvasY }));
        onToast?.(`New angle from "${lastLoc.name}"`, 'success');
    };

    // ── Right-click context menu ──
    const handleContextMenu = (e: React.MouseEvent) => {
        // Let the browser's native context menu through (spelling, cut/copy/paste) on editable
        // fields and anywhere inside the image editor modal — only the empty canvas gets the
        // custom menu.
        const target = e.target as HTMLElement;
        if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"], .iel-backdrop, .iel-content')) {
            return;
        }
        e.preventDefault();
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const cardEl = target.closest('[data-card-id]') as HTMLElement | null;
        if (cardEl?.dataset.cardId) {
            const id = cardEl.dataset.cardId;
            const ct = cardEl.dataset.cardtype;
            const type = ct === 'character' ? 'character' : ct === 'location' ? 'location' : 'object';
            setContextMenu(null);
            setCardMenu({ x: sx, y: sy, id, type });
            return;
        }
        setCardMenu(null);
        setContextMenu({
            x: sx, y: sy,
            canvasX: (sx - pan.x) / scale,
            canvasY: (sy - pan.y) / scale,
        });
    };


    const totalCards = characters.length + locations.length + objects.length + notes.length;

    // ── Layout mode + auto-arrange ──
    const [layoutMode, setLayoutMode] = useState<'free' | 'grid' | 'line' | 'type'>('free');
    const [spacingMultiplier, setSpacingMultiplier] = useState(1.5);
    const [showLayoutPopover, setShowLayoutPopover] = useState(false);
    const layoutPopoverRef = useRef<HTMLDivElement>(null);

    // Click-outside: dismiss layout popover
    useEffect(() => {
        if (!showLayoutPopover) return;
        const handler = (e: MouseEvent) => {
            if (layoutPopoverRef.current && !layoutPopoverRef.current.contains(e.target as Node)) {
                setShowLayoutPopover(false);
            }
        };
        const timeout = setTimeout(() => document.addEventListener('mousedown', handler), 0);
        return () => { document.removeEventListener('mousedown', handler); clearTimeout(timeout); };
    }, [showLayoutPopover]);

    const handleLayoutChange = useCallback((mode: 'free' | 'grid' | 'line' | 'type') => {
        setLayoutMode(mode);
        if (mode === 'free') return; // free = keep positions as-is

        const CARD_W = 220;
        const CARD_H = 260;
        const GAP = Math.round(24 * spacingMultiplier);
        const PAD = 40;

        // Collect all entity IDs in order
        const charIds = characters.map(c => c.id);
        const locIds  = locations.map(l => l.id);
        const objIds  = objects.map(o => o.id);
        const noteIds = notes.map(n => n.id);
        const allIds  = [...charIds, ...locIds, ...objIds, ...noteIds];

        const newPositions = new Map<string, CardPos>();

        if (mode === 'grid') {
            const cols = Math.max(1, Math.ceil(Math.sqrt(allIds.length)));
            allIds.forEach((id, i) => {
                const col = i % cols;
                const row = Math.floor(i / cols);
                newPositions.set(id, { x: PAD + col * (CARD_W + GAP), y: PAD + row * (CARD_H + GAP) });
            });
        } else if (mode === 'line') {
            allIds.forEach((id, i) => {
                newPositions.set(id, { x: PAD + i * (CARD_W + GAP), y: PAD });
            });
        } else if (mode === 'type') {
            let y = PAD;
            // people by tier: one row each — Principal, Supporting, Background (crowds/untiered last)
            const tierRow = (t: CastTier | undefined) => charIds.filter((id) => tierById.get(id) === t);
            const groups: { label: string; ids: string[] }[] = [
                ...CAST_TIERS.map((t) => ({ label: CAST_TIER_WORDS[t], ids: tierRow(t) })),
                { label: 'Groups', ids: tierRow(undefined) },
                { label: 'Locations', ids: locIds },
                { label: 'Props', ids: objIds },
            ];
            if (noteIds.length > 0) groups.push({ label: 'Notes', ids: noteIds });

            for (const group of groups) {
                group.ids.forEach((id, i) => {
                    newPositions.set(id, { x: PAD + i * (CARD_W + GAP), y });
                });
                if (group.ids.length > 0) y += CARD_H + GAP + 20; // extra gap between groups
            }
        }

        setPositions(newPositions);
        // Center the view on the arranged cards
        setPan({ x: 60, y: 60 });
        setScale(1);
    }, [characters, locations, objects, notes, spacingMultiplier, tierById]);

    return (
        <div
            ref={studioRef}
            className="bible-studio"
            onMouseDown={handleCanvasMouseDown}
            onWheel={handleWheel}
            onContextMenu={handleContextMenu}
            onClick={() => { setContextMenu(null); setCardMenu(null); }}
        >
            {/* ── Right-click on a CARD — actions for that card ── */}
            {cardMenu && (
                <div className="bible-context-menu" style={{ left: cardMenu.x, top: cardMenu.y }} onClick={e => e.stopPropagation()}>
                    <button className="bcm-item" onClick={() => { setSelectedCard({ id: cardMenu.id, type: cardMenu.type }); setCardMenu(null); }}>
                        <span className={`bcm-icon ${cardMenu.type === 'character' ? 'bcm-char' : cardMenu.type === 'location' ? 'bcm-loc' : 'bcm-prop'}`} style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="1" /><path d="M7 9h10M7 13h10M7 17h6" /></svg>
                        </span> Details
                    </button>
                    <button className="bcm-item" onClick={() => { setSelectedCard({ id: cardMenu.id, type: cardMenu.type }); setEditorRequest(cardMenu.id); setCardMenu(null); }}>
                        <span className={`bcm-icon ${cardMenu.type === 'character' ? 'bcm-char' : cardMenu.type === 'location' ? 'bcm-loc' : 'bcm-prop'}`} style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="1" /><circle cx="8.5" cy="8.5" r="1.5" /><path d="M21 15l-5-5L5 21" /></svg>
                        </span> Image editor
                    </button>
                    {/* Same door as Details → ⋯ → Remove from the Bible: asks first, one Ctrl+Z brings it back (bible-undo.ts). */}
                    <button className="bcm-item" onClick={async () => {
                        const { id, type } = cardMenu;
                        setCardMenu(null);
                        const list: { id: string; name?: string }[] = type === 'character' ? characters : type === 'location' ? locations : objects;
                        const name = list.find((e) => e.id === id)?.name || 'this card';
                        if (!(await askConfirm({ message: `Remove ${name} from the Bible? Ctrl+Z brings it back.`, okLabel: 'Remove', danger: true }))) return;
                        if (type === 'character') bibleActions.removeCharacter(id);
                        else if (type === 'location') bibleActions.removeLocation(id);
                        else bibleActions.removeObject(id);
                        if (selectedCard?.id === id) setSelectedCard(null);
                    }}>
                        <span className="bcm-icon" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>
                        </span> Remove from the Bible
                    </button>
                </div>
            )}
            {/* ── Right-click Context Menu ── */}
            {contextMenu && (
                <div
                    className="bible-context-menu"
                    style={{ left: contextMenu.x, top: contextMenu.y }}
                    onClick={e => e.stopPropagation()}
                >
                    <button className="bcm-item" onClick={() => { addChar(contextMenu.canvasX, contextMenu.canvasY); setContextMenu(null); }}>
                        <span className="bcm-icon bcm-char" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="7" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>
                        </span> Add Character
                    </button>
                    <button className="bcm-item" onClick={() => { addLoc('exterior', contextMenu.canvasX, contextMenu.canvasY); setContextMenu(null); }}>
                        <span className="bcm-icon bcm-loc" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" /><circle cx="12" cy="9" r="2.5" /></svg>
                        </span> Add Location — Exterior
                    </button>
                    <button className="bcm-item" onClick={() => { addLoc('interior', contextMenu.canvasX, contextMenu.canvasY); setContextMenu(null); }}>
                        <span className="bcm-icon bcm-loc" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 21V9" /></svg>
                        </span> Add Location — Interior
                    </button>
                    <button className="bcm-item" onClick={() => { addAngle(contextMenu.canvasX, contextMenu.canvasY); setContextMenu(null); }}>
                        <span className="bcm-icon bcm-angle" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="22 2 11 13" /><polygon points="22 2 15 22 11 13 2 9 22 2" /></svg>
                        </span> New Angle {locations.length > 0 ? `(${locations[locations.length - 1]?.name})` : ''}
                    </button>
                    <div className="bcm-divider" />
                    <button className="bcm-item" onClick={() => { addNote(contextMenu.canvasX, contextMenu.canvasY); setContextMenu(null); }}>
                        <span className="bcm-icon bcm-note" style={{ fontSize: '12px', lineHeight: 1 }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                        </span> Add Note
                    </button>
                </div>
            )}
            {/* ── Canvas ── */}
            <div
                ref={canvasRef}
                className="bible-canvas"
                style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})` }}
            >
                {/* Character cards */}
                {characters.map((char, i) => {
                    if (isHiddenByTier(char.id)) return null;
                    const pos = getOrAssignPos(char.id, i);
                    return (
                        <DraggableCard
                            key={char.id} id={char.id}
                            initialX={pos.x} initialY={pos.y}
                            canvasScale={scale}
                            onPositionChange={(id, x, y) => setPositions(p => new Map(p).set(id, { x, y }))}
                        >
                            <BibleCard
                                cardId={char.id}
                                type="character" name={char.name}
                                tier={tierById.get(char.id)}
                                offScreen={offKinds.get(char.id)}
                                onTier={(t) => { try { bibleActions.setCastTier(char.id, t); } catch (err) { appToast.error(err instanceof Error ? err.message : String(err)); } }}
                                imageUrl={char.imageUrl}
                                sceneIds={char.shotIds || []}
                                sceneLabelMap={sceneLabelMap}
                                isGenerating={generatingCards.has(char.id)}
                                frontContent={
                                    (char.personality || char.appearance?.age) ? (
                                        <span>{[char.appearance?.age, char.personality].filter(Boolean).join(' · ').slice(0, 60)}</span>
                                    ) : undefined
                                }
                                onGenerate={() => generateOneImage('character', char.id)}
                                onSelect={() => setSelectedCard({ id: char.id, type: 'character' })}
                            />
                        </DraggableCard>
                    );
                })}

                {/* Location cards */}
                {locations.map((loc, i) => {
                    const pos = getOrAssignPos(loc.id, characters.length + i);
                    return (
                        <DraggableCard
                            key={loc.id} id={loc.id}
                            initialX={pos.x} initialY={pos.y}
                            canvasScale={scale}
                            onPositionChange={(id, x, y) => setPositions(p => new Map(p).set(id, { x, y }))}
                        >
                            <BibleCard
                                cardId={loc.id}
                                type="location" name={loc.name}
                                imageUrl={loc.imageUrl}
                                sceneIds={loc.shotIds || []}
                                sceneLabelMap={sceneLabelMap}
                                isGenerating={generatingCards.has(loc.id)}
                                frontContent={
                                    ((loc.environment && loc.environment !== 'mixed') || loc.keyFeatures?.[0]) ? (
                                        <span>{[loc.environment !== 'mixed' && loc.environment, loc.keyFeatures?.[0]].filter(Boolean).join(' · ').slice(0, 60)}</span>
                                    ) : undefined
                                }
                                onGenerate={() => generateOneImage('location', loc.id)}
                                onSelect={() => setSelectedCard({ id: loc.id, type: 'location' })}
                            />
                        </DraggableCard>
                    );
                })}

                {/* Prop cards */}
                {objects.map((obj, i) => {
                    const pos = getOrAssignPos(obj.id, characters.length + locations.length + i);
                    return (
                        <DraggableCard
                            key={obj.id} id={obj.id}
                            initialX={pos.x} initialY={pos.y}
                            canvasScale={scale}
                            onPositionChange={(id, x, y) => setPositions(p => new Map(p).set(id, { x, y }))}
                        >
                            <BibleCard
                                cardId={obj.id}
                                type="prop" name={obj.name}
                                imageUrl={obj.imageUrl}
                                sceneIds={obj.shotIds || []}
                                sceneLabelMap={sceneLabelMap}
                                isGenerating={generatingCards.has(obj.id)}
                                frontContent={
                                    obj.description ? (
                                        <span>{obj.description.slice(0, 60)}</span>
                                    ) : undefined
                                }
                                onGenerate={() => generateOneImage('object', obj.id)}
                                onSelect={() => setSelectedCard({ id: obj.id, type: 'object' })}
                            />
                        </DraggableCard>
                    );
                })}
            </div>

            {/* ── Empty state ── */}
            {totalCards === 0 && (
                <div className="bible-empty-state">
                    <div className="bible-empty-icon">🎬</div>
                    <div className="bible-empty-title">Your production bible is empty</div>
                    <div className="bible-empty-sub">Add characters, locations, and props below →</div>
                </div>
            )}

            {/* #65: Bottom-left canvas controls — horizontal row matching Muybridge */}
            {hiddenCount > 0 && (
                <button type="button" className="bible-tier-hidden-note" onClick={() => useBibleViewStore.getState().setHiddenTiers([])}
                    title="Some people are hidden by tier (arrange menu → Show). Click to show everyone.">
                    {hiddenCount} hidden · Show all
                </button>
            )}
            <div className="bible-canvas-controls" ref={layoutPopoverRef}>
                <button
                    className="bible-canvas-ctrl-btn"
                    onClick={() => setScale(s => Math.min(3, s * 1.15))}
                    title="Zoom in"
                >
                    +
                </button>
                <button
                    className="bible-canvas-ctrl-btn"
                    onClick={() => setScale(s => Math.max(0.15, s * 0.85))}
                    title="Zoom out"
                >
                    −
                </button>
                <button
                    className="bible-canvas-ctrl-btn"
                    onClick={() => { setPan({ x: 60, y: 60 }); setScale(1); }}
                    title="Fit view"
                >
                    ⊡
                </button>
                <button
                    className={`bible-canvas-ctrl-btn${showLayoutPopover ? ' bible-canvas-ctrl-btn--active' : ''}`}
                    onClick={() => setShowLayoutPopover(!showLayoutPopover)}
                    title="Auto-arrange cards"
                >
                    ⊞
                </button>

                {/* Layout popover — opens upward from the grid button */}
                {showLayoutPopover && (
                    <div className="mv2-layout-menu" style={{ bottom: '100%', left: 0, right: 'auto', marginBottom: 6, transform: 'none' }}>
                        <button
                            className={`mv2-layout-option${layoutMode === 'grid' ? ' mv2-layout-option--active' : ''}`}
                            onClick={() => { handleLayoutChange('grid'); setShowLayoutPopover(false); }}
                        >
                            <span>Grid</span>
                        </button>
                        <button
                            className={`mv2-layout-option${layoutMode === 'line' ? ' mv2-layout-option--active' : ''}`}
                            onClick={() => { handleLayoutChange('line'); setShowLayoutPopover(false); }}
                        >
                            <span>Row</span>
                        </button>
                        <button
                            className={`mv2-layout-option${layoutMode === 'type' ? ' mv2-layout-option--active' : ''}`}
                            onClick={() => { handleLayoutChange('type'); setShowLayoutPopover(false); }}
                        >
                            <span>By Type</span>
                        </button>
                        {/* Show: hide whole tiers — a view only, the cards are untouched (bible-view-store) */}
                        <div className="mv2-layout-spacing-label" style={{ padding: '8px 12px 2px' }}>Show</div>
                        {CAST_TIERS.map((t) => (
                            <button key={t} role="menuitemcheckbox" aria-checked={!hiddenTiers.includes(t)}
                                className={`mv2-layout-option${!hiddenTiers.includes(t) ? ' mv2-layout-option--active' : ''}`}
                                onClick={() => useBibleViewStore.getState().toggleTier(t)}>
                                <span style={{ width: 12 }}>{hiddenTiers.includes(t) ? '' : '✓'}</span><span>{CAST_TIER_WORDS[t]}</span>
                            </button>
                        ))}
                        <div className="mv2-layout-spacing">
                            <span className="mv2-layout-spacing-label">Spacing</span>
                            <input
                                type="range"
                                min="0.5"
                                max="3"
                                step={0.25}
                                value={spacingMultiplier}
                                onChange={(e) => { setSpacingMultiplier(Number(e.target.value)); handleLayoutChange(layoutMode); }}
                                className="mv2-layout-slider"
                            />
                            <span className="mv2-layout-spacing-value">{spacingMultiplier}×</span>
                        </div>
                    </div>
                )}
            </div>

            {/* ── macOS-style Dock Toolbar ── */}
            <BibleDock
                onAddCharacter={addChar}
                onAddLocation={addLoc}
                onAddProp={addProp}
                onScreenplay={() => setShowScreenplay((v) => !v)}
                screenplayOpen={showScreenplay}
                onMoodBoard={() => setShowMoodBoard(true)}
                onDeepExtract={() => setShowDeepExtract((v) => !v)}
                deepExtractOpen={showDeepExtract}
                onGenerateAll={generateAllImages}
                generatingAll={generatingAll}
                totalCards={totalCards}
                moodBoardHasRefs={moodBoardHasRefs}
            />

            {/* ── Deep Extraction panel (Bible v2 two-pass pipeline) ── */}
            <DeepExtractPanel isOpen={showDeepExtract} onClose={() => setShowDeepExtract(false)} />

            {/* ── Background groups: extras, seats, Feature (Coverage C10) ── */}
            <BackgroundCastPanel />

            {/* ── Screenplay reference viewer (read-only) ── */}
            <ScreenplayViewer isOpen={showScreenplay} onClose={() => setShowScreenplay(false)} />

            {/* ── Bible Detail Panel ── */}
            <BibleDetailPanel
                selectedCard={selectedCard}
                characters={characters}
                locations={locations}
                objects={objects}
                updateCharacterBible={updateCharacterBible}
                updateLocationBible={updateLocationBible}
                updateObjectBible={updateObjectBible}
                removeCharacterBible={removeCharacterBible}
                removeLocationBible={removeLocationBible}
                removeObjectBible={removeObjectBible}
                addLocationZone={addLocationZone}
                updateLocationZone={updateLocationZone}
                removeLocationZone={removeLocationZone}
                setCanonicalZone={setCanonicalZone}
                generateOneImage={generateOneImage}
                onSetEntityImage={(type, id, dataUrl, meta) => { void persistBibleImage(type, id, dataUrl, meta); }}
                onSaveLookImage={(args) => persistLookImage(args)}
                onAddLook={(entityId, baseUrl) => setLookEditState({ entityId, baseUrl })}
                onUpdateLook={(entityId, lookId, updates) => useProjectStore.getState().updateCharacterLook(entityId, lookId, updates)}
                onRemoveLook={(entityId, lookId) => useProjectStore.getState().removeCharacterLook(entityId, lookId)}
                onAddLookFromAsset={(entityId, asset) => {
                    const pStore = useProjectStore.getState();
                    const ent = pStore.project?.bibleEntities.find(e => e.id === entityId);
                    pStore.addCharacterLook(entityId, {
                        name: `Look ${((ent?.looks?.length) ?? 0) + 1}`,
                        imageRef: asset.mediaKey || undefined,   // already durable in media-store
                        imageUrl: asset.imageUrl || undefined,
                    });
                }}
                scenes={anchorScenes}
                generatingCards={generatingCards}
                sceneLabelMap={sceneLabelMap}
                onClose={() => setSelectedCard(null)}
                onOpenLightbox={(url) => setLightboxUrl(url)}
                providerConfig={getProviderConfig()}
                onDuplicateCharacter={duplicateChar}
                editorRequest={editorRequest}
                onEditorRequestHandled={() => setEditorRequest(null)}
            />

            {/* ── The unified Image Editor (Bible door — opened from inside detail panel) ── */}
            {lightboxUrl && (
                <ImageEditor
                    sourceUrl={lightboxUrl}
                    context="bible"
                    onClose={() => setLightboxUrl(null)}
                    onResult={(newUrl, meta) => {
                        // BIBLE CARD VERSIONS: was an in-memory imageUrl only (lost on reload, no version) — now THE save (Bin + version).
                        if (selectedCard) void persistBibleImage(selectedCard.type, selectedCard.id, newUrl, meta);
                        setLightboxUrl(newUrl);
                    }}
                />
            )}

            {/* ── Look creator — Edit tool seeded with the base image; result lands as a new look ── */}
            {lookEditState && (
                <ImageEditor
                    sourceUrl={lookEditState.baseUrl}
                    context="bible"
                    label="New look — same character, new wardrobe/age/lighting"
                    onClose={() => setLookEditState(null)}
                    onResult={(newUrl) => {
                        const ent = lookEditState.entityId;
                        const existing = characters.find(c => c.id === ent)?.looks?.length ?? 0;
                        void persistCharacterLook(ent, newUrl, `Look ${existing + 1}`);
                        setLookEditState(null);
                    }}
                />
            )}

            {/* ── Mood Board Overlay with Look & Style ── */}
            <MoodBoard
                isOpen={showMoodBoard}
                onClose={() => setShowMoodBoard(false)}
                onConfirm={() => {
                    setShowMoodBoard(false);
                    onToast?.('Visual DNA saved — all future generations will inherit this look.', 'success');
                }}
            >
                {/* Look & Style controls injected into Mood Board */}
                <div className="bible-style-panel" style={{ position: 'relative', bottom: 'auto', left: 'auto', transform: 'none', width: '100%', maxWidth: '100%', animation: 'none', background: 'rgba(18, 18, 22, 0.6)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '12px', padding: '14px' }}>
                    {/* Starter looks — one click sets every row below, so the panel explains itself */}
                    <div className="bsp-row bsp-starters">
                        <span className="bsp-label">Start From</span>
                        <div className="bsp-presets">
                            {LOOK_PRESETS.map(p => {
                                const on = matchesLookPreset(visualStyle, p);
                                return (
                                    <button key={p.id} className={`bsp-preset ${on ? 'active' : ''}`}
                                        title={p.note} onClick={() => updateStyle(p.style)}>
                                        <span className="bsp-preset-swatch" style={{ background: p.swatch }} />
                                        <span className="bsp-preset-name">{p.label}</span>
                                        <span className="bsp-preset-note">{p.note}</span>
                                    </button>
                                );
                            })}
                            <button className="bsp-preset bsp-preset-clear" title="Back to no look"
                                onClick={() => updateStyle(LOOK_CLEAR)}>
                                <span className="bsp-preset-swatch" style={{ background: 'repeating-linear-gradient(45deg,rgba(255,255,255,0.05) 0 4px,transparent 4px 8px)' }} />
                                <span className="bsp-preset-name">Clear</span>
                                <span className="bsp-preset-note">Start blank</span>
                            </button>
                        </div>
                        <span className="bsp-starters-hint">A look is just these six rows, pre-set. Pick one, then tune below.</span>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Film / Camera</span>
                        <div className="bsp-chips">
                            {FILM_STOCKS.map(f => (
                                <button key={f.value} className={`bsp-chip ${visualStyle.filmStock === f.value ? 'active' : ''}`} onClick={() => updateStyle({ filmStock: f.value })}>{f.label}</button>
                            ))}
                        </div>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Color Grade</span>
                        <div className="bsp-chips">
                            {COLOR_GRADES.map(c => (
                                <button key={c.value} className={`bsp-chip ${visualStyle.colorGrade === c.value ? 'active' : ''}`} onClick={() => updateStyle({ colorGrade: c.value })}>{c.label}</button>
                            ))}
                        </div>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Grain</span>
                        <div className="bsp-chips">
                            {GRAINS.map(g => (
                                <button key={g.value} className={`bsp-chip ${visualStyle.grain === g.value ? 'active' : ''}`} onClick={() => updateStyle({ grain: g.value })}>{g.label}</button>
                            ))}
                        </div>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Era</span>
                        <div className="bsp-chips">
                            {ERAS.map(e => (
                                <button key={e.value} className={`bsp-chip ${visualStyle.era === e.value ? 'active' : ''}`} onClick={() => updateStyle({ era: e.value })}>{e.label}</button>
                            ))}
                        </div>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Camera Body</span>
                        <div className="bsp-chips">
                            <button className={`bsp-chip ${!visualStyle.cameraBody || visualStyle.cameraBody === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: 'none' })}>Default</button>
                            {CAMERA_BODY_OPTIONS.map(c => (
                                <button key={c.value} className={`bsp-chip ${visualStyle.cameraBody === c.value ? 'active' : ''}`} onClick={() => updateStyle({ cameraBody: c.value })}>{c.label}</button>
                            ))}
                        </div>
                    </div>
                    <div className="bsp-row">
                        <span className="bsp-label">Lens Type</span>
                        <div className="bsp-chips">
                            <button className={`bsp-chip ${!visualStyle.lensType || visualStyle.lensType === 'none' ? 'active' : ''}`} onClick={() => updateStyle({ lensType: 'none' })}>Default</button>
                            {LENS_TYPE_OPTIONS.map(l => (
                                <button key={l.value} className={`bsp-chip ${visualStyle.lensType === l.value ? 'active' : ''}`} onClick={() => updateStyle({ lensType: l.value })}>{l.label}</button>
                            ))}
                        </div>
                    </div>
                </div>
            </MoodBoard>
        </div>
    );
}
