/* BRIDGE-S1c (t_8507ee99): MuybridgePanel.tsx's 4 Studio Bridge calls (capabilities,
   generate-video x2, route-voice, route-sfx) must send the user's WHOLE key bag
   (providerKeys: getProviderConfig()), never a hand-picked subset — a fal-only or
   Google-only user used to get nothing from voice ({openai,elevenlabs,minimax} only)
   or SFX ({elevenlabs,stability} only).

   MuybridgePanel.tsx is a 1800+ line component with heavy app-level deps (ProjectStore,
   Bin, LTX bridge, dozens of props) — mounting the whole tree isn't worth it for a key-
   plumbing check. SceneAudioLane / clip-ai / vpb-video-generation (same file family,
   same pattern) already have full behavioral fetch-body tests proving the real request
   carries a key outside the old hand-picked list. This test proves the SAME invariant
   for MuybridgePanel.tsx's source directly: no hand-picked providerKeys object remains
   at any of its four Studio Bridge call sites, and all four use getProviderConfig(). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(process.cwd(), 'src/components/vpb/MuybridgePanel.tsx'), 'utf8');

describe('MuybridgePanel.tsx — providerKeys sends the whole key bag (BRIDGE-S1c)', () => {
    it('never hand-picks a 6-key video/capabilities object (googleKey/falKey/klingKey/runwayKey/replicateKey/ltxDirectKey) any more', () => {
        expect(src).not.toMatch(/providerKeys:\s*\{\s*googleKey/);
    });

    it('never hand-picks the old voice-only object (openaiKey/elevenlabsKey/minimaxKey — excluded fal/Google)', () => {
        expect(src).not.toMatch(/providerKeys:\s*\{\s*openaiKey/);
    });

    it('never hand-picks the old SFX-only object (elevenlabsKey/stabilityKey — excluded fal/Google)', () => {
        expect(src).not.toMatch(/providerKeys:\s*\{\s*elevenlabsKey/);
    });

    it('/api/capabilities, /api/generate-video (x2), /api/route-voice and /api/route-sfx all now send providerKeys: getProviderConfig()', () => {
        const sites = ['/api/capabilities', '/api/generate-video', '/api/route-voice', '/api/route-sfx'];
        for (const path of sites) {
            expect(src, `${path} should still be called`).toContain(`fetch('${path}'`);
        }
        // 5 call sites total (capabilities, 2x generate-video, route-voice, route-sfx)
        const hits = src.match(/providerKeys:\s*getProviderConfig\(\)/g) ?? [];
        expect(hits.length).toBeGreaterThanOrEqual(5);
    });
});
