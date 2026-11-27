/* The outside door (MCP-ready, not advertised) is DERIVED from the AD's own tools —
   one source of truth (the owner, 2026-10-15). These tests keep it that way. */

import { describe, it, expect } from 'vitest';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { outsideTools, internalTools, staleOutsideNames } from '@/lib/assistant-director/ad-outside';

describe('outside tools come from the AD tool list — never a second copy', () => {
    it('every outside tool IS an AD tool with the same name, label and description', () => {
        const out = outsideTools();
        expect(out.length).toBeGreaterThan(5);
        for (const o of out) {
            const t = getADTool(o.name);
            expect(t, o.name).toBeDefined();
            expect(o.title).toBe(t!.label);
            expect(o.description).toBe(t!.description);
        }
    });

    it('inputs mirror the AD tool params exactly (names + required)', () => {
        for (const o of outsideTools()) {
            const t = getADTool(o.name)!;
            expect(Object.keys(o.inputSchema.properties).sort()).toEqual(t.params.map((p) => p.id).sort());
            expect(o.inputSchema.required.sort()).toEqual(t.params.filter((p) => p.required).map((p) => p.id).sort());
        }
    });

    it('every tool that spends asks the director first — from outside too', () => {
        for (const o of outsideTools()) expect(o.asksFirst).toBe(getADTool(o.name)!.classification === 'costly');
        expect(outsideTools().find((o) => o.name === 'makeBiblePicture')?.asksFirst).toBe(true);
    });

    it('areas still being designed stay closed (Muybridge-style video/voice tools)', () => {
        const open = new Set(outsideTools().map((o) => o.name));
        for (const closed of ['generateVideo', 'lipsync', 'perfTransfer', 'generateVoice']) {
            if (getADTool(closed)) expect(open.has(closed), closed).toBe(false);
        }
    });

    it('the open list only names tools that exist (a renamed tool fails here, loudly)', () => {
        expect(staleOutsideNames()).toEqual([]);
    });

    // 2026-10-18 (the owner): the MCP is INTERNAL — our own training/research space, never an outside door.
    // The internal MCP shows EVERY AD tool (Muybridge included), same names/descriptions, costly ones still ask first.
    it('internal MCP = the whole AD registry, Muybridge included, costly ones still ask first', () => {
        const all = internalTools();
        // AD-T2: every AD tool EXCEPT the "more tools" door (it only opens departments inside the AD's page-scoped loop;
        // MCP already sees every tool, so the list stays exactly what it was).
        expect(all.map((o) => o.name).sort()).toEqual(AD_TOOLS.map((t) => t.key).filter((k) => k !== 'listMoreTools').sort());
        for (const k of ['readTimeline', 'importTimeline', 'makeSegment', 'listVideoEngines', 'setVideoEngine', 'changeClip']) {
            expect(all.some((o) => o.name === k), k).toBe(true);
        }
        for (const o of all) expect(o.asksFirst).toBe(getADTool(o.name)!.classification === 'costly');
    });
});
