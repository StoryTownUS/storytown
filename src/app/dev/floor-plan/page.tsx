'use client';

/* Dev-only harness: the Blueprint floor plan on a fixture copy of Rosie's Diner (5 × 16.5 m: 10 booths along
   the West windows, a long counter with 17 stools, kitchen at the South end, front door at the North end).
   ?theme=dark|light. Renders the REAL FloorPlanPanel (inside the Location window's frame) and the
   REAL BlockingDiagram (one person + one camera). No stores written, no sign-in. 404s outside development. */

import React, { useLayoutEffect, useState } from 'react';
import { notFound } from 'next/navigation';
import FloorPlanPanel from '@/components/coverage/FloorPlanPanel';
import BlockingDiagram from '@/components/coverage/BlockingDiagram';
import { defaultFloorPlan, shotStartState, type RoomOpening, type RoomPiece } from '@/lib/coverage';
import type { SceneCoverage, CoverageLine } from '@/lib/coverage/model';
import '@/components/vpb/muybridge-nodes.css';
import '@/components/vpb/muybridge-card-family.css';

const W = 5, D = 16.5;
const BOOTHS: RoomPiece[] = Array.from({ length: 10 }, (_, i) => ({ id: `booth-${i + 1}`, name: 'booth', x: 0.62, y: 1.55 + i * 1.3, w: 1.2, d: 1.25 }));
const STOOLS: RoomPiece[] = Array.from({ length: 17 }, (_, i) => ({ id: `stool-${i + 1}`, name: 'stool', x: 2.95, y: 2.35 + i * 0.64, w: 0.4, d: 0.4 }));
const PIECES: RoomPiece[] = [
    ...BOOTHS,
    { id: 'counter', name: 'counter', x: 3.55, y: 7.5, w: 0.6, d: 11 },
    ...STOOLS,
    { id: 'kitchen', name: 'kitchen', x: 2.5, y: 15.25, w: 5, d: 2.5 },
    { id: 'jukebox', name: 'jukebox', x: 4.45, y: 0.5, w: 0.8, d: 0.55 },
];
const OPENINGS: RoomOpening[] = [
    { id: 'door-front', kind: 'door', side: 'North', at: 2.2, w: 1, name: 'front door' },
    { id: 'door-back', kind: 'door', side: 'South', at: 1.2, w: 0.9, name: 'back door' },
    // West side runs from the South corner: one window behind each booth
    ...BOOTHS.map((b, i): RoomOpening => ({ id: `win-west-${i + 1}`, kind: 'window', side: 'West', at: Math.round((D - b.y) * 100) / 100, w: 1, name: 'west window' })),
];

function rosies(): SceneCoverage {
    const plan = defaultFloorPlan({ id: 'rosies', heading: "INT. ROSIE'S DINER - NIGHT" }, { widthM: W, depthM: D });
    return {
        sceneId: 'rosies',
        floorPlan: {
            ...plan, pieces: PIECES, openings: OPENINGS,
            actors: [{ id: 'rosie', name: 'Rosie', x: 2.2, y: 6.9, facingDeg: 180, pronoun: 'she' }],
        },
        setups: [{ id: 'setup-1', label: '1A', framing: 'MS', lens: '35mm', x: 4.35, y: 10.2, aim: { x: 2.2, y: 6.9 }, subjectIds: ['rosie'], lineIds: ['a1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'rosies', setupId: 'setup-1', size: 'MS', start: { lineId: 'a1', sentenceIndex: 0 }, end: { lineId: 'a1', sentenceIndex: 0 }, status: 'approved', shotId: 'shot-1' }] as CoverageLine[],
        actorPositions: { rosie: { id: 'rosie', name: 'Rosie', x: 2.2, y: 6.9, facingDeg: 180, pronoun: 'she' } },
    } as SceneCoverage;
}

const noop = () => {};

export default function DevFloorPlanPage() {
    if (process.env.NODE_ENV !== 'development') notFound();
    const [q, setQ] = useState<{ theme: 'dark' | 'light' } | null>(null);
    useLayoutEffect(() => {
        const theme = new URLSearchParams(window.location.search).get('theme') === 'light' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', theme);
        setQ({ theme });
    }, []);
    if (!q) return null;
    const cov = rosies();
    const start = shotStartState(cov, 'l1', ['h1', 'a1']);
    return (
        <>
            {/* the dev overlay's "Issue" badge (no Supabase here) would sit on the screenshots */}
            <style>{'nextjs-portal { display: none !important; }'}</style>
            <div style={{ display: 'flex', gap: 20, padding: 20, height: '100vh', boxSizing: 'border-box', background: 'var(--bg-primary)' }}>
                <div className="loc-plan-window" style={{ position: 'relative', left: 'auto', top: 'auto', transform: 'none', width: 780, height: '100%', zIndex: 1 }}>
                    <div className="loc-plan-window__head">
                        <b>Floor plan — Rosie&apos;s Diner</b>
                        <span className="loc-plan-window__dim">Scene: INT. ROSIE&apos;S DINER - NIGHT · {q.theme}</span>
                    </div>
                    <div className="loc-plan-window__body">
                        <FloorPlanPanel coverage={cov} panelSize={{ w: 760, h: 560 }} onSetSetting={noop} onRotateCompass={noop} onDescribeSide={noop}
                            onResizeRoom={noop} onPlacePiece={noop} onRemovePiece={noop} onPlaceOpening={noop} onPickRoom={noop}
                            setRoom={{ id: 'set:rosies', w: W, d: D }} onReadRoom={noop} />
                    </div>
                </div>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                    <div className="loc-plan-window__dim" style={{ color: 'var(--text-secondary)', fontSize: 12 }}>Coverage › Blocking (1A on Rosie)</div>
                    <div style={{ position: 'relative', height: 440, color: 'var(--text-primary)' }}>
                        <BlockingDiagram coverage={cov} start={start} shot={null} modelGets={null} chainChoices={[]} panelSize={{ w: 600, h: 400 }}
                            fullScreen={false} onFullScreen={noop} onAimCamera={noop} onMoveCamera={noop} onSetMove={noop} onClearMove={noop}
                            onChain={noop} onSetActorMove={noop} />
                    </div>
                </div>
            </div>
        </>
    );
}
