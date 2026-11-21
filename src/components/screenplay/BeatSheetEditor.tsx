'use client';

/* ═══════════════════════════════════════════════════════════════
   Beat Sheet Editor — Structure your story
   
   "This happens. Therefore this happens. But then..."
   
   Each beat is a card. Click to expand actions.
   Beats remember which treatment sections they evolved into.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useCallback, useEffect } from 'react';
import { useStoryStore } from '@/stores/story-store';
import { AutosizeTextarea } from '@/components/ui/autosize-textarea';
import StoryRowMenu from '@/components/screenplay/StoryRowMenu';
import { convertBeatToSceneInScript } from '@/lib/story-steps';
import { appToast } from '@/hooks/use-app-toast';

/* ─── Act Label Options ─── */
const ACT_OPTIONS = [
    { value: undefined, label: 'No Act' },
    { value: 'Act 1', label: 'Act 1' },
    { value: 'Act 2', label: 'Act 2' },
    { value: 'Act 3', label: 'Act 3' },
] as const;

interface BeatSheetEditorProps {
    conceptId: number;
    onSwitchToTreatment?: (beatId?: string) => void;
    /** Side-panel layout (Story tab): narrow, no own title header (Title tab owns the title),
     *  row actions in a ⋯ menu. Same store actions either way. */
    compact?: boolean;
}

