/* ═══════════════════════════════════════════════════════════════
   Story Town — Shot List Panel (V3.0 — Beat Extraction Engine)
   
   Reads/writes from project-store (single source of truth).
   Auto-populates ShotRow entries via DETERMINISTIC BEAT EXTRACTION —
   every dramatic beat produces a shot cluster (1-3 shots).
   
   Beat Engine: extracts ActionUnits → detects intent/emotion/result
   → assembles Beats → maps to ShotClusters with camera grammar.
   
   Rules:
   - A beat NEVER generates more than 3 shots
   - Every turn beat MUST include a reaction shot
   - Shots follow CHANGE, not dialogue
   - User can merge any adjacent shots (no restrictions)
   ═══════════════════════════════════════════════════════════════ */

'use client';
import { askConfirm } from '@/components/ui/confirm-host';

import { scriptCharacterNames } from '@/lib/entity-extractor';
import { useShotLinkStore } from '@/stores/shot-link-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { overlapsSelection, editableScriptText } from '@/lib/shot-script-link';
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import type { SceneNode, SceneAction } from '@/lib/entity-extractor';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ShotRow, Scene, Composition } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { cameraLine } from '@/lib/coverage/camera-card';
import { isCoverageTitle } from '@/lib/coverage/reconnect';
import { shotLineWords } from '@/lib/shot-read';
import { peopleLineSource, rowWords, shotCast, shotPeopleLine } from '@/lib/shot-bible-context';
import ShotAgreementLine from '@/components/coverage/ShotAgreementLine';
import type { MoveTerm } from '@/lib/coverage/move-terms';
import CameraCard from '@/components/coverage/CameraCard';
import ShotRowMenu from '@/components/coverage/ShotRowMenu';
import { deleteShot } from '@/components/coverage/shot-row-actions';
import { appToast } from '@/hooks/use-app-toast';
import './ShotListPanel.css';
import { formatShotLabel } from '@/lib/shot-label';
import { shotLetterOf } from '@/lib/shot-letters';
import { scriptSceneOrder, headingKey as headingKeyOf } from '@/lib/script-scene-order';
import { materializeScenesFromScreenplay } from '@/lib/materialize-scenes';
import CinematographerPanel from '@/components/cinematographer/CinematographerPanel';

/* ─── Directing Style presets for the inline bar ─── */
const DIRECTING_PRESETS_UI: { id: string; label: string; desc: string }[] = [
    { id: 'classical',       label: 'Classical',       desc: 'Traditional coverage' },
    { id: 'classical-comedy', label: 'Classical (comedy timing)', desc: 'Quick back-and-forth, hold on the reaction' },
    { id: 'french-new-wave', label: 'French New Wave', desc: 'Jump cuts, handheld' },
    { id: 'verite',          label: 'Verite',          desc: 'Documentary realism' },
    { id: 'soviet-montage',  label: 'Soviet Montage',  desc: 'Rhythmic cutting' },
    { id: 'wong-kar-wai',    label: 'Wong Kar-Wai',    desc: 'Poetic, atmospheric' },
    { id: 'dogma95',         label: 'Dogma 95',        desc: 'Raw, naturalistic' },
];

const PRESET_VECTORS: Record<string, { changeSensitivity: number; cutAggression: number; subjectDistance: number; reactionBias: number }> = {
    'classical':       { changeSensitivity: 0.4, cutAggression: 0.3, subjectDistance: 0.5, reactionBias: 0.5 },
    // Derived from classical (card t_8dd0f370): higher reactionBias (the reaction IS
    // the punchline) and a little more cutAggression (quick back-and-forth).
    'classical-comedy': { changeSensitivity: 0.4, cutAggression: 0.45, subjectDistance: 0.5, reactionBias: 0.75 },
    'french-new-wave': { changeSensitivity: 0.7, cutAggression: 0.8, subjectDistance: 0.6, reactionBias: 0.3 },
    'verite':          { changeSensitivity: 0.2, cutAggression: 0.1, subjectDistance: 0.3, reactionBias: 0.2 },
    'soviet-montage':  { changeSensitivity: 0.9, cutAggression: 0.9, subjectDistance: 0.4, reactionBias: 0.7 },
    'wong-kar-wai':    { changeSensitivity: 0.5, cutAggression: 0.4, subjectDistance: 0.8, reactionBias: 0.4 },
    'dogma95':         { changeSensitivity: 0.3, cutAggression: 0.2, subjectDistance: 0.4, reactionBias: 0.3 },
};

const AXIS_META: { key: 'changeSensitivity' | 'cutAggression' | 'subjectDistance' | 'reactionBias'; label: string; lo: string; hi: string }[] = [
    { key: 'changeSensitivity', label: 'Sensitivity', lo: 'Coarse', hi: 'Granular' },
    { key: 'cutAggression',     label: 'Cut',         lo: 'Hold',   hi: 'Cut' },
    { key: 'subjectDistance',   label: 'Distance',    lo: 'Wide',   hi: 'Close' },
    { key: 'reactionBias',      label: 'Reaction',    lo: 'Implied', hi: 'Explicit' },
];

/* ─── Types ─── */

// Legacy ShotEntry kept as alias for backward compat during migration
export interface ShotEntry {
    id: string;
    sceneIndex: number;
    description: string;
    dramaticQuestion?: string;
    shotType?: string;
    source: 'user' | 'auto' | 'suggestion';
}


interface ShotListPanelProps {
    sceneGraph: SceneNode[];
    screenplayLines?: ScreenplayLine[];
    isOpen: boolean;
    onToggle: () => void;
    width?: number;
    zoom?: number;
    /** Hover/click on a shot → the script shows exactly that shot's words (v1.9). */
    onShotClick?: (shotId: string) => void;
    directingStyleId?: string;
    /** When true, hides the panel header (used when embedded in Navigator tabs) */
    embedded?: boolean;
    /** When false, disables the auto-populate effect (prevents dual-instance conflicts) */
    isActive?: boolean;
    /** Coverage (C13), optional — off in Write: show only this scene (numbers stay script numbers). */
    onlySceneId?: string;
    /** Coverage (C13), optional — off in Write: coverage marks per shot id (size colour on the
     *  dot + rail, a plain note). Rows with a mark
     *  carry data-shot-id so the page can scroll to them. */
    rowMarks?: Record<string, ShotRowMark>;
    /** Coverage (C13), optional — off in Write: the shot picked on the page (is-selected-match). */
    selectedShotId?: string | null;
    /** Coverage (C13), optional — off in Write: pointer on / off a row, right away (Write waits 0.4 s). */
    onShotHover?: (shotId: string | null) => void;
    /** Coverage STEP 6, optional — off in Write: a real CLICK on a row (never the hover), with Ctrl/Shift held or not
     *  (Ctrl/Shift+click = block several shots together; a plain click = that shot alone). */
    onShotPick?: (shotId: string, mods: { ctrl: boolean; shift: boolean }) => void;
    /** Coverage STEP 6, optional: the row menu's "Block together" (absent = not shown). */
    onBlockTogether?: (shotId: string) => void;
    /** Coverage (C16), optional — off in Write: shown on the right of the Directing row (the Blocking switch). */
    directingRight?: React.ReactNode;
    /** Coverage (C16c), optional — off in Write: lines drawn in the margin with no shot row yet, shown IN the
     *  list at their place in the script (ONE list — never a second box). */
    marginRows?: MarginShotRow[];
    /** storyboard-cleanup (owner 2026-11-25): the Storyboard's List view passes this — the 🎬 Cinematographer is
     *  Coverage's, so it is not drawn there (Coverage's shot list keeps it). */
    noCinematographer?: boolean;
}

