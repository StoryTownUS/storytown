/* ═══════════════════════════════════════════════════════════════
   t_f326192d — the AD's cable door (Alejandro's #1 rule).

   The AD must be able to do EVERYTHING this job adds, through the SAME function
   the user's drag calls. The user's drag lands on `resolveConnectionMeaning`
   (components/vpb/muybridge-connect); the AD's `connectNodes` tool lands on the
   canvas's registered connector — which calls the SAME rule and makes the SAME
   edge. No AD-only copy of the meaning.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { registerCanvasConnector, getCanvasConnector, type CanvasConnectResult } from '@/components/vpb/ltx/muybridge-handle';

describe('connectNodes (AD tool) — ONE rule, no AD-only copy', () => {
    beforeEach(() => { vi.resetModules(); registerCanvasConnector(null); });

    it('is not silent when Muybridge is closed — a loud plain sentence', async () => {
        const { connectNodes } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = connectNodes.run({ sourceNodeId: 'a', targetNodeId: 'b' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/Muybridge is not open/i);
    });

    it('refuses when an endpoint is missing, naming both', async () => {
        const { connectNodes } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = connectNodes.run({ sourceNodeId: '', targetNodeId: '' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/sourceNodeId and targetNodeId/);
    });

    it('passes the two node ids to the canvas connector and reports the meaning', async () => {
        const seen: Array<[string, string]> = [];
        registerCanvasConnector((s, t): CanvasConnectResult => {
            seen.push([s, t]);
            return { ok: true, message: 'Connected them with a picture cable (blue).', meaning: 'picture' };
        });
        const { connectNodes } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = connectNodes.run({ sourceNodeId: 'pic-1', targetNodeId: 'segment-sA' });
        expect(r.ok).toBe(true);
        expect(seen).toEqual([['pic-1', 'segment-sA']]);
        expect(String(r.message)).toMatch(/picture cable \(blue\)/);
        expect((r.data as { meaning?: string }).meaning).toBe('picture');
    });

    it('repeats the canvas refusal sentence verbatim (never invents its own)', async () => {
        registerCanvasConnector((): CanvasConnectResult => ({ ok: false, message: 'A picture takes no cables — pictures only feed shots.' }));
        const { connectNodes } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = connectNodes.run({ sourceNodeId: 'snd-1', targetNodeId: 'pic-1' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toBe('A picture takes no cables — pictures only feed shots.');
    });

    it('a throwing door is reported LOUDLY, never swallowed', async () => {
        registerCanvasConnector((): CanvasConnectResult => { throw new Error('boom'); });
        const { connectNodes } = await import('@/lib/assistant-director/ad-muybridge-tools');
        const r = connectNodes.run({ sourceNodeId: 'a', targetNodeId: 'b' });
        expect(r.ok).toBe(false);
        expect(String(r.message)).toMatch(/boom/);
    });

    it('the door is reachable (getCanvasConnector returns what was registered)', () => {
        const fn = (): CanvasConnectResult => ({ ok: true, message: 'x' });
        registerCanvasConnector(fn);
        expect(getCanvasConnector()).toBe(fn);
        registerCanvasConnector(null);
        expect(getCanvasConnector()).toBeNull();
    });
});
