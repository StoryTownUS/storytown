// @vitest-environment jsdom
/* AD-F3 · the welcome on EVERY new empty project. The welcome is decided by the PROJECT being empty, not by
   the auto-open history: `suppressAutoOpen` (tripped the first time the director ever closed the AD) no longer
   hides it. Both doors that switch a project (header Project menu + the AD's createProject / openProject) go
   through lib/project-open, which opens the AD in the welcome posture on an empty project. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = vi.hoisted(() => ({ listProjects: vi.fn(), saveProject: vi.fn(async () => {}) }));
vi.mock('@/lib/repository', async (orig) => ({ ...(await orig<object>()), getRepository: () => repo }));

import { openProjectFromMenu, startNewProject } from '@/lib/project-open';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore, isProjectEmptyForWelcome } from '@/stores/ad-conversation-store';
import { adWelcomeShows, isProjectEmptyForWelcome as fromWelcome } from '@/components/assistant-director/ad-welcome';

const ROOT = join(__dirname, '..', '..');
const providerSrc = readFileSync(join(ROOT, 'src/components/open-thought/OpenThoughtProvider.tsx'), 'utf8');

/** The director closed the AD once, long ago (live localStorage: suppressAutoOpen true). */
function closedOnceBefore() {
    useADConversationStore.setState({ suppressAutoOpen: true, overlayOpen: false, overlayMode: 'converse', welcomedProjectId: null });
}
const shows = (hasBrain: boolean) => {
    const c = useADConversationStore.getState();
    return c.overlayOpen && adWelcomeShows({ hasBrain, overlayMode: c.overlayMode, projectEmpty: isProjectEmptyForWelcome(useProjectStore.getState().project) });
};

beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) })) as unknown as typeof fetch;
    useProjectStore.getState().newProject('Current Film');
    closedOnceBefore();
});

describe('AD-F3 · welcomeEmptyProject (the one decision)', () => {
    it('suppressAutoOpen true + an empty project → the AD opens in the welcome posture', () => {
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p1', concepts: [], scenes: [] })).toBe(true);
        const c = useADConversationStore.getState();
        expect([c.overlayOpen, c.overlayMode]).toEqual([true, 'doors']);
        expect(c.suppressAutoOpen).toBe(true); // the old flag is untouched: it still keeps busy projects quiet
    });

    it('a non-empty project → nothing opens (suppressAutoOpen still keeps it quiet)', () => {
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p2', concepts: [], scenes: [{}] })).toBe(false);
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p3', concepts: [{}], scenes: [] })).toBe(false);
        expect(useADConversationStore.getState().overlayOpen).toBe(false);
    });

    it('once per project per session: after the director typed (chat posture) it is not forced back', () => {
        const s = useADConversationStore.getState();
        s.welcomeEmptyProject({ id: 'p1', concepts: [], scenes: [] });
        s.setOverlayMode('converse');
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p1', concepts: [], scenes: [] })).toBe(false);
        expect(useADConversationStore.getState().overlayMode).toBe('converse');
        // a DIFFERENT empty project gets its own welcome
        expect(useADConversationStore.getState().welcomeEmptyProject({ id: 'p4', concepts: [], scenes: [] })).toBe(true);
    });

    it('the marker is NOT saved, so a reload on an empty project shows the welcome again', () => {
        useADConversationStore.getState().welcomeEmptyProject({ id: 'p1', concepts: [], scenes: [] });
        const saved = JSON.stringify(useADConversationStore.persist.getOptions().partialize!(useADConversationStore.getState()));
        expect(saved).not.toContain('welcomedProjectId');
    });

    it('no project id → nothing', () => {
        expect(useADConversationStore.getState().welcomeEmptyProject(null)).toBe(false);
    });

    it('ONE empty test: ad-welcome re-exports the store\'s', () => {
        expect(fromWelcome).toBe(isProjectEmptyForWelcome);
    });
});

describe('AD-F3 · the welcome after a project switch (lib/project-open, both doors)', () => {
    it('startNewProject (Project menu → New, AD createProject) → the welcome shows, even after the AD was closed once', async () => {
        await startNewProject('Star2 Test');
        const c = useADConversationStore.getState();
        expect([c.overlayOpen, c.overlayMode]).toEqual([true, 'doors']);
        expect(shows(true)).toBe(true);
    });

    it('no AI key → the key message wins (the welcome view does not show), the AD is still open', async () => {
        await startNewProject('Star2 Test');
        expect(useADConversationStore.getState().overlayOpen).toBe(true);
        expect(shows(false)).toBe(false);
    });

    it('openProjectFromMenu of an EMPTY project → open, welcome posture', async () => {
        vi.spyOn(useProjectStore.getState(), 'loadProjectByIdAsync').mockImplementation(async () => {
            useProjectStore.getState().newProject('Blank Reel');
            return true;
        });
        await openProjectFromMenu({ name: 'Blank Reel', folderName: 'p-blank', modifiedAt: '', source: 'idb' });
        const c = useADConversationStore.getState();
        expect([c.overlayOpen, c.overlayMode]).toEqual([true, 'doors']);
    });

    it('openProjectFromMenu of a project WITH work → stays closed (no pop-up on busy projects)', async () => {
        vi.spyOn(useProjectStore.getState(), 'loadProjectByIdAsync').mockImplementation(async () => {
            useProjectStore.getState().newProject('Lighthouse');
            const p = useProjectStore.getState().project!;
            useProjectStore.setState({ project: { ...p, scenes: [{ id: 's1' } as never] } });
            return true;
        });
        await openProjectFromMenu({ name: 'Lighthouse', folderName: 'p-light', modifiedAt: '', source: 'idb' });
        expect(useADConversationStore.getState().overlayOpen).toBe(false);
    });

    it('a FAILED open never welcomes (the old project is back, untouched)', async () => {
        const before = useProjectStore.getState().project!;
        vi.spyOn(useProjectStore.getState(), 'loadProjectByIdAsync').mockImplementation(async (id: string) => {
            if (id === before.id) { useProjectStore.setState({ project: before }); return true; }
            return false;
        });
        await expect(openProjectFromMenu({ name: 'Lost', folderName: 'p-lost', modifiedAt: '', source: 'idb' })).rejects.toThrow();
        expect(useADConversationStore.getState().overlayOpen).toBe(false);
    });
});

describe('AD-F3 · reload (the provider)', () => {
    it('the auto-open no longer reads suppressAutoOpen for an empty project: it calls the same welcomeEmptyProject', () => {
        expect(providerSrc).toContain('welcomeEmptyProject(');
        expect(providerSrc).not.toMatch(/!hasContent && !suppressed/);
    });
});
