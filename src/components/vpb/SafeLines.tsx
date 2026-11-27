'use client';
/* ═══════════════════════════════════════════════════════════════
   SafeLines — TV-style safe lines drawn OVER a picture frame (owner GO 2026-11-25: "show safety lines like we
   do on TV"). Per project (`project.safeLines`, set in the Storyboard Film menu → Safe lines), off by default.
     - action safe = the centred 90 % box, title safe = the centred 80 % box (the broadcast convention);
     - "Also for" shapes the director ticked = a centred frame of that shape inside the picture.
   Drawn on screen only (an absolutely placed, pointer-events-none layer, aria-hidden): never in a saved picture,
   never in an export — nothing here touches media.
   Mounted in: VpbShotCard (the Storyboard picture frame) and ProgramMonitor (the Muybridge viewer).
   Lock: src/__tests__/shape-not-resolution-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { SHOT_ASPECTS } from '@/lib/aspect-options';

/** The "Also for" shapes a director can tick = the ONE shape list (aspect-options SHOT_ASPECTS; shapes-menu 2026-11-25). */
export const SAFE_ALSO_FOR: readonly string[] = SHOT_ASPECTS.map(a => a.v);

const ratioOf = (a: string | number): number => {
    if (typeof a === 'number') return a;
    const [x, y] = a.split(/[:/]/).map(Number);   // "16:9" or the CSS "16/9"
    return x > 0 && y > 0 ? x / y : NaN;
};

export interface SafeBox { kind: 'action' | 'title' | 'also'; label: string; left: number; top: number; width: number; height: number }

/** Pure (tested): the boxes in % of the frame. `frame` = the picture's shape; `also` = the ticked shapes. */
export function safeLineBoxes(frame: string | number, also: readonly string[] = []): SafeBox[] {
    const R = ratioOf(frame);
    const out: SafeBox[] = [
        { kind: 'action', label: 'action safe', left: 5, top: 5, width: 90, height: 90 },
        { kind: 'title', label: 'title safe', left: 10, top: 10, width: 80, height: 80 },
    ];
    if (!Number.isFinite(R)) return out;
    for (const a of also) {
        const r = ratioOf(a);
        if (!Number.isFinite(r) || Math.abs(r - R) < 1e-3) continue;
        const width = r < R ? (r / R) * 100 : 100;
        const height = r < R ? 100 : (R / r) * 100;
        out.push({ kind: 'also', label: a, left: (100 - width) / 2, top: (100 - height) / 2, width, height });
    }
    return out;
}

const LOOK: Record<SafeBox['kind'], string> = {
    action: '1px solid rgba(255,255,255,0.55)',
    title: '1px dashed rgba(255,255,255,0.55)',
    also: '1px solid rgba(250,204,21,0.8)',
};

/** The overlay. `aspect` = the frame's shape ("16:9" or w/h). Renders nothing when the project's Safe lines are off. */
export default function SafeLines({ aspect }: { aspect: string | number }) {
    const safe = useProjectStore(s => s.project?.safeLines);
    if (!safe?.on) return null;
    return (
        <div aria-hidden data-safe-lines="" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 60 }}>
            {safeLineBoxes(aspect, safe.also).map(b => (
                <div key={`${b.kind}:${b.label}`} data-safe-box={b.kind}
                    style={{ position: 'absolute', left: `${b.left}%`, top: `${b.top}%`, width: `${b.width}%`, height: `${b.height}%`, border: LOOK[b.kind], boxSizing: 'border-box' }}>
                    {b.kind === 'also' && (
                        <span style={{ position: 'absolute', top: 2, left: 4, fontSize: 9, lineHeight: 1, color: 'rgba(250,204,21,0.95)', textShadow: '0 0 2px #000' }}>{b.label}</span>
                    )}
                </div>
            ))}
        </div>
    );
}
