'use client';

/**
 * VisualScriptPage — Phase 1 Visual Script Editor
 *
 * A styled textarea with regex-based syntax highlighting for visual scripts.
 * Highlights SEQUENCE headers, VO:, MUSIC:, SFX: lines.
 * Courier font to match the screenplay aesthetic.
 *
 * Wrapped in the same US Letter page surface as Beats/Treatment/Script modes.
 *
 * This is intentionally simpler than the Slate-based screenplay editor.
 * Full Slate integration for visual scripts is Phase 2 if needed.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { GeneratedConcept } from '@/lib/types';

interface VisualScriptPageProps {
    concept: GeneratedConcept;
    onConceptUpdate?: (concept: GeneratedConcept) => void;
}

/* ─── Syntax highlighting patterns ─── */

interface HighlightSpan {
    type: 'sequence' | 'vo' | 'music' | 'sfx' | 'action';
    text: string;
}

function highlightLine(line: string): HighlightSpan {
    if (/^##?\s*SEQUENCE\s+\d+/i.test(line) || /^#\s+.+/i.test(line)) {
        return { type: 'sequence', text: line };
    }
    if (/^VO:\s*/i.test(line)) {
        return { type: 'vo', text: line };
    }
    if (/^MUSIC:\s*/i.test(line)) {
        return { type: 'music', text: line };
    }
    if (/^SFX:\s*/i.test(line)) {
        return { type: 'sfx', text: line };
    }
    return { type: 'action', text: line };
}

/* ─── Component ─── */

export default function VisualScriptPage({ concept, onConceptUpdate }: VisualScriptPageProps) {
    const [text, setText] = useState(concept.visualScript || '');
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const overlayRef = useRef<HTMLDivElement>(null);
    const lastSynced = useRef(concept.visualScript || '');

    // Sync from concept prop if it changes externally (e.g., generation)
    useEffect(() => {
        const newText = concept.visualScript || '';
        if (newText !== lastSynced.current) {
            setText(newText);
            lastSynced.current = newText;
        }
    }, [concept.visualScript]);

    // Debounced sync back to parent
    useEffect(() => {
        if (!onConceptUpdate || text === lastSynced.current) return;
        const timer = setTimeout(() => {
            lastSynced.current = text;
            onConceptUpdate({ ...concept, visualScript: text });
        }, 500);
        return () => clearTimeout(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [text]);

    // Sync scroll between textarea and overlay
    const handleScroll = useCallback(() => {
        if (textareaRef.current && overlayRef.current) {
            overlayRef.current.scrollTop = textareaRef.current.scrollTop;
            overlayRef.current.scrollLeft = textareaRef.current.scrollLeft;
        }
    }, []);

    // Stats
    const lines = text.split('\n');
    const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0;
    const sequenceCount = lines.filter(l => /^##?\s*SEQUENCE\s+\d+/i.test(l) || /^#\s+.+/i.test(l)).length;

    // Build highlighted overlay
    const highlightedLines = lines.map((line, i) => {
        if (!line.trim()) return <br key={i} />;
        const span = highlightLine(line);
        return (
            <div key={i} className={`vs-line vs-line--${span.type}`}>
                {span.text}
            </div>
        );
    });

    return (
        <div className="spe-page-container spe-page-container--align-center">
            <div className="vs-pages-wrapper">
                {/* ─── Page surface (matches .spe-page / .ws-beats) ─── */}
                <div className="vs-page">
                    {/* Stats bar inside page */}
                    <div className="vs-page-stats">
                        <span>{sequenceCount} sequence{sequenceCount !== 1 ? 's' : ''}</span>
                        <span>{wordCount} word{wordCount !== 1 ? 's' : ''}</span>
                    </div>

                    {/* Editor area with highlight overlay */}
                    <div className="vs-editor-wrapper">
                        {/* Syntax highlight overlay (behind textarea) */}
                        <div ref={overlayRef} className="vs-highlight-overlay">
                            {highlightedLines}
                        </div>

                        {/* Actual textarea (on top, with transparent text for highlighted lines) */}
                        <textarea
                            ref={textareaRef}
                            value={text}
                            onChange={(e) => setText(e.target.value)}
                            onScroll={handleScroll}
                            className="vs-textarea"
                            placeholder={`# TITLE

## SEQUENCE 1 — THE OPENING

Subject enters the scene. Describe what the camera sees.

VO: "Narration text goes here."

MUSIC: Description of the score.

SFX: Sound effect description.`}
                            spellCheck={false}
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}
