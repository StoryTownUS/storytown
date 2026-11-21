'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import type { StoryScene, SceneNote } from '@/lib/types';
import type { LightingStyle } from '@/lib/imageTypes';
import { LIGHTING_OPTIONS } from '@/lib/imageTypes';
import type { ScreenplayElement, ScreenplayLine } from '@/lib/screenplay-model';
import { formatOutsideText } from '@/lib/screenplay-record';
import { askConfirm } from '@/components/ui/confirm-host';
import ImageEngineSelect from './ImageEngineSelect';
import { FilmSettingsButton } from './RenderSettings';
import { useProjectStore } from '@/stores/project-store';
import { StSelect } from '@/components/ui/select';
import '@/styles/scene-header.css';

const SCENE_COLORS = [
    { value: '', label: 'None', css: 'transparent' },
    { value: '#ef4444', label: 'Red', css: '#ef4444' },
    { value: '#f59e0b', label: 'Amber', css: '#f59e0b' },
    { value: '#22c55e', label: 'Green', css: '#22c55e' },
    { value: '#3b82f6', label: 'Blue', css: '#3b82f6' },
    { value: '#a855f7', label: 'Purple', css: '#a855f7' },
    { value: '#ec4899', label: 'Pink', css: '#ec4899' },
    { value: '#14b8a6', label: 'Teal', css: '#14b8a6' },
    { value: '#d4954a', label: 'Gold', css: '#d4954a' },
];

function timeLabel(tod?: string): string {
    if (!tod) return 'DAY';
    const map: Record<string, string> = {
        morning: 'MORNING', midday: 'DAY', 'golden-hour': 'GOLDEN HOUR',
        evening: 'EVENING', night: 'NIGHT', mixed: 'CONTINUOUS',
    };
    return map[tod] || tod.toUpperCase();
}

interface SceneHeaderProps {
    scene: StoryScene;
    sceneIndex: number;
    shotCount: number;
    collapsed: boolean;
    /** v1.8: the screenplay RECORD's typed lines (screenplayLinesOf(concept)) — the
     *  authoritative source. Null/undefined only for pre-v1.8 projects with no record yet. */
    screenplayLines?: ScreenplayLine[] | null;
    /** Legacy printout — used ONLY to re-guess formatting when screenplayLines is null. */
    screenplayText?: string;
    onToggleCollapse: () => void;
    onUpdateScene: (updates: Partial<StoryScene>) => void;
    // Scene-scoped batch actions
    onGenerateScene?: () => void;
    onRunSceneCinematographer?: () => void;
    onClearScene?: () => void;
    isCinematographing?: boolean;
    hasSceneImages?: boolean;
    /** Job 23 (t_aa49eba5): the warning the old Storyboard top bar carried — shots in scenes no
     *  longer in the script. Passed to the FIRST scene banner only; shown only when > 0. */
    notInScriptCount?: number;
}

