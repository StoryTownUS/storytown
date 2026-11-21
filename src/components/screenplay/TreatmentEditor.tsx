'use client';

/* ═══════════════════════════════════════════════════════════════
   Treatment Editor — Expand into narrative
   
   Each section expands beats into prose paragraphs.
   Beat breadcrumbs are always visible — "Based on Beat 3, 4"
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useCallback, useEffect } from 'react';
import { useStoryStore } from '@/stores/story-store';
import { AutosizeTextarea } from '@/components/ui/autosize-textarea';
import { useProjectStore } from '@/stores/project-store';
import { generateStoryFromTreatment } from '@/hooks/use-concept-pipeline';
import type { PipelineStep } from '@/hooks/use-concept-pipeline';
import LoadingOverlay from '@/components/LoadingOverlay';
import StoryRowMenu from '@/components/screenplay/StoryRowMenu';
import { convertTreatmentSectionToScene } from '@/lib/story-steps';
import { appToast } from '@/hooks/use-app-toast';

const PIPELINE_MESSAGES: Record<string, string> = {
    'vision-check': 'Analyzing your story...',
    'enriching': 'Enriching your treatment...',
    'screenplay': 'Writing the screenplay...',
    'bible': 'Building the story bible...',
    'shots': 'Compiling the shot list...',
};

interface TreatmentEditorProps {
    conceptId: number;
    highlightBeatId?: string;
    onSwitchToBeats?: (beatId?: string) => void;
    /** Called after the scene is in the script, with its heading. */
    onSwitchToScript?: (sceneHeading: string) => void;
    /** Fired after the screenplay is generated → jump straight to the screenplay view. */
    onScreenplayCreated?: () => void;
    /** Side-panel layout (Story tab): narrow, no own header, row actions in a ⋯ menu. Same store actions. */
    compact?: boolean;
}

