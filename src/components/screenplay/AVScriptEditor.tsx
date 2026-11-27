'use client';

/**
 * AVScriptEditor — Two-column Audio/Visual script editor
 *
 * Industry-standard A/V format for TV, commercials, corporate, documentary:
 *   VIDEO (left)  — what the camera sees
 *   AUDIO (right) — what the viewer hears (VO, SFX, MUSIC, dialogue)
 *
 * Each row is a paired {video, audio} entry. Rows map 1:1 to shot list entries.
 * Data stored as JSON in concept.visualScript.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GeneratedConcept } from '@/lib/types';

/* ─── Data Model ─── */

export interface AVRow {
    id: string;
    video: string;
    audio: string;
}

function createRow(video = '', audio = ''): AVRow {
    return { id: `av-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, video, audio };
}

/** Parse concept.visualScript — handles both new JSON format and legacy textarea text */
function parseRows(raw: string | undefined): AVRow[] {
    if (!raw) return [createRow()];
    try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0 && 'video' in parsed[0]) {
            return parsed.map((r: any) => ({ id: r.id || createRow().id, video: r.video || '', audio: r.audio || '' }));
        }
    } catch { /* not JSON — parse as legacy text */ }

    // Legacy: convert old visual script textarea lines to A/V rows
    const lines = raw.split('\n').filter(l => l.trim());
    if (lines.length === 0) return [createRow()];
    const rows: AVRow[] = [];
    let currentVideo = '';
    let currentAudio = '';
    for (const line of lines) {
        if (/^(VO|MUSIC|SFX|DIALOGUE):\s*/i.test(line)) {
            currentAudio += (currentAudio ? '\n' : '') + line;
        } else if (/^##?\s*SEQUENCE/i.test(line) || /^#\s+/i.test(line)) {
            // Sequence headers become their own row
            if (currentVideo || currentAudio) rows.push(createRow(currentVideo, currentAudio));
            currentVideo = '';
            currentAudio = '';
            rows.push(createRow(line, ''));
        } else {
            currentVideo += (currentVideo ? '\n' : '') + line;
        }
    }
    if (currentVideo || currentAudio) rows.push(createRow(currentVideo, currentAudio));
    return rows.length > 0 ? rows : [createRow()];
}

function serializeRows(rows: AVRow[]): string {
    return JSON.stringify(rows.map(r => ({ id: r.id, video: r.video, audio: r.audio })));
}

/**
 * Convert A/V rows → Fountain-style screenplay text for the beat-extractor.
 * Each row becomes a SEQUENCE with video as action and audio as VO/SFX/MUSIC.
 * This is the bridge between the A/V editor and the shot list pipeline.
 */
export function avRowsToScreenplayText(rows: AVRow[]): string {
    const lines: string[] = [];
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row.video.trim() && !row.audio.trim()) continue;

        // Each row is a SEQUENCE — the beat-extractor parses these as scene headings
        lines.push(`## SEQUENCE ${i + 1}`);
        lines.push('');

        // VIDEO → action lines
        if (row.video.trim()) {
            for (const vLine of row.video.split('\n')) {
                if (vLine.trim()) lines.push(vLine.trim());
            }
            lines.push('');
        }

        // AUDIO → VO/SFX/MUSIC lines (the beat-extractor already handles these)
        if (row.audio.trim()) {
            for (const aLine of row.audio.split('\n')) {
                if (aLine.trim()) lines.push(aLine.trim());
            }
            lines.push('');
        }
    }
    return lines.join('\n');
}

/** Parse concept.visualScript into AVRow[] — exported for pipeline use */
export { parseRows };

/* ─── Component ─── */

interface AVScriptEditorProps {
    concept: GeneratedConcept;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
}

