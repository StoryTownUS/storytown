'use client';

import { useState, useEffect, useCallback } from 'react';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface Rating {
    overall: number;
    toneAccuracy: number;
    factInclusion: number;
    engagement: number;
    pacing: number;
    notes: string;
}

interface LogEntry {
    id: string;
    timestamp: string;
    input: {
        projectName: string;
        topic: string;
        keywords: string[];
        audience?: string;
        tone: number;
        energy: number;
        pacing: string;
        platform: string;
        duration: number;
        language: string;
    };
    output: {
        conceptCount: number;
        concepts: { title: string; synopsis: string; shotCount: number }[];
        wordCount: number;
        generationTimeMs: number;
    };
    rating?: Rating;
}

const CRITERIA = [
    { key: 'overall', label: 'Overall Quality', desc: 'How good is this story overall?' },
    { key: 'toneAccuracy', label: 'Tone Accuracy', desc: 'Did the tone match the slider settings?' },
    { key: 'factInclusion', label: 'Fact Inclusion', desc: 'Were all must-include facts present?' },
    { key: 'engagement', label: 'Engagement', desc: 'Would the audience find this compelling?' },
    { key: 'pacing', label: 'Pacing', desc: 'Does the story flow well within the duration?' },
];

function StarRating({ value, onChange }: { value: number; onChange: (v: number) => void }) {
    return (
        <div style={{ display: 'flex', gap: '4px' }}>
            {[1, 2, 3, 4, 5].map((n) => (
                <button
                    key={n}
                    onClick={() => onChange(n)}
                    style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        fontSize: '20px',
                        color: n <= value ? '#f59e0b' : '#374151',
                        transition: 'color 0.15s',
                    }}
                >
                    ★
                </button>
            ))}
        </div>
    );
}

