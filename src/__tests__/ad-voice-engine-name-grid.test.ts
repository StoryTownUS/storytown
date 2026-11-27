/**
 * GRID 6: the AD's speak tool must tell a voice ENGINE from a voice using THE one model list
 * (`MENU_MODELS` from `@/lib/menu-models`, the list the shot Sound menus and listModels read) —
 * not the old research list (`capability-map.data`). A grid-only voice engine passed as `voiceId`
 * used to go to the maker AS A VOICE → 422, nothing made.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MENU_MODELS } from '@/lib/menu-models';
import { CAPABILITY_MAP as OLD_LIST } from '@/lib/capability-map.data';
import { isVoiceEngineName } from '@/lib/assistant-director/ad-muybridge-tools';

const isVoice = (m: { jobs: ReadonlyArray<{ job: string }> }) => m.jobs.some((j) => j.job === 'text-to-speech');

describe('AD speak tool: voice engine names come from the one model list', () => {
    const gridVoices = MENU_MODELS.filter(isVoice);
    const oldNames = new Set(OLD_LIST.filter(isVoice).flatMap((m) => [m.name.toLowerCase(), m.manifestId.toLowerCase()]));
    const gridOnly = gridVoices.filter((m) => !oldNames.has(m.name.toLowerCase()) && !oldNames.has(m.manifestId.toLowerCase()));

    it('the grid has voice engines', () => {
        expect(gridVoices.length).toBeGreaterThan(0);
    });

    it('a grid-only voice engine (or, if none, every grid voice engine) is recognised with the list the tool uses', () => {
        const names = gridOnly.length ? gridOnly.map((m) => m.name) : gridVoices.map((m) => m.name);
        for (const name of names) expect(isVoiceEngineName(name, MENU_MODELS), name).toBe(true);
    });

    it('every grid voice engine name and id is recognised', () => {
        for (const m of gridVoices) {
            expect(isVoiceEngineName(m.name, MENU_MODELS), m.name).toBe(true);
            expect(isVoiceEngineName(m.manifestId, MENU_MODELS), m.manifestId).toBe(true);
        }
    });

    it('a real voice name is still a voice', () => {
        expect(isVoiceEngineName('Rachel', MENU_MODELS)).toBe(false);
    });

    it('the speak tool reads @/lib/menu-models, not the old research list as its first choice', () => {
        const src = readFileSync(join(process.cwd(), 'src/lib/assistant-director/ad-tools.ts'), 'utf8');
        const at = src.indexOf('isVoiceEngineName(voiceId');
        const block = src.slice(Math.max(0, at - 1500), at);
        expect(block).toContain("import('@/lib/menu-models')");
    });
});