export default function TreatmentEditor({ conceptId, highlightBeatId, onSwitchToBeats, onSwitchToScript, onScreenplayCreated, compact = false }: TreatmentEditorProps) {
    const doc = useStoryStore(s => s.document);
    const loadForConcept = useStoryStore(s => s.loadForConcept);
    const addTreatmentSection = useStoryStore(s => s.addTreatmentSection);
    const updateTreatmentSection = useStoryStore(s => s.updateTreatmentSection);
    const deleteTreatmentSection = useStoryStore(s => s.deleteTreatmentSection);
    const reorderTreatment = useStoryStore(s => s.reorderTreatment);
    const getLinkedBeatsForSection = useStoryStore(s => s.getLinkedBeatsForSection);

    // ── Active concept from project-store (for pipeline gating) ──
    const activeConcept = useProjectStore(s => s.selectedConcept());

    // ── Pipeline orchestrator state ──
    const [pipelineStep, setPipelineStep] = useState<PipelineStep>('idle');

    /** Trigger the full pipeline from treatment → shots */
    const handleCreateScreenplay = useCallback(async () => {
        if (!activeConcept) return;
        await generateStoryFromTreatment(activeConcept.id, {
            onStep: setPipelineStep,
        });
        // Screenplay is built — take the writer straight to it.
        onScreenplayCreated?.();
    }, [activeConcept, onScreenplayCreated]);

    // Drag state
    const [dragIdx, setDragIdx] = useState<number | null>(null);
    const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

    useEffect(() => {
        loadForConcept(conceptId);
    }, [conceptId, loadForConcept]);

    const sections = doc?.treatment ?? [];
    const beats = doc?.beats ?? [];

    // Auto-scroll to section linked to highlightBeatId
    useEffect(() => {
        if (!highlightBeatId) return;
        const linked = sections.find(s => s.linkedBeatIds.includes(highlightBeatId));
        if (linked) {
            requestAnimationFrame(() => {
                const el = document.getElementById(`treat-${linked.id}`);
                el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
        }
    }, [highlightBeatId, sections]);

    const handleAddSection = useCallback(() => {
        addTreatmentSection('');
        requestAnimationFrame(() => {
            const areas = document.querySelectorAll('.ws-treatment-textarea');
            (areas[areas.length - 1] as HTMLTextAreaElement)?.focus();
        });
    }, [addTreatmentSection]);

    // "Convert to Scene" = lib/story-steps (the SAME function as the AD's treatmentToScene):
    // marks the section AND writes the scene at the end of the script.
    const handleConvertToScene = useCallback(async (sectionId: string) => {
        try {
            const done = await convertTreatmentSectionToScene(sectionId);
            appToast.success(`Scene added at the end of the script: ${done.heading}`);
            onSwitchToScript?.(done.heading);
        } catch (err) {
            appToast.error('The scene was not added to the script', err instanceof Error ? err.message : String(err), 'Story');
        }
    }, [onSwitchToScript]);

    /* ─── Drag handlers ─── */
    const handleDragStart = useCallback((idx: number) => {
        setDragIdx(idx);
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent, idx: number) => {
        e.preventDefault();
        setDragOverIdx(idx);
    }, []);

    const handleDrop = useCallback((toIdx: number) => {
        if (dragIdx !== null && dragIdx !== toIdx) {
            reorderTreatment(dragIdx, toIdx);
        }
        setDragIdx(null);
        setDragOverIdx(null);
    }, [dragIdx, reorderTreatment]);

    const handleDragEnd = useCallback(() => {
        setDragIdx(null);
        setDragOverIdx(null);
    }, []);

    // Gate: show CTA only when treatment exists but screenplay hasn't been generated yet
    const showCreateCTA = activeConcept
        && activeConcept.treatment
        && !activeConcept.screenplay
        && !activeConcept.visualScript;

    return (
        <div className={`ws-treatment${compact ? ' ws-treatment--compact' : ''}`}>
            {/* Pipeline progress overlay — visible when running from Writer's Room */}
            <LoadingOverlay
                visible={pipelineStep !== 'idle'}
                message={PIPELINE_MESSAGES[pipelineStep] || 'Working...'}
                mode="overlay"
            />
            {!compact && (
            <div className="ws-treatment-header">
                <h2 className="ws-treatment-title">Treatment</h2>
                <p className="ws-treatment-subtitle">Expand your beats into narrative prose</p>
            </div>
            )}

            {/* Create Screenplay CTA — gold so it clearly reads as the next action */}
            {showCreateCTA && (
                <button
                    className="ws-create-screenplay-cta"
                    disabled={pipelineStep !== 'idle'}
                    onClick={handleCreateScreenplay}
                >
                    {pipelineStep !== 'idle' ? 'Building Story…' : '✶ Create Screenplay from Treatment'}
                </button>
            )}

            {sections.length === 0 && (
                <div className="ws-treatment-empty">
                    <p>{compact ? 'No sections yet.' : 'No sections yet. Expand beats from the Beat Sheet, or add a section manually.'}</p>
                    <button className="ws-beats-empty-cta" onClick={handleAddSection}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        {compact ? '+ Add section' : 'Add section'}
                    </button>
                </div>
            )}

            {sections.map((section, idx) => {
                const linkedBeats = getLinkedBeatsForSection(section.id);
                return (
                    <React.Fragment key={section.id}>
                        <div
                            className={`ws-treatment-section ${dragIdx === idx ? 'ws-treatment-section--dragging' : ''} ${dragOverIdx === idx ? 'ws-treatment-section--drag-over' : ''}`}
                            id={`treat-${section.id}`}
                            onDragOver={(e) => handleDragOver(e, idx)}
                            onDrop={() => handleDrop(idx)}
                            onDragEnd={handleDragEnd}
                        >
                            {/* Drag handle */}
                            <div
                                className="ws-treatment-grip"
                                draggable
                                onDragStart={() => handleDragStart(idx)}
                                title="Drag to reorder"
                            >
                                ⠿
                            </div>
                            {/* Beat breadcrumb — always visible */}
                            {linkedBeats.length > 0 && (
                                <div className="ws-treatment-breadcrumb">
                                    <span className="ws-treatment-breadcrumb-label">Based on:</span>
                                    {linkedBeats.map((b) => {
                                        const beatIdx = beats.findIndex(bb => bb.id === b.id);
                                        return (
                                            <button
                                                key={b.id}
                                                className="ws-treatment-beat-chip"
                                                onClick={() => onSwitchToBeats?.(b.id)}
                                                title={b.text.slice(0, 80)}
                                            >
                                                Beat {beatIdx + 1}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}

                            <AutosizeTextarea
                                className="ws-treatment-textarea"
                                value={section.text}
                                placeholder="Expand this moment into narrative prose..."
                                onChange={(e) => updateTreatmentSection(section.id, e.target.value)}
                                rows={3}
                            />

                            {/* Scene link indicator */}
                            {section.linkedSceneHeading && (
                                <div className="ws-treatment-scene-link">
                                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polyline points="9 18 15 12 9 6" />
                                    </svg>
                                    Converted to: {section.linkedSceneHeading}
                                </div>
                            )}

                            {compact ? (
                            <div style={{ position: 'absolute', top: 4, right: 4 }}>
                                <StoryRowMenu
                                    title="Section actions"
                                    items={[
                                        { label: 'Convert to Scene', onSelect: () => handleConvertToScene(section.id) },
                                        { label: 'Add section', onSelect: handleAddSection },
                                        { label: 'Delete', onSelect: () => deleteTreatmentSection(section.id), separatorBefore: true, danger: true },
                                    ]}
                                />
                            </div>
                            ) : (
                            <div className="ws-treatment-actions">
                                <button
                                    className="ws-treatment-action-btn ws-treatment-action-btn--convert"
                                    onClick={() => handleConvertToScene(section.id)}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                                    </svg>
                                    Convert to Scene
                                </button>
                                <button
                                    className="ws-treatment-action-btn ws-treatment-action-btn--add"
                                    onClick={handleAddSection}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                    </svg>
                                    Add section
                                </button>
                                <button
                                    className="ws-treatment-action-btn ws-treatment-action-btn--delete"
                                    onClick={() => deleteTreatmentSection(section.id)}
                                >
                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                    </svg>
                                    Delete
                                </button>
                            </div>
                            )}
                        </div>
                    </React.Fragment>
                );
            })}

            {compact && sections.length > 0 && (
                <button className="ws-treatment-add-row" onClick={handleAddSection} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', color: 'inherit', opacity: 0.6, fontFamily: 'var(--font-sans)', fontSize: 12 }}>
                    + Add section
                </button>
            )}
        </div>
    );
}
