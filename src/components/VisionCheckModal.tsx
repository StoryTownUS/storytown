'use client';

/* ═══════════════════════════════════════════════════════════════
   Vision Check Modal — Narrative Calibration Checkpoint
   
   "Vision Check should feel like the moment the idea becomes a story."
   
   v3: Smarter gap detection, cinematic suggestions,
       post-enrichment feedback with before/after + readiness signal.
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useState, useRef, useCallback } from 'react';
import '@/app/vision-modal.css';
import { getProviderConfig } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface Issue {
    id: string;
    severity: string;
    category: string;
    description: string;
    confidence: number;
    suggestedOps?: {
        description: string;
        payload?: {
            question: string;
            suggestedAnswers: string[];
        };
    }[];
}

interface EnrichmentSummary {
    beforeLogline: string;
    afterLogline: string;
    changes: string[];
    readiness: 'strong-foundation' | 'needs-depth' | 'fragile';
}

interface VisionReport {
    issues: Issue[];
    summary: string;
    completenessScore?: number;
    storyReadiness?: 'strong-foundation' | 'needs-depth' | 'fragile';
}

interface VisionCheckModalProps {
    /** The generated concept data to analyze */
    concept: Record<string, unknown>;
    /** Shots for context */
    shots?: Record<string, unknown>[];
    /** The user's original creative brief — source of truth for character names, vision, direction */
    storyVision?: string;
    /** When provided, skip the internal /api/check-vision fetch and use this report directly */
    preloadedReport?: VisionReport;
    /**
     * Rule 7 (Sacred Input) — Pure answer-collection mode.
     * When true, the modal collects answers and returns them via onComplete
     * WITHOUT calling /api/enrich-story. The caller (orchestrator) is the
     * single owner of enrichment. This eliminates the double-enrichment bug
     * where the modal's enrichment is silently discarded by the downstream pipeline.
     *
     * When false/undefined, the modal performs its own enrichment and shows
     * the user a preview before calling onComplete (standalone wizard flow).
     */
    collectOnly?: boolean;
    /** Called when enrichment finishes or user skips (with answers or enriched data) */
    onComplete: (answers: Record<string, string>, enrichedConcept?: Record<string, unknown>) => void;
    /** Called when user skips the check */
    onSkip: () => void;
}

const CATEGORY_ICONS: Record<string, string> = {
    character: '👤',
    drama: '⚔️',
    conflict: '⚔️',
    style: '🎨',
    tone: '🎨',
    setting: '🌍',
    world: '🌍',
    ending: '🎬',
    resolution: '🎬',
    audience: '🎯',
    purpose: '🎯',
    'visual-concept': '👁️',
    'emotional-journey': '💫',
    'voice-over': '🎤',
    'core-question': '❓',
    texture: '🎨',
};

const ZOOM_LEVELS = [
    { label: 'S', scale: 0.85 },
    { label: 'M', scale: 1.0 },
    { label: 'L', scale: 1.15 },
];

const READINESS_LABELS: Record<string, { label: string; color: string; icon: string }> = {
    'strong-foundation': { label: 'Strong foundation', color: '#4ade80', icon: '●' },
    'needs-depth': { label: 'Needs more depth', color: '#facc15', icon: '◐' },
    'fragile': { label: 'Key elements missing', color: '#f87171', icon: '○' },
};