/** Coverage (C16c): a margin line with no shot row yet — a plain row at its script place. */
export interface MarginShotRow {
    /** The coverage line id. */
    id: string;
    sceneId: string;
    /** The shot row it comes right after; null = before every row of the scene. */
    afterShotId: string | null;
    /** Setup label ("4T"). */
    label: string;
    color: string;
    /** Its own script words. */
    words: string;
    selected?: boolean;
    hovered?: boolean;
    onPick?: () => void;
    onHover?: (on: boolean) => void;
}

function MarginTimelineItem({ row }: { row: MarginShotRow }) {
    return (
        <div className={`shot-timeline-item${row.selected ? ' is-selected-match' : ''}${row.hovered ? ' is-hover-linked' : ''}`}
            data-margin-line={row.id}
            onMouseEnter={() => row.onHover?.(true)} onMouseLeave={() => row.onHover?.(false)}
            onClick={() => row.onPick?.()}>
            <div className="shot-tl-left">
                <span className="shot-tl-number" style={{ color: row.color }}>{row.label}</span>
            </div>
            <div className="shot-tl-rail is-sized"
                style={{ '--shot-rail-color': row.color } as React.CSSProperties}>
                <div className="shot-tl-dot" style={{ background: row.color }} />
            </div>
            <div className="shot-tl-right">
                <div className="shot-tl-action">{row.words}<span className="shot-tl-note">no shot row yet</span></div>
            </div>
        </div>
    );
}

/** Coverage's mark on one shot row (ShotListPanel `rowMarks`). */
export interface ShotRowMark {
    color: string;
    /** Setup label shown as the row number ("1A"). */
    label?: string;
    /** Plain words always shown on the row (e.g. "not on the script yet"). */
    note?: string;
    /** C16c: the crew's move word saved on the shot's camera move (the camera card's Move pull-down). */
    moveTerm?: MoveTerm | null;
    /** C16c: this shot's END is the next row's START (one continuous take) — a joining bar to the next row. */
    linkedToNext?: boolean;
    /** C16c: extra rows in this row's camera card (after Move). */
    cameraExtra?: React.ReactNode;
    /** t_4dcfdfab: the camera card's read-only "Sees:" line (Coverage: names inside the cone). Absent = no line. */
    cameraSees?: readonly string[];
    /** t_bf38c5aa: the camera card's read-only "Size:" words (lens + distance). Absent = the saved size. */
    cameraSize?: string | null;
    /** STEP 2 item 9: the shot has no margin line → a small dim "no lines" INSIDE its row (never a floating tag). */
    noLines?: boolean;
    /** STEP 6: this shot is blocked together with others (its number on the shared diagram). */
    together?: number;
    /** STEP 6: continuity — someone starts somewhere else than the shot before left them ("conductor jumps from 1B"). */
    jumpNote?: string;
    /** t_8ca711a6: why this shot, from its margin line ("Close on the turn.") — the camera line's hover words, in place of the dramatic question. */
    why?: string;
    /** Owner 2026-12-04: a shot with no script lines (Coverage & Blocking's "Add a camera") in a scene that HAS a screenplay —
     *  its optional "Attach to lines" link (no words of its own → a dim "Not on the script"). Absent = nothing said: working
     *  without a screenplay is a real way to work, never nagged. */
    attach?: () => void;
}

/* ─── Shot Inference ─── */

function inferDramaticQuestion(action: SceneAction): string {
    switch (action.intent) {
        case 'aggressive': return `What will ${action.character} do?`;
        case 'emotional': return `What is ${action.character} feeling?`;
        case 'passive': return `What is ${action.character} waiting for?`;
        case 'movement': return `Where is ${action.character} going?`;
        case 'interaction':
            return action.object
                ? `Why is the ${action.object} important?`
                : `What is ${action.character} doing?`;
        case 'communication': return `What does ${action.character} need to say?`;
        default: return `What happens to ${action.character}?`;
    }
}

/* ─── @mention autocomplete ─── */

interface MentionSuggestion {
    type: 'character' | 'location' | 'prop' | 'wardrobe' | 'makeup';
    label: string;
    icon: string;
}

const EMPTY_ENTITIES: import('@/lib/schema').BibleEntity[] = [];

function useMentionSuggestions(): MentionSuggestion[] {
    const projectEntities = useProjectStore((s) => s.project?.bibleEntities) ?? EMPTY_ENTITIES;

    const suggestions: MentionSuggestion[] = [];

    for (const e of projectEntities) {
        if (e.type === 'lora') continue; // a project LoRA is not an @-mention (it rides as the shot's Style LoRA)
        const mentionType: MentionSuggestion['type'] = e.type === 'object' ? 'prop' : e.type;
        const icon =
            e.type === 'character' ? '\u{1F464}' :
            e.type === 'location'  ? '\u{1F4CD}' :
            e.type === 'wardrobe'  ? '\u{1F457}' :   // 👗
            e.type === 'makeup'    ? '\u{1F484}' :   // 💄
            '\u{1F4E6}';                              // 📦 prop/object
        suggestions.push({ type: mentionType, label: e.name, icon });
    }

    return suggestions;
}

/* ═══════════════════════════════════════════════════════════════
   TIMELINE SHOT ITEM — Three-column layout
   LEFT: shot type + movement
   CENTER: colored dot rail (beat type) with hover popover
   RIGHT: action description
   ═══════════════════════════════════════════════════════════════ */

interface ShotTimelineItemProps {
    shot: ShotRow;
    /** Scene-aware label: "1A", "2C", etc. */
    shotLabel: string;
    onDelete: (id: string) => void;
    onShotClick?: () => void;
    onUpdateShot?: (shotId: string, updates: Partial<ShotRow>) => void;
    /** Is this shot part of a ping-pong pair with the next shot? */
    isPingPong?: boolean;
    /** Is this the last item in the list? (hides bottom rail) */
    isLast?: boolean;
    /** True when the words selected in the script overlap this shot's words. */
    isHighlighted?: boolean;
    /** True while this shot's words are lit in the script (hovered). */
    isHovered?: boolean;
    /** This shot's words are no longer in the script. */
    isOutOfStep?: boolean;
    /** The exact script words this shot covers, when they sit in one line (editable). */
    scriptWords?: string;
    /** Write edited words back INTO the screenplay (one-to-one). Returns false if not possible. */
    onEditScriptWords?: (newText: string) => boolean;
    /** Coverage (C13) mark — absent in Write. */
    mark?: ShotRowMark;
    /** The one people line (shotPeopleLine). Absent = nobody in this scene. */
    people?: string;
    /** Its hover: where the names come from (peopleLineSource). */
    peopleTitle?: string;
    /** The shot's own words (shotLineWords). */
    lineWords?: string;
    /** The saved description is only Coverage's old "<Size> on <names>" title. */
    autoTitle?: boolean;
    /** The crew's move word saved in Coverage ("Dolly left"). */
    moveTerm?: MoveTerm | null;
    /** Names written as names, never ALL CAPS (rowWords). */
    sayNames: (text: string) => string;
    /** Coverage (C13): pointer on / off the row, right away. */
    onHoverNow?: (on: boolean) => void;
    /** Coverage STEP 6: a real click on the row (Ctrl/Shift held or not). */
    onPick?: (mods: { ctrl: boolean; shift: boolean }) => void;
    /** Coverage STEP 6: the menu's "Block together". */
    onBlockTogether?: () => void;
}

