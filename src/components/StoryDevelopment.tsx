'use client';

import React, { useState, useRef, useCallback } from 'react';
import { GeneratedConcept, NormalizedBeatSheetEntry, BeatValidationIssue } from '@/lib/types';
import { useI18n } from '@/lib/i18n';
import ScreenplayEditor from './ScreenplayEditor';
import { useImportActions } from '@/hooks/use-import-actions';
import { classifyBeatsForConcept } from '@/hooks/use-concept-pipeline';
import { generateStoryFromTreatment } from '@/hooks/use-concept-pipeline';
import type { VisionReport, PipelineStep } from '@/hooks/use-concept-pipeline';
import type { GapAnswer } from '@/lib/agents/enrich-story';
import VisionCheckModal from '@/components/VisionCheckModal';

import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';
import LoadingOverlay from '@/components/LoadingOverlay';
import '@/styles/bible-studio.css';


interface StoryDevelopmentProps {
    concept: GeneratedConcept;
    activeSection: 'script' | 'beats' | 'shots' | 'captions' | 'screenplay' | 'characters';
    onSectionChange: (section: 'script' | 'beats' | 'shots' | 'captions' | 'screenplay' | 'characters') => void;
    isGeneratingScreenplay?: boolean;
    isBreakingDownShots?: boolean;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
    onRebuild?: () => void;
    /** Phase 2.1 Fix 2: Orchestrator signals a vision report for ReviewPage to render */
    onVisionReport?: (report: VisionReport, resolve: (answers: GapAnswer[]) => void) => void;
}

const SECTION_LABEL_KEYS: Record<string, string> = {
    script: 'story.narrative',
    beats: 'story.beats',
    shots: 'story.shots',
    captions: 'story.captions',
    screenplay: 'story.screenplay',
    characters: 'story.characters',
};

const SECTIONS = [
    {
        id: 'script' as const,
        icon: (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="16" y1="13" x2="8" y2="13" />
                <line x1="16" y1="17" x2="8" y2="17" />
            </svg>
        ),
    },
    {
        id: 'screenplay' as const,
        icon: (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7V4a2 2 0 0 1 2-2h8.5L20 7.5V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3" />
                <polyline points="14 2 14 8 20 8" />
                <line x1="2" y1="13" x2="12" y2="13" />
                <line x1="2" y1="17" x2="10" y2="17" />
            </svg>
        ),
    },
    {
        id: 'beats' as const,
        icon: (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="3" y1="9" x2="21" y2="9" />
                <line x1="3" y1="15" x2="21" y2="15" />
                <line x1="9" y1="3" x2="9" y2="21" />
            </svg>
        ),
    },
];

