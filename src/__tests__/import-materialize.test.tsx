/* Import makes scenes + shots (BLOCKER t_152ee0a1). A fresh screenplay import landed its lines but made NO scene and
   NO shot once the shot list was not on screen. Now ONE action (lib/materialize-scenes.ts) — the same code the shot
   list runs — is called by the importer (every door) and by Coverage on open. Idempotent; no second set. */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => { mem.set(k, String(v)); },
    removeItem: (k: string) => { mem.delete(k); },
    clear: () => mem.clear(),
    key: (i: number) => Array.from(mem.keys())[i] ?? null,
    get length() { return mem.size; },
};

vi.mock('@/lib/repository', () => {
    const saved = new Map<string, string>();
    return {
        getRepository: () => ({
            saveProject: async (p: any) => { saved.set(p.id, JSON.stringify(p)); },
            loadProject: async (id: string) => (saved.has(id) ? JSON.parse(saved.get(id)!) : null),
            listProjectIds: async () => Array.from(saved.keys()),
            deleteProject: async (id: string) => { saved.delete(id); },
            saveRestorePoint: async () => {},
            listRestorePoints: async () => [],
            deleteRestorePoint: async () => {},
            loadRestorePoint: async () => null,
        }),
    };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { materializeScenesFromScreenplay, repairScenesIfEmpty, needsMaterialize } from '@/lib/materialize-scenes';
import { importScreenplayFile } from '@/lib/screenplay-import';
import { developCommitHandler, type StructuredDocumentExtraction } from '@/lib/ai-chat/handlers/develop-commit';
import { screenplayLinesOf } from '@/lib/screenplay-record';
import { CoverageWorkspace } from '@/components/coverage/CoveragePage';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import fixture from './fixtures/klotho-oct25.json';

const KLOTHO = fixture.lines as ScreenplayLine[];
const project = () => useProjectStore.getState().project!;
const snapshot = () => ({
    scenes: project().scenes.map((s) => s.id).sort(),
    shots: project().shotRows.map((r) => `${r.id}:${r.sceneId}:${(r.sourceLineIds ?? []).join(',')}`).sort(),
});
const fountain = (lines: ScreenplayLine[]) => lines.map((l) => l.text).join('\n\n');

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
    useScreenplayStore.getState().reset?.();
});

describe('materializeScenesFromScreenplay — the shot list\'s own script read, as one action', () => {
    it('Klotho lines into an EMPTY project → its scene + shots, every shot tied to its lines', () => {
        expect(needsMaterialize(project(), KLOTHO)).toBe(true);
        const report = materializeScenesFromScreenplay(KLOTHO);
        const p = project();
        expect(p.scenes.length).toBeGreaterThanOrEqual(1);
        expect(p.scenes.map((s) => s.heading)).toContain('INT. LARGE GLORIOUS SYMPHONY HALL');
        expect(report.scenesCreated).toEqual(p.scenes.map((s) => s.id));
        expect(p.shotRows.length).toBeGreaterThan(0);
        const ids = new Set(KLOTHO.map((l) => l.id));
        // the scene's "Establish …" wide is tied to its heading, not to lines (the shot list's own rule, unchanged)
        for (const r of p.shotRows.filter((x) => !x.action.startsWith('Establish '))) {
            expect(r.sourceLineIds?.length).toBeGreaterThan(0);
            for (const id of r.sourceLineIds!) expect(ids.has(id)).toBe(true);
        }
        expect(needsMaterialize(p, KLOTHO)).toBe(false);
    });

    it('called twice → the same scenes and the same shots (ids), nothing added', () => {
        materializeScenesFromScreenplay(KLOTHO);
        const first = snapshot();
        const again = materializeScenesFromScreenplay(KLOTHO);
        expect(again.scenesCreated).toEqual([]);
        expect(again.scenesBuilt).toEqual([]);
        expect(snapshot()).toEqual(first);
        expect(repairScenesIfEmpty(KLOTHO)).toBeNull();
    });

    it('a project with Writer\'s Room shots → no second set (their words are claimed), even after a re-import', async () => {
        const WR = {
            kind: 'structured', confidence: 'structured', projectName: 'Klotho First', storyVision: 'x',
            characters: ['CONDUCTOR'], locations: ['Symphony Hall'],
            scenes: [{ heading: 'INT. LARGE GLORIOUS SYMPHONY HALL', order: 1, description: 'The concert begins.', shots: [
                { action: 'At the podium, the conductor taps his wand.', framing: 'MCU' },
                { action: 'The orchestra plays.', framing: 'WS' },
            ] }],
        } as unknown as StructuredDocumentExtraction;
        const res = await developCommitHandler({ extraction: WR, surface: 'develop' } as never);
        expect(res.ok).toBe(true);
        const lines = screenplayLinesOf(useProjectStore.getState().selectedConcept(), 'narrative') ?? [];
        const before = project().shotRows.map((r) => r.id).sort();
        expect(before).toHaveLength(2);
        materializeScenesFromScreenplay(lines);
        expect(project().shotRows.map((r) => r.id).sort()).toEqual(before);
        // the same screenplay again: every line a NEW id → re-tied, still no second set
        const reimported = lines.map((l, i) => ({ ...l, id: `re-${i}` }));
        materializeScenesFromScreenplay(reimported);
        expect(project().shotRows.map((r) => r.id).sort()).toEqual(before);
        expect(project().scenes).toHaveLength(1);
    });
});

describe('importScreenplayFile — every door arrives with scenes + shots', () => {
    it('a fresh import (no shot list on screen) → scenes + line-tied shots; the result counts them', async () => {
        const file = new File([fountain(KLOTHO)], 'Klotho.fountain', { type: 'text/plain' });
        const res = await importScreenplayFile(file);
        expect(res.error).toBeUndefined();
        expect(res.ok).toBe(true);
        expect(res.sceneCount).toBeGreaterThanOrEqual(1);
        expect(res.shotCount).toBeGreaterThan(0);
        const lines = useScreenplayStore.getState().document!.lines;
        const ids = new Set(lines.map((l) => l.id));
        for (const r of project().shotRows) expect(r.sourceLineIds!.every((id) => ids.has(id))).toBe(true);
        // and Coverage shows the script, not "no scenes yet"
        const html = renderToStaticMarkup(
            <CoverageWorkspace project={project()} lines={lines} isHydrated hoveredShotId={null} shotSpans={new Map()} />,
        );
        expect(html).not.toContain('This screenplay has no scenes yet');
        expect(html).toContain('LARGE GLORIOUS SYMPHONY HALL');
    });

    it('a failure to make the scenes is said out loud in the result (never a silent success)', async () => {
        const real = useProjectStore.getState().addScene;
        useProjectStore.setState({ addScene: (() => { throw new Error('the disk is full'); }) as never });
        try {
            const res = await importScreenplayFile(new File([fountain(KLOTHO)], 'Klotho.fountain'));
            expect(res.ok).toBe(false);
            expect(res.error).toMatch(/scenes and shots could not be made: the disk is full/);
        } finally {
            useProjectStore.setState({ addScene: real });
        }
    });
});
