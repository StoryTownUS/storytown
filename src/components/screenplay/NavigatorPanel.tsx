/* ═══════════════════════════════════════════════════════════════
   Navigator Panel — Write's right sidebar: Title, Story, Characters & Places, Crew (greyed).

   Extracted from ScreenplayEditor.tsx to reduce monolith.
   ═══════════════════════════════════════════════════════════════ */

import React, { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Platform, EmotionalArc } from '@/lib/types';
import type { AgentReport, Issue } from '@/lib/agents/types';
import ShotListPanel from '@/components/ShotListPanel';
import SidecarPanel from '@/components/sidecar/SidecarPanel';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useBibleStore } from '@/stores/bible-store';
import { useBibleViewStore } from '@/stores/bible-view-store';
import { appToast } from '@/hooks/use-app-toast';
import type { BibleEntity } from '@/lib/schema';
import * as bibleActions from '@/lib/bible-actions';
import { askConfirm } from '@/components/ui/confirm-host';
import { useProjectStore } from '@/stores/project-store';
import { setWriteFormat, useWriteFormat } from '@/lib/write-format';
import BeatSheetEditor from '@/components/screenplay/BeatSheetEditor';
import TreatmentEditor from '@/components/screenplay/TreatmentEditor';
import { AutosizeTextarea } from '@/components/ui/autosize-textarea';

/** One collapsible Story-tab section (▾). Plain text label, no box — DM Sans like the rest of the panel. */
export function StoryPanelSection({ label, children, defaultOpen = true }: { label: string; children: React.ReactNode; defaultOpen?: boolean }) {
    const [open, setOpen] = useState(defaultOpen);
    return (
        <section className="spe-story-section" data-section={label.toLowerCase()} style={{ marginTop: 14, fontFamily: 'var(--font-sans)' }}>
            <button
                type="button"
                className="spe-settings-section-label"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none', padding: 0, margin: 0, cursor: 'pointer', fontFamily: 'var(--font-sans)', color: 'inherit', width: '100%', textAlign: 'left' }}
            >
                <span style={{ display: 'inline-block', transform: open ? 'none' : 'rotate(-90deg)', fontSize: 10 }}>▾</span>
                {label.toUpperCase()}
            </button>
            {open && <div style={{ marginTop: 6 }}>{children}</div>}
        </section>
    );
}

/* ─── Directing Styles (shared with ScreenplayEditor) ─── */
type DirectingStyleId = 'classical' | 'french-new-wave' | 'verite' | 'soviet-montage' | 'wong-kar-wai' | 'dogma95' | 'custom';
const DIRECTING_STYLES: Record<DirectingStyleId, { label: string; description: string }> = {
    'classical':       { label: 'Classical Hollywood', description: 'Traditional coverage' },
    'french-new-wave': { label: 'French New Wave',     description: 'Jump cuts, handheld' },
    'verite':          { label: 'Verite',              description: 'Documentary realism' },
    'soviet-montage':  { label: 'Soviet Montage',      description: 'Rhythmic cutting' },
    'wong-kar-wai':    { label: 'Wong Kar-Wai',        description: 'Poetic, atmospheric' },
    'dogma95':         { label: 'Dogma 95',            description: 'Raw, naturalistic' },
    'custom':          { label: 'Custom',              description: 'Manual axis control' },
};

/* ─── StyleVector axes (matches beat-extractor.ts) ─── */
interface StyleVectorUI {
    changeSensitivity: number;
    cutAggression: number;
    subjectDistance: number;
    reactionBias: number;
}

const STYLE_VECTOR_PRESETS: Record<string, StyleVectorUI> = {
    'classical':       { changeSensitivity: 0.4, cutAggression: 0.3, subjectDistance: 0.5, reactionBias: 0.5 },
    'french-new-wave': { changeSensitivity: 0.7, cutAggression: 0.8, subjectDistance: 0.6, reactionBias: 0.3 },
    'verite':          { changeSensitivity: 0.2, cutAggression: 0.1, subjectDistance: 0.3, reactionBias: 0.2 },
    'soviet-montage':  { changeSensitivity: 0.9, cutAggression: 0.9, subjectDistance: 0.4, reactionBias: 0.7 },
    'wong-kar-wai':    { changeSensitivity: 0.5, cutAggression: 0.4, subjectDistance: 0.8, reactionBias: 0.4 },
    'dogma95':         { changeSensitivity: 0.3, cutAggression: 0.2, subjectDistance: 0.4, reactionBias: 0.3 },
};

const STYLE_AXIS_META: { key: keyof StyleVectorUI; label: string; lo: string; hi: string }[] = [
    { key: 'changeSensitivity', label: 'Change Sensitivity', lo: 'Coarse', hi: 'Granular' },
    { key: 'cutAggression',     label: 'Cut Aggression',     lo: 'Hold',   hi: 'Cut' },
    { key: 'subjectDistance',   label: 'Subject Distance',   lo: 'Wide',   hi: 'Close' },
    { key: 'reactionBias',      label: 'Reaction Bias',      lo: 'Implied', hi: 'Explicit' },
];