export default function StoryDevelopment({
    concept,
    activeSection,
    onSectionChange,
    isGeneratingScreenplay,
    onConceptUpdate,
    onRebuild,
    onVisionReport,
}: StoryDevelopmentProps) {
    const { t } = useI18n();
    // Read from project-store (canonical source)
    const sequenceMode = useProjectStore((s) => s.project?.sequenceMode ?? 'narrative');
    const genreFlavor = useProjectStore((s) => s.project?.messageType ?? 'narrative');
    usePipelineUIStore((s) => s.editorialSettings); // kept subscribed: re-renders on change (value itself unused)
    // ── Phase 1.1: Canonical logline from story-store ──
    const storyStoreLogline = useWritingStore((s) => s.document?.logline);
    // (bible-store removed — entity data reads from project-store via useBibleView)
    
    // ── Project-store (same source as Writer's Room shot list) ──
    useProjectStore((s) => s.project); // kept subscribed: re-renders on change (value itself unused)
    
    // ── Director style (synced with Writer's Room) ──
    usePipelineUIStore((s) => s.preferredDirectingStyle); // kept subscribed: re-renders on change (value itself unused)
    
    const [isClassifyingBeats, setIsClassifyingBeats] = useState(false);

    // ── Pipeline orchestrator state ──
    const [pipelineStep, setPipelineStep] = useState<PipelineStep>('idle');
    const [visionReport, setVisionReport] = useState<VisionReport | null>(null);
    const visionResolveRef = useRef<((answers: GapAnswer[]) => void) | null>(null);

    /** Step-aware overlay messages */
    const PIPELINE_MESSAGES: Record<PipelineStep, string> = {
        idle: '',
        'vision-check': 'Analyzing your story...',
        'awaiting-answers': '',   // overlay hidden — modal is visible
        enriching: 'Enriching your treatment...',
        screenplay: 'Writing the screenplay...',
        bible: 'Extracting story bible...',
        shots: 'Compiling shot list...',
    };

    /** Promise-based vision check controller — opens the modal, resolves when user completes/skips */
    const visionCheckController = useCallback((report: VisionReport): Promise<GapAnswer[]> => {
        return new Promise<GapAnswer[]>((resolve) => {
            if (onVisionReport) {
                // Phase 2.1 Fix 2: Delegate modal rendering to ReviewPage
                onVisionReport(report, resolve);
            } else {
                // Fallback: set local state (legacy path)
                setVisionReport(report);
                visionResolveRef.current = resolve;
            }
        });
    }, [onVisionReport]);

    /** Trigger the full pipeline from treatment → shots */
    const handleCreateScreenplay = useCallback(async () => {
        await generateStoryFromTreatment(concept.id, {
            visionCheckController,
            onStep: setPipelineStep,
        });
    }, [concept.id, visionCheckController]);

    /* ── Are beats classified? Used to gate the Shot List button ── */
    const beatsAreClassified = (concept.scenes || []).some(s =>
        (s.beats || []).some(b => !!b.classifiedBeatType)
    );

    /* ── Handler: Classify Beats independently ── */
    const handleClassifyBeats = async () => {
        if (isClassifyingBeats) return;
        setIsClassifyingBeats(true);
        try {
            await classifyBeatsForConcept(concept.id);
        } finally {
            setIsClassifyingBeats(false);
        }
    };
    const [beatSheetCompact, setBeatSheetCompact] = useState(true);
    const [criticOpen, setCriticOpen] = useState(false);
    const [screenplayFullscreen, setScreenplayFullscreen] = useState(false);
    const [screenplayPreviewExpanded, setScreenplayPreviewExpanded] = useState(false);
    const [showImportForm, setShowImportForm] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const {
        phase: importPhase,
        stats: importStats,
        error: importError,
        importScreenplay,
        reset: resetImport,
    } = useImportActions();

    // Screenplay text lives in the store so ReviewPage can detect it for auto-trigger
    const importText = usePipelineUIStore((s) => s.pendingScreenplayText);
    const setPendingScreenplayText = usePipelineUIStore((s) => s.setPendingScreenplayText);

    const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            const text = ev.target?.result as string;
            if (text) setPendingScreenplayText(text);
        };
        reader.readAsText(file);
    };

    // The ONE importer (importScreenplayFile) lands the script; the review below is a view of its result.
    const handleStartImport = async () => {
        if (!importText.trim()) return;
        if (await importScreenplay(importText)) setPendingScreenplayText('');
    };

    const handleConfirmImport = () => { resetImport(); setShowImportForm(false); };


    /* ─── Shot editing — unified, no cascade needed ─── */

    return (
        <div className="step-content">
            <div className="step-header" style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="step-icon">
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                    </svg>
                </div>
                <div style={{ flex: 1 }}>
                    <h2 className="step-title">{t('story.title')}</h2>
                    <p className="step-description">
                        <strong>{concept.title}</strong>
                    </p>
                </div>
                {/* Writer's Room quick-access button */}
                <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => setScreenplayFullscreen(true)}
                    title="Open Writer's Room"
                    style={{
                        display: 'flex', alignItems: 'center', gap: 6,
                        padding: '6px 12px', fontSize: '0.75rem', fontWeight: 600,
                        borderRadius: '8px', whiteSpace: 'nowrap',
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="15 3 21 3 21 9" />
                        <polyline points="9 21 3 21 3 15" />
                        <line x1="21" y1="3" x2="14" y2="10" />
                        <line x1="3" y1="21" x2="10" y2="14" />
                    </svg>
                    Writer's Room
                </button>
            </div>

            {/* ── Mode Toggle: Narrative vs Visual ── */}
            <div style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                gap: 4, margin: '8px 0 4px',
            }}>
                <div style={{
                    fontSize: '0.65rem', fontWeight: 600,
                    color: 'rgba(255,255,255,0.35)',
                    letterSpacing: '0.06em', textTransform: 'uppercase',
                }}>
                    Script format
                </div>
                <div style={{
                    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 3,
                    background: 'rgba(255,255,255,0.04)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10, padding: 3, width: '100%', maxWidth: 240,
                }}>
                    <button
                        type="button"
                        onClick={() => {
                            // Canonical write: project-store
                            useProjectStore.getState().setSequenceMode('narrative');
                        }}
                        style={{
                            padding: '6px 8px', borderRadius: 7, border: 'none', cursor: 'pointer',
                            fontSize: '0.75rem', fontWeight: 600, transition: 'all 0.15s',
                            background: sequenceMode === 'narrative' ? 'rgba(201,165,78,0.2)' : 'transparent',
                            color: sequenceMode === 'narrative' ? '#c9a54e' : 'rgba(255,255,255,0.4)',
                            boxShadow: sequenceMode === 'narrative' ? '0 0 8px rgba(201,165,78,0.15)' : 'none',
                        }}
                    >
                        Dialogue {concept.screenplay ? '✓' : '—'}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            // Canonical write: project-store
                            useProjectStore.getState().setSequenceMode('freeform');
                        }}
                        style={{
                            padding: '6px 8px', borderRadius: 7, border: 'none', cursor: 'pointer',
                            fontSize: '0.75rem', fontWeight: 600, transition: 'all 0.15s',
                            background: sequenceMode === 'freeform' ? 'rgba(138,92,246,0.2)' : 'transparent',
                            color: sequenceMode === 'freeform' ? '#8a5cf6' : 'rgba(255,255,255,0.4)',
                            boxShadow: sequenceMode === 'freeform' ? '0 0 8px rgba(138,92,246,0.15)' : 'none',
                        }}
                    >
                        Image {concept.visualScript ? '✓' : '—'}
                    </button>
                </div>
                <div style={{
                    fontSize: '0.6rem', color: 'rgba(255,255,255,0.25)',
                    fontStyle: 'italic', textAlign: 'center',
                }}>
                    {sequenceMode === 'narrative'
                        ? 'Scenes, dialogue, and dramatic structure'
                        : 'Sequences, voiceover, and visual imagery'}
                </div>
            </div>

            {/* Section navigation */}
            <div className="story-section-nav">
                {SECTIONS.map((section) => (
                    <button
                        key={section.id}
                        className={`story-section-btn ${activeSection === section.id ? 'active' : ''}`}
                        onClick={() => onSectionChange(section.id)}
                    >
                        {section.icon}
                        <span>{t(SECTION_LABEL_KEYS[section.id])}</span>
                    </button>
                ))}
            </div>

            {/* Section content summary in left panel */}
            <div className="story-section-summary">
                {activeSection === 'script' && (
                    <div className="story-summary-block">
                        <div className="story-summary-stats">
                            <span className="story-stat">
                                <strong>{concept.structureUsed}</strong>
                            </span>
                        </div>

                        {/* Logline / Story Summary — reads from story-store (canonical), falls back to concept.storySummary */}
                        <div className="sd-narrative-section">
                            <label className="sd-narrative-label">Logline</label>
                            <div
                                className="sd-editable sd-editable--script"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                    const newLogline = e.currentTarget.textContent || '';
                                    // Write to both: story-store (canonical) and concept (legacy)
                                    if (onConceptUpdate) {
                                        onConceptUpdate({ ...concept, storySummary: newLogline });
                                    }
                                    try {
                                        const ws = useWritingStore.getState();
                                        ws.setLogline(newLogline);
                                        ws.persistNow();
                                    } catch { /* non-fatal */ }
                                }}
                            >
                                {storyStoreLogline || concept.storySummary || 'No logline yet — click to add one.'}
                            </div>
                        </div>

                        {/* Treatment — expanded from Vision Check */}
                        {concept.treatment && (
                            <div className="sd-narrative-section">
                                <label className="sd-narrative-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#c9a54e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="9 12 11.5 14.5 16 9.5"/><circle cx="12" cy="12" r="10"/>
                                    </svg>
                                    Treatment
                                </label>
                                <div
                                    className="sd-editable sd-editable--script"
                                    contentEditable
                                    suppressContentEditableWarning
                                    onBlur={(e) => {
                                        if (onConceptUpdate) {
                                            onConceptUpdate({ ...concept, treatment: e.currentTarget.textContent || '' });
                                        }
                                    }}
                                    style={{ fontSize: '0.82em', lineHeight: 1.55, color: 'rgba(255,255,255,0.75)' }}
                                >
                                    {concept.treatment}
                                </div>
                                <div style={{
                                    fontSize: '0.6em',
                                    color: 'rgba(255,255,255,0.25)',
                                    fontStyle: 'italic',
                                    textAlign: 'right',
                                    marginTop: '2px',
                                }}>
                                    Expanded from your original idea
                                </div>
                                {/* Phase 2.1 Fix 1: Create Screenplay CTA on Treatment card */}
                                {onConceptUpdate && !concept.screenplay && !concept.visualScript && (
                                    <button
                                        className="import-start-btn"
                                        style={{
                                            width: '100%',
                                            marginTop: 10,
                                            padding: '8px 12px',
                                            fontSize: '0.75rem',
                                            fontWeight: 600,
                                        }}
                                        disabled={pipelineStep !== 'idle'}
                                        onClick={handleCreateScreenplay}
                                    >
                                        {pipelineStep !== 'idle' ? 'Building Story...' : 'Create Screenplay from Treatment'}
                                    </button>
                                )}
                            </div>
                        )}

                        {/* Enriched Scene Narrative — shown when Vision Check enrichment has run */}
                        {concept.scenes && concept.scenes.length > 0 && (
                            <div className="sd-narrative-section">
                                <label className="sd-narrative-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <polyline points="9 12 11.5 14.5 16 9.5"/><circle cx="12" cy="12" r="10"/>
                                    </svg>
                                    Enriched Story — {concept.scenes.length} scene{concept.scenes.length !== 1 ? 's' : ''}
                                </label>
                                <div className="sd-scene-narrative">
                                    {concept.scenes.map((scene, si) => (
                                        <div key={scene.id || si} className="sd-scene-block">
                                            <div className="sd-scene-slug">{scene.location}</div>
                                            {scene.beats?.map((beat, bi) => (
                                                <p key={beat.id || bi} className="sd-scene-beat">
                                                    {beat.subject} {beat.action}
                                                </p>
                                            ))}
                                            {scene.dialogue?.map((d, di) => (
                                                <div key={di} className="sd-scene-dialogue">
                                                    {d.type === 'voiceover'
                                                        ? <><span className="sd-scene-char">{d.character} (V.O.)</span><span className="sd-scene-line">"{d.text}"</span></>
                                                        : <><span className="sd-scene-char">{d.character}</span><span className="sd-scene-line">{d.text}</span></>
                                                    }
                                                </div>
                                            ))}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Characters & Locations from shot data */}
                        {(() => {
                            const chars = new Set<string>();
                            const locs = new Set<string>();
                            // Extract from shot settings (parsed from screenplay by syncToPipeline)
                            for (const shot of concept.shots || []) {
                                if (shot.setting) {
                                    const heading = shot.setting.trim();
                                    const loc = heading
                                        .replace(/^(INT\.|EXT\.|INT\/EXT\.)\s*/i, '')
                                        .replace(/\s*[-–—.]\s*(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|LATER|MORNING|EVENING|SUNSET).*$/i, '')
                                        .trim();
                                    if (loc) locs.add(loc);
                                }
                            }
                            // v1.8: with a screenplay record, a character is exactly a line the writer
                            // typed as CHARACTER — no guessing from caps.
                            const recordLinesForChars = require('@/lib/screenplay-record').screenplayLinesOf(concept) as import('@/lib/screenplay-model').ScreenplayLine[] | null;
                            if (recordLinesForChars) {
                                for (const l of recordLinesForChars) {
                                    if (l.type !== 'character') continue;
                                    const name = l.text.replace(/\s*\(.*?\)\s*$/, '').trim().toUpperCase();
                                    if (name) chars.add(name);
                                }
                            } else
                            // Extract character names from screenplay lines (robust: only exact character cues)
                            if (concept.screenplay) {
                                const lines = concept.screenplay.split('\n');
                                for (let i = 0; i < lines.length; i++) {
                                    const trimmed = lines[i].trim();
                                    // Character cue: all-caps, short, followed by dialogue (next non-empty line is lowercase)
                                    if (/^[A-Z][A-Z\s']+$/.test(trimmed) && trimmed.length < 30) {
                                        const name = trimmed.replace(/\s*\(.*\)\s*$/, '').trim();
                                        // Exclude scene headings and transitions
                                        if (name && !name.startsWith('INT') && !name.startsWith('EXT') &&
                                            !['FADE IN', 'FADE OUT', 'FADE TO', 'CUT TO', 'OVER BLACK', 'THE END',
                                              'CLOSE ON', 'THE SOUND', 'CONTINUED', 'SMASH CUT'].some(x => name.startsWith(x))) {
                                            // Check if next non-empty line looks like dialogue (not all-caps)
                                            let j = i + 1;
                                            while (j < lines.length && !lines[j].trim()) j++;
                                            if (j < lines.length && !/^[A-Z\s.'()-]+$/.test(lines[j].trim())) {
                                                chars.add(name);
                                            }
                                        }
                                    }
                                }
                            }
                            return (
                                <>
                                    {chars.size > 0 && (
                                        <div className="sd-narrative-section">
                                            <label className="sd-narrative-label">Characters ({chars.size})</label>
                                            <div className="sd-narrative-chips">
                                                {[...chars].map(c => <span key={c} className="sd-narrative-chip">{c}</span>)}
                                            </div>
                                        </div>
                                    )}
                                    {locs.size > 0 && (
                                        <div className="sd-narrative-section">
                                            <label className="sd-narrative-label">Locations ({locs.size})</label>
                                            <div className="sd-narrative-chips">
                                                {[...locs].map(l => <span key={l} className="sd-narrative-chip sd-narrative-chip--loc">{l}</span>)}
                                            </div>
                                        </div>
                                    )}
                                </>
                            );
                        })()}
                    </div>
                )}

                {activeSection === 'beats' && (
                    <div className="story-summary-block">
                        {isClassifyingBeats ? (
                            <div className="sd-breakdown-loading">
                                <div className="sd-breakdown-spinner" />
                                <p className="sd-breakdown-text">Classifying scene beats…</p>
                                <p className="sd-breakdown-subtext">Identifying dramatic types for each moment</p>
                            </div>
                        ) : (
                            <>
                                {/* ── Classify Beats (subtle action) ── */}
                                {concept.scenes && concept.scenes.length > 0 && (
                                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
                                        <button
                                            onClick={handleClassifyBeats}
                                            disabled={isClassifyingBeats}
                                            style={{
                                                padding: '4px 10px',
                                                borderRadius: '6px',
                                                fontSize: '0.7rem',
                                                fontWeight: 500,
                                                background: 'transparent',
                                                color: beatsAreClassified ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.5)',
                                                border: '1px solid rgba(255,255,255,0.1)',
                                                cursor: 'pointer',
                                                opacity: 1,
                                                transition: 'all 0.15s',
                                                whiteSpace: 'nowrap',
                                            }}
                                        >
                                            {beatsAreClassified ? '↻ Re-classify' : '⚡ Classify Beats'}
                                        </button>
                                    </div>
                                )}

                                {/* ─── Scene Beats Overview (always visible) ─── */}
                                {concept.scenes && concept.scenes.length > 0 && concept.scenes.some(s => (s.beats || []).length > 0) && (
                                    <div style={{ marginTop: '8px' }}>
                                        {concept.scenes.map((scene, si) => {
                                            const beats = scene.beats || [];
                                            if (beats.length === 0) return null;
                                            const heading = scene.location || `Scene ${si + 1}`;
                                            // Trim heading to location only
                                            const loc = heading
                                                .replace(/^(INT\.|EXT\.|INT\/EXT\.)\s*/i, '')
                                                .replace(/\s*[-–—.]\s*(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|LATER|MORNING|EVENING|SUNSET).*$/i, '')
                                                .trim();
                                            return (
                                                <div key={si} style={{ marginBottom: '10px' }}>
                                                    <div style={{
                                                        fontSize: '0.68rem', fontWeight: 600,
                                                        color: 'rgba(255,255,255,0.4)',
                                                        letterSpacing: '0.04em', textTransform: 'uppercase',
                                                        marginBottom: '4px',
                                                    }}>
                                                        {loc || `Scene ${si + 1}`}
                                                    </div>
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                                        {beats.map((beat, bi) => (
                                                            <div key={bi} style={{
                                                                display: 'flex', alignItems: 'baseline', gap: '6px',
                                                                padding: '3px 6px',
                                                                borderRadius: '4px',
                                                                background: 'rgba(255,255,255,0.03)',
                                                                fontSize: '0.73rem',
                                                                lineHeight: 1.4,
                                                            }}>
                                                                {beat.classifiedBeatType && (
                                                                    <span style={{
                                                                        fontSize: '0.62rem', fontWeight: 700,
                                                                        color: 'rgba(138,92,246,0.75)',
                                                                        textTransform: 'uppercase',
                                                                        letterSpacing: '0.03em',
                                                                        flexShrink: 0,
                                                                    }}>
                                                                        {beat.classifiedBeatType}
                                                                    </span>
                                                                )}
                                                                <span style={{
                                                                    color: 'rgba(255,255,255,0.55)',
                                                                    overflow: 'hidden',
                                                                    textOverflow: 'ellipsis',
                                                                    whiteSpace: 'nowrap',
                                                                }}>
                                                                    {(beat.subject && beat.action) ? `${beat.subject} — ${beat.action}`.slice(0, 60) : beat.subject || beat.action || '…'}
                                                                </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* ─── Story Critic (collapsible) ─── */}
                                {concept.scenes && concept.scenes.length >= 2 && (
                                    <div style={{ marginTop: '8px' }}>
                                        <button
                                            onClick={() => setCriticOpen(!criticOpen)}
                                            style={{
                                                background: 'none',
                                                border: 'none',
                                                cursor: 'pointer',
                                                padding: '4px 0',
                                                fontSize: '0.72rem',
                                                fontWeight: 500,
                                                letterSpacing: '0.04em',
                                                color: 'rgba(255,255,255,0.35)',
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '4px',
                                                transition: 'color 0.15s',
                                            }}
                                            onMouseEnter={(e) => (e.currentTarget.style.color = 'rgba(255,255,255,0.6)')}
                                            onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(255,255,255,0.35)')}
                                        >
                                            <span style={{
                                                display: 'inline-block',
                                                transform: criticOpen ? 'rotate(90deg)' : 'rotate(0deg)',
                                                transition: 'transform 0.15s',
                                                fontSize: '0.65rem',
                                            }}>▸</span>
                                            Story Critic
                                        </button>
                                        {criticOpen && (
                                            <div style={{ marginTop: '6px' }}>
                                            {/* TensionCurve & CriticPanel removed in v0.2 clean sweep */}
                                            </div>
                                        )}
                                    </div>
                                )}
                                {/* ─── Mamet Beat Sheet (Dramatic Chain) ─── */}
                                {concept.beatSheet && concept.beatSheet.length > 0 && concept.beatSheet.some((b: NormalizedBeatSheetEntry) => !b._legacy || (b._missingFields?.length ?? 0) < 5) && (
                                    <div className="mamet-beat-sheet">
                                        <div className="mamet-header">
                                            <span className="mamet-header-title">Dramatic Chain</span>
                                            <button
                                                className="mamet-toggle-btn"
                                                onClick={() => setBeatSheetCompact(!beatSheetCompact)}
                                                title={beatSheetCompact ? 'Expand all fields' : 'Compact view'}
                                            >
                                                {beatSheetCompact ? '⊞' : '⊟'}
                                            </button>
                                        </div>
                                        {concept.beatSheet.map((beat: NormalizedBeatSheetEntry, bi: number) => {
                                            const isLegacy = beat._legacy && (beat._missingFields?.length ?? 0) >= 3;
                                            const issues: BeatValidationIssue[] = concept.beatValidation?.issues?.filter(
                                                (iss: BeatValidationIssue) => iss.beatId === beat.id
                                            ) || [];
                                            const hasWarnings = issues.some(i => i.severity === 'warning');
                                            const nextBeat = bi < concept.beatSheet!.length - 1 ? concept.beatSheet![bi + 1] : null;

                                            return (
                                                <React.Fragment key={beat.id || bi}>
                                                    <div className={`mamet-beat-card ${isLegacy ? 'mamet-beat-card--legacy' : ''} ${hasWarnings ? 'mamet-beat-card--warn' : ''}`}>
                                                        {/* Header row */}
                                                        <div className="mamet-beat-header">
                                                            <span className="mamet-beat-type">{beat.type}</span>
                                                            {beat.driver && <span className="mamet-beat-driver">🎭 {beat.driver}</span>}
                                                            <span
                                                                className={`mamet-beat-outcome ${beat.outcomeStatus === 'success' ? 'mamet-beat-outcome--ok' : 'mamet-beat-outcome--fail'}`}
                                                                title={beat.outcomeStatus === 'success' ? 'Character succeeds — dramatic goal achieved' : 'Character fails — forces the next beat'}
                                                            >
                                                                {beat.outcomeStatus === 'success' ? '✓' : '✗'}
                                                            </span>
                                                            {isLegacy && <span className="mamet-beat-legacy">legacy</span>}
                                                        </div>

                                                        {beatSheetCompact ? (
                                                            /* Compact: one-line causal summary */
                                                            <div className="mamet-beat-compact">
                                                                <span className="mamet-beat-compact-driver">{beat.driver || '?'}</span>
                                                                {' wants '}
                                                                <span className="mamet-beat-compact-want">{(beat.want || beat.beat || '').slice(0, 40)}{(beat.want || beat.beat || '').length > 40 ? '…' : ''}</span>
                                                                {beat.action && <> → <span className="mamet-beat-compact-action">{beat.action.slice(0, 30)}{beat.action.length > 30 ? '…' : ''}</span></>}
                                                                {beat.outcome && <> → <span className={`mamet-beat-compact-outcome ${beat.outcomeStatus === 'success' ? 'mamet-ok' : 'mamet-fail'}`} title={beat.outcomeStatus === 'success' ? 'Character succeeds — dramatic goal achieved' : 'Character fails — forces the next beat'}>{beat.outcomeStatus === 'success' ? '✓' : '✗'} {beat.outcome.slice(0, 30)}{beat.outcome.length > 30 ? '…' : ''}</span></>}
                                                            </div>
                                                        ) : (
                                                            /* Expanded: full field display */
                                                            <div className="mamet-beat-expanded">
                                                                <div className="mamet-field">
                                                                    <span className="mamet-field-label">WANT</span>
                                                                    <span className="mamet-field-value">{beat.want || beat.beat || '—'}</span>
                                                                </div>
                                                                <div className="mamet-field">
                                                                    <span className="mamet-field-label">ACTION</span>
                                                                    <span className="mamet-field-value">{beat.action || '—'}</span>
                                                                </div>
                                                                <div className="mamet-field">
                                                                    <span className="mamet-field-label">OUTCOME</span>
                                                                    <span className={`mamet-field-value ${beat.outcomeStatus === 'success' ? 'mamet-ok' : 'mamet-fail'}`} title={beat.outcomeStatus === 'success' ? 'Character succeeds — dramatic goal achieved' : 'Character fails — forces the next beat'}>
                                                                        {beat.outcomeStatus === 'success' ? '✓' : '✗'} {beat.outcome || '—'}
                                                                    </span>
                                                                </div>
                                                                {beat.stakes && (
                                                                    <div className="mamet-field">
                                                                        <span className="mamet-field-label">STAKES</span>
                                                                        <span className="mamet-field-value mamet-field-stakes">{beat.stakes}</span>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Validation warnings */}
                                                        {hasWarnings && (
                                                            <div className="mamet-beat-warnings">
                                                                {issues.filter(i => i.severity === 'warning').map((iss, wi) => (
                                                                    <span key={wi} className="mamet-warn-badge" title={iss.message}>⚠ {iss.code.replace(/_/g, ' ')}</span>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Chain arrow to next beat */}
                                                    {nextBeat && (
                                                        <div className="mamet-chain-arrow">
                                                            <span className="mamet-chain-line" />
                                                            {!beatSheetCompact && beat.chainTo && (
                                                                <span className="mamet-chain-text">{beat.chainTo.slice(0, 50)}{beat.chainTo.length > 50 ? '…' : ''}</span>
                                                            )}
                                                        </div>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </div>
                                )}

                            </>
                        )}
                    </div>
                )}

                {activeSection === 'captions' && (
                    <div className="story-summary-block">
                        <div className="captions-preview">
                            <h4 className="captions-label">CTA</h4>
                            <div
                                className="beat-detail-editable"
                                contentEditable
                                suppressContentEditableWarning
                                onBlur={(e) => {
                                    if (onConceptUpdate) {
                                        onConceptUpdate({ ...concept, cta: e.currentTarget.textContent || '' });
                                    }
                                }}
                            >
                                {concept.cta}
                            </div>
                            {concept.disclaimer && (
                                <>
                                    <h4 className="captions-label">Disclaimer</h4>
                                    <div
                                        className="beat-detail-editable"
                                        contentEditable
                                        suppressContentEditableWarning
                                        onBlur={(e) => {
                                            if (onConceptUpdate) {
                                                onConceptUpdate({ ...concept, disclaimer: e.currentTarget.textContent || '' });
                                            }
                                        }}
                                    >
                                        {concept.disclaimer}
                                    </div>
                                </>
                            )}
                        </div>
                    </div>
                )}

                {activeSection === 'screenplay' && (() => {
                    // Phase 2.1 Fix 4: key on sequenceMode forces re-evaluation on mode toggle
                    // ── Mode-aware document selection ──
                    const activeDoc = sequenceMode === 'freeform' ? concept.visualScript : concept.screenplay;
                    const otherDoc = sequenceMode === 'freeform' ? concept.screenplay : concept.visualScript;
                    const modeLabel = sequenceMode === 'freeform' ? 'Visual' : 'Narrative';

                    return (
                    <div className="story-summary-block">
                        {/* Mode pill indicator */}
                        <div style={{
                            display: 'flex', justifyContent: 'center', marginBottom: 8,
                        }}>
                            <span style={{
                                fontSize: '0.65rem', fontWeight: 600, padding: '3px 10px',
                                borderRadius: 20, letterSpacing: '0.04em',
                                background: sequenceMode === 'freeform' ? 'rgba(138,92,246,0.15)' : 'rgba(201,165,78,0.15)',
                                color: sequenceMode === 'freeform' ? '#8a5cf6' : '#c9a54e',
                            }}>
                                {modeLabel} Script
                            </span>
                        </div>

                        {/* Phase 2.1 Fix 3: Only show legacy overlay when pipeline orchestrator is idle */}
                        {isGeneratingScreenplay && pipelineStep === 'idle' ? (
                            <LoadingOverlay visible={true} message={`Writing the ${modeLabel.toLowerCase()} script...`} mode="inline" />
                        ) : activeDoc ? (() => {
                            // ── Narrative: parse as screenplay lines ──
                            if (sequenceMode === 'narrative') {
                                // v1.8: show the screenplay record exactly as written; parse only legacy text.
                                const { parseScreenplayTextToLines } = require('@/lib/screenplay-model');
                                const { screenplayLinesOf } = require('@/lib/screenplay-record');
                                const lines = screenplayLinesOf(concept) ?? parseScreenplayTextToLines(activeDoc);
                                const COLLAPSED_LINES = 12;
                                const EXPANDED_LINES = 56;
                                const isExpanded = screenplayPreviewExpanded;
                                const visibleLines = lines.slice(0, isExpanded ? EXPANDED_LINES : COLLAPSED_LINES);
                                const hasMore = lines.length > (isExpanded ? EXPANDED_LINES : COLLAPSED_LINES);

                                return (
                                    <div
                                        className="screenplay-preview-container"
                                        onClick={() => { if (!isExpanded) setScreenplayPreviewExpanded(true); }}
                                        style={{ cursor: isExpanded ? 'default' : 'pointer', position: 'relative' }}
                                    >
                                        <div className="screenplay-preview-page">
                                            {visibleLines.map((line: { id: string; type: string; text: string }, idx: number) => (
                                                <div key={line.id || idx} className={`sp-line sp-line--${line.type}`}>
                                                    {line.text}
                                                </div>
                                            ))}
                                        </div>
                                        {hasMore && <div className="screenplay-preview-fade" />}
                                        <div className="screenplay-preview-label" onClick={(e) => { e.stopPropagation(); setScreenplayPreviewExpanded(!isExpanded); }}>
                                            {isExpanded ? '▲ Collapse' : '▼ Read'}
                                        </div>
                                        {isExpanded && (
                                            <div style={{ textAlign: 'center', paddingTop: '8px' }}>
                                                <button className="btn btn-secondary btn-sm" onClick={(e) => { e.stopPropagation(); setScreenplayFullscreen(true); }}>
                                                    Edit in Writer's Room
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                );
                            }

                            // ── Visual: render as plain text (Phase 1 — proper A/V layout later) ──
                            return (
                                <div className="screenplay-preview-container" style={{ position: 'relative' }}>
                                    <div style={{
                                        fontFamily: '"Courier New", monospace', fontSize: '0.78rem',
                                        lineHeight: 1.6, color: 'rgba(255,255,255,0.7)',
                                        whiteSpace: 'pre-wrap', padding: '16px',
                                        maxHeight: screenplayPreviewExpanded ? 'none' : '260px',
                                        overflow: 'hidden',
                                    }}>
                                        {activeDoc}
                                    </div>
                                    {!screenplayPreviewExpanded && activeDoc.split('\n').length > 15 && (
                                        <div className="screenplay-preview-fade" />
                                    )}
                                    <div className="screenplay-preview-label" onClick={() => setScreenplayPreviewExpanded(!screenplayPreviewExpanded)}>
                                        {screenplayPreviewExpanded ? '▲ Collapse' : '▼ Read'}
                                    </div>
                                    {screenplayPreviewExpanded && (
                                        <div style={{ textAlign: 'center', paddingTop: '8px' }}>
                                            <button className="btn btn-secondary btn-sm" onClick={() => setScreenplayFullscreen(true)}>
                                                Edit in Writer's Room
                                            </button>
                                        </div>
                                    )}
                                </div>
                            );
                        })() : (
                            // ── Empty state: generate or import ──
                            <div style={{ textAlign: 'center', padding: '40px 20px' }}>
                                <p style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>
                                    No {modeLabel.toLowerCase()} script yet
                                </p>
                                <p style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.35)', margin: '0 0 16px' }}>
                                    {otherDoc
                                        ? `Generate a ${modeLabel.toLowerCase()} script from your existing ${sequenceMode === 'freeform' ? 'narrative' : 'visual'} screenplay?`
                                        : `Generate a ${modeLabel.toLowerCase()} script from your story treatment.`}
                                </p>
                                {onConceptUpdate && (
                                    <button
                                        className="import-start-btn"
                                        style={{ minWidth: 140 }}
                                        disabled={pipelineStep !== 'idle'}
                                        onClick={handleCreateScreenplay}
                                    >
                                        {pipelineStep !== 'idle' ? 'Building Story...' : `Create ${modeLabel} Script`}
                                    </button>
                                )}
                            </div>
                        )}
                    </div>
                    );
                })()}
                {/* Screenplay import form (the one importer, importScreenplayFile) — narrative mode without content; the
                    review stays up after the import lands (it is a view of the importer's result).
                    Phase 2.1 Fix 5: Gate behind showImportForm to prevent the error panel from
                    overlapping the mode-aware empty state CTA (lines 880-901). */}
                {activeSection === 'screenplay' && sequenceMode === 'narrative' && (!concept.screenplay || importPhase !== 'idle') && (showImportForm || importPhase !== 'idle') && (
                            <div className="import-screenplay-panel">
                                {/* Screenplay error/retry state — show retry before import */}
                                {!showImportForm ? (
                                    <div className="screenplay-error-state" style={{ textAlign: 'center', padding: '40px 20px' }}>
                                        <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 6px' }}>Screenplay couldn't be generated</p>
                                        <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: '0 0 20px' }}>This can happen with complex stories. Give it another shot.</p>
                                        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap' }}>
                                            {onRebuild && (
                                                <button
                                                    className="import-start-btn"
                                                    onClick={onRebuild}
                                                    style={{ minWidth: 120 }}
                                                >
                                                    Try again
                                                </button>
                                            )}
                                            <button
                                                className="import-start-btn"
                                                onClick={() => setScreenplayFullscreen(true)}
                                                style={{ minWidth: 120, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)' }}
                                            >
                                                Open Editor
                                            </button>
                                            <button
                                                className="screenplay-import-link"
                                                onClick={() => setShowImportForm(true)}
                                                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 12, textDecoration: 'underline' }}
                                            >
                                                Import instead →
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                {importPhase === 'idle' && (
                                    <>
                                        <textarea
                                            className="import-paste-area"
                                            placeholder="Paste your screenplay here...\n\nINT. COFFEE SHOP – DAY\n\nMaria pours coffee.\n\nALEX\nYou didn't tell them."
                                            value={importText}
                                            onChange={(e) => setPendingScreenplayText(e.target.value)}
                                            rows={12}
                                        />
                                        <div className="import-panel-actions">
                                            <input
                                                ref={fileInputRef}
                                                type="file"
                                                accept=".fdx,.txt,.fountain"
                                                style={{ display: 'none' }}
                                                onChange={handleFileUpload}
                                            />
                                            <button
                                                className="import-upload-btn"
                                                onClick={() => fileInputRef.current?.click()}
                                            >
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                                    <polyline points="17 8 12 3 7 8" />
                                                    <line x1="12" y1="3" x2="12" y2="15" />
                                                </svg>
                                                Upload File
                                            </button>
                                            <button
                                                className="import-start-btn"
                                                onClick={handleStartImport}
                                                disabled={!importText.trim()}
                                            >
                                                Import Screenplay
                                            </button>
                                        </div>
                                    </>
                                )}

                                {importPhase === 'parsing' && (
                                    <div className="import-loading">
                                        <div className="import-progress-header">
                                            <span className="import-progress-stage">📄 Reading the screenplay…</span>
                                        </div>
                                    </div>
                                )}

                                {importPhase === 'complete' && importStats && (
                                    <div className="import-preview">
                                        <h3 className="import-preview-title">✓ Screenplay Imported</h3>
                                        <div className="import-preview-stats">
                                            <div className="import-stat">
                                                <span className="import-stat-value">{importStats.sceneCount}</span>
                                                <span className="import-stat-label">Scenes</span>
                                            </div>
                                            <div className="import-stat">
                                                <span className="import-stat-value">{importStats.shotCount}</span>
                                                <span className="import-stat-label">Shots</span>
                                            </div>
                                            <div className="import-stat">
                                                <span className="import-stat-value">{importStats.charactersDetected.length}</span>
                                                <span className="import-stat-label">Characters</span>
                                            </div>
                                            <div className="import-stat">
                                                <span className="import-stat-value">{importStats.locationsDetected.length}</span>
                                                <span className="import-stat-label">Locations</span>
                                            </div>
                                        </div>
                                        {importStats.charactersDetected.length > 0 && (
                                            <div className="import-detected">
                                                <strong>Characters:</strong> {importStats.charactersDetected.join(', ')}
                                            </div>
                                        )}
                                        {importStats.locationsDetected.length > 0 && (
                                            <div className="import-detected">
                                                <strong>Locations:</strong> {importStats.locationsDetected.join(', ')}
                                            </div>
                                        )}
                                        <div className="import-panel-actions">
                                            <button className="import-confirm-btn" onClick={handleConfirmImport}>
                                                Continue → Generate Story Bible
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {importPhase === 'error' && (
                                    <div className="import-error">
                                        <p className="import-error-text">⚠ {importError}</p>
                                        <button className="import-back-btn" onClick={resetImport}>
                                            Try Again
                                        </button>
                                    </div>
                                )}
                                    </>
                                )}
                            </div>
                        )}
            </div>

            {/* Pipeline loading overlay — visible during automated steps, hidden during modal */}
            <LoadingOverlay
                visible={pipelineStep !== 'idle' && pipelineStep !== 'awaiting-answers'}
                message={PIPELINE_MESSAGES[pipelineStep] || 'Processing...'}
            />

            {/* Vision Check Modal — promise-based, opens when orchestrator returns a report.
                collectOnly=true enforces Rule 7 (Sacred Input): the modal collects answers
                but does NOT call /api/enrich-story. The orchestrator is the single owner
                of enrichment. See STATE_OF_THE_PROJECT.md §3 Rule 7. */}
            {/* Phase 2.1 Fix 2: Orchestrator VisionCheckModal — only renders as fallback when
                onVisionReport prop is not provided. When ReviewPage passes onVisionReport,
                it renders the modal itself at a higher z-index context. */}
            {!onVisionReport && visionReport && (
                <VisionCheckModal
                    concept={concept as unknown as Record<string, unknown>}
                    storyVision={useProjectStore.getState().project?.storyVision || concept.storySummary}
                    preloadedReport={visionReport}
                    collectOnly={true}
                    onComplete={(answers) => {
                        if (!visionReport) return;
                        const gapAnswers: GapAnswer[] = visionReport.issues
                            .filter(issue => (answers[issue.id] || '').trim())
                            .map(issue => ({
                                category: issue.category,
                                question: issue.suggestedOps?.[0]?.payload?.question || issue.description,
                                answer: answers[issue.id],
                            }));
                        visionResolveRef.current?.(gapAnswers);
                        visionResolveRef.current = null;
                        setVisionReport(null);
                    }}
                    onSkip={() => {
                        visionResolveRef.current?.([]);
                        visionResolveRef.current = null;
                        setVisionReport(null);
                    }}
                />
            )}

            {/* Immersive Screenplay Editor */}
            {screenplayFullscreen && (
                <ScreenplayEditor
                    key={sequenceMode}
                    concept={concept}
                    onConceptUpdate={onConceptUpdate}
                    onClose={() => setScreenplayFullscreen(false)}
                    sequenceMode={sequenceMode}
                    onSequenceModeChange={(mode) => {
                        // Canonical write: project-store
                        useProjectStore.getState().setSequenceMode(mode as any);
                    }}
                    genreFlavor={genreFlavor}
                    onGenreFlavorChange={(flavor) => {
                        // Canonical write: project-store
                        useProjectStore.getState().updateProjectMeta({ messageType: flavor as any });
                    }}
                />
            )}
        </div>
    );
}
