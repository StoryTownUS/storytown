/* ═══════════════════════════════════════════════════════════════
   THE SCENE CLOCK (owner 2026-12-02, shot plan Step 4) — the ONE mapping from a shot to its time in the scene (pure).
   One tick per technical line (dividers left out); a scene with no technical lines (old / loose) ticks on its screenplay
   lines, as before. Who comes in and goes out (arrivals.ts) and which shots are finished when a shot starts
   (dance.ts shotStartState, through SceneCoverage.ticks) both run on it.
   LOCKS "THE SCRIPT IS READ LIVE — ONE CLOCK": no other file in lib/coverage maps a shot onto technical lines.
   ═══════════════════════════════════════════════════════════════ */
import type { ShotRow, TechLine } from '@/lib/schema';
import type { CoverageLine } from './model';
import { scriptLineIndex, timeSpan } from './dance';
import { linesOfShot } from '@/lib/technical-script/tech-lines';

export interface SceneClock {
    ticks: string[];
    /** The ticks a shot covers: [first, last]. Its own technical lines; else the ones under its script span. null = none. */
    rangeOf(line: Pick<CoverageLine, 'start' | 'end'>, row?: Pick<ShotRow, 'techLineId' | 'techLineIds'>): [number, number] | null;
}

type ClockLines = { techLines: readonly TechLine[]; scriptLineIds: readonly string[] };

export function sceneClock(f: ClockLines): SceneClock {
    const tls = f.techLines.filter((t) => t.kind !== 'divider');
    const idx = scriptLineIndex(f.scriptLineIds);
    if (!tls.length) return { ticks: [...f.scriptLineIds], rangeOf: (line) => timeSpan(line, idx) };
    return {
        ticks: tls.map((t) => t.id),
        rangeOf(line, row) {
            const ids = row ? linesOfShot(row) : [];
            let at = tls.flatMap((t, i) => (ids.includes(t.id) ? [i] : []));
            if (!at.length) {
                const span = timeSpan(line, idx);
                if (!span) return null;
                at = tls.flatMap((t, i) => (t.sourceLineIds.some((id) => { const n = idx.get(id); return n !== undefined && n >= span[0] && n <= span[1]; }) ? [i] : []));
            }
            return at.length ? [Math.min(...at), Math.max(...at)] : null;
        },
    };
}

/** Every shot's place in time on the clock, by line id (what SceneCoverage.ticks holds). Doubled, so a shot on screenplay
 *  lines no technical line reads yet (typed after the read) sits BETWEEN two ticks and keeps its continuity. */
export function clockTimes(f: ClockLines & { shotRows: readonly ShotRow[] }, lines: readonly CoverageLine[]): Record<string, [number, number]> {
    const clock = sceneClock(f), idx = scriptLineIndex(f.scriptLineIds);
    const rows = new Map(f.shotRows.map((r) => [r.id, r]));
    const starts = f.techLines.filter((t) => t.kind !== 'divider')
        .map((t) => Math.min(...t.sourceLineIds.map((id) => idx.get(id) ?? Infinity)));
    const out: Record<string, [number, number]> = {};
    for (const l of lines) {
        const r = clock.rangeOf(l, l.shotId ? rows.get(l.shotId) : undefined);
        if (r) { out[l.id] = [r[0] * 2, r[1] * 2]; continue; }
        const span = timeSpan(l, idx);
        if (!span) continue;
        const n = starts.filter((s) => s < span[0]).length * 2 - 1;
        out[l.id] = [n, n];
    }
    return out;
}
