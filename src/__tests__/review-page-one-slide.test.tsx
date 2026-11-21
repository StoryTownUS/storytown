/* Speed card (t_9e393d67): ReviewPage drew ALL five slides at once (Story, Shot List, Bible, Storyboard, Muybridge)
   inside a translateX carousel — on /muybridge 6,528 DOM nodes where Muybridge itself is ~2,300, and the hidden
   Bible + Shot List re-rendered on every store write. Now only the page you're on is mounted; the other slides are
   empty boxes of the same size (the track layout stays). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { prerenderToNodeStream } from 'react-dom/static';

const { nav, stub, state } = vi.hoisted(() => {
    const concept = { id: 1, title: 'Klotho', screenplay: 'INT. ROOM - DAY\n\nShe waits.', scenes: [], shots: [] };
    return {
        nav: { pathname: '/bible', tab: null as string | null },
        stub: (name: string) => ({ default: (p: { isActive?: boolean }) => <i data-page={name} data-active={String(p.isActive)} /> }),
        state: {
            project: {
                platform: '16:9', scenes: [{ id: 'sc1', heading: 'INT. ROOM - DAY' }], shotRows: [{ id: 'r1' }], concepts: [concept],
                selectedConceptId: 1, name: 'Klotho',
            },
            selectedConcept: () => concept,
            updateShotRow: () => {}, updateConcept: () => {}, updateProjectMeta: () => {},
        },
    };
});
vi.mock('next/navigation', () => ({
    usePathname: () => nav.pathname,
    useSearchParams: () => ({ get: (k: string) => (k === 'tab' ? nav.tab : null) }),
    useRouter: () => ({ push: () => {} }),
}));
vi.mock('next/dynamic', () => ({
    default: (loader: () => Promise<unknown>) => {
        const s = String(loader);
        const name = s.includes('LtxEditorMount') ? 'muybridge-shell' : 'muybridge-canvas';
        return (p: { centerContent?: React.ReactNode }) => <i data-page={name}>{p.centerContent}</i>;
    },
}));
vi.mock('@/components/StoryDevelopment', () => stub('story'));
vi.mock('@/components/bible/BibleStudio', () => stub('bible'));
vi.mock('@/components/VisualPromptBuilder', () => stub('storyboard'));
vi.mock('@/components/ShotListPanel', () => stub('shotlist'));
vi.mock('@/components/VisionCheckModal', () => stub('vision'));
vi.mock('@/components/ErrorBoundary', () => ({ default: (p: { children: React.ReactNode }) => <>{p.children}</> }));
vi.mock('@/hooks/use-navigation', () => ({ useNavigation: () => ({ navigateToStep: () => {}, navigateTo: () => {} }) }));
vi.mock('@/hooks/use-concept-pipeline', () => ({ useConceptPipeline: () => ({ handleSelectConcept: () => {} }), generateShotList: async () => {} }));
vi.mock('@/hooks/use-import-actions', () => ({
    useImportActions: () => ({ phase: 'idle', progress: { shotsTotal: 0, shotsCompleted: 0 }, importScreenplay: () => {}, confirmImport: () => {}, reset: () => {} }),
}));
vi.mock('@/hooks/use-project-bridge', () => ({
    useProjectBridge: () => ({ approvedShots: [], playableShots: [], allApproved: false, allHaveImages: false, handleShotListChange: () => {}, projectDerivedShots: [] }),
}));
vi.mock('@/lib/ensure-story-concept', () => ({ ensureStoryConcept: () => {}, hasWorkWithoutStory: () => false, dropBlankBibleCard: () => {}, storyBibleConcept: (c: unknown, n?: string) => c ?? { title: n ?? '', scenes: [] } }));
vi.mock('@/lib/assistant-director/ad-bible-tools', () => ({ isStoryCard: () => false }));
vi.mock('@/stores/project-store', () => {
    const useProjectStore = (sel: (s: typeof state) => unknown) => sel(state);
    useProjectStore.getState = () => state;
    return { useProjectStore };
});

import ReviewPage from '@/components/pipeline/ReviewPage';

async function html(pathname: string, tab: string | null = null): Promise<string> {
    nav.pathname = pathname; nav.tab = tab;
    const { prelude } = await prerenderToNodeStream(<ReviewPage />);   // waits for the lazy parts to load
    let out = '';
    for await (const chunk of prelude as unknown as AsyncIterable<Uint8Array>) out += new TextDecoder().decode(chunk);
    return out;
}
const pages = (h: string) => [...h.matchAll(/data-page="([^"]+)"/g)].map((m) => m[1]);
const slides = (h: string) => h.match(/class="generate-slide[ "]/g)?.length ?? 0;

describe('ReviewPage draws only the page you are on', () => {
    beforeEach(() => { nav.tab = null; });
    it('/bible → only the Bible (no Story, no hidden Shot List, no Storyboard)', async () => {
        const h = await html('/bible');
        expect(pages(h)).toEqual(['bible']);
        expect(slides(h)).toBe(5);                                   // the track keeps its five boxes
        expect(h).toContain('translateX(-200%)');
    });
    it('/storyboard → only the Storyboard', async () => {
        expect(pages(await html('/storyboard'))).toEqual(['storyboard']);
    });
    it('/muybridge → only Muybridge (no hidden Storyboard: pictures come from useShotPictureStates)', async () => {
        const h = await html('/muybridge');
        expect(pages(h)).toEqual(['muybridge-shell', 'muybridge-canvas']);
        expect(h).not.toContain('data-page="storyboard"');
        expect(h).not.toContain('OutputDisplay');
    });
    it('/develop?tab=story → only the Story', async () => {
        expect(pages(await html('/develop', 'story'))).toEqual(['story']);
    });
});
