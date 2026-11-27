/* ═══════════════════════════════════════════════════════════════
   Sound on the canvas — ONE ACTION, ONE FUNCTION (the owner's #1 rule, headdev
   2026-10-24). "Send to Canvas" / "Add on new track / Replace" must reach the
   SAME handle doors from EVERY caller (clip menu, Bin/import, canvas card menu,
   shot card "Export audio", and the AD tool). No AD-only copy, no second
   implementation. Fails loudly if a copy reappears.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

describe('sound cards — one function, many doors', () => {
    it('the AD tools go through the handle doors (not a copy)', () => {
        const ad = read('lib/assistant-director/ad-muybridge-tools.ts');
        expect(ad).toContain('getSoundClipSender');       // AD "send a sound" → the clip sender door
        expect(ad).toContain('getSoundTimelinePlacer');   // AD "bring it back"  → the placer door
        expect(ad).toContain('readSoundCard');
        // The AD must NOT place a card or call the editor store itself.
        expect(ad).not.toMatch(/registerSoundCardPlacer|insertAssetsToTimeline/);
    });

    it('the AD tools are registered in AD_TOOLS', () => {
        const tools = read('lib/assistant-director/ad-tools.ts');
        expect(tools).toContain('sendSoundToCanvas');
        expect(tools).toContain('bringSoundToTimeline');
    });

    it('the timeline clip menu calls the handle door, never a raw window global', () => {
        const menu = read('components/vpb/ltx/StoryTownMenuItems.tsx');
        expect(menu).toContain('getSoundClipSender');
        expect(menu).not.toMatch(/__stSendSoundClip/);
        expect(menu).toContain('Send to Canvas');
    });

    it('the shot card menu exposes "Export audio" through a door', () => {
        const menu = read('components/vpb/GraphContextMenu.tsx');
        expect(menu).toContain('onExportAudio');
        expect(menu).toContain('Export audio');
    });

    it('the canvas owns the ONE placer/menu/reader registration', () => {
        const graph = read('components/vpb/MuybridgeNodeGraph.tsx');
        expect(graph).toContain('registerSoundCardPlacer');
        expect(graph).toContain('registerSoundCardMenuHandler');
        expect(graph).toContain('registerSoundCardReader');
    });

    it('the LTX bridge owns the timeline-side doors', () => {
        const bridge = read('components/vpb/ltx/MuybridgeCanvasBridge.tsx');
        expect(bridge).toContain('registerSoundClipSender');
        expect(bridge).toContain('registerSoundTimelinePlacer');
        expect(bridge).toContain('registerShotAudioExporter');
    });

    it('the sound card is a real node in the canvas (type registered)', () => {
        const graph = read('components/vpb/canvas-node-types.ts');   // the registry (ONE CARD moved it out of the graph)
        expect(graph).toContain('soundNode: MuybridgeSoundNode');
    });
});