/* ─── Production Settings shape ─── */
interface ProdSettings {
    directingStyle: DirectingStyleId;
    format: Platform;
    pacing: 'slow' | 'moderate' | 'fast';
    genre: EmotionalArc;
    /** StyleVector axes for parametric directing */
    styleVector?: StyleVectorUI;
}

/* ─── Title Card shape ─── */
interface TitleCard {
    title: string;
    writtenBy: string;
    contact: string;
}

/* ─── Props ─── */
export interface NavigatorPanelProps {
    // Layout
    isLight: boolean;
    navWidth: number;
    onNavWidthChange: (w: number) => void;
    zoom: number;

    // Active tab
    navigatorTab: string;
    onNavigatorTabChange: (tab: string) => void;

    // Title Card
    titleCard: TitleCard;
    onTitleCardChange: Dispatch<SetStateAction<TitleCard>>;

    // Story Identity
    storyLogline: string;
    onStoryLoglineChange: (v: string) => void;
    storyNarrative: string;
    onStoryNarrativeChange: (v: string) => void;
    storyWorld: string;
    onStoryWorldChange: (v: string) => void;
    generateStoryIdentity: () => void;
    isGeneratingIdentity: boolean;
    analyzeScreenplay: () => void;
    analysisState: string;
    visionReport: AgentReport | null;
    visionAnswers: Record<string, string>;
    onVisionAnswersChange: Dispatch<SetStateAction<Record<string, string>>>;
    handleEnrichWithAnswers: () => void;

    // Beats + Treatment (Story tab) — the concept whose story-store beats/treatment are shown
    conceptId: number;
    /** Treatment → "Convert to scene" inserted a scene into the script (keep the panel open beside it). */
    onScreenplayCreated?: () => void;

    // Craft
    prodSettings: ProdSettings;
    onProdSettingsChange: Dispatch<SetStateAction<ProdSettings>>;
    directingStyleId: DirectingStyleId;
    onDirectingStyleIdChange: (id: DirectingStyleId) => void;
    openCraftSelect: string | null;
    onOpenCraftSelectChange: (v: string | null) => void;
    craftSelectRef: React.RefObject<HTMLDivElement | null>;

    // Shots
    sceneGraph: any;
    spDoc: any;
    handleShotClick: (...args: any[]) => void;
    /** Clear the screenplay highlight when the mouse leaves the shot list. */
    onShotHoverClear?: () => void;
    onClose: () => void;

    // Navigator close
    handleCloseAndSync: () => void;
    /** Dedicated handler: navigates to the Story Bible page */
    handleGoToStoryBible: () => void;
}

/** Write's side-panel tabs (owner 2026-10-29): Title · Story · Characters & Places · Crew. Crew is greyed ("Coming soon").
 *  One Story Bible (owner 2026-11-10): the third tab is "Characters & Places" — never called Bible again.
 *  Shots / Craft / Director are NOT in Write's tabs — the shot list is SHOWN in Coverage, but in Write it is still
 *  mounted invisibly (`.spe-navigator-shotlist-runner`) so typing keeps making shots;
 *  the Craft + Director blocks below stay as code but are never reached from Write. */
export const WRITE_NAVIGATOR_TABS = ['titlecard', 'story', 'characters', 'crew'] as const;
export type WriteNavigatorTab = typeof WRITE_NAVIGATOR_TABS[number];
export const WRITE_NAVIGATOR_DISABLED: ReadonlySet<WriteNavigatorTab> = new Set<WriteNavigatorTab>(['crew']);

/** A saved/remembered tab → the tab Write shows. Anything not an open Write tab (shots, craft, director,
 *  the greyed crew, junk) falls back to Title. */
export function resolveWriteNavigatorTab(tab: string | null | undefined): WriteNavigatorTab {
    if (tab === 'bible') tab = 'characters'; // the tab's old saved name (before One Story Bible)
    const t = (WRITE_NAVIGATOR_TABS as readonly string[]).find((x) => x === tab) as WriteNavigatorTab | undefined;
    return t && !WRITE_NAVIGATOR_DISABLED.has(t) ? t : 'titlecard';
}

