/* t_6e479fe5: the chosen AD personality directs — its style, its first question, and the
   director's answers go into the scene.
   - Each preset carries a directingStyle id that resolves against the engine's own
     DIRECTING_STYLE_IDS (beat-extractor.ts) — never a private, drifting copy.
   - Picking a preset in Settings sets that style through the SAME setter the shot list's
     "Directing:" pick uses (pipeline-ui-store.setPreferredDirectingStyle) — one action, two doors.
   - The AD prompt tells the model to lead with its persona's ALWAYS question (with its own
     guess), then the scene's turn question (with its own guess), and that either is free to skip.
   - setSceneTurn's optional `answer` writes the scene's dramaticPurpose (updateScene) in the
     SAME call, read back — never a silent write.
   - Attitude is never a gate: no code in the executor/tool/change-check layer branches on the
     director's personalityNotes text to refuse or stop an action. */

import 'fake-indexeddb/auto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, deleteProject: async () => {},
        listProjectIds: async () => [], listProjects: async () => [],
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { createProject, createScene, type Project } from '@/lib/schema';
import { DIRECTING_STYLE_IDS } from '@/lib/beat-extractor';
import {
    AD_PERSONA_PRESETS, getADPersonaPreset, applyADPersonaPreset, directingStyleLabel,
} from '@/lib/assistant-director/ad-persona-presets';
import { AD_VOICE, buildADPersona } from '@/lib/assistant-director/ad-persona';
import { everyHouseRule } from '@/lib/assistant-director/ad-persona-operations';
// AD-S2: the old single persona text = the voice + every house rule (every department open).
const AD_PERSONA_BASE = AD_VOICE + '\n\n' + everyHouseRule();
import { AD_COVERAGE_TOOLS } from '@/lib/assistant-director/ad-coverage-tools';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import * as actions from '@/components/coverage/coverage-actions';

const tool = (key: string) => {
    const t = AD_COVERAGE_TOOLS.find((x) => x.key === key);
    if (!t) throw new Error(`no AD tool ${key}`);
    return t;
};

describe('each preset\'s directingStyle resolves against the engine\'s own ids', () => {
    it('every preset names a style the engine actually has (beat-extractor DIRECTING_STYLE_IDS)', () => {
        for (const p of AD_PERSONA_PRESETS) {
            expect(DIRECTING_STYLE_IDS, `${p.id} → "${p.directingStyle}"`).toContain(p.directingStyle);
        }
    });
    it('the four named directors map as the plan decided (Walt classical, Pyotr soviet-montage, Dani classical-comedy, Margaux french-new-wave)', () => {
        expect(getADPersonaPreset('walt')?.directingStyle).toBe('classical');
        expect(getADPersonaPreset('pyotr')?.directingStyle).toBe('soviet-montage');
        expect(getADPersonaPreset('dani')?.directingStyle).toBe('classical-comedy');
        expect(getADPersonaPreset('margaux')?.directingStyle).toBe('french-new-wave');
    });
    it('directingStyleLabel reads plain words, no second label table', () => {
        expect(directingStyleLabel('classical')).toBe('Classical');
        expect(directingStyleLabel('classical-comedy')).toBe('Classical Comedy');
        expect(directingStyleLabel('soviet-montage')).toBe('Soviet Montage');
        expect(directingStyleLabel('french-new-wave')).toBe('French New Wave');
    });
});

describe('applyADPersonaPreset: the Settings pick sets the SAME directing-style field the shot list uses', () => {
    beforeEach(() => {
        useADSettingsStore.getState().reset();
        usePipelineUIStore.setState({ preferredDirectingStyle: 'classical' } as never);
    });

    it('picking Pyotr sets personality, name, presentation, voice AND preferredDirectingStyle = soviet-montage', () => {
        const applied = applyADPersonaPreset('pyotr');
        expect(applied?.id).toBe('pyotr');
        const s = useADSettingsStore.getState();
        expect(s.name).toBe('Pyotr');
        expect(s.presentation).toBe('man');
        expect(s.personalityNotes).toBe(getADPersonaPreset('pyotr')!.notes);
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('soviet-montage');
    });

    it('picking Margaux afterward overwrites the pick to french-new-wave (last Settings pick wins)', () => {
        applyADPersonaPreset('walt');
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('classical');
        applyADPersonaPreset('margaux');
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('french-new-wave');
    });

    it('an unknown preset id changes nothing and returns undefined', () => {
        usePipelineUIStore.setState({ preferredDirectingStyle: 'classical' } as never);
        expect(applyADPersonaPreset('nope')).toBeUndefined();
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('classical');
    });
});