export default function VisionCheckModal({ concept, shots = [], storyVision, preloadedReport, collectOnly, onComplete, onSkip }: VisionCheckModalProps) {
    const [report, setReport] = useState<VisionReport | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [answers, setAnswers] = useState<Record<string, string>>({});
    const [enriching, setEnriching] = useState(false);
    const [enrichError, setEnrichError] = useState<string | null>(null);
    const [zoom, setZoom] = useState(1); // 0=S, 1=M, 2=L
    const [enrichResult, setEnrichResult] = useState<{
        summary: EnrichmentSummary;
        enrichedConcept: Record<string, unknown>;
    } | null>(null);
    const backdropRef = useRef<HTMLDivElement>(null);

    // Fetch vision check on mount (unless preloaded)
    useEffect(() => {
        if (preloadedReport) {
            setReport(preloadedReport);
            setLoading(false);
            return;
        }
        let cancelled = false;

        async function runCheck() {
            try {
                const res = await fetch('/api/check-vision', {
                    method: 'POST',
                    headers: await getAuthHeaders(),
                    body: JSON.stringify({ concept, shots, storyVision }),
                });

                if (!res.ok) {
                    throw new Error(`Vision check failed: ${res.status}`);
                }

                const data = await res.json();
                if (!cancelled) {
                    setReport(data);
                }
            } catch (err) {
                if (!cancelled) {
                    setError(err instanceof Error ? err.message : 'Vision check failed');
                }
            } finally {
                if (!cancelled) setLoading(false);
            }
        }

        runCheck();
        return () => { cancelled = true; };
    }, [concept, shots, preloadedReport]);

    // Set answer for a gap
    const setAnswer = useCallback((issueId: string, answer: string) => {
        setAnswers(prev => ({ ...prev, [issueId]: answer }));
    }, []);

    // How many required gaps are answered?
    const totalGaps = report?.issues?.length ?? 0;
    const answeredCount = Object.values(answers).filter(a => a.trim().length > 0).length;

    // Close on backdrop click
    const handleBackdropClick = (e: React.MouseEvent) => {
        if (e.target === backdropRef.current) onSkip();
    };

    // No gaps = clean pass
    const isClean = report && report.issues.length === 0;

    // ── Handle Apply & Continue ──
    // Rule 7 (Sacred Input): when collectOnly=true, the modal is a pure
    // answer-collector. No /api/enrich-story call. The orchestrator is the
    // single owner of enrichment.
    const handleEnrichAndContinue = async () => {
        if (enriching) return;

        // ── collectOnly mode: return answers immediately, no enrichment ──
        if (collectOnly) {
            onComplete(answers);
            return;
        }

        // ── Standalone mode: modal owns enrichment ──
        setEnriching(true);
        setEnrichError(null);

        try {
            // Build gap answers array from the answers map + report issues
            const gapAnswers = (report?.issues || [])
                .filter(issue => (answers[issue.id] || '').trim())
                .map(issue => ({
                    category: issue.category,
                    question: issue.suggestedOps?.[0]?.payload?.question || issue.description,
                    answer: answers[issue.id],
                }));

            if (gapAnswers.length === 0) {
                // No answers → just pass through
                onComplete(answers);
                return;
            }

            const res = await fetch('/api/enrich-story', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    concept,
                    gapAnswers,
                    openaiKey: getProviderConfig().openaiKey,
                    ...getLLMKeyBag(),
                    brain: getSelectedBrain(),
                    projectContext: {
                        storyVision: storyVision || (concept as any).storySummary || '',
                        storyWorld: (concept as any).storyWorld || '',
                        sequenceMode: (concept as any).sequenceMode || 'narrative',
                    },
                }),
            });

            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data.error || `Enrichment failed: ${res.status}`);
            }

            const enrichedData = await res.json();
            
            // ── Show enrichment summary instead of immediately closing ──
            if (enrichedData.enrichmentSummary) {
                setEnrichResult({
                    summary: enrichedData.enrichmentSummary,
                    enrichedConcept: enrichedData,
                });
                setEnriching(false);
            } else {
                // Fallback: no summary → close immediately (legacy API)
                onComplete(answers, enrichedData);
            }
        } catch (err) {
            console.error('[VisionCheck] Enrichment failed:', err);
            setEnrichError(err instanceof Error ? err.message : 'Enrichment failed');
            setEnriching(false);
        }
    };

    // ── Dismiss enrichment result and continue ──
    const handleDismissEnrichResult = () => {
        if (enrichResult) {
            onComplete(answers, enrichResult.enrichedConcept);
        }
    };

    const currentZoom = ZOOM_LEVELS[zoom];

    // Readiness from report or enrichment
    const readiness = enrichResult?.summary.readiness || report?.storyReadiness;
    const readinessInfo = readiness ? READINESS_LABELS[readiness] : null;

    return (
        <div className="kbd-overlay" ref={backdropRef} onClick={handleBackdropClick}>
            <div
                className="kbd-modal vision-modal"
                style={{
                    maxWidth: 750,
                    width: '92vw',
                    maxHeight: '88vh',
                    display: 'flex',
                    flexDirection: 'column',
                    fontSize: `${currentZoom.scale}rem`,
                    position: 'relative',
                }}
            >
                {/* Header */}
                <div className="kbd-modal-header" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 style={{ flex: 1 }}>🔍 Vision Check</h2>

                    {/* Zoom controls */}
                    <div style={{
                        display: 'flex', gap: 2, alignItems: 'center',
                        background: 'rgba(255,255,255,0.06)',
                        borderRadius: 6, padding: '2px 3px',
                    }}>
                        {ZOOM_LEVELS.map((z, i) => (
                            <button
                                key={z.label}
                                onClick={() => setZoom(i)}
                                style={{
                                    padding: '3px 8px',
                                    borderRadius: 4,
                                    fontSize: '0.65rem',
                                    fontWeight: 700,
                                    letterSpacing: '0.03em',
                                    border: 'none',
                                    cursor: 'pointer',
                                    background: zoom === i ? 'rgba(201,165,78,0.25)' : 'transparent',
                                    color: zoom === i ? '#c9a54e' : 'rgba(255,255,255,0.35)',
                                    transition: 'all 0.15s',
                                }}
                            >
                                {z.label}
                            </button>
                        ))}
                    </div>

                    <button className="kbd-close" onClick={onSkip}>✕</button>
                </div>

                {/* Body — zoomed */}
                <div style={{
                    flex: 1,
                    overflow: 'auto',
                    padding: '1em 1.5em',
                }}>
                    {loading && (
                        <div className="vision-modal-loading">
                            <span style={{
                                width: 16, height: 16,
                                border: '2px solid rgba(255,255,255,0.15)',
                                borderTopColor: '#c9a54e',
                                borderRadius: '50%',
                                animation: 'spin 0.8s linear infinite',
                                display: 'inline-block',
                            }} />
                            Analyzing your story for dramatic completeness…
                        </div>
                    )}

                    {error && (
                        <div style={{ color: 'var(--accent-red)', fontSize: '0.9em', padding: '1em 0', textAlign: 'center' }}>
                            {error}
                            <br />
                            <button
                                className="vision-modal-skip"
                                onClick={onSkip}
                                style={{ marginTop: '0.5em' }}
                            >
                                Continue anyway →
                            </button>
                        </div>
                    )}

                    {isClean && (
                        <div className="vision-modal-clean">
                            <span style={{ fontSize: '2em' }}>✅</span>
                            <p>Your story vision is dramatically complete!</p>
                            <span style={{ fontSize: '0.8em', color: 'var(--text-muted)' }}>{report.summary}</span>
                            {readinessInfo && (
                                <div className="vision-readiness" style={{ marginTop: '0.5em' }}>
                                    <span style={{ color: readinessInfo.color, fontWeight: 600, fontSize: '0.8em' }}>
                                        {readinessInfo.icon} Story readiness: {readinessInfo.label}
                                    </span>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ══════ Enrichment Result Screen ══════ */}
                    {enrichResult && (
                        <div className="vision-enrich-result" style={{
                            display: 'flex', flexDirection: 'column', gap: '1em',
                            padding: '0.5em 0',
                            animation: 'fadeIn 0.3s ease',
                        }}>
                            <div style={{ textAlign: 'center', fontSize: '1.1em', fontWeight: 600, color: '#c9a54e' }}>
                                ✨ Your story just got sharper
                            </div>

                            {/* Logline → Treatment progression */}
                            <div style={{
                                display: 'flex', flexDirection: 'column', gap: '0.5em',
                                padding: '0.7em 0.9em',
                                background: 'rgba(255,255,255,0.03)',
                                borderRadius: 8,
                                border: '1px solid rgba(255,255,255,0.06)',
                            }}>
                                {/* Logline — preserved, not struck through */}
                                <div style={{ fontSize: '0.65em', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.35)', fontWeight: 600 }}>
                                    Logline
                                </div>
                                <div style={{
                                    fontSize: '0.78em', color: 'rgba(255,255,255,0.7)',
                                    lineHeight: 1.4,
                                }}>
                                    {enrichResult.summary.beforeLogline}
                                </div>

                                {/* Arrow / progression indicator */}
                                <div style={{
                                    textAlign: 'center',
                                    color: 'rgba(201,165,78,0.5)',
                                    fontSize: '0.9em',
                                    lineHeight: 1,
                                    padding: '0.15em 0',
                                }}>
                                    ↓
                                </div>

                                {/* Treatment — the expansion */}
                                <div style={{ fontSize: '0.65em', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#c9a54e', fontWeight: 600 }}>
                                    Treatment
                                </div>
                                <div style={{
                                    fontSize: '0.8em', color: '#e8e2da',
                                    lineHeight: 1.5,
                                    fontWeight: 500,
                                }}>
                                    {enrichResult.summary.afterLogline}
                                </div>

                                {/* Growth cue */}
                                <div style={{
                                    fontSize: '0.6em',
                                    color: 'rgba(255,255,255,0.3)',
                                    textAlign: 'right',
                                    fontStyle: 'italic',
                                    marginTop: '0.2em',
                                }}>
                                    Expanded from your original idea
                                </div>
                            </div>

                            {/* What changed — 3 bullets max */}
                            {enrichResult.summary.changes.length > 0 && (
                                <div style={{
                                    padding: '0.5em 0.9em',
                                    fontSize: '0.75em',
                                    color: 'rgba(255,255,255,0.6)',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '0.25em',
                                }}>
                                    <div style={{ fontSize: '0.85em', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'rgba(255,255,255,0.35)', fontWeight: 600, marginBottom: '0.2em' }}>
                                        What changed
                                    </div>
                                    {enrichResult.summary.changes.map((change, i) => (
                                        <div key={i} style={{ display: 'flex', gap: '0.4em', alignItems: 'baseline' }}>
                                            <span style={{ color: '#c9a54e', fontSize: '0.8em' }}>✓</span>
                                            <span>{change}</span>
                                        </div>
                                    ))}
                                </div>
                            )}



                        </div>
                    )}

                    {/* Enriching overlay */}
                    {enriching && (
                        <div style={{
                            position: 'absolute',
                            inset: 0,
                            background: 'rgba(10,10,15,0.85)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '0.8em',
                            zIndex: 10,
                            borderRadius: 'inherit',
                        }}>
                            <span style={{
                                width: 24, height: 24,
                                border: '2.5px solid rgba(255,255,255,0.15)',
                                borderTopColor: '#c9a54e',
                                borderRadius: '50%',
                                animation: 'spin 0.8s linear infinite',
                                display: 'inline-block',
                            }} />
                            <span style={{ fontSize: '0.95em', fontWeight: 600, color: '#c9a54e' }}>
                                Weaving your answers into the story…
                            </span>
                            <span style={{ fontSize: '0.75em', color: 'rgba(255,255,255,0.45)', maxWidth: 300, textAlign: 'center' }}>
                                The AI is using your direction to strengthen the concept before screenplay creation.
                            </span>
                        </div>
                    )}

                    {/* ══════ Gap Cards (only when NOT showing enrichment result) ══════ */}
                    {report && report.issues.length > 0 && !enrichResult && (
                        <>
                            <p className="vision-modal-intro" style={{ lineHeight: 1.6 }}>
                                {report.summary}
                                <br />
                                <span style={{ fontSize: '0.8em', opacity: 0.6 }}>
                                    Answer the gaps below to strengthen your story. Your answers will be sent to the AI to enrich the concept before screenplay creation.
                                </span>
                            </p>

                            {/* Readiness signal from initial analysis */}
                            {readinessInfo && (
                                <div style={{
                                    display: 'flex', alignItems: 'center', gap: '0.4em',
                                    marginBottom: '0.6em', fontSize: '0.75em', fontWeight: 600,
                                    color: readinessInfo.color,
                                }}>
                                    {readinessInfo.icon} Story readiness: {readinessInfo.label}
                                </div>
                            )}

                            <div className="vision-modal-gaps">
                                {report.issues.map((issue) => {
                                    const question = issue.suggestedOps?.[0]?.payload?.question || issue.suggestedOps?.[0]?.description || '';
                                    const suggestions = issue.suggestedOps?.[0]?.payload?.suggestedAnswers || [];
                                    const answered = (answers[issue.id] || '').trim().length > 0;
                                    const icon = CATEGORY_ICONS[issue.category] || '⚠️';

                                    return (
                                        <div key={issue.id} className={`vision-modal-gap ${answered ? 'vision-modal-gap--answered' : ''}`}>
                                            <div className="vision-modal-gap-row">
                                                <span className="vision-modal-gap-icon">{icon}</span>
                                                <div className="vision-modal-gap-content">
                                                    <div className="vision-modal-gap-desc">{issue.description}</div>
                                                    {question && (
                                                        <div className="vision-modal-gap-question">{question}</div>
                                                    )}
                                                </div>
                                                {answered ? (
                                                    <span className="vision-modal-check">✓</span>
                                                ) : (
                                                    <span className="vision-modal-required">•</span>
                                                )}
                                            </div>

                                            {/* Suggested answer chips */}
                                            {suggestions.length > 0 && (
                                                <div className="vision-modal-suggestions">
                                                    {suggestions.map((s: string, i: number) => (
                                                        <button
                                                            key={i}
                                                            className={`vision-modal-chip ${answers[issue.id] === s ? 'vision-modal-chip--active' : ''}`}
                                                            onClick={() => setAnswer(issue.id, s)}
                                                        >
                                                            {s}
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            {/* Custom answer textarea */}
                                            <textarea
                                                className="vision-modal-answer"
                                                placeholder="Or type your own answer…"
                                                value={answers[issue.id] || ''}
                                                onChange={(e) => setAnswer(issue.id, e.target.value)}
                                                rows={2}
                                                style={{ fontSize: 'inherit' }}
                                            />
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Progress */}
                            <div className="vision-modal-progress">
                                <span>{answeredCount}/{totalGaps} answered</span>
                                <div className="vision-modal-progress-bar">
                                    <div
                                        className="vision-modal-progress-fill"
                                        style={{ width: `${totalGaps > 0 ? (answeredCount / totalGaps) * 100 : 0}%` }}
                                    />
                                </div>
                            </div>

                            {/* Enrichment error */}
                            {enrichError && (
                                <div style={{
                                    marginTop: '0.5em', padding: '0.5em 0.7em',
                                    background: 'rgba(220,50,50,0.1)',
                                    border: '1px solid rgba(220,50,50,0.3)',
                                    borderRadius: 6, fontSize: '0.8em',
                                    color: '#e85050',
                                }}>
                                    ⚠ Enrichment failed: {enrichError}
                                    <br />
                                    <span style={{ opacity: 0.7 }}>Your answers have been saved — you can continue and the story will use them as context.</span>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* Footer */}
                {!loading && !error && (
                    <div className="vision-modal-footer">
                        {/* ── Enrichment result → single Continue button ── */}
                        {enrichResult ? (
                            <>
                                <div />
                                <button
                                    className="vision-modal-continue vision-modal-continue--ready"
                                    onClick={handleDismissEnrichResult}
                                >
                                    Continue to Story →
                                </button>
                            </>
                        ) : (
                            <>
                                <button className="vision-modal-skip" onClick={onSkip} title="This may lead to weaker story structure">
                                    Continue anyway →
                                </button>
                                <button
                                    className={`vision-modal-continue ${isClean || answeredCount > 0 ? 'vision-modal-continue--ready' : ''}`}
                                    onClick={isClean ? () => onComplete({}) : handleEnrichAndContinue}
                                    disabled={(!isClean && answeredCount === 0) || enriching}
                                    style={enriching ? { opacity: 0.5, cursor: 'wait' } : undefined}
                                >
                                    {isClean
                                        ? 'Continue to Story →'
                                        : enriching
                                            ? 'Enriching…'
                                            : collectOnly
                                                ? 'Apply & Continue →'
                                                : 'Enrich & Continue →'}
                                </button>
                            </>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