export default function NavigatorPanel(props: NavigatorPanelProps) {
    const {
        isLight, navWidth, onNavWidthChange, zoom,
        navigatorTab, onNavigatorTabChange,
        titleCard, onTitleCardChange,
        storyLogline, onStoryLoglineChange,
        storyNarrative, onStoryNarrativeChange,
        storyWorld, onStoryWorldChange,
        generateStoryIdentity, isGeneratingIdentity,
        analyzeScreenplay, analysisState,
        visionReport, visionAnswers, onVisionAnswersChange, handleEnrichWithAnswers,
        conceptId, onScreenplayCreated,
        prodSettings, onProdSettingsChange,
        directingStyleId, onDirectingStyleIdChange,
        openCraftSelect, onOpenCraftSelectChange,
        craftSelectRef,
        sceneGraph, spDoc, handleShotClick, onShotHoverClear, onClose,
        handleCloseAndSync,
        handleGoToStoryBible,
    } = props;
    // What Write shows: an old saved tab (shots / craft / director) or the greyed Crew falls back to Title.
    // `string` on purpose — the dead Shots/Craft/Director branches below compare against names Write no longer offers.
    const activeTab: string = resolveWriteNavigatorTab(navigatorTab);

    const navDragRef = useRef<{ startX: number; startW: number; lastW: number } | null>(null);
    const navElRef = useRef<HTMLDivElement>(null);

    return (
        <>
            {/* Drag handle to resize navigator */}
            <div
                className="spe-nav-drag-handle"
                onMouseDown={(e) => {
                    e.preventDefault();
                    // Resize the panel element directly while dragging and save the width
                    // ONCE on release. (Saving it on every mouse move re-rendered the whole
                    // screenplay editor per pixel → "Maximum update depth exceeded".)
                    navDragRef.current = { startX: e.clientX, startW: navWidth, lastW: navWidth };
                    if (navElRef.current) navElRef.current.style.transition = 'none';
                    const onMove = (ev: MouseEvent) => {
                        if (!navDragRef.current) return;
                        const delta = navDragRef.current.startX - ev.clientX;
                        const newW = Math.min(Math.max(navDragRef.current.startW + delta, 220), 1000);
                        navDragRef.current.lastW = newW;
                        if (navElRef.current) navElRef.current.style.width = `${newW}px`;
                    };
                    const onUp = () => {
                        const finalW = navDragRef.current?.lastW;
                        navDragRef.current = null;
                        if (navElRef.current) navElRef.current.style.transition = '';
                        if (finalW !== undefined && finalW !== navWidth) onNavWidthChange(finalW);
                        document.removeEventListener('mousemove', onMove);
                        document.removeEventListener('mouseup', onUp);
                        document.body.style.cursor = '';
                        document.body.style.userSelect = '';
                    };
                    document.addEventListener('mousemove', onMove);
                    document.addEventListener('mouseup', onUp);
                    document.body.style.cursor = 'col-resize';
                    document.body.style.userSelect = 'none';
                }}
            />
            <div ref={navElRef} className={`spe-navigator ${isLight ? 'spe-navigator--light' : ''}`} style={{ width: navWidth, transition: 'width 0.22s cubic-bezier(0.4,0,0.2,1)' }}>
                <div className="spe-navigator-tabs">
                    {WRITE_NAVIGATOR_TABS.map(tab => {
                        const labels: Record<WriteNavigatorTab, string> = {
                            titlecard: 'Title', story: 'Story', characters: 'Characters & Places', crew: 'Crew',
                        };
                        const titles: Record<WriteNavigatorTab, string> = {
                            titlecard: 'Title Card — title, author, contact',
                            story: 'Story — logline, summary, beats, treatment',
                            characters: 'Characters & Places — the Story Bible entries, in your words',
                            crew: 'Coming soon',
                        };
                        const disabled = WRITE_NAVIGATOR_DISABLED.has(tab);
                        return (
                            <button
                                key={tab}
                                type="button"
                                className={`spe-navigator-tab ${activeTab === tab ? 'spe-navigator-tab--active' : ''}${disabled ? ' spe-navigator-tab--disabled' : ''}`}
                                onClick={disabled ? undefined : () => onNavigatorTabChange(tab)}
                                disabled={disabled}
                                title={titles[tab]}
                            >
                                {labels[tab]}
                            </button>
                        );
                    })}
                </div>

                {/* Invisible on purpose: it runs the shot pipeline while writing (owner 2026-10-29: "You write a
                    screenplay and shot lists get made automatically"). Same ShotListPanel + props the Shots tab used,
                    active (isActive defaults to true) — only the picture is gone. One instance; never shown in Write. */}
                <div
                    className="spe-navigator-shotlist-runner"
                    hidden
                    aria-hidden="true"
                    inert
                    style={{ display: 'none' }}
                    onMouseLeave={onShotHoverClear}
                >
                    <ShotListPanel
                        sceneGraph={sceneGraph}
                        screenplayLines={spDoc?.lines}
                        isOpen={true}
                        onToggle={onClose}
                        width={navWidth}
                        zoom={zoom}
                        onShotClick={handleShotClick}
                        directingStyleId={directingStyleId}
                        embedded={true}
                    />
                </div>

                <div className="spe-navigator-content" style={{ '--nav-scale': zoom / 100 } as React.CSSProperties}>

                    {/* ═══ TITLE CARD TAB ═══ */}
                    {activeTab === 'titlecard' && (
                        <div className="spe-navigator-title-card">
                            <div className="spe-title-field">
                                <label className="spe-title-label">Title</label>
                                <input
                                    className="spe-title-input"
                                    value={titleCard.title}
                                    onChange={(e) => onTitleCardChange(prev => ({ ...prev, title: e.target.value }))}
                                    onBlur={(e) => useScreenplayStore.getState().setTitle(e.target.value)}
                                    placeholder="Untitled Screenplay"
                                />
                            </div>
                            <div className="spe-title-field">
                                <label className="spe-title-label">Written By</label>
                                <input
                                    className="spe-title-input"
                                    value={titleCard.writtenBy}
                                    onChange={(e) => onTitleCardChange(prev => ({ ...prev, writtenBy: e.target.value }))}
                                    placeholder="Author name"
                                />
                            </div>
                            <div className="spe-title-field">
                                <label className="spe-title-label">Contact</label>
                                <AutosizeTextarea
                                    className="spe-title-input spe-title-textarea spe-autosize"
                                    value={titleCard.contact}
                                    onChange={(e) => onTitleCardChange(prev => ({ ...prev, contact: e.target.value }))}
                                    placeholder="Email / Phone / Agent"
                                    rows={2}
                                />
                            </div>
                        </div>
                    )}

                    {/* ═══ STORY TAB ═══ */}
                    {activeTab === 'story' && (
                        <div className="spe-navigator-title-card spe-navigator-story">
                            {/* Script / Freeform — the SAME switch as Write's mode menu (setWriteFormat). */}
                            <ScriptFormatToggle />

                            <div className="spe-title-field">
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <label className="spe-title-label">Logline</label>
                                    {/* The one "Generate from script" (= Story Identity generate). The old logline bar above the page is gone. */}
                                    <button
                                        className="spe-action-btn"
                                        onClick={generateStoryIdentity}
                                        disabled={isGeneratingIdentity}
                                        title="Auto-generate logline and narrative from your screenplay"
                                        style={{ fontSize: '11px', padding: '3px 8px', display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontFamily: 'var(--font-sans)' }}
                                    >
                                        {isGeneratingIdentity ? (
                                            <><div className="vpb-spinner-sm" style={{ display: 'inline-block' }} /> Generating...</>
                                        ) : (
                                            <>Generate from script</>
                                        )}
                                    </button>
                                </div>
                                <AutosizeTextarea
                                    className="spe-title-input spe-title-textarea spe-autosize"
                                    value={storyLogline}
                                    onChange={(e) => onStoryLoglineChange(e.target.value)}
                                    placeholder="One sentence that captures your story..."
                                    rows={2}
                                />
                            </div>

                            <div className="spe-title-field">
                                <label className="spe-title-label">Narrative Summary</label>
                                <AutosizeTextarea
                                    className="spe-title-input spe-title-textarea spe-autosize"
                                    style={{ minHeight: 84 }}
                                    value={storyNarrative}
                                    onChange={(e) => onStoryNarrativeChange(e.target.value)}
                                    placeholder="A prose summary of your story..."
                                    rows={4}
                                />
                            </div>

                            <div className="spe-title-field">
                                <label className="spe-title-label">Story World</label>
                                <AutosizeTextarea
                                    className="spe-title-input spe-title-textarea spe-autosize"
                                    style={{ minHeight: 0 }}
                                    value={storyWorld}
                                    onChange={(e) => onStoryWorldChange(e.target.value)}
                                    placeholder="The visual and emotional world of your story..."
                                    rows={1}
                                />
                            </div>

                            {/* Beats + Treatment (owner 2026-10-29: "the same structure, go inside the Story panel").
                                SAME editors, SAME story-store actions — only laid out narrow (`compact`). */}
                            <StoryPanelSection label="Beats">
                                <BeatSheetEditor conceptId={conceptId} compact />
                            </StoryPanelSection>
                            <StoryPanelSection label="Treatment">
                                <TreatmentEditor conceptId={conceptId} compact onScreenplayCreated={onScreenplayCreated} />
                            </StoryPanelSection>

                            {/* Story Check button */}
                            <button
                                className="spe-analyze-btn"
                                onClick={analyzeScreenplay}
                                disabled={analysisState === 'checking' || analysisState === 'enriching'}
                                style={{ marginTop: 8, width: '100%' }}
                            >
                                {analysisState === 'done' ? (
                                    <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 12 10 16 18 8" /></svg> Re-check Story</>
                                ) : analysisState === 'checking' ? (
                                    <>Checking your story...</>
                                ) : analysisState === 'enriching' ? (
                                    <>Enriching your vision...</>
                                ) : (
                                    <>Story Check</>
                                )}
                            </button>

                            {/* Loading Animation */}
                            {(analysisState === 'checking' || analysisState === 'enriching') && (
                                <div className="spe-analysis-loading">
                                    <div className="spe-analysis-pulse">
                                        <div className="spe-pulse-ring" />
                                        <div className="spe-pulse-ring spe-pulse-ring--2" />
                                        <div className="spe-pulse-core" />
                                    </div>
                                    <div className="spe-analysis-loading-text">
                                        {analysisState === 'checking' ? 'Analyzing your story...' : 'Enriching your vision...'}
                                    </div>
                                    <div className="spe-analysis-loading-hint">
                                        You can keep writing while this runs
                                    </div>
                                </div>
                            )}

                            {/* Vision Check Questions */}
                            {analysisState === 'questions' && visionReport && visionReport.issues.length > 0 && (
                                <div className="spe-vision-inline">
                                    <div className="spe-settings-divider" />
                                    <div className="spe-settings-section-label" style={{ color: 'rgba(251, 191, 36, 0.8)' }}>
                                        Vision Check — {visionReport.issues.length} gap{visionReport.issues.length !== 1 ? 's' : ''} found
                                    </div>
                                    <div className="spe-settings-hint">
                                        Answer below to strengthen your story, or skip and continue.
                                    </div>

                                    {visionReport.issues.map((issue: Issue) => {
                                        const answered = (visionAnswers[issue.id] || '').trim().length > 0;
                                        const question = issue.suggestedOps[0]?.description || issue.description;
                                        const suggestions: string[] = (issue.suggestedOps[0]?.payload?.suggestedAnswers as string[]) || [];
                                        return (
                                            <div key={issue.id} className={`spe-vision-gap ${answered ? 'spe-vision-gap--answered' : ''}`}>
                                                <div className="spe-vision-gap-desc">{issue.description}</div>
                                                <div className="spe-vision-gap-question">{question}</div>
                                                {suggestions.length > 0 && (
                                                    <div className="spe-vision-suggestions">
                                                        {suggestions.map((s, i) => (
                                                            <button
                                                                key={i}
                                                                className={`spe-vision-chip ${visionAnswers[issue.id] === s ? 'spe-vision-chip--active' : ''}`}
                                                                onClick={() => onVisionAnswersChange(prev => ({ ...prev, [issue.id]: s }))}
                                                            >
                                                                {s}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                                <textarea
                                                    className="spe-title-input spe-title-textarea"
                                                    placeholder="Type your own answer or pick a suggestion..."
                                                    value={visionAnswers[issue.id] || ''}
                                                    onChange={(e) => onVisionAnswersChange(prev => ({ ...prev, [issue.id]: e.target.value }))}
                                                    rows={2}
                                                />
                                            </div>
                                        );
                                    })}

                                    {/* Progress + Enrich button */}
                                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                                        <button
                                            className="spe-analyze-btn"
                                            style={{ flex: 1, opacity: 0.6 }}
                                            onClick={() => {/* setAnalysisState handled by parent */ }}
                                        >
                                            Skip
                                        </button>
                                        <button
                                            className="spe-analyze-btn"
                                            style={{ flex: 2, background: 'rgba(45, 212, 191, 0.15)' }}
                                            onClick={handleEnrichWithAnswers}
                                            disabled={!visionReport.issues.some((i: Issue) => (visionAnswers[i.id] || '').trim().length > 0)}
                                        >
                                            ✓ Enrich Story
                                        </button>
                                    </div>
                                </div>
                            )}

                        </div>
                    )}

                    {/* ═══ CRAFT TAB ═══ */}
                    {activeTab === 'craft' && (
                        <div className="spe-navigator-title-card" ref={craftSelectRef}>
                            {/* Directing Style */}
                            <div className="spe-title-field">
                                <label className="spe-title-label">Directing Style</label>
                                <button
                                    className={`spe-craft-select ${openCraftSelect === 'directingStyle' ? 'spe-craft-select--open' : ''}`}
                                    onClick={() => onOpenCraftSelectChange(openCraftSelect === 'directingStyle' ? null : 'directingStyle')}
                                >
                                    <span className="spe-craft-select-value">
                                        {DIRECTING_STYLES[prodSettings.directingStyle]?.label ?? 'Classical'} — {DIRECTING_STYLES[prodSettings.directingStyle]?.description ?? 'Traditional Hollywood'}
                                    </span>
                                    <svg className="spe-craft-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                                </button>
                                {openCraftSelect === 'directingStyle' && (
                                    <div className="spe-craft-dropdown">
                                        {(Object.keys(DIRECTING_STYLES) as DirectingStyleId[]).filter(k => k !== 'custom').map((k) => (
                                            <button
                                                key={k}
                                                className={`spe-craft-dropdown-option ${k === prodSettings.directingStyle ? 'spe-craft-dropdown-option--active' : ''}`}
                                                onClick={() => {
                                                    const vec = STYLE_VECTOR_PRESETS[k] || STYLE_VECTOR_PRESETS['classical'];
                                                    onProdSettingsChange(prev => ({ ...prev, directingStyle: k, styleVector: { ...vec } }));
                                                    onDirectingStyleIdChange(k);
                                                    onOpenCraftSelectChange(null);
                                                }}
                                            >
                                                <span className="spe-craft-dropdown-label">{DIRECTING_STYLES[k].label}</span>
                                                <span className="spe-craft-dropdown-desc">{DIRECTING_STYLES[k].description}</span>
                                                {k === prodSettings.directingStyle && <span className="spe-craft-dropdown-check">✓</span>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* StyleVector Sliders */}
                            <div className="spe-title-field" style={{ marginTop: 4 }}>
                                <label className="spe-title-label" style={{ fontSize: '0.6rem', opacity: 0.5, marginBottom: 4 }}>Coverage Axes</label>
                                {STYLE_AXIS_META.map(axis => {
                                    const vec = prodSettings.styleVector || STYLE_VECTOR_PRESETS['classical'];
                                    const val = vec[axis.key];
                                    return (
                                        <div key={axis.key} style={{ marginBottom: 6 }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                                                <span style={{ fontSize: '0.65rem', color: 'rgba(255,255,255,0.5)', fontWeight: 500 }}>{axis.label}</span>
                                                <span style={{ fontSize: '0.6rem', color: 'rgba(255,255,255,0.3)' }}>{Math.round(val * 100)}%</span>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                                <span style={{ fontSize: '0.55rem', color: 'rgba(255,255,255,0.3)', width: 36, textAlign: 'right' }}>{axis.lo}</span>
                                                <input
                                                    type="range"
                                                    className="spe-style-slider"
                                                    min={0}
                                                    max={100}
                                                    value={Math.round(val * 100)}
                                                    onChange={(e) => {
                                                        const newVal = parseInt(e.target.value) / 100;
                                                        const currentVec = prodSettings.styleVector || STYLE_VECTOR_PRESETS[prodSettings.directingStyle] || STYLE_VECTOR_PRESETS['classical'];
                                                        const newVec = { ...currentVec, [axis.key]: newVal };
                                                        onProdSettingsChange(prev => ({ ...prev, directingStyle: 'custom' as DirectingStyleId, styleVector: newVec }));
                                                        onDirectingStyleIdChange('custom' as DirectingStyleId);
                                                    }}
                                                    style={{
                                                        flex: 1,
                                                        background: `linear-gradient(to right, rgba(201,165,78,0.6) ${val * 100}%, rgba(255,255,255,0.08) ${val * 100}%)`,
                                                    }}
                                                />
                                                <span style={{ fontSize: '0.55rem', color: 'rgba(255,255,255,0.3)', width: 36 }}>{axis.hi}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>


                            {/* Story Density */}
                            <div className="spe-title-field">
                                <label className="spe-title-label">Story Density</label>
                                <button
                                    className={`spe-craft-select ${openCraftSelect === 'pacing' ? 'spe-craft-select--open' : ''}`}
                                    onClick={() => onOpenCraftSelectChange(openCraftSelect === 'pacing' ? null : 'pacing')}
                                >
                                    <span className="spe-craft-select-value">
                                        {{ slow: 'Breathing — sparse events', moderate: 'Balanced — natural density', fast: 'Compressed — tight rhythm' }[prodSettings.pacing] || prodSettings.pacing}
                                    </span>
                                    <svg className="spe-craft-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                                </button>
                                {openCraftSelect === 'pacing' && (
                                    <div className="spe-craft-dropdown">
                                        {([
                                            { value: 'slow', label: 'Breathing', desc: 'sparse events' },
                                            { value: 'moderate', label: 'Balanced', desc: 'natural density' },
                                            { value: 'fast', label: 'Compressed', desc: 'tight rhythm' },
                                        ] as const).map((opt) => (
                                            <button
                                                key={opt.value}
                                                className={`spe-craft-dropdown-option ${opt.value === prodSettings.pacing ? 'spe-craft-dropdown-option--active' : ''}`}
                                                onClick={() => {
                                                    onProdSettingsChange(prev => ({ ...prev, pacing: opt.value as 'slow' | 'moderate' | 'fast' }));
                                                    onOpenCraftSelectChange(null);
                                                }}
                                            >
                                                <span className="spe-craft-dropdown-label">{opt.label}</span>
                                                <span className="spe-craft-dropdown-desc">{opt.desc}</span>
                                                {opt.value === prodSettings.pacing && <span className="spe-craft-dropdown-check">✓</span>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Genre */}
                            <div className="spe-title-field">
                                <label className="spe-title-label">Genre</label>
                                <button
                                    className={`spe-craft-select ${openCraftSelect === 'genre' ? 'spe-craft-select--open' : ''}`}
                                    onClick={() => onOpenCraftSelectChange(openCraftSelect === 'genre' ? null : 'genre')}
                                >
                                    <span className="spe-craft-select-value">
                                        {({ drama: 'Drama', action: 'Action', comedy: 'Comedy', horror: 'Horror / Thriller', documentary: 'Documentary', 'sci-fi': 'Sci-Fi / Fantasy', romance: 'Romance', hope: 'Inspirational', curiosity: 'Curiosity', empathy: 'Empathy', pride: 'Pride', urgency: 'Urgency' } as Record<string, string>)[prodSettings.genre] || prodSettings.genre}
                                    </span>
                                    <svg className="spe-craft-select-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                                </button>
                                {openCraftSelect === 'genre' && (
                                    <div className="spe-craft-dropdown">
                                        {([
                                            { value: 'drama', label: 'Drama' },
                                            { value: 'action', label: 'Action' },
                                            { value: 'comedy', label: 'Comedy' },
                                            { value: 'horror', label: 'Horror / Thriller' },
                                            { value: 'documentary', label: 'Documentary' },
                                            { value: 'sci-fi', label: 'Sci-Fi / Fantasy' },
                                            { value: 'romance', label: 'Romance' },
                                            { value: 'hope', label: 'Inspirational' },
                                        ] as const).map((opt) => (
                                            <button
                                                key={opt.value}
                                                className={`spe-craft-dropdown-option ${opt.value === prodSettings.genre ? 'spe-craft-dropdown-option--active' : ''}`}
                                                onClick={() => {
                                                    onProdSettingsChange(prev => ({ ...prev, genre: opt.value as EmotionalArc }));
                                                    onOpenCraftSelectChange(null);
                                                }}
                                            >
                                                <span className="spe-craft-dropdown-label">{opt.label}</span>
                                                {opt.value === prodSettings.genre && <span className="spe-craft-dropdown-check">✓</span>}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ═══ MIROFISH TAB ═══ */}
                    {activeTab === 'crew' && (
                        <div className="spe-navigator-mirofish-embed">
                            <SidecarPanel
                                onClose={() => onNavigatorTabChange('titlecard')}
                                onToast={(message, type) => {
                                    console.log(`[MiroFish] ${type}: ${message}`);
                                }}
                            />
                        </div>
                    )}

                    {/* ═══ DIRECTOR TAB ═══ */}
                    {activeTab === 'director' && (() => {
                        const allLines = spDoc?.lines ?? [];
                        const sceneCount = allLines.filter((l: any) => l.type === 'scene-heading').length;
                        const dialogueCount = allLines.filter((l: any) => l.type === 'dialogue').length;
                        const actionCount = allLines.filter((l: any) => l.type === 'action').length;
                        const totalLines = allLines.length;
                        const dialoguePct = totalLines > 0 ? Math.round((dialogueCount / totalLines) * 100) : 0;
                        const actionPct = totalLines > 0 ? Math.round((actionCount / totalLines) * 100) : 0;
                        const currentStyle = DIRECTING_STYLES[directingStyleId] || DIRECTING_STYLES['classical'];

                        return (
                            <div className="spe-navigator-title-card">
                                <div className="spe-director-section">
                                    <div className="spe-director-section-title">Active Style</div>
                                    <div className="spe-director-style-card">
                                        <div className="spe-director-style-name">{currentStyle.label}</div>
                                        <div className="spe-director-style-desc">{currentStyle.description}</div>
                                    </div>
                                </div>
                                <div className="spe-director-section">
                                    <div className="spe-director-section-title">Script Metrics</div>
                                    <div className="spe-director-metrics">
                                        <div className="spe-director-metric">
                                            <span className="spe-director-metric-value">{sceneCount}</span>
                                            <span className="spe-director-metric-label">Scenes</span>
                                        </div>
                                        <div className="spe-director-metric">
                                            <span className="spe-director-metric-value">{dialogueCount}</span>
                                            <span className="spe-director-metric-label">Dialogue</span>
                                        </div>
                                        <div className="spe-director-metric">
                                            <span className="spe-director-metric-value">{actionCount}</span>
                                            <span className="spe-director-metric-label">Action</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="spe-director-section">
                                    <div className="spe-director-section-title">Dialogue / Action Balance</div>
                                    <div className="spe-director-balance">
                                        <div className="spe-director-balance-bar">
                                            <div className="spe-director-balance-dialogue" style={{ width: `${dialoguePct}%` }} />
                                            <div className="spe-director-balance-action" style={{ width: `${actionPct}%` }} />
                                        </div>
                                        <div className="spe-director-balance-labels">
                                            <span>Dialogue {dialoguePct}%</span>
                                            <span>Action {actionPct}%</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="spe-director-section">
                                    <div className="spe-director-section-title">Pacing</div>
                                    <div className="spe-director-pacing">
                                        {prodSettings.pacing === 'slow' && 'Contemplative — Long takes, slow burns'}
                                        {prodSettings.pacing === 'moderate' && 'Balanced — Rhythmic, measured pace'}
                                        {prodSettings.pacing === 'fast' && 'Energetic — Quick cuts, high intensity'}
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* ═══ CHARACTERS & PLACES TAB (the writer's view of the Story Bible entries) ═══ */}
                    {activeTab === 'characters' && <CharactersPlacesTab onGoToStoryBible={handleGoToStoryBible} />}

                </div>
            </div>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Characters & Places — the writer's view of the Story Bible's own entries (One Story Bible, owner 2026-11-10).
   Every box IS that entry's field in the Story Bible (bible-actions entryWords / writeEntry): look = the entry's
   look paragraph the picture maker sends, wardrobe, inner life. One entry, two views, never drifting.
   Pictures are made only in the Story Bible: "Make / change picture" opens this entry there.
   ═══════════════════════════════════════════════════════════════ */

const EMPTY_ENTRIES: BibleEntity[] = [];

/** One box = one field of the entry. Typed freely, saved on leaving the box (loud on failure). */
function EntryBox({ entityId, field, value, placeholder }: { entityId: string; field: keyof bibleActions.EntryWords; value: string; placeholder: string }) {
    const [draft, setDraft] = useState<string | null>(null);
    const setInputFocused = useBibleStore((s) => s.setIsInputFocused);
    const save = () => {
        setInputFocused(false);
        if (draft === null) return;
        const text = draft;
        setDraft(null);
        if (text.trim() === value.trim()) return;
        try { bibleActions.writeEntry(entityId, { [field]: text }); }
        catch (err) { appToast.error('Characters & Places: the change was not saved.', err instanceof Error ? err.message : String(err), 'Characters & Places'); }
    };
    return (
        <textarea
            className="spe-bible-desc-input"
            data-entry-field={field}
            value={draft ?? value}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={save}
            rows={2}
        />
    );
}

export function CharactersPlacesTab({ onGoToStoryBible }: { onGoToStoryBible: () => void }) {
    const entities = useProjectStore((s) => s.project?.bibleEntities ?? EMPTY_ENTRIES);
    const nameOf = (id: string) => entities.find((e) => e.id === id)?.name ?? '';
    // Your red "Remove" box first (owner law: nothing destructive without asking); Ctrl+Z brings it back.
    const remove = async (e: BibleEntity) => {
        if (!(await askConfirm({ message: `Remove ${nameOf(e.id) || 'this entry'} from the Story Bible? Ctrl+Z brings it back.`, okLabel: 'Remove', danger: true }))) return;
        if (e.type === 'character') bibleActions.removeCharacter(e.id);
        else if (e.type === 'location') bibleActions.removeLocation(e.id);
        else bibleActions.removeObject(e.id);
    };
    // Pictures are made only in the Story Bible: open THIS entry there (the same openCard as a double-click).
    const openInStoryBible = (id: string) => { useBibleViewStore.getState().openCard(id); onGoToStoryBible(); };

    const chars = entities.filter((e) => e.type === 'character');
    const places = entities.filter((e) => e.type === 'location');
    const props = entities.filter((e) => e.type === 'object');

    if (chars.length + places.length + props.length === 0) {
        return (
            <div style={{ padding: '20px 12px', textAlign: 'center' }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10, fontWeight: 500 }}>No characters or places yet</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: 14 }}>
                    They come from your script, or add them in the Story Bible.
                </div>
                <button className="spe-analyze-btn" onClick={onGoToStoryBible} style={{ width: '100%' }}>Open the Story Bible</button>
            </div>
        );
    }

    const entry = (e: BibleEntity) => {
        const w = bibleActions.entryWords(e);
        const pic = e.imageUrl;
        return (
            <div key={e.id} className="spe-bible-card" data-entry-id={e.id} style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {pic ? <img src={pic} alt={e.name} className="spe-bible-thumb" /> : null}
                    <div className="spe-bible-info" style={{ flex: 1 }}>
                        <div className="spe-bible-name">{e.name}</div>
                        <button type="button" className="spe-bible-role" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textDecoration: 'underline' }}
                            title="Pictures are made in the Story Bible — opens this entry there" onClick={() => openInStoryBible(e.id)}>
                            {pic ? 'Change picture' : 'Make picture'} ↗
                        </button>
                    </div>
                    <button className="spe-bible-delete-btn" onClick={() => void remove(e)} title="Remove from the Story Bible">×</button>
                </div>
                {e.type === 'character' ? (<>
                    <EntryBox entityId={e.id} field="look" value={w.look} placeholder="Look — face, hair, build, what sets them apart…" />
                    <EntryBox entityId={e.id} field="wardrobe" value={w.wardrobe} placeholder="Wardrobe — what they wear…" />
                    <EntryBox entityId={e.id} field="innerLife" value={w.innerLife} placeholder="Inner life — motivation, fears, contradictions…" />
                </>) : (
                    <EntryBox entityId={e.id} field="look" value={w.look} placeholder={e.type === 'location' ? 'Look — what this place looks like…' : 'Look — what it looks like…'} />
                )}
            </div>
        );
    };

    const section = (title: string, list: BibleEntity[], first = false) => list.length > 0 && (
        <>
            <div className="spe-settings-section-label" style={{ padding: '0 12px', margin: first ? '0 0 6px' : '12px 0 6px' }}>{title}</div>
            {list.map(entry)}
        </>
    );

    return (
        <div style={{ padding: '8px 0' }}>
            {section('Characters', chars, true)}
            {section('Places', places, chars.length === 0)}
            {section('Props', props, chars.length + places.length === 0)}
            <div style={{ padding: '12px' }}>
                <button className="spe-analyze-btn" onClick={onGoToStoryBible} style={{ width: '100%' }}>Open the Story Bible</button>
            </div>
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════
   Script / Freeform — the Story tab's door to the ONE write-format switch.
   Owner 2026-10-29: "Dialogue = Script, Image = Freeform; clicking either
   opens the same thing as the Script/Freeform menu in Write." Both doors
   call setWriteFormat (src/lib/write-format.ts); the state is
   project.sequenceMode, so the two can never disagree.
   ═══════════════════════════════════════════════════════════════ */
function ScriptFormatToggle() {
    const format = useWriteFormat();

    return (
        <div className="spe-title-field">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                <button
                    type="button"
                    className={`spe-action-btn spe-format-btn ${format === 'script' ? 'active' : ''}`}
                    aria-pressed={format === 'script'}
                    onClick={() => setWriteFormat('script')}
                    style={{ padding: '6px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                    title="Scenes, dialogue, and dramatic structure"
                >
                    Script
                </button>
                <button
                    type="button"
                    className={`spe-action-btn spe-format-btn ${format === 'freeform' ? 'active' : ''}`}
                    aria-pressed={format === 'freeform'}
                    onClick={() => setWriteFormat('freeform')}
                    style={{ padding: '6px 8px', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                    title="Sequences, voiceover, and visual imagery"
                >
                    Freeform
                </button>
            </div>
        </div>
    );
}