describe('the AD prompt: the persona\'s ALWAYS question leads, with its own guess, and either question is free to skip', () => {
    it('the shared base carries the directing-a-scene workflow: skip wording, setSceneTurn, dramaticPurpose, coverScene', () => {
        expect(AD_PERSONA_BASE).toMatch(/skip/i);
        expect(AD_PERSONA_BASE).toContain('setSceneTurn');
        expect(AD_PERSONA_BASE).toContain('dramaticPurpose');
        expect(AD_PERSONA_BASE).toContain('coverScene');
        expect(AD_PERSONA_BASE).toMatch(/Where does it turn\?/);
        // "What would Margaux do?" never touches the director's own Settings pick.
        expect(AD_PERSONA_BASE).toMatch(/never a change to the director's own Settings pick/);
    });

    it('a built persona still carries its own preset\'s ALWAYS question alongside the shared skip wording', () => {
        for (const id of ['pyotr', 'walt', 'dani', 'margaux']) {
            const preset = getADPersonaPreset(id)!;
            const prompt = buildADPersona({ name: preset.suggestedName, voiceNotes: preset.notes, page: 'coverage' });
            expect(prompt).toMatch(/ALWAYS/);
            expect(prompt).toMatch(/skip/i);
        }
    });
});

describe('setSceneTurn: an optional answer writes the scene\'s dramaticPurpose in the SAME call', () => {
    const MAYA_SCENE: ScreenplayLine[] = [
        { id: 'h1', type: 'scene-heading', text: 'INT. ROSIE\'S DINER - DAY' } as ScreenplayLine,
        { id: 'a5', type: 'action', text: 'MAYA stands holding a cup of coffee.' } as ScreenplayLine,
        { id: 'c1', type: 'character', text: 'SAL' } as ScreenplayLine,
        { id: 'd1', type: 'dialogue', text: 'You waiting on someone, hon?' } as ScreenplayLine,
        { id: 'c2', type: 'character', text: 'MAYA' } as ScreenplayLine,
        { id: 'd2', type: 'dialogue', text: 'Not anymore.' } as ScreenplayLine,
    ];
    const TURN = 'd2';

    function fixture(): Project {
        const p = createProject('Maya');
        p.id = 'proj-maya';
        const s1 = createScene('INT. ROSIE\'S DINER - DAY', 0); s1.id = 'sc1';
        s1.characterIds = ['sal', 'maya'];
        p.scenes = [s1];
        p.bibleEntities = [
            { id: 'sal', name: 'Sal', type: 'character' },
            { id: 'maya', name: 'Maya', type: 'character' },
        ] as never;
        p.shotRows = [];
        return p;
    }

    beforeEach(() => {
        useProjectStore.setState({ project: fixture() });
        useScreenplayStore.setState({
            document: { version: 1, conceptId: 0, title: 'Maya', lines: MAYA_SCENE, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
            isHydrated: true,
        });
    });

    it('no answer: behaves exactly as before (message unchanged, dramaticPurpose untouched)', async () => {
        const r = await tool('setSceneTurn').run({ scene: '1', line: TURN });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('The scene turns on "Not anymore.".');
        expect(useProjectStore.getState().project!.scenes[0].dramaticPurpose).toBeUndefined();
    });

    it('with an answer: saves the turn AND writes the scene\'s dramaticPurpose, read back', async () => {
        const r = await tool('setSceneTurn').run({ scene: '1', line: TURN, answer: 'Maya decides she is done waiting.' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('The scene turns on "Not anymore.". Its dramatic purpose: "Maya decides she is done waiting.".');
        expect(useProjectStore.getState().project!.scenes[0].dramaticPurpose).toBe('Maya decides she is done waiting.');
        expect((r.data as { dramaticPurpose?: string }).dramaticPurpose).toBe('Maya decides she is done waiting.');
    });

    it('clearing the turn still saves an answer when one is given', async () => {
        actions.setSceneTurn('sc1', TURN);
        const r = await tool('setSceneTurn').run({ scene: '1', line: 'none', answer: 'Stakes: she walks away for good.' });
        expect(r.ok).toBe(true);
        expect(r.message).toBe('The scene has no turn now. Its dramatic purpose: "Stakes: she walks away for good.".');
        expect(useProjectStore.getState().project!.scenes[0].dramaticPurpose).toBe('Stakes: she walks away for good.');
    });
});

describe('attitude is never a gate (t_6e479fe5 build rule #4)', () => {
    const DIR = 'src/lib/assistant-director';
    // Files allowed to know personalityNotes exist: the persona layer that BUILDS the prompt text
    // from them, and the recorder that logs a byte count for the experience record. Neither of
    // those ever branches on the WORDS to refuse or stop an action.
    const ALLOWED = new Set(['ad-persona.ts', 'ad-persona-presets.ts', 'ad-record-host.ts']);

    it('no tool/executor/change-check file reads personalityNotes or voiceNotes to gate an action', () => {
        const files = readdirSync(DIR, { withFileTypes: true })
            .filter((f) => f.isFile() && f.name.endsWith('.ts') && !ALLOWED.has(f.name))
            .map((f) => join(DIR, f.name));
        const hits = files.flatMap((f) => {
            const src = readFileSync(f, 'utf8');
            return /personalityNotes|voiceNotes/.test(src) ? [f] : [];
        });
        expect(hits, `files referencing persona text outside the prompt-building layer: ${hits.join(', ')}`).toEqual([]);
    });
});
