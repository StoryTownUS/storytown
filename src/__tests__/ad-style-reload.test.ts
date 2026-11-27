/* t_0d499d29: the picked AD's directing style survives a reload.
   Bug (Maya Test): Settings had Margaux picked (storytown-ad-settings personalityNotes = Margaux's preset notes),
   but after a reload pipeline-ui-store.preferredDirectingStyle was back to 'classical' (that store is not persisted,
   and a loaded project's wizardState always carries 'classical'). So "Cover this scene" and the shot list's
   "Directing:" pick said Classical while Margaux was the AD.
   One source of truth: the AD's personalityNotes. activePersonaDirectingStyle() reads the style off the preset whose
   notes match; custom notes = no preset style. */

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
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
import {
    getADPersonaPreset, activePersonaDirectingStyle, syncPersonaDirectingStyle,
} from '@/lib/assistant-director/ad-persona-presets';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import * as actions from '@/components/coverage/coverage-actions';

const L = (id: string, type: ScreenplayLine['type'], text: string): ScreenplayLine => ({ id, type, text });
const SCENE: ScreenplayLine[] = [
    L('h1', 'scene-heading', 'INT. ROSIE\'S DINER - DAY'),
    L('a1', 'action', 'MAYA (30s) stands in the middle of the diner, holding a cup of coffee.'),
    L('c1', 'character', 'SAL'),
    L('d1', 'dialogue', 'You waiting on someone, hon?'),
    L('c2', 'character', 'MAYA'),
    L('d2', 'dialogue', 'Not anymore.'),
    L('a2', 'action', 'Maya walks to the empty booth by the window.'),
];

function fixture(): Project {
    const p = createProject('Maya');
    p.id = 'proj-maya';
    const s1 = createScene('INT. ROSIE\'S DINER - DAY', 0); s1.id = 'sc1';
    s1.characterIds = ['maya', 'sal'];
    p.scenes = [s1];
    p.bibleEntities = [{ id: 'maya', name: 'MAYA', type: 'character' }, { id: 'sal', name: 'SAL', type: 'character' }] as never;
    p.shotRows = [];
    return p;
}

const margauxNotes = () => getADPersonaPreset('margaux')!.notes;

beforeEach(() => {
    useADSettingsStore.getState().reset();
    usePipelineUIStore.setState({ preferredDirectingStyle: 'classical' } as never);
    useProjectStore.setState({ project: fixture() });
    useScreenplayStore.setState({
        document: { version: 1, conceptId: 0, title: 'Maya', lines: SCENE, lastModifiedAt: 0, hasUserEdits: true, source: 'manual' } as never,
        isHydrated: true,
    });
});

describe('activePersonaDirectingStyle: the picked preset\'s style, read off the AD settings notes', () => {
    it('Margaux notes → french-new-wave; custom notes → null; empty → null', () => {
        useADSettingsStore.getState().setPersonalityNotes(margauxNotes(), null);
        expect(activePersonaDirectingStyle()).toBe('french-new-wave');
        useADSettingsStore.getState().setPersonalityNotes('Be kind and brief.', null);
        expect(activePersonaDirectingStyle()).toBeNull();
        useADSettingsStore.getState().setPersonalityNotes('', null);
        expect(activePersonaDirectingStyle()).toBeNull();
    });
});

describe('coverScene default style: picked AD first, then the shot list\'s pick', () => {
    it('Margaux in Settings + preferredDirectingStyle "classical" (after reload) → covers in french-new-wave', () => {
        useADSettingsStore.getState().setPersonalityNotes(margauxNotes(), null);
        const out = actions.coverScene('sc1');
        expect(out.style).toBe('french-new-wave');
    });
    it('custom notes → falls back to preferredDirectingStyle', () => {
        useADSettingsStore.getState().setPersonalityNotes('My own director, no preset.', null);
        usePipelineUIStore.setState({ preferredDirectingStyle: 'soviet-montage' } as never);
        expect(actions.coverScene('sc1').style).toBe('soviet-montage');
    });
    it('an explicit style still wins ("What would Pyotr do?")', () => {
        useADSettingsStore.getState().setPersonalityNotes(margauxNotes(), null);
        expect(actions.coverScene('sc1', { style: 'classical-comedy' }).style).toBe('classical-comedy');
    });
});

describe('startup / project-load sync sets the pipeline style from the picked AD', () => {
    it('Margaux picked → pipeline style becomes french-new-wave; custom notes → left alone', () => {
        useADSettingsStore.getState().setPersonalityNotes(margauxNotes(), null);
        expect(syncPersonaDirectingStyle()).toBe('french-new-wave');
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('french-new-wave');

        useADSettingsStore.getState().setPersonalityNotes('custom', null);
        usePipelineUIStore.setState({ preferredDirectingStyle: 'classical-comedy' } as never);
        expect(syncPersonaDirectingStyle()).toBeNull();
        expect(usePipelineUIStore.getState().preferredDirectingStyle).toBe('classical-comedy');
    });
    it('the app wires the sync at start (Providers) and every project load lets the picked AD win', () => {
        const root = join(__dirname, '..');
        const providers = readFileSync(join(root, 'app/Providers.tsx'), 'utf8');
        expect(providers).toMatch(/syncPersonaDirectingStyle/);
        expect(providers).toMatch(/onFinishHydration/);
        for (const f of ['app/page.tsx', 'components/AppHeader.tsx', 'components/ScreenplayEditor.tsx', 'components/pipeline/GeneratePage.tsx']) {
            const src = readFileSync(join(root, f), 'utf8');
            const sets = src.split('\n').filter((l) => /setPreferredDirectingStyle\((ws|loaded)\b/.test(l) || /setPreferredDirectingStyle\(\s*loaded\./.test(l));
            expect(sets, `${f} still restores the saved style without asking the picked AD first`).toEqual([]);
            expect(src, f).toMatch(/activePersonaDirectingStyle\(\)/);
        }
    });
});