export default function SceneHeader({
    scene, sceneIndex, shotCount, collapsed, screenplayLines, screenplayText, onToggleCollapse, onUpdateScene,
    onGenerateScene, onRunSceneCinematographer, onClearScene, isCinematographing, hasSceneImages, notInScriptCount,
}: SceneHeaderProps) {
    const [editing, setEditing] = useState(false);
    const [showColorPicker, setShowColorPicker] = useState(false);
    const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
    const [dragOverNotes, setDragOverNotes] = useState(false);
    const [showScreenplay, setShowScreenplay] = useState(false);
    const [panelHeight, setPanelHeight] = useState(360);
    const colorPickerRef = useRef<HTMLDivElement>(null);
    const noteInputRef = useRef<HTMLInputElement>(null);
    const dragRef = useRef<{ startY: number; startH: number } | null>(null);

    const notes = scene.notes || [];
    // KR3-9: this scene's selected pictures — made ones show their real pixels on the Film button, the rest "will make …".
    const shotRows = useProjectStore(s => s.project?.shotRows);
    const pictureKeys = React.useMemo(() => (shotRows ?? []).filter(r => r.sceneId === scene.id).map(r => r.media?.imageRef ?? null), [shotRows, scene.id]);

    // Close color picker on outside click
    useEffect(() => {
        if (!showColorPicker) return;
        const handler = (e: MouseEvent) => {
            if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
                setShowColorPicker(false);
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [showColorPicker]);

    // Focus input when editing a note
    useEffect(() => {
        if (editingNoteId && noteInputRef.current) {
            noteInputRef.current.focus();
            noteInputRef.current.select();
        }
    }, [editingNoteId]);

    // Drag-to-resize for screenplay panel
    useEffect(() => {
        const onMove = (e: MouseEvent) => {
            if (!dragRef.current) return;
            const delta = dragRef.current.startY - e.clientY;
            const newH = Math.max(120, Math.min(window.innerHeight * 0.85, dragRef.current.startH + delta));
            setPanelHeight(newH);
        };
        const onUp = () => { dragRef.current = null; };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    }, []);

    // ─── Note handlers ───
    const addNote = useCallback((text = 'Note', imageUrl?: string) => {
        const newNote: SceneNote = {
            id: crypto.randomUUID(),
            text,
            imageUrl,
        };
        onUpdateScene({ notes: [...notes, newNote] });
        if (!imageUrl) {
            setTimeout(() => setEditingNoteId(newNote.id), 50);
        }
    }, [notes, onUpdateScene]);

    const updateNote = useCallback((noteId: string, updates: Partial<SceneNote>) => {
        const updated = notes.map(n => n.id === noteId ? { ...n, ...updates } : n);
        onUpdateScene({ notes: updated });
    }, [notes, onUpdateScene]);

    const removeNote = useCallback((noteId: string) => {
        onUpdateScene({ notes: notes.filter(n => n.id !== noteId) });
        if (editingNoteId === noteId) setEditingNoteId(null);
    }, [notes, onUpdateScene, editingNoteId]);

    const handleImageDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setDragOverNotes(false);
        const files = Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/'));
        if (files.length === 0) return;
        for (const file of files) {
            const reader = new FileReader();
            reader.onload = () => {
                const dataUrl = reader.result as string;
                addNote(file.name.replace(/\.[^.]+$/, ''), dataUrl);
            };
            reader.readAsDataURL(file);
        }
    }, [addNote]);

    const TIME_OPTIONS = [
        { value: 'morning', label: 'Morning' },
        { value: 'midday', label: 'Midday' },
        { value: 'golden-hour', label: 'Golden Hour' },
        { value: 'evening', label: 'Evening' },
        { value: 'night', label: 'Night' },
        { value: 'mixed', label: 'Mixed' },
    ];

    const slugLine = `${(scene.location || 'UNKNOWN LOCATION').toUpperCase()} — ${timeLabel(scene.timeOfDay)}`;

    return (
        <>
            <div
                className={`scene-header ${collapsed ? 'scene-header--collapsed' : ''}`}
                onDoubleClick={(e) => {
                    const target = e.target as HTMLElement;
                    if (target.closest('input, button, select, .scene-header__details, .scene-header__notes, .scene-header__summary-row')) return;
                    onToggleCollapse();
                }}
            >
                {/* ── Slug line row ── */}
                <div className="scene-header__top">
                    <button
                        className="scene-header__collapse-btn"
                        onClick={onToggleCollapse}
                        title={collapsed ? 'Expand scene' : 'Collapse scene'}
                    >
                        <svg
                            width="12" height="12" viewBox="0 0 24 24"
                            fill="none" stroke="currentColor" strokeWidth="2.5"
                            style={{ transform: collapsed ? 'rotate(-90deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}
                        >
                            <polyline points="6 9 12 15 18 9" />
                        </svg>
                    </button>

                    {/* Color tag dot */}
                    <div className="scene-header__color-picker" ref={colorPickerRef}>
                        <button
                            className="scene-header__color-dot"
                            style={{
                                background: scene.color || 'rgba(148, 163, 184, 0.2)',
                                boxShadow: scene.color ? `0 0 6px ${scene.color}40` : 'none',
                            }}
                            onClick={() => setShowColorPicker(!showColorPicker)}
                            title="Set scene color tag"
                        />
                        {showColorPicker && (
                            <div className="scene-header__color-popup">
                                {SCENE_COLORS.map(c => (
                                    <button
                                        key={c.value || 'none'}
                                        className={`scene-header__color-option ${scene.color === c.value ? 'scene-header__color-option--active' : ''}`}
                                        style={{ background: c.css, border: !c.value ? '1px dashed rgba(148,163,184,0.3)' : 'none' }}
                                        onClick={() => { onUpdateScene({ color: c.value || undefined }); setShowColorPicker(false); }}
                                        title={c.label}
                                    />
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Screenplay slug line */}
                    <span className="scene-header__slug">
                        <span className="scene-header__label">SCENE {sceneIndex + 1}</span>
                        <span className="scene-header__slug-sep">·</span>
                        <span className="scene-header__slug-location">{slugLine}</span>
                    </span>

                    {/* Right-side controls */}
                    {!!notInScriptCount && (
                        <span className="scene-header__warn" title="Shots in scenes that are no longer in the script">
                            {notInScriptCount} not in script
                        </span>
                    )}
                    <span className="scene-header__shot-count">
                        {shotCount} shot{shotCount !== 1 ? 's' : ''}
                    </span>

                    {/* Job 23 (t_aa49eba5): Model + Film moved here from the old Storyboard top bar.
                        The SAME shared components (one global choice: useImageEngine + the film stores),
                        so changing them in any scene changes them everywhere. Compact via CSS only. */}
                    <span className="scene-header__render" onDoubleClick={(e) => e.stopPropagation()}>
                        <ImageEngineSelect capability="text-to-image" compact />
                        <FilmSettingsButton pictureKeys={pictureKeys} />
                    </span>

                    <button
                        className={`scene-header__edit-btn ${editing ? 'scene-header__edit-btn--active' : ''}`}
                        onClick={() => setEditing(!editing)}
                        title={editing ? 'Close editor' : 'Edit scene'}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                    </button>

                    {/* Screenplay panel toggle */}
                    <button
                        className={`scene-header__edit-btn ${showScreenplay ? 'scene-header__edit-btn--active' : ''}`}
                        onClick={() => setShowScreenplay(!showScreenplay)}
                        title={showScreenplay ? 'Hide screenplay' : 'Show full scene as screenplay'}
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M4 6h16M4 10h16M4 14h10M4 18h7" />
                        </svg>
                    </button>

                    {/* Add note — in the header bar */}
                    <button
                        className="scene-header__edit-btn"
                        onClick={() => addNote()}
                        title="Add note"
                    >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                    </button>

                    {/* ── Scene-scoped batch actions ── */}
                    <span className="scene-header__divider" />

                    {onRunSceneCinematographer && (
                        <button
                            className={`scene-header__edit-btn ${isCinematographing ? 'scene-header__edit-btn--active' : ''}`}
                            onClick={onRunSceneCinematographer}
                            disabled={isCinematographing}
                            title="Run cinematographer on this scene only"
                        >
                            {isCinematographing ? (
                                <span className="scene-header__spinner" />
                            ) : (
                                <span style={{ fontSize: 11 }}>🎬</span>
                            )}
                        </button>
                    )}

                    {onGenerateScene && (
                        <button
                            className="scene-header__edit-btn"
                            onClick={onGenerateScene}
                            title="Generate images for this scene only"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                            </svg>
                        </button>
                    )}

                    {hasSceneImages && onClearScene && (
                        <button
                            className="scene-header__edit-btn"
                            onClick={async () => {
                                if (await askConfirm({ message: `Clear all images in Scene ${sceneIndex + 1}?`, okLabel: 'Clear', danger: true })) {
                                    onClearScene();
                                }
                            }}
                            title="Clear this scene's images"
                        >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                        </button>
                    )}
                </div>

                {/* ── Scene summary — collapsible, inline-editable, synced ── */}
                {scene.summary && (
                    <details className="scene-header__summary-row">
                        <summary className="scene-header__summary-toggle">
                            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="6 9 12 15 18 9"/></svg>
                            Summary
                        </summary>
                        <p
                            className="scene-header__summary-text vpb-text-editable"
                            contentEditable
                            suppressContentEditableWarning
                            onBlur={(e) => {
                                const newText = e.currentTarget.textContent || '';
                                if (newText !== scene.summary) {
                                    onUpdateScene({ summary: newText });
                                }
                            }}
                        >
                            {scene.summary}
                        </p>
                    </details>
                )}

                {/* ── Note pills row (only shown if notes exist) ── */}
                {notes.length > 0 && (
                    <div
                        className={`scene-header__notes ${dragOverNotes ? 'scene-header__notes--dragover' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); setDragOverNotes(true); }}
                        onDragLeave={() => setDragOverNotes(false)}
                        onDrop={handleImageDrop}
                    >
                        {notes.map(note => (
                            <div key={note.id} className={`scene-header__note-pill ${note.imageUrl ? 'scene-header__note-pill--has-image' : ''}`}>
                                {note.imageUrl && (
                                    <img
                                        src={note.imageUrl}
                                        alt=""
                                        className="scene-header__note-thumb"
                                        onClick={() => window.open(note.imageUrl, '_blank', 'width=800,height=600')}
                                    />
                                )}
                                {editingNoteId === note.id ? (
                                    <input
                                        ref={noteInputRef}
                                        className="scene-header__note-input"
                                        value={note.text}
                                        onChange={(e) => updateNote(note.id, { text: e.target.value })}
                                        onBlur={() => setEditingNoteId(null)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === 'Escape') setEditingNoteId(null);
                                        }}
                                    />
                                ) : (
                                    <span
                                        className="scene-header__note-text"
                                        onClick={() => setEditingNoteId(note.id)}
                                        title="Click to edit"
                                    >
                                        {note.text}
                                    </span>
                                )}
                                <button
                                    className="scene-header__note-delete"
                                    onClick={() => removeNote(note.id)}
                                    title="Remove note"
                                >
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                {/* ── Editable details — shown when editing ── */}
                {editing && (
                    <div className="scene-header__details">
                        <div className="scene-header__field">
                            <label className="scene-header__field-label">Location</label>
                            <input
                                type="text"
                                className="scene-header__input"
                                value={scene.location || ''}
                                onChange={(e) => onUpdateScene({ location: e.target.value })}
                                placeholder="e.g. City Park, Downtown Office"
                            />
                        </div>
                        <div className="scene-header__field">
                            <label className="scene-header__field-label">Time of Day</label>
                            <div className="scene-header__segment-row">
                                {TIME_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.value}
                                        className={`scene-header__segment ${scene.timeOfDay === opt.value ? 'scene-header__segment--active' : ''}`}
                                        onClick={() => onUpdateScene({ timeOfDay: opt.value })}
                                    >
                                        {opt.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="scene-header__field">
                            <label className="scene-header__field-label">Lighting Override</label>
                            <StSelect style={{ width: '100%' }}
                                value={scene.lighting || ''}
                                onChange={(e) => onUpdateScene({
                                    lighting: (e.target.value || undefined) as LightingStyle | undefined,
                                })}
                            >
                                <option value="">Auto (from time of day)</option>
                                {LIGHTING_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                            </StSelect>
                        </div>
                        <div className="scene-header__field">
                            <label className="scene-header__field-label">Characters</label>
                            <input
                                type="text"
                                className="scene-header__input"
                                value={(scene.characters || []).join(', ')}
                                onChange={(e) => onUpdateScene({
                                    characters: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                                })}
                                placeholder="Character names, comma-separated"
                            />
                        </div>
                        <div className="scene-header__field">
                            <label className="scene-header__field-label">Props</label>
                            <input
                                type="text"
                                className="scene-header__input"
                                value={(scene.props || []).join(', ')}
                                onChange={(e) => onUpdateScene({
                                    props: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                                })}
                                placeholder="Key props, comma-separated"
                            />
                        </div>
                        {scene.summary && (
                            <div className="scene-header__field">
                                <label className="scene-header__field-label">Summary</label>
                                <p className="scene-header__summary">{scene.summary}</p>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* ── Screenplay overlay panel — portaled to body so it's never clipped ── */}
            {showScreenplay && createPortal(
                <div
                    className="screenplay-overlay"
                    style={{ height: panelHeight }}
                >
                    {/* Drag handle to resize */}
                    <div
                        className="screenplay-overlay__handle"
                        onMouseDown={(e) => {
                            e.preventDefault();
                            dragRef.current = { startY: e.clientY, startH: panelHeight };
                        }}
                    >
                        <div className="screenplay-overlay__handle-bar" />
                    </div>

                    {/* Header */}
                    <div className="screenplay-overlay__header">
                        <span className="screenplay-overlay__title">
                            📜 Scene {sceneIndex + 1} — Screenplay
                        </span>
                        <button
                            className="screenplay-overlay__close"
                            onClick={() => setShowScreenplay(false)}
                            title="Close screenplay"
                        >
                            ✕
                        </button>
                    </div>

                    {/* Scrollable content — the screenplay page */}
                    <div className="screenplay-overlay__body">
                        <div className="screenplay-page">
                            <span className="screenplay-page__number">{sceneIndex + 1}.</span>
                            {(() => {
                                const CSS_MAP: Record<ScreenplayElement, string> = {
                                    'scene-heading': 'spe-line spe-line--scene-heading',
                                    'action': 'spe-line spe-line--action',
                                    'character': 'spe-line spe-line--character',
                                    'dialogue': 'spe-line spe-line--dialogue',
                                    'parenthetical': 'spe-line spe-line--parenthetical',
                                    'transition': 'spe-line spe-line--transition',
                                    'sfx': 'spe-line spe-line--sfx',
                                    'narration': 'spe-line spe-line--narration',
                                    'visual-description': 'spe-line spe-line--visual-description',
                                };

                                // Fallback: structured scene data rendered as screenplay format —
                                // used when neither the record nor the legacy text has this scene.
                                const structuredFallback = (
                                    <>
                                        <div className="spe-line spe-line--scene-heading">
                                            SCENE {sceneIndex + 1} — {slugLine}
                                        </div>
                                        {scene.summary && <p className="spe-line spe-line--action">{scene.summary}</p>}
                                        {scene.beats?.map((beat, bi) => (
                                            <React.Fragment key={beat.id || bi}>
                                                <p className="spe-line spe-line--action">
                                                    {beat.subject} — {beat.action}
                                                    {beat.emotion ? ` (${beat.emotion})` : ''}
                                                </p>
                                            </React.Fragment>
                                        ))}
                                        {scene.dialogue?.map((d, di) => (
                                            <React.Fragment key={di}>
                                                <div className="spe-line spe-line--character">
                                                    {d.character.toUpperCase()}
                                                    {d.type === 'voiceover' ? ' (V.O.)' : d.type === 'offscreen' ? ' (O.S.)' : ''}
                                                </div>
                                                <p className="spe-line spe-line--dialogue">{d.text}</p>
                                            </React.Fragment>
                                        ))}
                                    </>
                                );

                                // ── v1.8: read the scene straight from the screenplay RECORD —
                                // the writer's typed lines, with their own ids and types, never
                                // re-guessed. Slice by scene-heading LINES, not re-split text. ──
                                if (screenplayLines) {
                                    const headingIdx: number[] = [];
                                    screenplayLines.forEach((l, i) => { if (l.type === 'scene-heading') headingIdx.push(i); });
                                    const start = headingIdx[sceneIndex];
                                    if (start === undefined) return structuredFallback;
                                    const end = headingIdx[sceneIndex + 1] ?? screenplayLines.length;
                                    const sceneLines = screenplayLines.slice(start, end);
                                    if (sceneLines.length === 0) return structuredFallback;
                                    return sceneLines.map((line) => (
                                        <div key={line.id} className={CSS_MAP[line.type] || 'spe-line spe-line--action'}>
                                            {line.text}
                                        </div>
                                    ));
                                }

                                // ── Legacy path: screenplayLinesOf(concept) returned null — a
                                // pre-v1.8 project with no record yet. Re-guess from plain text
                                // until the migration gives it a record. ──
                                let rawText = '';
                                if (screenplayText) {
                                    const sceneChunks = screenplayText.split(/(?=^(?:EXT\.|INT\.|INT\/EXT\.)\s)/m);
                                    rawText = (sceneChunks[sceneIndex] || sceneChunks[0] || '').trim();
                                }

                                if (!rawText) return structuredFallback;

                                const parsed = formatOutsideText(rawText);
                                return parsed.map((line, li) => (
                                    <div key={li} className={CSS_MAP[line.type] || 'spe-line spe-line--action'}>
                                        {line.text.trim()}
                                    </div>
                                ));
                            })()}
                        </div>
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
}