export default function BeatSheetEditor({ conceptId, onSwitchToTreatment, compact = false }: BeatSheetEditorProps) {
    const doc = useStoryStore(s => s.document);
    const loadForConcept = useStoryStore(s => s.loadForConcept);
    const addBeat = useStoryStore(s => s.addBeat);
    const updateBeat = useStoryStore(s => s.updateBeat);
    const deleteBeat = useStoryStore(s => s.deleteBeat);
    const reorderBeats = useStoryStore(s => s.reorderBeats);
    const setBeatActLabel = useStoryStore(s => s.setBeatActLabel);
    const expandBeatsToTreatment = useStoryStore(s => s.expandBeatsToTreatment);
    const setTitle = useStoryStore(s => s.setTitle);

    const [selectedBeatId, setSelectedBeatId] = useState<string | null>(null);
    const [actDropdownId, setActDropdownId] = useState<string | null>(null);
    const [dragIdx, setDragIdx] = useState<number | null>(null);
    const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

    // Hydrate
    useEffect(() => {
        loadForConcept(conceptId);
    }, [conceptId, loadForConcept]);

    const beats = doc?.beats ?? [];

    /* ─── Add Beat ─── */
    const handleAddBeat = useCallback((afterIndex?: number) => {
        addBeat('', afterIndex);
        // Focus the new textarea after render
        requestAnimationFrame(() => {
            const cards = document.querySelectorAll('.ws-beat-textarea');
            const target = afterIndex !== undefined ? cards[afterIndex + 1] : cards[cards.length - 1];
            (target as HTMLTextAreaElement)?.focus();
        });
    }, [addBeat]);

    /* ─── Expand to Treatment ─── */
    const handleExpand = useCallback((beatId: string) => {
        expandBeatsToTreatment([beatId]);
        setSelectedBeatId(null);
        // Switch to Treatment tab, scrolling to the new section
        onSwitchToTreatment?.(beatId);
    }, [expandBeatsToTreatment, onSwitchToTreatment]);

    /* ─── Beat → Scene: lib/story-steps, the SAME function as the AD's beatToScene ─── */
    const handleBeatToScene = useCallback(async (beatId: string) => {
        try {
            const done = await convertBeatToSceneInScript(beatId);
            appToast.success(`Scene added at the end of the script: ${done.heading}`);
        } catch (err) {
            appToast.error('The scene was not added to the script', err instanceof Error ? err.message : String(err), 'Story');
        }
    }, []);

    /* ─── Drag & Drop ─── */
    const handleDragStart = useCallback((idx: number) => {
        setDragIdx(idx);
    }, []);

    const handleDragOver = useCallback((e: React.DragEvent, idx: number) => {
        e.preventDefault();
        setDragOverIdx(idx);
    }, []);

    const handleDrop = useCallback((idx: number) => {
        if (dragIdx !== null && dragIdx !== idx) {
            reorderBeats(dragIdx, idx);
        }
        setDragIdx(null);
        setDragOverIdx(null);
    }, [dragIdx, reorderBeats]);

    const handleDragEnd = useCallback(() => {
        setDragIdx(null);
        setDragOverIdx(null);
    }, []);

    /* ─── Keyboard: Enter = new beat below, Backspace on empty = delete ─── */
    const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>, beatId: string, idx: number) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleAddBeat(idx);
        }
        if (e.key === 'Backspace' && (e.target as HTMLTextAreaElement).value === '' && beats.length > 1) {
            e.preventDefault();
            deleteBeat(beatId);
            // Focus previous
            requestAnimationFrame(() => {
                const cards = document.querySelectorAll('.ws-beat-textarea');
                const prev = cards[Math.max(0, idx - 1)] as HTMLTextAreaElement;
                prev?.focus();
            });
        }
    }, [handleAddBeat, deleteBeat, beats.length]);

    /* ─── Move Up/Down ─── */


    // Close act dropdown on outside click
    useEffect(() => {
        if (!actDropdownId) return;
        const handler = () => setActDropdownId(null);
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [actDropdownId]);

    return (
        <div className={`ws-beats${compact ? ' ws-beats--compact' : ''}`}>
            {!compact && (
            <div className="ws-beats-header">
                <h2
                    className="ws-beats-title ws-beats-title--editable"
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck={false}
                    onBlur={(e) => {
                        const val = (e.currentTarget.textContent || '').trim();
                        setTitle(val || 'Untitled');
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                            e.preventDefault();
                            (e.target as HTMLElement).blur();
                        }
                    }}
                >
                    {doc?.title || 'Beat Sheet'}
                </h2>
                <p className="ws-beats-subtitle">Structure your story — each beat is one event, one consequence</p>
            </div>
            )}

            {beats.length === 0 && (
                <div className="ws-beats-empty">
                    <p>{compact ? 'No beats yet.' : 'No beats yet. Start building your story structure.'}</p>
                    <button className="ws-beats-empty-cta" onClick={() => handleAddBeat()}>
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        {compact ? '+ Add first beat' : 'Add first beat'}
                    </button>
                </div>
            )}

            {beats.map((beat, idx) => (
                <React.Fragment key={beat.id}>
                    <div
                        className={`ws-beat-card ${dragIdx === idx ? 'ws-beat-card--dragging' : ''} ${dragOverIdx === idx ? 'ws-beat-card--drag-over' : ''}`}
                        onDragOver={(e) => handleDragOver(e, idx)}
                        onDrop={() => handleDrop(idx)}
                        onDragEnd={handleDragEnd}
                        onClick={() => setSelectedBeatId(selectedBeatId === beat.id ? null : beat.id)}
                    >
                        {/* Grip handle — like treatment */}
                        <div
                            className="ws-beat-grip"
                            draggable
                            onDragStart={() => handleDragStart(idx)}
                            title="Drag to reorder"
                        >
                            ⠿
                        </div>

                        <div className="ws-beat-top">
                            <span className="ws-beat-number">{idx + 1}</span>

                            {/* Act tag */}
                            <div style={{ position: 'relative' }}>
                                <button
                                    className={`ws-beat-act-tag ${!beat.actLabel ? 'ws-beat-act-tag--empty' : ''}`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setActDropdownId(actDropdownId === beat.id ? null : beat.id);
                                    }}
                                >
                                    {beat.actLabel || 'Act'}
                                </button>
                                {actDropdownId === beat.id && (
                                    <div className="ws-act-dropdown" onMouseDown={(e) => e.stopPropagation()}>
                                        {ACT_OPTIONS.map((opt) => (
                                            <button
                                                key={opt.label}
                                                className="ws-act-dropdown-item"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setBeatActLabel(beat.id, opt.value);
                                                    setActDropdownId(null);
                                                }}
                                            >
                                                {opt.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Linked indicator */}
                            {beat.linkedTreatmentIds.length > 0 && (
                                <span
                                    style={{ fontSize: 9, color: 'rgba(180,200,255,0.4)', cursor: 'pointer' }}
                                    onClick={(e) => { e.stopPropagation(); onSwitchToTreatment?.(beat.id); }}
                                    title="View in Treatment"
                                >
                                    → Treatment
                                </span>
                            )}
                        </div>

                        <AutosizeTextarea
                            className="ws-beat-textarea"
                            value={beat.text}
                            placeholder="This happens..."
                            onChange={(e) => updateBeat(beat.id, e.target.value)}
                            onKeyDown={(e) => handleKeyDown(e, beat.id, idx)}
                            onClick={(e) => e.stopPropagation()}
                            rows={1}
                        />

                        {/* Riders from an ingested beat sheet — authored intent
                            travels with the beat and must be VISIBLE (owner). */}
                        {(beat.dramaticPurpose || beat.emotionalTone || beat.voiceOver) && (
                            <div className="ws-beat-riders" onClick={(e) => e.stopPropagation()}>
                                {beat.dramaticPurpose && (
                                    <div className="ws-beat-rider"><span className="ws-beat-rider-label">Purpose</span> {beat.dramaticPurpose}</div>
                                )}
                                {beat.emotionalTone && (
                                    <div className="ws-beat-rider"><span className="ws-beat-rider-label">Audience feeling</span> {beat.emotionalTone}</div>
                                )}
                                {beat.voiceOver && (
                                    <div className="ws-beat-rider"><span className="ws-beat-rider-label">Voice over</span> {beat.voiceOver}</div>
                                )}
                            </div>
                        )}

                        {/* Action bar — always visible (full page); a ⋯ menu in the side panel */}
                        {compact ? (
                            <div style={{ position: 'absolute', top: 4, right: 4 }} onClick={(e) => e.stopPropagation()}>
                                <StoryRowMenu
                                    title="Beat actions"
                                    items={[
                                        { label: 'Convert to Scene', onSelect: () => { void handleBeatToScene(beat.id); } },
                                        { label: 'Expand to treatment', onSelect: () => handleExpand(beat.id) },
                                        { label: 'Add beat', onSelect: () => handleAddBeat(idx) },
                                        { label: 'Delete', onSelect: () => { deleteBeat(beat.id); setSelectedBeatId(null); }, separatorBefore: true, danger: true },
                                    ]}
                                />
                            </div>
                        ) : (
                        <div className="ws-beat-actions">
                            <button
                                className="ws-beat-action-btn ws-beat-action-btn--expand"
                                onClick={(e) => { e.stopPropagation(); void handleBeatToScene(beat.id); }}
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <polyline points="15 3 21 3 21 9" /><line x1="10" y1="14" x2="21" y2="3" />
                                </svg>
                                Convert to Scene
                            </button>
                            <button
                                className="ws-beat-action-btn ws-beat-action-btn--expand"
                                onClick={(e) => { e.stopPropagation(); handleExpand(beat.id); }}
                            >
                                Expand to treatment
                            </button>
                            <button
                                className="ws-beat-action-btn ws-beat-action-btn--add"
                                onClick={(e) => { e.stopPropagation(); handleAddBeat(idx); }}
                            >
                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                </svg>
                                Add beat
                            </button>
                            <button
                                className="ws-beat-action-btn ws-beat-action-btn--delete"
                                onClick={(e) => { e.stopPropagation(); deleteBeat(beat.id); setSelectedBeatId(null); }}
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
            ))}

            {compact && beats.length > 0 && (
                <button className="ws-beats-add-row" onClick={() => handleAddBeat()} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', color: 'inherit', opacity: 0.6, fontFamily: 'var(--font-sans)', fontSize: 12 }}>
                    + Add beat
                </button>
            )}
        </div>
    );
}
