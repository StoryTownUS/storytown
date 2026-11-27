/**
 * Live 2026-11-10: "Export this project as a .storytown file" opened Chromium's save window and the AD spun forever.
 * Now: the app line asks the director to pick, a cancel says "Export cancelled — nothing saved" (never a success),
 * and a window left open ends the AD's wait with a plain "still waiting" line.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const lines: string[] = [];
vi.mock('@/stores/ad-conversation-store', () => ({
    useADConversationStore: { getState: () => ({ addTurn: (t: { step?: string; appLine?: boolean }) => { if (t.appLine && t.step) lines.push(t.step); } }) },
}));
const H = vi.hoisted(() => ({ finish: null as null | ((r: unknown) => void) }));
vi.mock('@/lib/storytown-project', () => ({
    exportProjectFile: (hooks: { onPicker?: (s: 'open' | 'closed') => void }) => new Promise((resolve) => {
        hooks.onPicker?.('open');
        H.finish = (r) => { hooks.onPicker?.('closed'); resolve(r); };
    }),
}));

import { exportProject, PICK_LINE, PICK_NUDGE_LINE, CANCEL_LINE, PICK_GIVE_UP_MS } from '@/lib/assistant-director/ad-export-tools';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('exportProject · the save window', () => {
    beforeEach(() => { lines.length = 0; H.finish = null; });
    afterEach(() => vi.useRealTimers());

    it('picker open → the director is asked to pick; AbortError (cancel) → "cancelled", never a success', async () => {
        const run = exportProject.run({});
        await flush(); await flush();
        expect(lines).toEqual([PICK_LINE]);
        H.finish!({ fileName: 'Maya.storytown', sizeBytes: null, via: 'cancelled' });
        const r = await run;
        expect(r.ok).toBe(false);
        expect(r.say).toBe(CANCEL_LINE);
        expect(r.message).not.toMatch(/^Exported/);
        expect(lines).toEqual([PICK_LINE, CANCEL_LINE]);
    });

    it('a window left open does not hold the AD forever: nudge, then "still waiting"; the late save is still said', async () => {
        vi.useFakeTimers();
        const run = exportProject.run({});
        await vi.advanceTimersByTimeAsync(PICK_GIVE_UP_MS + 10);
        const r = await run;
        expect(lines).toEqual([PICK_LINE, PICK_NUDGE_LINE]);
        expect(r.ok).toBe(false);
        expect(r.say).toMatch(/Still waiting for you to pick a place/);
        H.finish!({ fileName: 'Maya.storytown', sizeBytes: 2048, via: 'save-window' });
        await vi.advanceTimersByTimeAsync(10);
        expect(lines.at(-1)).toMatch(/^Exported Maya\.storytown \(2\.0 KB\), saved where you chose/);
    });
});