export default function DevDashboard() {
    const [entries, setEntries] = useState<LogEntry[]>([]);
    const [loading, setLoading] = useState(true);
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [ratingDraft, setRatingDraft] = useState<Rating>({
        overall: 0, toneAccuracy: 0, factInclusion: 0, engagement: 0, pacing: 0, notes: '',
    });

    const fetchEntries = useCallback(async () => {
        const res = await fetch('/api/dev/log');
        const data = await res.json();
        setEntries(data.entries || []);
        setLoading(false);
    }, []);

    useEffect(() => { fetchEntries(); }, [fetchEntries]);

    const handleRate = async (id: string) => {
        await fetch('/api/dev/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'rate', id, rating: ratingDraft }),
        });
        await fetchEntries();
        setExpandedId(null);
        setRatingDraft({ overall: 0, toneAccuracy: 0, factInclusion: 0, engagement: 0, pacing: 0, notes: '' });
    };

    const handleDelete = async (id: string) => {
        if (!confirm('Delete this entry?')) return;
        await fetch('/api/dev/log', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'delete', id }),
        });
        await fetchEntries();
    };

    // ─── Aggregate stats ───
    const ratedEntries = entries.filter(e => e.rating);
    const avg = (key: keyof Rating) => {
        if (ratedEntries.length === 0) return 0;
        const sum = ratedEntries.reduce((acc, e) => acc + (typeof e.rating![key] === 'number' ? (e.rating![key] as number) : 0), 0);
        return (sum / ratedEntries.length).toFixed(1);
    };

    return (
        <div style={{
            minHeight: '100vh',
            background: '#0f172a',
            color: '#e2e8f0',
            fontFamily: "'DM Sans', system-ui, sans-serif",
            padding: '40px',
        }}>
            {/* ─── Header ─── */}
            <div style={{ maxWidth: '960px', margin: '0 auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                    <span style={{ fontSize: '28px' }}>📊</span>
                    <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>
                        Prompt Quality Dashboard
                    </h1>
                    <span style={{
                        fontSize: '10px', fontWeight: 700, padding: '3px 8px',
                        background: '#dc262620', color: '#ef4444', borderRadius: '4px',
                        border: '1px solid #ef444430', letterSpacing: '0.08em',
                    }}>DEV ONLY</span>
                </div>
                <p style={{ color: '#64748b', fontSize: '14px', margin: '0 0 32px 40px' }}>
                    Rate and track narrative generation quality across runs
                </p>

                {/* ─── Aggregate Stats ─── */}
                <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
                    gap: '12px', marginBottom: '32px',
                }}>
                    {[
                        { label: 'Total Runs', value: entries.length, color: '#3b82f6' },
                        { label: 'Rated', value: ratedEntries.length, color: '#8b5cf6' },
                        { label: 'Avg Overall', value: avg('overall'), color: '#f59e0b' },
                        { label: 'Avg Tone', value: avg('toneAccuracy'), color: '#10b981' },
                        { label: 'Avg Facts', value: avg('factInclusion'), color: '#ec4899' },
                        { label: 'Avg Engagement', value: avg('engagement'), color: '#06b6d4' },
                    ].map((stat) => (
                        <div key={stat.label} style={{
                            background: '#1e293b', borderRadius: '12px', padding: '16px',
                            border: '1px solid #334155',
                        }}>
                            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '4px' }}>
                                {stat.label}
                            </div>
                            <div style={{ fontSize: '24px', fontWeight: 700, color: stat.color }}>
                                {stat.value}
                            </div>
                        </div>
                    ))}
                </div>

                {/* ─── Quick Generate Test ─── */}
                <TestRunner onGenerated={fetchEntries} />

                {/* ─── Entries List ─── */}
                <h2 style={{ fontSize: '16px', fontWeight: 700, marginBottom: '16px', color: '#94a3b8' }}>
                    Generation History
                </h2>

                {loading ? (
                    <p style={{ color: '#64748b' }}>Loading...</p>
                ) : entries.length === 0 ? (
                    <div style={{
                        textAlign: 'center', padding: '60px 20px', background: '#1e293b',
                        borderRadius: '12px', border: '1px solid #334155',
                    }}>
                        <p style={{ fontSize: '14px', color: '#64748b' }}>
                            No generation logs yet. Use the test runner above or generate from the main app.
                        </p>
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {entries.map((entry) => (
                            <div key={entry.id} style={{
                                background: '#1e293b', borderRadius: '12px', border: '1px solid #334155',
                                overflow: 'hidden',
                            }}>
                                {/* Entry header */}
                                <div
                                    style={{
                                        padding: '16px 20px', cursor: 'pointer',
                                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    }}
                                    onClick={() => {
                                        setExpandedId(expandedId === entry.id ? null : entry.id);
                                        if (entry.rating) {
                                            setRatingDraft(entry.rating);
                                        } else {
                                            setRatingDraft({ overall: 0, toneAccuracy: 0, factInclusion: 0, engagement: 0, pacing: 0, notes: '' });
                                        }
                                    }}
                                >
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                            <span style={{ fontWeight: 700, fontSize: '14px' }}>
                                                {entry.input.topic || entry.input.projectName || 'Untitled'}
                                            </span>
                                            {entry.rating && (
                                                <span style={{
                                                    fontSize: '12px', padding: '2px 8px',
                                                    background: '#f59e0b20', color: '#f59e0b',
                                                    borderRadius: '20px', fontWeight: 600,
                                                }}>
                                                    ★ {entry.rating.overall}/5
                                                </span>
                                            )}
                                            {!entry.rating && (
                                                <span style={{
                                                    fontSize: '11px', padding: '2px 8px',
                                                    background: '#64748b20', color: '#64748b',
                                                    borderRadius: '20px',
                                                }}>
                                                    Unrated
                                                </span>
                                            )}
                                        </div>
                                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                                            {new Date(entry.timestamp).toLocaleString()} · {entry.output.conceptCount} concepts · {entry.output.wordCount} words · {entry.output.generationTimeMs}ms
                                        </div>
                                    </div>
                                    <div style={{ display: 'flex', gap: '8px' }}>
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleDelete(entry.id); }}
                                            style={{
                                                background: 'none', border: 'none', color: '#64748b',
                                                cursor: 'pointer', fontSize: '12px', padding: '4px 8px',
                                            }}
                                        >
                                            🗑
                                        </button>
                                        <span style={{ color: '#64748b', fontSize: '14px' }}>
                                            {expandedId === entry.id ? '▲' : '▼'}
                                        </span>
                                    </div>
                                </div>

                                {/* Expanded detail */}
                                {expandedId === entry.id && (
                                    <div style={{
                                        padding: '0 20px 20px', borderTop: '1px solid #334155',
                                    }}>
                                        {/* Input summary */}
                                        <div style={{ padding: '16px 0', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                            <div>
                                                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '4px' }}>
                                                    Input Settings
                                                </div>
                                                <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.6 }}>
                                                    <div>Keywords: {entry.input.keywords?.join(', ') || '—'}</div>
                                                    <div>Audience: {entry.input.audience || '—'}</div>
                                                    <div>Tone: {entry.input.tone} · Energy: {entry.input.energy}</div>
                                                    <div>Pacing: {entry.input.pacing} · {entry.input.platform} · {entry.input.duration}s</div>
                                                </div>
                                            </div>
                                            <div>
                                                <div style={{ fontSize: '10px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '4px' }}>
                                                    Concepts Generated
                                                </div>
                                                <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.6 }}>
                                                    {entry.output.concepts?.map((c, i) => (
                                                        <div key={i}>
                                                            <strong>{c.title}</strong> — {c.shotCount} shots
                                                            <div style={{ fontSize: '11px', color: '#64748b' }}>{c.synopsis}</div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Rating form */}
                                        <div style={{
                                            background: '#0f172a', borderRadius: '8px', padding: '16px',
                                            border: '1px solid #334155',
                                        }}>
                                            <div style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', marginBottom: '12px' }}>
                                                Rate This Generation
                                            </div>
                                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                                {CRITERIA.map((c) => (
                                                    <div key={c.key}>
                                                        <div style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', marginBottom: '2px' }}>
                                                            {c.label}
                                                        </div>
                                                        <div style={{ fontSize: '10px', color: '#64748b', marginBottom: '4px' }}>
                                                            {c.desc}
                                                        </div>
                                                        <StarRating
                                                            value={ratingDraft[c.key as keyof Rating] as number}
                                                            onChange={(v) => setRatingDraft({ ...ratingDraft, [c.key]: v })}
                                                        />
                                                    </div>
                                                ))}
                                            </div>
                                            <textarea
                                                placeholder="Notes (optional) — what worked, what didn't..."
                                                value={ratingDraft.notes}
                                                onChange={(e) => setRatingDraft({ ...ratingDraft, notes: e.target.value })}
                                                style={{
                                                    width: '100%', marginTop: '12px', padding: '8px 12px',
                                                    background: '#1e293b', border: '1px solid #334155',
                                                    borderRadius: '6px', color: '#e2e8f0', fontSize: '12px',
                                                    fontFamily: 'inherit', minHeight: '60px', resize: 'vertical',
                                                }}
                                            />
                                            <button
                                                onClick={() => handleRate(entry.id)}
                                                disabled={ratingDraft.overall === 0}
                                                style={{
                                                    marginTop: '12px', padding: '8px 20px',
                                                    background: ratingDraft.overall > 0
                                                        ? 'linear-gradient(135deg, #3b82f6, #8b5cf6)'
                                                        : '#334155',
                                                    color: 'white', border: 'none', borderRadius: '6px',
                                                    fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                                                }}
                                            >
                                                {entry.rating ? 'Update Rating' : 'Save Rating'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

// ─── Quick Test Runner ───
function TestRunner({ onGenerated }: { onGenerated: () => void }) {
    const [topic, setTopic] = useState('');
    const [running, setRunning] = useState(false);
    const [result, setResult] = useState<string | null>(null);

    const runTest = async () => {
        if (!topic.trim()) return;
        setRunning(true);
        setResult(null);

        const startTime = Date.now();

        try {
            const authHeaders = await getAuthHeaders();
            // Step 1: Generate narrative via the main API
            const genRes = await fetch('/api/generate', {
                method: 'POST',
                headers: { ...authHeaders },
                body: JSON.stringify({
                    anchor: { projectName: `Test: ${topic}`, keywords: topic.split(' ').slice(0, 3) },
                    constraints: {
                        topic,
                        mustIncludeFacts: [],
                        platform: 'vertical',
                        duration: 30,
                        language: 'en',
                    },
                    creative: {
                        sliders: { tone: 50, energy: 50, style: 30, humor: 10, detail: 50, voice: 50, conflictLevel: 30 },
                        structureType: 'problem-fix-action',
                        riskMode: 'standard',
                        pacing: 'moderate',
                    },
                }),
            });

            const genData = await genRes.json();
            const elapsed = Date.now() - startTime;

            if (!genRes.ok) {
                setResult(`Error: ${genData.error || 'Generation failed'}`);
                setRunning(false);
                return;
            }

            // Step 2: Log the result
            const concepts = genData.concepts?.map((c: { title: string; synopsis: string; shotList?: unknown[] }) => ({
                title: c.title,
                synopsis: c.synopsis,
                shotCount: c.shotList?.length || 0,
            })) || [];

            const wordCount = JSON.stringify(genData).split(/\s+/).length;

            await fetch('/api/dev/log', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'log',
                    input: {
                        projectName: `Test: ${topic}`,
                        topic,
                        keywords: topic.split(' ').slice(0, 3),
                        tone: 50,
                        energy: 50,
                        pacing: 'moderate',
                        platform: 'vertical',
                        duration: 30,
                        language: 'en',
                    },
                    output: {
                        conceptCount: concepts.length,
                        concepts,
                        wordCount,
                        generationTimeMs: elapsed,
                    },
                }),
            });

            setResult(`✓ Generated ${concepts.length} concepts in ${(elapsed / 1000).toFixed(1)}s`);
            onGenerated();
        } catch (err) {
            setResult(`Error: ${err instanceof Error ? err.message : 'Unknown error'}`);
        }
        setRunning(false);
    };

    return (
        <div style={{
            background: '#1e293b', borderRadius: '12px', padding: '20px',
            border: '1px solid #334155', marginBottom: '32px',
        }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: '#94a3b8', marginBottom: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Quick Test Runner
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
                <input
                    type="text"
                    placeholder="Enter a topic to test (e.g., Water Conservation, Fire Safety)..."
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && runTest()}
                    style={{
                        flex: 1, padding: '10px 14px', background: '#0f172a',
                        border: '1px solid #334155', borderRadius: '8px',
                        color: '#e2e8f0', fontSize: '13px', fontFamily: 'inherit',
                    }}
                />
                <button
                    onClick={runTest}
                    disabled={running || !topic.trim()}
                    style={{
                        padding: '10px 20px',
                        background: running ? '#334155' : 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
                        color: 'white', border: 'none', borderRadius: '8px',
                        fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                        whiteSpace: 'nowrap',
                    }}
                >
                    {running ? '⏳ Running...' : '⚡ Generate & Log'}
                </button>
            </div>
            {result && (
                <div style={{
                    marginTop: '8px', fontSize: '12px',
                    color: result.startsWith('✓') ? '#10b981' : '#ef4444',
                }}>
                    {result}
                </div>
            )}
        </div>
    );
}