export default function AVScriptEditor({ concept, onConceptUpdate }: AVScriptEditorProps) {
    const [rows, setRows] = useState<AVRow[]>(() => parseRows(concept.visualScript));
    const lastSynced = useRef(concept.visualScript || '');
    const containerRef = useRef<HTMLDivElement>(null);

    // Sync from concept if changed externally (generation)
    useEffect(() => {
        const raw = concept.visualScript || '';
        if (raw !== lastSynced.current) {
            setRows(parseRows(raw));
            lastSynced.current = raw;
        }
    }, [concept.visualScript]);

    // Debounced sync back to parent
    useEffect(() => {
        const serialized = serializeRows(rows);
        if (serialized === lastSynced.current) return;
        const timer = setTimeout(() => {
            lastSynced.current = serialized;
            onConceptUpdate?.({ ...concept, visualScript: serialized });
        }, 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows]);

    const updateRow = useCallback((id: string, field: 'video' | 'audio', value: string) => {
        setRows(prev => prev.map(r => r.id === id ? { ...r, [field]: value } : r));
    }, []);

    const addRowAfter = useCallback((afterId: string) => {
        setRows(prev => {
            const idx = prev.findIndex(r => r.id === afterId);
            const next = [...prev];
            next.splice(idx + 1, 0, createRow());
            return next;
        });
    }, []);

    const removeRow = useCallback((id: string) => {
        setRows(prev => {
            if (prev.length <= 1) return prev; // keep at least one row
            return prev.filter(r => r.id !== id);
        });
    }, []);

    // Auto-resize textareas
    const autoResize = useCallback((el: HTMLTextAreaElement | null) => {
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = Math.max(el.scrollHeight, 48) + 'px';
    }, []);

    // Stats
    const videoWords = rows.reduce((n, r) => n + (r.video.trim() ? r.video.trim().split(/\s+/).length : 0), 0);
    const audioWords = rows.reduce((n, r) => n + (r.audio.trim() ? r.audio.trim().split(/\s+/).length : 0), 0);

    return (
        <div className="spe-page-container spe-page-container--align-center">
            <div className="av-wrapper" ref={containerRef}>
                <div className="av-page">
                    {/* Header */}
                    <div className="av-header-row">
                        <div className="av-col-label av-col-label--video">VIDEO</div>
                        <div className="av-col-label av-col-label--audio">AUDIO</div>
                    </div>

                    {/* Rows */}
                    <div className="av-body">
                        {rows.map((row, i) => (
                            <div key={row.id} className="av-row" data-row-index={i}>
                                {/* Row number */}
                                <div className="av-row-number">{i + 1}</div>

                                {/* VIDEO column */}
                                <div className="av-cell av-cell--video">
                                    <textarea
                                        value={row.video}
                                        onChange={(e) => {
                                            updateRow(row.id, 'video', e.target.value);
                                            autoResize(e.target);
                                        }}
                                        ref={autoResize}
                                        placeholder="What the camera sees..."
                                        className="av-textarea"
                                        rows={2}
                                        spellCheck={false}
                                    />
                                </div>

                                {/* Divider */}
                                <div className="av-divider" />

                                {/* AUDIO column */}
                                <div className="av-cell av-cell--audio">
                                    <textarea
                                        value={row.audio}
                                        onChange={(e) => {
                                            updateRow(row.id, 'audio', e.target.value);
                                            autoResize(e.target);
                                        }}
                                        ref={autoResize}
                                        placeholder="VO, SFX, MUSIC, dialogue..."
                                        className="av-textarea"
                                        rows={2}
                                        spellCheck={false}
                                    />
                                </div>

                                {/* Row actions */}
                                <div className="av-row-actions">
                                    <button
                                        className="av-row-btn av-row-btn--add"
                                        onClick={() => addRowAfter(row.id)}
                                        title="Add row below"
                                    >
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
                                        </svg>
                                    </button>
                                    {rows.length > 1 && (
                                        <button
                                            className="av-row-btn av-row-btn--remove"
                                            onClick={() => removeRow(row.id)}
                                            title="Remove row"
                                        >
                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                <line x1="5" y1="12" x2="19" y2="12" />
                                            </svg>
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Footer stats */}
                    <div className="av-footer">
                        <span>{rows.length} row{rows.length !== 1 ? 's' : ''}</span>
                        <span>{videoWords + audioWords} words</span>
                        <span>Video: {videoWords}w</span>
                        <span>Audio: {audioWords}w</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
