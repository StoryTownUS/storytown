/* ═══════════════════════════════════════════════════════════════
   DeepExtractPanel — Phase 4 UI for Bible deep-extraction.

   A self-contained right-docked panel (portal to body, like the
   ScreenplayViewer) that runs the full pipeline on the current project:
     Pass 1 (index)  →  retrieval  →  Pass 2 (semantic, two registers)
   and shows the proposed Looks / States per entity, each tagged with its
   provenance (AI-faithful / AI-creative + rationale) so the user can
   trust-but-verify before anything is committed to a card.

   Nothing is auto-generated (no images); this proposes the structured
   cards/looks the user then accepts. BYOK via the orchestrator.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useProjectStore } from '@/stores/project-store';
import { extractEntities, buildSceneEntityIndex, type SceneDescriptor } from '@/lib/entity-extractor';
import {
    extractEntitiesV2,
    applyResultsToCards,
    type EntityToExtract,
    type ExtractedEntityResult,
    type ApplyReport,
} from '@/lib/bible-extraction-v2';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import type { StoryContext } from '@/lib/schema';
import '@/styles/bible-studio.css';
import { LoadingLine } from '@/components/ui/loading-line';
const NO_LINES: never[] = []; // stable empty — a fresh [] in a store selector loops React forever

interface DeepExtractPanelProps {
    isOpen: boolean;
    onClose: () => void;
}

type Phase = 'idle' | 'indexing' | 'extracting' | 'done' | 'error';

export default function DeepExtractPanel({ isOpen, onClose }: DeepExtractPanelProps) {
    const lines = useScreenplayStore((s) => s.document?.lines ?? NO_LINES);
    const isHydrated = useScreenplayStore((s) => s.isHydrated);
    const project = useProjectStore((s) => s.project);

    const [phase, setPhase] = useState<Phase>('idle');
    const [progress, setProgress] = useState<{ done: number; total: number; current: string }>({ done: 0, total: 0, current: '' });
    const [results, setResults] = useState<ExtractedEntityResult[]>([]);
    const [applyReport, setApplyReport] = useState<ApplyReport | null>(null);
    const [errorMsg, setErrorMsg] = useState<string>('');

    const [mounted, setMounted] = useState(false);
    useEffect(() => { setMounted(true); }, []);

    // ── Free-floating drag ──────────────────────────────────────────
    // Panel starts docked to the right (pos=null → CSS default), then the
    // user can grab the header and drag it anywhere to read script +
    // extraction side by side. Position persists per-session in state.
    const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
    const dragRef = useRef<{ dx: number; dy: number } | null>(null);
    const PANEL_W = 480;

    const onDragStart = (e: React.PointerEvent) => {
        // Ignore clicks on the close button etc. — only the header bar drags.
        if ((e.target as HTMLElement).closest('.sp-viewer-close')) return;
        e.preventDefault();
        const startX = pos?.x ?? (window.innerWidth - PANEL_W);
        const startY = pos?.y ?? 38;
        dragRef.current = { dx: e.clientX - startX, dy: e.clientY - startY };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    };
    const onDragMove = (e: React.PointerEvent) => {
        if (!dragRef.current) return;
        const margin = 8;
        const maxX = window.innerWidth - 120;   // keep a grabbable strip on screen
        const maxY = window.innerHeight - 48;
        const x = Math.min(Math.max(e.clientX - dragRef.current.dx, -(PANEL_W - 120)), maxX);
        const y = Math.min(Math.max(e.clientY - dragRef.current.dy, margin), maxY);
        setPos({ x, y });
    };
    const onDragEnd = (e: React.PointerEvent) => {
        dragRef.current = null;
        try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
    };

    // Esc closes.
    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, onClose]);

    // Build the StoryContext header from the active concept (logline/summary).
    const storyContext: StoryContext = useMemo(() => {
        const concept = project?.concepts?.find((c) => c.id === project?.selectedConceptId) ?? project?.concepts?.[0];
        return {
            // Prefer the first-class project logline; fall back to concept prose.
            logline: project?.logline?.trim()
                || (concept as { storySummary?: string; logline?: string } | undefined)?.storySummary
                || (concept as { logline?: string } | undefined)?.logline,
            synopsis: (concept as { synopsis?: string } | undefined)?.synopsis,
        };
    }, [project]);

    const run = async () => {
        setErrorMsg('');
        setResults([]);
        try {
            setPhase('indexing');
            // Pass 1 — deterministic index (free, local).
            const pr = useProjectStore.getState().project;
            const marks = pr?.concepts?.find((c) => c.id === pr.selectedConceptId)?.screenplayDoc?.characterMarks ?? [];
            const extracted = extractEntities(lines, marks);
            const scenes = segmentIntoScenes(lines);
            const sceneDescriptors: SceneDescriptor[] = scenes.map((sc, i) => ({
                id: `sc${i + 1}`,
                heading: sc.heading,
                timeOfDay: '',
                order: i + 1,
            }));
            const index = buildSceneEntityIndex(lines, sceneDescriptors);

            // Build the entity list (by name; ids matched to the index keys).
            const entities: EntityToExtract[] = [
                ...extracted.characters.map((c) => ({ id: c.name.toUpperCase(), name: c.name, kind: 'character' as const })),
                ...extracted.locations.map((l) => ({ id: l.name.toUpperCase(), name: l.name, kind: 'location' as const })),
                ...extracted.props.map((p) => ({ id: p.name.toUpperCase(), name: p.name, kind: 'prop' as const })),
            ];

            if (entities.length === 0) {
                setErrorMsg('No entities found in the screenplay. Write or import a script first.');
                setPhase('error');
                return;
            }

            setPhase('extracting');
            setProgress({ done: 0, total: entities.length, current: entities[0].name });
            const res = await extractEntitiesV2(entities, lines, index, storyContext, (done, total, current) => {
                setProgress({ done, total, current });
            });
            setResults(res);
            setPhase('done');
        } catch (err) {
            setErrorMsg(err instanceof Error ? err.message : 'Extraction failed');
            setPhase('error');
        }
    };

    if (!isOpen || !mounted) return null;

    return createPortal((
        <div
            className={`sp-viewer sp-dx${pos ? ' sp-viewer--floating' : ''}`}
            style={pos
                ? { width: PANEL_W, left: pos.x, top: pos.y, right: 'auto', bottom: 'auto' }
                : { width: PANEL_W }}
        >
            <div
                className="sp-viewer-head sp-viewer-drag"
                onPointerDown={onDragStart}
                onPointerMove={onDragMove}
                onPointerUp={onDragEnd}
                style={{ cursor: 'grab', touchAction: 'none' }}
            >
                <div className="sp-viewer-title">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4" />
                        <circle cx="12" cy="12" r="3" />
                    </svg>
                    <span>Deep Extraction</span>
                </div>
                <button className="sp-viewer-close" onClick={onClose} aria-label="Close">✕</button>
            </div>

            <div className="sp-viewer-body" onWheel={(e) => e.stopPropagation()} style={{ padding: '16px 18px 40px', fontFamily: 'system-ui, sans-serif' }}>
                {!isHydrated && <div className="sp-viewer-empty"><LoadingLine /></div>}

                {isHydrated && (phase === 'idle' || phase === 'error') && (
                    <div className="sp-dx-intro">
                        <p className="sp-dx-blurb">
                            Reads the screenplay, breaks every character, location and prop into its
                            states over time (looks / zones), and proposes them for your review.
                            In montages it turns creative — proposing looks the writer left open,
                            each with a rationale. Nothing is generated; you accept what you want.
                        </p>
                        {storyContext.logline
                            ? <div className="sp-dx-ctx">Story context: <em>{storyContext.logline.slice(0, 120)}</em></div>
                            : <div className="sp-dx-ctx sp-dx-warn">No logline set — creative proposals will be weaker. Add one in the story concept for richer results.</div>}
                        {errorMsg && <div className="sp-dx-error">{errorMsg}</div>}
                        <button
                            className="sp-dx-run"
                            onClick={run}
                            style={{
                                appearance: 'none', border: 'none', cursor: 'pointer',
                                background: 'var(--accent, #ff9030)', color: '#111',
                                fontSize: 14, fontWeight: 700, letterSpacing: '0.2px',
                                padding: '12px 20px', borderRadius: 10, alignSelf: 'flex-start',
                            }}
                        >Run deep extraction</button>
                    </div>
                )}

                {(phase === 'indexing' || phase === 'extracting') && (
                    <div className="sp-dx-progress">
                        <div className="sp-dx-spinner" />
                        <div>{phase === 'indexing' ? 'Indexing screenplay…' : `Extracting ${progress.current} (${progress.done}/${progress.total})`}</div>
                        {phase === 'extracting' && (
                            <div className="sp-dx-bar"><div className="sp-dx-bar-fill" style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} /></div>
                        )}
                    </div>
                )}

                {phase === 'done' && (
                    <div className="sp-dx-results">
                        <div className="sp-dx-summary">{results.length} entities extracted · {results.filter(r => r.register === 'generative').length} used the creative register</div>

                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <button
                                className="sp-dx-run"
                                onClick={() => {
                                    const rep = applyResultsToCards(results);
                                    // v1.14: who they are → the card's paragraph; costume/makeup changes → desk looks
                                    void import('@/lib/script-to-card').then(({ applyScriptRead, entityIdForResult }) => {
                                        let looks = 0;
                                        for (const r of results) {
                                            if (r.kind !== 'character' || r.error || r.isGroup) continue;
                                            const id = entityIdForResult(r);
                                            if (id) looks += applyScriptRead(id, r, lines).looksAdded;
                                        }
                                        setApplyReport({ ...rep, looksAdded: looks });
                                    }).catch((err) => { setApplyReport(rep); setErrorMsg(err instanceof Error ? err.message : String(err)); });
                                    setApplyReport(rep);
                                }}
                                style={{ marginTop: 0 }}
                            >Apply to cards</button>
                            {applyReport && (
                                <span style={{ fontSize: 12, color: 'var(--muted-foreground, #8b909a)' }}>
                                    ✓ {applyReport.charactersCreated + applyReport.locationsCreated > 0
                                        ? `${applyReport.charactersCreated + applyReport.locationsCreated} created · `
                                        : ''}
                                    {applyReport.charactersUpdated} chars · {applyReport.locationsUpdated} locs · {applyReport.looksAdded} looks
                                    {applyReport.unmatched.length ? ` · ${applyReport.unmatched.length} unmatched` : ''}
                                </span>
                            )}
                        </div>
                        {results.map((r) => (
                            <div key={r.entityId} className="sp-dx-card">
                                <div className="sp-dx-card-head">
                                    <span className="sp-dx-kind">{r.kind}</span>
                                    <span className="sp-dx-name">{r.entityId}</span>
                                    {r.isGroup && <span className="sp-dx-tag sp-dx-tag-group">crowd</span>}
                                    {r.register === 'generative' && <span className="sp-dx-tag sp-dx-tag-ai">AI-creative</span>}
                                    {r.error && <span className="sp-dx-tag sp-dx-tag-err">error</span>}
                                </div>
                                {r.error && <div className="sp-dx-error-sm">{r.error}</div>}
                                {r.looks?.map((l) => (
                                    <div key={l.id} className="sp-dx-look">
                                        <span className="sp-dx-look-name">{l.keyword || l.name}</span>
                                        {l.source === 'ai-creative' && <span className="sp-dx-tag sp-dx-tag-ai">suggested</span>}
                                        {l.description && <div className="sp-dx-look-desc">{l.description}</div>}
                                        {l.rationale && <div className="sp-dx-look-why">↳ {l.rationale}</div>}
                                    </div>
                                ))}
                                {r.states?.map((s) => (
                                    <div key={s.id} className="sp-dx-look">
                                        <span className="sp-dx-look-name">{s.keyword}</span>
                                        {s.description && <div className="sp-dx-look-desc">{s.description}</div>}
                                    </div>
                                ))}
                                {r.zones?.map((z, i) => (
                                    <div key={i} className="sp-dx-look">
                                        <span className="sp-dx-look-name">zone · {z.name}</span>
                                        {z.interactive && <span className="sp-dx-tag sp-dx-tag-ai">interactive</span>}
                                        {z.description && <div className="sp-dx-look-desc">{z.description}</div>}
                                    </div>
                                ))}
                            </div>
                        ))}
                        <button className="sp-dx-run" onClick={run} style={{ marginTop: 12 }}>Re-run</button>
                    </div>
                )}
            </div>
        </div>
    ), document.body);
}
