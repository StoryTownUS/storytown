'use client';

/* S24 (owner 2026-11-16): the Storyboard shot card carries its line reads — a small ▶ per selected read of each dialogue
   tech line the shot covers (play only; minimal). Reads the SAME list the shot package carries (lineReadsOfLines). */
import React from 'react';
import { useProjectStore } from '@/stores/project-store';
import { techLinesOfShot } from '@/lib/technical-script/tech-lines';
import { lineReadsOfLines, STALE_WORDS } from '@/lib/line-reads';
import { PlaySound } from '@/components/shared/PlaySound';

export function ShotLineReads({ shotId }: { shotId: string }) {
    const p = useProjectStore((s) => s.project);
    const row = p?.shotRows.find((r) => r.id === shotId);
    const scene = row ? p?.scenes.find((s) => s.id === row.sceneId) : undefined;
    if (!p || !row || !scene?.techLines?.length) return null;
    const reads = lineReadsOfLines(p, techLinesOfShot(row, scene.techLines));
    if (!reads.length) return null;
    const name = (id?: string) => (id && (p.bibleEntities.find((e) => e.id === id)?.name ?? scene.techNames?.[id])) || 'someone';
    const missing = reads.filter((r) => r.read === 'missing').length;
    return (
        <div data-shot-line-reads={shotId} style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', fontSize: 11, padding: '2px 0' }}>
            <span style={{ opacity: 0.7 }}>Line reads</span>
            {reads.map((r) => r.read !== 'missing' && (
                <PlaySound key={r.techLineId} mediaKey={r.read.mediaKey} label={name(r.speakerId)}
                    title={`${name(r.speakerId)}'s line${r.read.stale ? ` — ${STALE_WORDS}` : ''}`} />
            ))}
            {missing > 0 && <span style={{ opacity: 0.7 }} title="Make it on Coverage: Read on the line">{missing} not read yet</span>}
        </div>
    );
}