/** C15: the camera card (components/coverage/CameraCard.tsx) reads every size from THE size table; the row's words: */
const IN_FRAME_WORD: Record<Composition, string> = { 'single': 'single', 'two-shot': 'two-shot', 'over-shoulder': 'over the shoulder', 'group': 'group' };

function ShotTimelineItem({ shot, shotLabel, onDelete, onShotClick, onUpdateShot, isPingPong, isHighlighted, isHovered, isOutOfStep, scriptWords, onEditScriptWords, mark, people, peopleTitle, lineWords, autoTitle, moveTerm, sayNames, onHoverNow, onPick, onBlockTogether }: ShotTimelineItemProps) {
    const [showPopover, setShowPopover] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [editValue, setEditValue] = useState(shot.action || '');
    const [showTypePicker, setShowTypePicker] = useState(false);
    // STEP 2 item 8: the row's right-click menu (the app's menu look; never the browser's)
    const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
    const closeMenu = useCallback(() => setMenuAt(null), []);
    const popoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    // C15 §6: the camera card shows Simple (Size + In frame) or Advanced — the project's Coverage switch.
    const closeCamera = useCallback(() => setShowTypePicker(false), []);

    // Focus textarea when editing starts
    useEffect(() => {
        if (isEditing && textareaRef.current) {
            const el = textareaRef.current;
            el.focus();
            // Move cursor to end of text
            el.setSelectionRange(el.value.length, el.value.length);
            // Auto-grow to show the whole shot — no manual dragging.
            el.style.height = 'auto';
            el.style.height = `${el.scrollHeight}px`;
        }
    }, [isEditing]);

    const beatType = shot.beatType || '';
    const comp = shot.shotComposition || 'single';
    const view = shot.viewType || 'standard';
    // t_8ca711a6: a row with a margin line says WHY it is there (mark.why) in place of the old dramatic question
    const dq = mark?.why ? undefined : shot.dramaticQuestion;

    // The row's camera line: Size · Angle · Movement · Lens (lib/coverage/camera-card cameraLine). Why this size, and how it is
    // framed, are its hover words.
    const displayLabel = cameraLine({ ...shot, moveTerm });
    const cameraTitle = [
        mark?.why ? sayNames(mark.why) : null, shot.framingModifier ?? null, IN_FRAME_WORD[comp] ?? comp,
        view === 'standard' ? null : view === 'pov' ? 'POV' : view, 'click for the camera',
    ].filter(Boolean).join(' · ');
    const emotion = shot.emotion && shot.emotion !== 'neutral' ? shot.emotion : null;

    // What we SEE happen: a description someone wrote wins; Coverage's old "<Size> on <names>" title (or no words) reads as
    // the shot's own lines. Nothing stored changes.
    const own = (shot.action ?? '').trim();
    const showsLine = !!lineWords && (!own || own === 'Shot' || own === '—' || autoTitle);
    const description = showsLine ? lineWords! : own === 'Shot' && mark ? '' : own;
    const displayText = sayNames(description) || '—';
    const editStart = scriptWords ?? description;
    const editHint = scriptWords !== undefined ? 'Double-click to edit — changes the screenplay too' : 'Double-click to edit description';

    const handleDotEnter = () => {
        if (popoverTimerRef.current) clearTimeout(popoverTimerRef.current);
        setShowPopover(true);
    };
    const handleDotLeave = () => {
        popoverTimerRef.current = setTimeout(() => setShowPopover(false), 200);
    };

    // Hover on row → navigate to screenplay location (only if not editing)
    const hoverNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleRowEnter = () => {
        if (isEditing) return;
        if (hoverNavTimerRef.current) clearTimeout(hoverNavTimerRef.current);
        hoverNavTimerRef.current = setTimeout(() => onShotClick?.(), 400);
    };
    const handleRowLeave = () => {
        if (hoverNavTimerRef.current) clearTimeout(hoverNavTimerRef.current);
    };

    // Save edit. v1.9: when the shot shows the script's own words, editing it edits the
    // SCREENPLAY (one-to-one) — the shot list and the script are the same text.
    const handleSaveEdit = () => {
        setIsEditing(false);
        const newText = editValue.trim();
        if (scriptWords !== undefined) {
            if (newText && newText !== scriptWords.trim()) {
                if (!onEditScriptWords?.(newText)) {
                    void import('@/lib/screenplay-alarm').then(({ screenplayAlarm }) =>
                        screenplayAlarm('That shot could not be written back into the screenplay. Nothing changed.',
                            'Its words were not found in one place in the script.'));
                }
            }
            return;
        }
        if (newText !== editStart) {
            onUpdateShot?.(shot.id, { action: newText, source: 'user' } as Partial<ShotRow>);
        }
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSaveEdit();
        } else if (e.key === 'Escape') {
            setIsEditing(false);
            setEditValue(editStart);
        }
    };

    // Format action text: highlight @mentions
    const renderAction = (text: string) => {
        const parts = text.split(/(@\w+)/g);
        return parts.map((part, i) =>
            part.startsWith('@')
                ? <span key={i} className="mention">{part}</span>
                : <span key={i}>{part}</span>
        );
    };

    return (
        <div
            className={`shot-timeline-item${expanded ? ' is-expanded' : ''}${isHighlighted ? ' is-selected-match' : ''}${isHovered ? ' is-hover-linked' : ''}${isOutOfStep ? ' is-out-of-step' : ''}${showTypePicker ? ' is-camera-open' : ''}${mark?.together ? ' is-selected-match' : ''}`}
            onMouseEnter={() => { onHoverNow?.(true); handleRowEnter(); }}
            onClick={onPick ? (e) => {
                // STEP 6: Ctrl/Shift+click = block several shots together; a plain click = this shot alone
                if (isEditing) return;
                const ctrl = e.ctrlKey || e.metaKey, shift = e.shiftKey;
                if (ctrl || shift) e.preventDefault();
                onPick({ ctrl, shift });
            } : undefined}
            onMouseLeave={() => { onHoverNow?.(false); handleRowLeave(); }}
            tabIndex={0}
            data-shot-row={shot.id}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenuAt({ x: e.clientX, y: e.clientY }); }}
            onKeyDown={(e) => {
                // STEP 2 item 7: the Delete key on the picked row deletes it (Esc never deletes). Not while typing.
                if (e.key !== 'Delete' || isEditing || e.target !== e.currentTarget) return;
                e.preventDefault();
                onDelete(shot.id);
            }}
            {...(mark ? { 'data-shot-id': shot.id } : {})}
            {...(mark?.together ? { 'data-together': String(mark.together) } : {})}
        >
            {isOutOfStep && !mark && (
                <span className="shot-tl-oos" title="This shot's words aren't in the screenplay (changed or removed), so it can't be shown there. See the bell.">
                    not in script
                </span>
            )}
            {/* LEFT — Shot dimensions (click to edit) */}
            <div className="shot-tl-left">
                {/* C16c: in Coverage the side shows only the setup tag (its size colour); the tag opens the
                    camera card — size / in frame / move live in its pull-downs only (one source, nothing cut off). */}
                {mark ? (
                    <span className="shot-tl-number shot-tl-type--clickable" style={{ color: mark.color, cursor: 'pointer' }}
                        data-camera-card-trigger={shot.id} title={`${displayLabel} · ${cameraTitle}`}
                        onClick={(e) => { e.stopPropagation(); setShowTypePicker(!showTypePicker); }}>
                        {mark.label ?? shotLabel}
                    </span>
                ) : <span className="shot-tl-number">{shotLabel}</span>}
                {/* the side is ONLY the name: the camera has its own line */}
            </div>

            {/* CENTER — Dot rail */}
            <div className={`shot-tl-rail${isPingPong ? ' is-pingpong' : ''}${mark ? ' is-sized' : ''}`}
                style={mark ? ({ '--shot-rail-color': mark.color } as React.CSSProperties) : undefined}>
                <div
                    className="shot-tl-dot"
                    data-beat={beatType}
                    style={mark ? { background: mark.color } : undefined}
                    onMouseEnter={handleDotEnter}
                    onMouseLeave={handleDotLeave}
                    onClick={(e) => {
                        e.stopPropagation();
                        // Future: toggle selection for linking
                    }}
                />
                {/* C16c: linked to the next shot = one continuous take — a solid bar down to the next row's dot. */}
                {mark?.linkedToNext && <div className="shot-tl-link" data-shot-link={shot.id} title="Linked: the next shot starts where this one's move ends"
                    style={{ position: 'absolute', left: '50%', top: '50%', bottom: -14, width: 4, marginLeft: -2, borderRadius: 2, background: '#f08a3c', pointerEvents: 'none' }} />}
                {/* Popover on hover */}
                {showPopover && (dq || emotion || beatType) && (
                    <div
                        className="shot-tl-popover visible"
                        onMouseEnter={handleDotEnter}
                        onMouseLeave={handleDotLeave}
                    >
                        {beatType && (
                            <div className="shot-tl-popover-beat" data-beat={beatType}>
                                {beatType}
                            </div>
                        )}
                        {dq && (
                            <div className="shot-tl-popover-question">
                                ❓ {dq}
                            </div>
                        )}
                        {emotion && (
                            <span className="shot-tl-popover-emotion">{emotion}</span>
                        )}
                        {shot.setupType && (
                            <div className="shot-tl-popover-setup">
                                🎥 {shot.setupType?.toUpperCase()}{shot.setupSide ? `-${shot.setupSide}` : ''}
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* RIGHT — Action description (double click to edit, click to expand) */}
            <div
                className="shot-tl-right"
                onClick={(_e) => {
                    if (isEditing) return;
                }}
                onDoubleClick={(e) => {
                    e.stopPropagation();
                    setIsEditing(true);
                    setEditValue(editStart);
                    setExpanded(true); // Auto-expand when editing
                }}
                title={!isEditing ? editHint : undefined}
            >
                <div className="shot-tl-action">
                    {isEditing ? (
                        <textarea
                            ref={textareaRef}
                            className="shot-tl-textarea"
                            value={editValue}
                            onChange={(e) => {
                                setEditValue(e.target.value);
                                // Keep growing as the text changes.
                                e.currentTarget.style.height = 'auto';
                                e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                            }}
                            onBlur={handleSaveEdit}
                            onKeyDown={handleKeyDown}
                            style={{
                                width: '100%',
                                minHeight: '60px',
                                background: 'rgba(0,0,0,0.3)',
                                border: '1px solid #4a9eff',
                                color: '#e2e8f0',
                                borderRadius: '4px',
                                padding: '6px',
                                fontSize: 'inherit',
                                fontFamily: 'inherit',
                                resize: 'vertical',
                                outline: 'none'
                            }}
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                        />
                    ) : (
                        <>
                            <span className="shot-tl-desc">
                                {shot.source === 'user' && !mark && !showsLine && (
                                    <span 
                                        style={{ 
                                            color: '#4a9eff', 
                                            fontSize: '11px', 
                                            marginRight: '6px', 
                                            opacity: 0.8,
                                            verticalAlign: 'baseline'
                                        }} 
                                        title="You manually edited this shot. The AI will not overwrite it."
                                    >
                                        ✎
                                    </span>
                                )}
                                {mark?.attach && !own
                                    ? <span className="shot-tl-words" data-shot-desc="" style={{ opacity: 0.6 }}>Not on the script</span>
                                    : <span className="shot-tl-words" data-shot-desc="" title={`${displayText}\n${editHint}`}>{renderAction(displayText)}</span>}
                                {mark?.attach && (
                                    <button type="button" className="vpb-desc-tab-link nodrag shot-tl-note" data-shot-attach="" style={{ color: 'inherit', textDecoration: 'underline', display: 'inline' }}
                                        title="Put this shot on script lines: press the first line in the margin and drag to the last, like drawing a line (Ctrl+Z undoes it)"
                                        onClick={(e) => { e.stopPropagation(); mark.attach!(); }}>Attach to lines</button>
                                )}
                                {/* STEP 2 item 9: Coverage's notes are a small tag on the description ("check this shot") */}
                                {mark && (mark.noLines || mark.note || isOutOfStep) && (
                                    <span className="shot-tl-note shot-tl-tag" title={mark.noLines ? undefined : mark.note} data-shot-note="">
                                        {mark.noLines ? 'no lines' : (mark.note ?? 'not in script')}
                                    </span>
                                )}
                            </span>
                            <span className="shot-tl-facts">
                                <span className="shot-tl-note shot-tl-camera" data-shot-camera="" data-camera-card-trigger={shot.id} role="button" title={cameraTitle}
                                    onClick={(e) => { e.stopPropagation(); setShowTypePicker(!showTypePicker); }}>{displayLabel}</span>
                                {/* t_f7da2c22 (Maya #44): who the camera sees — the faces the picture gets */}
                                {people && <span className="shot-tl-note" data-shot-people="" title={peopleTitle}>{people}</span>}
                            </span>
                            {/* one warning line; "+N more" opens the rest. Continuity is never silent: the jump is one of them */}
                            <ShotAgreementLine shotId={shot.id} oneLine jump={mark?.jumpNote} />
                        </>
                    )}
                </div>
                <button
                    className="shot-tl-delete"
                    onClick={(e) => { e.stopPropagation(); onDelete(shot.id); }}
                    title={mark ? 'Delete this shot (Ctrl+Z brings it back)' : 'Delete this shot'}
                    data-shot-delete={shot.id}
                >
                    ×
                </button>
            </div>
            {menuAt && (
                <ShotRowMenu shot={shot} x={menuAt.x} y={menuAt.y} close={closeMenu}
                    doors={{ showOnScript: () => onShotClick?.(), remove: onDelete, ...(onBlockTogether ? { blockTogether: onBlockTogether } : {}) }}
                    onError={(msg) => appToast.error('That did not work.', msg, 'Shot list')} />
            )}
            {/* C15 §6: the camera card opens right UNDER the clicked shot (whole row width). Same card in Coverage. */}
            {showTypePicker && (
                <div className="shot-tl-camera-slot">
                    <CameraCard shot={shot} onClose={closeCamera} moveTerm={mark?.moveTerm ?? null} extra={mark?.cameraExtra} sees={mark?.cameraSees ?? null} size={mark?.cameraSize ?? null} />
                </div>
            )}
        </div>
    );
}

/**
 * Detect if two adjacent shots form a "ping-pong" pair:
 * same setupType, alternating setupSide (A↔B)
 */
function isPingPongPair(a: ShotRow, b: ShotRow): boolean {
    if (!a.setupType || !b.setupType) return false;
    if (a.setupType !== b.setupType) return false;
    if (!a.setupSide || !b.setupSide) return false;
    return a.setupSide !== b.setupSide;
}

/* ─── Page Alignment Toggle ─── */

function PageAlignToggle() {
    const alignment = usePipelineUIStore((s) => s.pageAlignment);
    const setAlignment = usePipelineUIStore((s) => s.setPageAlignment);

    const options: { value: 'left' | 'center' | 'right'; title: string; lines: string }[] = [
        { value: 'left',   title: 'Align page left',   lines: 'M4 6h10M4 10h14M4 14h10M4 18h14' },
        { value: 'center', title: 'Align page center',  lines: 'M5 6h14M7 10h10M5 14h14M7 18h10' },
        { value: 'right',  title: 'Align page right',   lines: 'M10 6h10M6 10h14M10 14h10M6 18h14' },
    ];

    return (
        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
            {options.map(opt => (
                <button
                    key={opt.value}
                    onClick={(e) => { e.stopPropagation(); setAlignment(opt.value); }}
                    title={opt.title}
                    style={{
                        width: 22, height: 22, padding: 0, border: 'none', borderRadius: 3, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: alignment === opt.value ? 'rgba(201,165,78,0.15)' : 'transparent',
                        color: alignment === opt.value ? '#c9a54e' : 'rgba(148,163,184,0.35)',
                        transition: 'all 0.15s',
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <path d={opt.lines} />
                    </svg>
                </button>
            ))}
        </div>
    );
}

/* ─── Directing Style Bar (inline, collapsible) ─── */

/** C16: `right` = Coverage's Blocking switch, on the right of the Directing row (absent in Write).
 *  `shotCount` = the panel's shot total, shown right after the style ("Classical  24 shots"); absent = not shown. */
export function DirectingStyleBar({ right, shotCount }: { right?: React.ReactNode; shotCount?: number } = {}) {
    const [expanded, setExpanded] = useState(false);
    const [, setPresetOpen] = useState(false);
    const styleId = usePipelineUIStore((s) => s.preferredDirectingStyle);
    const storeVec = usePipelineUIStore((s) => s.styleVector);
    const setStyleId = usePipelineUIStore((s) => s.setPreferredDirectingStyle);
    const setStoreVec = usePipelineUIStore((s) => s.setStyleVector);

    const currentPreset = DIRECTING_PRESETS_UI.find(p => p.id === styleId);
    const currentLabel = currentPreset?.label || (styleId === 'custom' ? 'Custom' : 'Classical');
    const vec = storeVec || PRESET_VECTORS[styleId] || PRESET_VECTORS['classical'];

    const selectPreset = (id: string) => {
        setStyleId(id);
        setStoreVec(PRESET_VECTORS[id] || PRESET_VECTORS['classical']);
        setPresetOpen(false);
    };

    const updateAxis = (key: string, value: number) => {
        const newVec = { ...vec, [key]: value };
        setStoreVec(newVec);
        setStyleId('custom');
    };

    return (
        <div style={{
            borderBottom: '1px solid rgba(148,163,184,0.08)',
            padding: expanded ? '8px 12px 10px' : '6px 12px',
            transition: 'all 0.2s ease',
        }}>
            {/* Collapsed: compact badge + alignment toggle */}
            <div
                style={{
                    display: 'flex', alignItems: 'center', gap: 8,
                    userSelect: 'none',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}
                    onClick={() => setExpanded(!expanded)}>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                        style={{ transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s', color: 'rgba(148,163,184,0.4)' }}>
                        <polyline points="6 9 12 15 18 9"/>
                    </svg>
                    <span style={{ fontSize: '0.6rem', fontWeight: 600, color: 'rgba(148,163,184,0.5)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                        Directing
                    </span>
                    <span style={{
                        fontSize: '0.65rem', fontWeight: 500, color: '#c9a54e',
                        background: 'rgba(201,165,78,0.1)', padding: '2px 8px', borderRadius: 4,
                    }}>
                        {currentLabel}
                    </span>
                    {shotCount !== undefined && (
                        <span data-shot-count="" style={{ fontSize: '0.65rem', fontWeight: 500, color: 'rgba(148,163,184,0.6)', whiteSpace: 'nowrap' }}>
                            {shotCount === 1 ? '1 shot' : `${shotCount} shots`}
                        </span>
                    )}
                </div>
                {right && <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>{right}</div>}
            </div>

            {/* Expanded: presets + sliders */}
            {expanded && (
                <div style={{ marginTop: 8 }}>
                    {/* Preset chips */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
                        {DIRECTING_PRESETS_UI.map(p => (
                            <button
                                key={p.id}
                                onClick={() => selectPreset(p.id)}
                                style={{
                                    padding: '3px 8px', borderRadius: 4, border: 'none', cursor: 'pointer',
                                    fontSize: '0.6rem', fontWeight: 500, transition: 'all 0.15s',
                                    background: styleId === p.id ? 'rgba(201,165,78,0.2)' : 'rgba(255,255,255,0.04)',
                                    color: styleId === p.id ? '#c9a54e' : 'rgba(255,255,255,0.4)',
                                }}
                                title={p.desc}
                            >
                                {p.label}
                            </button>
                        ))}
                    </div>

                    {/* 4 axis sliders */}
                    {AXIS_META.map(axis => {
                        const val = vec[axis.key];
                        return (
                            <div key={axis.key} style={{ marginBottom: 4 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <span style={{ fontSize: '0.55rem', color: 'rgba(255,255,255,0.35)', width: 42, flexShrink: 0 }}>{axis.lo}</span>
                                    <input
                                        type="range"
                                        className="spe-style-slider"
                                        min={0}
                                        max={100}
                                        value={Math.round(val * 100)}
                                        onChange={(e) => updateAxis(axis.key, parseInt(e.target.value) / 100)}
                                        style={{
                                            flex: 1,
                                            background: `linear-gradient(to right, rgba(201,165,78,0.5) ${val * 100}%, rgba(255,255,255,0.06) ${val * 100}%)`,
                                        }}
                                    />
                                    <span style={{ fontSize: '0.55rem', color: 'rgba(255,255,255,0.35)', width: 42, textAlign: 'right', flexShrink: 0 }}>{axis.hi}</span>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

/* ─── Main Panel ─── */

/** v1.19.6: does this scene hold anything the USER made? Then it is never removed automatically.
 *  Pictures/videos, shots they made, and anything they set on a shot: the "In frame" text (by hand or
 *  from the AD), their own Size/Angle/Lens, a character version or pictures, removed cast, per-shot
 *  aspect, words they marked in the script — plus scene media. */
export { sceneHoldsUserWork } from '@/lib/materialize-scenes';

export default function ShotListPanel({ sceneGraph, screenplayLines, isOpen, onToggle, width, zoom, onShotClick, directingStyleId, embedded, isActive = true, onlySceneId, rowMarks, selectedShotId, onShotHover, onShotPick, onBlockTogether, directingRight, marginRows, noCinematographer }: ShotListPanelProps) {
    // ── Project store (single source of truth) ──
    // Speed card (t_9e393d67): read only the scenes + shots, not the whole project: a Bible picture, an autosave
    // stamp or a Muybridge edit no longer redraws the whole shot list.
    const projScenes = useProjectStore((s) => s.project?.scenes);
    const projShotRows = useProjectStore((s) => s.project?.shotRows);
    const project = useMemo(
        () => (projScenes && projShotRows ? { scenes: projScenes, shotRows: projShotRows } : null),
        [projScenes, projShotRows],
    );
    // Each row's facts, the same on every page: its words, its people (the SAME shotCast that picks the faces the picture
    // sends) and its move word. Display only.
    const projCoverage = useProjectStore((s) => s.project?.coverage);
    const projEntities = useProjectStore((s) => s.project?.bibleEntities) ?? EMPTY_ENTITIES;
    const sayNames = useCallback((text: string) => rowWords(text, projEntities), [projEntities]);
    const rowFacts = useMemo(() => {
        const out = new Map<string, { people?: string; peopleTitle?: string; lineWords: string; autoTitle: boolean; moveTerm: MoveTerm | null }>();
        const lines = screenplayLines ?? [];
        const p = { coverage: projCoverage, scenes: projScenes, shotRows: projShotRows };
        for (const r of projShotRows ?? []) {
            const cov = projCoverage?.[r.sceneId];
            const margin = cov?.lines.filter((l) => l.shotId === r.id).sort((a, b) => (a.id < b.id ? -1 : 1))[0]; // first by id (the list's rule)
            const lineWords = shotLineWords(r, projScenes?.find((s) => s.id === r.sceneId)?.techLines, margin, lines);
            const autoTitle = isCoverageTitle(r, projEntities);
            const cast = projEntities.some((e) => e.type === 'character') ? shotCast(r, lines, projEntities, p) : null;
            const someone = cast && (cast.byCamera || cast.inFrame.length || cast.offFrame.length);
            out.set(r.id, {
                lineWords, autoTitle, moveTerm: (margin && cov?.cameraMoves?.[margin.id]?.term) ?? null,
                ...(someone ? { people: shotPeopleLine(cast, projEntities, (autoTitle || !r.action?.trim()) ? lineWords : r.action), peopleTitle: peopleLineSource(cast) } : {}),
            });
        }
        return out;
    }, [projShotRows, projScenes, projCoverage, projEntities, screenplayLines]);
    const addShotRow = useProjectStore((s) => s.addShotRow);
    const updateShotRow = useProjectStore((s) => s.updateShotRow);
    const shotsForScene = useProjectStore((s) => s.shotsForScene);
    const updateScene = useProjectStore((s) => s.updateScene);
    /** Monotonic counter bumped when a user shot is created from the editor.
     *  Used as a dependency in the pipeline effect to force re-derive. */
    const shotDerivationVersion = useProjectStore((s) => s.shotDerivationVersion);
    const [cinePanel, setCinePanel] = React.useState<{ sceneId: string; number: number; heading: string } | null>(null);

    // Track which scenes have been auto-populated (by heading + content hash)
    // MUST be a ref (not useState) — store mutations from addScene/suggestShots
    // trigger re-renders, and useState would give stale values causing infinite loops.
    const populatedHashesRef = useRef<Map<string, string>>(new Map());
    const isPopulatingRef = useRef(false); // guard against concurrent runs
    // A7b: force-resync escape hatch — scenes in this set bypass the lock once
    const forceResyncSceneIdsRef = useRef<Set<string>>(new Set());
    // A7b: counter to trigger the pipeline effect when Re-sync is clicked
    const [resyncTrigger, setResyncTrigger] = useState(0);

    // ── Read StyleVector from wizard store (slider values) ──
    const storeStyleVector = usePipelineUIStore((s) => s.styleVector);
    // Serialized hash for change detection (avoids object reference issues)
    const styleVectorHash = storeStyleVector
        ? `${storeStyleVector.changeSensitivity}-${storeStyleVector.cutAggression}-${storeStyleVector.subjectDistance}-${storeStyleVector.reactionBias}`
        : directingStyleId || 'classical';

    useMentionSuggestions();

    // Scale factor from zoom
    const zoomScale = zoom ? zoom / 100 : 1;

    // ── Build known character names for @mention tagging ──
    // v1.9: the SAME characters as the Bible — speaking, CAPS-introduced (e.g. HERMES), or
    // marked by the writer — so the directing templates see every character.
    const characterMarks = useProjectStore((st) => {
        const p = st.project;
        return p?.concepts?.find((c) => c.id === p.selectedConceptId)?.screenplayDoc?.characterMarks;
    });
    const knownCharNames = React.useMemo(
        () => (screenplayLines ? scriptCharacterNames(screenplayLines, characterMarks ?? []) : new Set<string>()),
        [screenplayLines, characterMarks],
    );

    // ── UNIFIED auto-populate: screenplay lines + style vector → project-store shots ──
    // This single effect handles BOTH content changes AND style/directing changes.
    // Previous architecture had two separate effects that could race — the style-change
    // effect would delete shots, but the population effect might run on the same tick
    // with stale data, causing partial regeneration. Now it's one atomic pass.
    const prevStyleRef = useRef(styleVectorHash);
    /** Track previous shotDerivationVersion so we can invalidate hashes when a
     *  user shot is created (the pipeline needs to re-derive to mask the claim). */
    const prevDerivationVersionRef = useRef(shotDerivationVersion);

    const populateShotPipeline = useCallback(() => {
        if (sceneGraph.length === 0 || !project || !screenplayLines || screenplayLines.length === 0) return;
        // Guard: prevent re-entrant calls while store mutations are in flight
        if (isPopulatingRef.current) {
            console.warn('[ShotPipeline] BLOCKED by isPopulatingRef guard');
            return;
        }
        isPopulatingRef.current = true;

        try {
            // Detect style change — if the vector changed, clear ALL hashes so every scene is re-processed
            if (prevStyleRef.current !== styleVectorHash) {
                prevStyleRef.current = styleVectorHash;
                populatedHashesRef.current.clear();
            }
            // Detect user-shot creation — re-derive with the new claim set (masking the newly claimed sentence)
            const derivationChanged = prevDerivationVersionRef.current !== shotDerivationVersion;
            if (derivationChanged) {
                prevDerivationVersionRef.current = shotDerivationVersion;
                populatedHashesRef.current.clear();
            }
            // ONE action, every door (lib/materialize-scenes.ts): the importer and the Coverage/Storyboard pages
            // call the same one, so a fresh import has its scenes + shots without this panel.
            materializeScenesFromScreenplay(screenplayLines, {
                directingStyleId,
                styleVector: storeStyleVector,
                knownCharNames,
                hashCache: populatedHashesRef.current,
                forceResyncSceneIds: forceResyncSceneIdsRef.current,
                derivationChanged,
            });
        } catch (err) {
            appToast.error('Could not build the shots from the screenplay.', err instanceof Error ? err.message : String(err), 'Shot list');
        } finally {
            isPopulatingRef.current = false;
        }
    }, [screenplayLines, sceneGraph, project?.scenes.length, styleVectorHash, resyncTrigger, shotDerivationVersion]);

    // Fire the pipeline when dependencies change
    // v1.19.6: wait until the writer pauses (0.8s) — re-planning on every keystroke turned a
    // half-typed heading ("INT. L") into a scene of its own.
    useEffect(() => {
        if (!isActive) return; // Only the visible instance should run the pipeline
        const t = setTimeout(() => populateShotPipeline(), 800);
        return () => clearTimeout(t);
    }, [populateShotPipeline, isActive]);

    // ── Handlers ──

    const handleDeleteShot = useCallback((id: string) => {
        // STEP 2 item 7: ONE delete for the row ×, the Delete key, the right-click menu and the AD (deleteShot) —
        // it takes the shot's margin lines too. In Coverage (Ctrl+Z there) the picture is kept for undo.
        try { deleteShot(id, { keepMedia: !!rowMarks }); }
        catch (err) { appToast.error('Could not delete the shot.', err instanceof Error ? err.message : String(err), 'Shot list'); }
    }, [rowMarks]);

    const handleAddShot = useCallback((sceneId: string) => {
        addShotRow(sceneId, '', {
            source: 'user',
            status: 'draft',
            screenplaySyncStatus: 'detached',
        });
    }, [addShotRow]);

    // ── Merge handler: combine two adjacent shots into one ──

    // ── v1.9: shot ↔ script link, shared with the script editor ──
    const recomputeLinks = useShotLinkStore((s) => s.recompute);
    useEffect(() => {
        if (!isActive || !project || !screenplayLines) return;
        recomputeLinks(project.scenes, project.shotRows, screenplayLines);
    }, [isActive, project?.scenes, project?.shotRows, screenplayLines, recomputeLinks]);
    const linkSpans = useShotLinkStore((s) => s.spans);
    const scriptSelection = useShotLinkStore((s) => s.selection);
    const hoveredShotId = useShotLinkStore((s) => s.hoveredShotId);

    // Editing a shot's words edits the screenplay (one-to-one).
    const handleEditShotWords = useCallback((shotId: string, newText: string): boolean => {
        if (!screenplayLines) return false;
        const target = editableScriptText(useShotLinkStore.getState().spans.get(shotId) ?? null, screenplayLines);
        if (!target) return false;
        const lines = screenplayLines.map((l) => l.id === target.lineId
            ? { ...l, text: l.text.slice(0, target.start) + newText + l.text.slice(target.end) }
            : l);
        useScreenplayStore.getState().updateLines(lines);
        const shot = project?.shotRows.find((r) => r.id === shotId);
        if (shot?.scriptSpans?.length) {
            const line = lines.find((l) => l.id === target.lineId)!;
            updateShotRow(shotId, {
                action: newText,
                scriptSpans: [{ lineId: target.lineId, start: target.start, end: target.start + newText.length, quote: line.text.slice(target.start, target.start + newText.length) }],
            });
        }
        return true;
    }, [screenplayLines, project?.shotRows, updateShotRow]);

    if (!isOpen) return null;

    // ── Compute dramatic questions from scene graph (read-only annotation) ──
    const dramaticQMap = new Map<string, Map<number, string>>();
    for (const node of sceneGraph) {
        const key = node.heading.toUpperCase();
        const sceneMap = new Map<number, string>();
        // Establishing shot
        sceneMap.set(0, 'Where are we?');
        // Action shots
        let idx = 1;
        for (const action of node.actions) {
            sceneMap.set(idx, inferDramaticQuestion(action));
            idx++;
        }
        // Reaction shots
        const actingChars = new Set(node.actions.map((a) => a.character));
        for (const char of node.characters) {
            if (!actingChars.has(char) && idx < 10) {
                sceneMap.set(idx, `How does this affect ${char}?`);
                idx++;
            }
        }
        dramaticQMap.set(key, sceneMap);
    }

    // Group scenes from project-store that match the SCRIPT's scene headings, in
    // script order (t_4f2f05b1 — shared with VisualPromptBuilder via scriptSceneOrder
    // so the shot list and the storyboard can never disagree about scene numbers/order).
    const { ordered: scriptOrderedScenes } = scriptSceneOrder(project?.scenes ?? [], screenplayLines ?? []);
    const matchedScenes: Array<{ scene: Scene; node?: SceneNode }> = scriptOrderedScenes.map(({ scene }) => ({
        scene,
        node: sceneGraph.find((n) => n.heading.toUpperCase() === scene.heading.toUpperCase()),
    }));

    let globalShotNum = 0;
    const allShots = project?.shotRows ?? [];
    // count only shots in scenes that are in the script — same number the storyboard shows
    const inScriptSceneIds = new Set(matchedScenes.map((m) => m.scene.id));
    const totalShots = allShots.filter((s) => s.action.trim() && inScriptSceneIds.has(s.sceneId)).length;

    return (
        <div
            className={`shot-list-panel${embedded ? ' shot-list-panel--embedded' : ''}`}
            style={{
                width: embedded ? '100%' : (width || 380),
            }}
        >
            {!embedded && (
            <div className="shot-list-header">
                <h3>Shot List</h3>
                <span className="shot-count">{totalShots} shots</span>
                <button className="shot-list-close" onClick={onToggle} title="Close">
                    ✕
                </button>
            </div>
            )}
            {/* C16c: no Align buttons in Coverage (the owner's review) — Write keeps them. Embedded, the count lives
                on the Directing line, so Coverage (one scene) has no header row at all. */}
            {embedded && !onlySceneId && (
                <div className="shot-list-header shot-list-header--embedded">
                    <PageAlignToggle />
                </div>
            )}

            <DirectingStyleBar right={directingRight} shotCount={embedded ? totalShots : undefined} />

            {cinePanel && (
                <CinematographerPanel
                    sceneId={cinePanel.sceneId}
                    sceneNumber={cinePanel.number}
                    heading={cinePanel.heading}
                    labelOf={(id, idx) => formatShotLabel(cinePanel.number, shotLetterOf(id, shotsForScene(cinePanel.sceneId)) || Math.max(0, shotsForScene(cinePanel.sceneId).findIndex(r => r.id === id)) || idx)}
                    onClose={() => setCinePanel(null)}
                />
            )}
            <div className="shot-list-body" style={zoomScale !== 1 ? { zoom: zoomScale } : undefined}>
                {matchedScenes.map(({ scene, node }, displayIndex) => {
                    if (onlySceneId && scene.id !== onlySceneId) return null;
                    const sceneShots = shotsForScene(scene.id);
                    const staleCount = sceneShots.filter((s) => s.screenplaySyncStatus === 'needs_review').length;
                    // A7b: detect lock state for this scene
                    const sceneLocked = sceneShots.some(s => s.media?.imageRef || s.media?.videoRef);

                    return (
                        <div key={scene.id} className="shot-scene-group">
                            <div className="shot-scene-header">
                                <span className="shot-scene-number">Sc.{displayIndex + 1}</span>
                                <span className="shot-scene-heading">{scene.heading}</span>
                                {!noCinematographer && <button
                                    className="cine-open"
                                    title="Cinematographer — propose coverage (size · angle · lens) for this scene"
                                    onClick={(e) => { e.stopPropagation(); setCinePanel({ sceneId: scene.id, number: displayIndex + 1, heading: scene.heading }); }}
                                >🎬</button>}
                                {sceneLocked && (
                                    <span style={{ fontSize: '0.6rem', color: 'rgba(201,165,78,0.7)', marginLeft: 4 }} title="This scene has generated images — screenplay edits won't change these shots.">🔒</span>
                                )}
                                {node && node.characters.length > 0 && (
                                    <span className="shot-scene-chars">
                                        {node.characters.slice(0, 4).map((c) => (
                                            <span key={c} className="shot-char-badge">
                                                {c.length > 8 ? c.slice(0, 8) + '…' : c}
                                            </span>
                                        ))}
                                    </span>
                                )}
                            </div>

                            {/* A7b: locked scene → calm lock indicator + Re-sync escape hatch */}
                            {sceneLocked && staleCount > 0 && (
                                <div className="shot-scene-stale-warning" style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(201,165,78,0.06)', borderColor: 'rgba(201,165,78,0.15)' }}>
                                    <span style={{ flex: 1, color: 'rgba(201,165,78,0.7)' }}>🔒 Locked — screenplay edits won't change these shots.</span>
                                    <button
                                        onClick={async () => {
                                            if (!(await askConfirm({ message: 'Re-sync this scene from the current screenplay?\n\n' +
                                                'This re-derives shots and may reorder or replace them. ' +
                                                'Generated images for shots that no longer match may be lost.', okLabel: 'Re-sync', danger: true }))) return;
                                            forceResyncSceneIdsRef.current.add(scene.id);
                                            // Clear the persisted hash so the pipeline re-processes this scene
                                            populatedHashesRef.current.delete(headingKeyOf(scene.heading));
                                            updateScene(scene.id, { compiledContentHash: '' });
                                            // Bump trigger to force pipeline effect to re-run
                                            setResyncTrigger(n => n + 1);
                                        }}
                                        style={{
                                            fontSize: '0.6rem', padding: '3px 8px', borderRadius: 4,
                                            border: '1px solid rgba(201,165,78,0.25)', background: 'rgba(201,165,78,0.08)',
                                            color: '#c9a54e', cursor: 'pointer', whiteSpace: 'nowrap',
                                        }}
                                    >
                                        Re-sync from screenplay
                                    </button>
                                </div>
                            )}
                            {/* Unlocked scene: show original stale warning */}
                            {!sceneLocked && staleCount > 0 && (
                                <div className="shot-scene-stale-warning">
                                    ⚠ Scene changed. {staleCount} shot{staleCount !== 1 ? 's' : ''} may need review.
                                </div>
                            )}

                            {node?.dramaticQuestion && (
                                <div className="shot-scene-dq">
                                    <span className="dq-icon">🎭</span>
                                    {node.dramaticQuestion}
                                </div>
                            )}

                            {/* Timeline shot list */}
                            <div className="shot-timeline">
                                {(marginRows ?? []).filter((m) => m.sceneId === scene.id && (m.afterShotId === null || !sceneShots.some((s) => s.id === m.afterShotId)))
                                    .map((m) => <MarginTimelineItem key={`m-${m.id}`} row={m} />)}
                                {sceneShots.map((shot, shotIdx) => {
                                    globalShotNum++;
                                    const nextShot = shotIdx < sceneShots.length - 1 ? sceneShots[shotIdx + 1] : null;
                                    const pingPong = nextShot ? isPingPongPair(shot, nextShot) : false;
                                    const margins = (marginRows ?? []).filter((m) => m.sceneId === scene.id && m.afterShotId === shot.id);
                                    return (
                                        <React.Fragment key={shot.id}>
                                        <ShotTimelineItem
                                            key={shot.id}
                                            shot={shot}
                                            shotLabel={formatShotLabel(displayIndex + 1, shotLetterOf(shot.id, sceneShots) || shotIdx)}
                                            onDelete={handleDeleteShot}
                                            onShotClick={() => onShotClick?.(shot.id)}
                                            onUpdateShot={(shotId, updates) => updateShotRow(shotId, updates)}
                                            onEditScriptWords={(newText) => handleEditShotWords(shot.id, newText)}
                                            scriptWords={screenplayLines ? editableScriptText(linkSpans.get(shot.id) ?? null, screenplayLines)?.text : undefined}
                                            isPingPong={pingPong}
                                            isLast={shotIdx === sceneShots.length - 1}
                                            isHighlighted={(!!scriptSelection && overlapsSelection(linkSpans.get(shot.id) ?? null, scriptSelection)) || (!!selectedShotId && selectedShotId === shot.id)}
                                            isHovered={hoveredShotId === shot.id}
                                            isOutOfStep={linkSpans.has(shot.id) && linkSpans.get(shot.id) === null}
                                            mark={rowMarks?.[shot.id]}
                                            {...rowFacts.get(shot.id)}
                                            sayNames={sayNames}
                                            onHoverNow={onShotHover ? (on) => onShotHover(on ? shot.id : null) : undefined}
                                            onPick={onShotPick ? (mods) => onShotPick(shot.id, mods) : undefined}
                                            onBlockTogether={onBlockTogether ? () => onBlockTogether(shot.id) : undefined}
                                        />
                                        {margins.map((m) => <MarginTimelineItem key={`m-${m.id}`} row={m} />)}
                                        </React.Fragment>
                                    );
                                })}
                            </div>

                            <button
                                className="shot-add-dot"
                                onClick={() => handleAddShot(scene.id)}
                                title="Add shot"
                            >
                                <span className="shot-add-dot-circle">+</span>
                                <span className="shot-add-dot-label">Add Shot</span>
                            </button>
                        </div>
                    );
                })}

                {sceneGraph.length === 0 && (
                    <div className="shot-list-empty">
                        <div className="shot-list-empty-icon">🎬</div>
                        <p>No scenes detected yet.</p>
                        <p className="shot-list-hint">
                            Start writing in Fountain format — type <code>INT.</code> or <code>EXT.</code> to create a scene heading.
                            Shot suggestions will appear automatically.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
}
