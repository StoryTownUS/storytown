/* ═══════════════════════════════════════════════════════════════
   Story Town — GenerationProgress Test Fixture

   Access at: /test/generation-progress

   Renders all five variants of <GenerationProgress> side-by-side
   for visual verification before wiring into surfaces.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState, useCallback } from 'react';
import GenerationProgress from '@/components/shared/GenerationProgress';
import type { GenerationStatus } from '@/components/shared/GenerationProgress';

export default function GenerationProgressTestPage() {

    // For testing the toast-fires-once behavior
    const [transitionStatus, setTransitionStatus] = useState<GenerationStatus>('idle');

    const handleTransitionToFailed = useCallback(() => {
        setTransitionStatus('running');
        setTimeout(() => setTransitionStatus('failed'), 2000);
    }, []);

    const handleTransitionReset = useCallback(() => {
        setTransitionStatus('idle');
    }, []);

    return (
        <div style={{
            minHeight: '100vh',
            background: '#0a0e16',
            color: '#e8e8e8',
            padding: '40px',
            fontFamily: 'Inter, system-ui, sans-serif',
        }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 8, color: '#fff' }}>
                GenerationProgress Test Fixture
            </h1>
            <p style={{ fontSize: 13, opacity: 0.5, marginBottom: 32 }}>
                Verify all rendering variants before wiring into Muybridge/Storyboard/Bible.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24 }}>
                {/* 1. Running + percentComplete (determinate) */}
                <TestCard title="Running + percent (determinate)" description="Ring + percentage + status text. Bible gold accent.">
                    <GenerationProgress
                        status="running"
                        percentComplete={67}
                        statusText="Generating..."
                        accentColor="#fbbf24"
                    />
                </TestCard>

                {/* 2. Running without percentComplete (indeterminate + elapsed) */}
                <TestCard title="Running + elapsed (indeterminate)" description="Spinner + elapsed counter ticking every 1s. Teal accent.">
                    <GenerationProgress
                        status="running"
                        statusText="Generating motion..."
                        startedAt={Date.now() - 23000}
                    />
                </TestCard>

                {/* 3. Running + queuePosition */}
                <TestCard title="Running + queue position" description="Shows 'In queue: position 3' below status text.">
                    <GenerationProgress
                        status="running"
                        statusText="Waiting for provider..."
                        startedAt={Date.now() - 5000}
                    />
                </TestCard>

                {/* 4. Running + estimatedSeconds */}
                <TestCard title="Running + estimated time" description="Shows estimated seconds remaining.">
                    <GenerationProgress
                        status="running"
                        percentComplete={45}
                        statusText="Generating frame..."
                        startedAt={Date.now() - 15000}
                        accentColor="#5eead4"
                    />
                </TestCard>

                {/* 5. Failed + error + onRetry */}
                <TestCard title="Failed state" description="Red icon + error text + retry button.">
                    <GenerationProgress
                        status="failed"
                        statusText=""
                        error="LTX Video polling timed out after 480s"
                        onRetry={() => alert('Retry clicked!')}
                    />
                </TestCard>

                {/* 6. Failed without retry */}
                <TestCard title="Failed (no retry)" description="Failed state without retry button.">
                    <GenerationProgress
                        status="failed"
                        statusText=""
                        error="No API key configured for video generation"
                    />
                </TestCard>

                {/* 7. Transition test: running → failed (toast fires once) */}
                <TestCard
                    title="Transition: running to failed"
                    description="Click to test. Toast should fire EXACTLY ONCE when transitioning to failed."
                    controls={
                        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                            <button
                                onClick={handleTransitionToFailed}
                                disabled={transitionStatus !== 'idle'}
                                style={{ padding: '4px 12px', fontSize: 11, borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.05)', color: '#e8e8e8', cursor: 'pointer' }}
                            >
                                Start → Fail
                            </button>
                            <button
                                onClick={handleTransitionReset}
                                style={{ padding: '4px 12px', fontSize: 11, borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.05)', color: '#e8e8e8', cursor: 'pointer' }}
                            >
                                Reset
                            </button>
                        </div>
                    }
                >
                    <GenerationProgress
                        status={transitionStatus}
                        statusText="Generating motion..."
                        startedAt={Date.now()}
                        error="Provider timeout after 480s"
                        onRetry={() => alert('Retry clicked!')}
                    />
                    {transitionStatus === 'idle' && (
                        <div style={{
                            position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                            color: 'rgba(255,255,255,0.3)', fontSize: 12,
                        }}>
                            Click "Start to Fail" below
                        </div>
                    )}
                </TestCard>

                {/* 8. Idle — renders nothing */}
                <TestCard title="Idle (empty)" description="Should render nothing — just the placeholder background.">
                    <GenerationProgress
                        status="idle"
                        statusText=""
                    />
                    <div style={{
                        position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: 'rgba(255,255,255,0.2)', fontSize: 11,
                    }}>
                        (correctly empty)
                    </div>
                </TestCard>

                {/* 9. Compact size variant */}
                <TestCard title="Compact variant" description="Smaller spinner and text for inline use.">
                    <GenerationProgress
                        status="running"
                        statusText="Generating..."
                        startedAt={Date.now() - 8000}
                        size="compact"
                        accentColor="#c084fc"
                    />
                </TestCard>
            </div>
        </div>
    );
}

function TestCard({
    title,
    description,
    children,
    controls,
}: {
    title: string;
    description: string;
    children: React.ReactNode;
    controls?: React.ReactNode;
}) {
    return (
        <div style={{
            display: 'flex', flexDirection: 'column', gap: 8,
        }}>
            <h3 style={{ fontSize: 13, fontWeight: 600, color: '#fff', margin: 0 }}>{title}</h3>
            <p style={{ fontSize: 11, opacity: 0.45, margin: 0, lineHeight: 1.4 }}>{description}</p>
            <div style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16/9',
                borderRadius: 12,
                overflow: 'hidden',
                background: 'linear-gradient(135deg, rgba(30, 34, 50, 0.8), rgba(20, 24, 36, 0.9))',
                border: '1px solid rgba(255,255,255,0.06)',
            }}>
                {children}
            </div>
            {controls}
        </div>
    );
}
