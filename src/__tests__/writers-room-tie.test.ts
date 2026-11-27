/* Writer's Room shots are tied to their script lines THE MOMENT THEY ARE MADE (root fix, "hole 1").
   Before: the Writer's Room commit made shots tied to NO line; the screenplay read later made a second set and
   Coverage had to fold them together by their words (fold-stranded.ts). Klotho First, Oct 19 → Oct 25.
   Now: no screenplay yet → the Writer's Room scenes are written INTO the screenplay and each shot is tied to the
   line written from it; a screenplay already there → each shot finds its line by its words (shared matcher), not
   sure → untied and SAID. A failed shot reaches the director (count + reason). No AI: the extraction is given. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { useProjectStore } from '@/stores/project-store';
import { developCommitHandler, type StructuredDocumentExtraction } from '@/lib/ai-chat/handlers/develop-commit';
import { planScriptTies } from '@/lib/ai-chat/handlers/develop-commit-script';
import { matchShotToLines } from '@/lib/script-line-match';
import { screenplayLinesOf } from '@/lib/screenplay-record';
import { claimedSentenceKeys, resolveSpans } from '@/lib/shot-script-link';
import { extractShotClusters } from '@/lib/beat-extractor';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import type { ShotRow } from '@/lib/schema';
import fixture from './fixtures/klotho-oct25.json';

const KLOTHO_LINES = fixture.lines as ScreenplayLine[];

/** The Writer's Room's Klotho extraction (Oct 19 shape: story-title scenes, shots with their own words). */
const WR: StructuredDocumentExtraction = {
    kind: 'structured',
    confidence: 'structured',
    projectName: 'Klotho First',
    storyVision: 'A conductor vanishes; the orchestra falls apart.',
    characters: ['CONDUCTOR', 'CELLIST'],
    locations: ['Symphony Hall'],
    scenes: [
        {
            heading: 'INT. LARGE GLORIOUS SYMPHONY HALL', order: 1, description: 'The concert begins.',
            shots: [
                { action: 'At the podium, the conductor taps his wand.', framing: 'MCU' },
                { action: 'Focus on the violin section and the cellist as their bows move together across the strings.', framing: 'MS' },
            ],
        },
        { heading: 'THE EMPTY PODIUM', order: 2, description: 'Close up on the empty podium; the conductor is gone.' },
    ],
} as StructuredDocumentExtraction;

const linesNow = () => screenplayLinesOf(useProjectStore.getState().selectedConcept(), 'narrative') ?? [];
const shots = () => useProjectStore.getState().project!.shotRows;

/** The script read's own claim step (ShotListPanel populateShotPipeline): what it would make for each scene. */
function scriptReadWouldMake(lines: ScreenplayLine[]): number {
    const users = shots().filter((s) => s.source === 'user');
    const claimed = claimedSentenceKeys(users.map((u) => (u.scriptSpans?.length ? resolveSpans(u.scriptSpans, lines) : null)), lines);
    let n = 0, from = 0;
    for (let i = 1; i <= lines.length; i++) {
        if (i === lines.length || lines[i].type === 'scene-heading') {
            const scene = lines.slice(from, i);
            n += extractShotClusters(scene, new Set(), scene[0].text, undefined, undefined, claimed).flatMap((c) => c.shots).length;
            from = i;
        }
    }
    return n;
}

beforeEach(() => {
    useProjectStore.getState().newProject('blank');
});

describe("Writer's Room commit ties every shot to a script line at creation", () => {
    it('no screenplay yet → the scenes are written into the screenplay, each shot tied to the line made from it', async () => {
        const res = await developCommitHandler({ extraction: WR, surface: 'develop' } as never);
        expect(res.ok).toBe(true);
        const lines = linesNow();
        expect(lines.filter((l) => l.type === 'scene-heading').map((l) => l.text)).toEqual(['INT. LARGE GLORIOUS SYMPHONY HALL', 'THE EMPTY PODIUM']);
        const rows = shots();
        expect(rows).toHaveLength(3);
        for (const r of rows) {
            expect(r.sourceLineIds).toHaveLength(1);
            const line = lines.find((l) => l.id === r.sourceLineIds![0])!;
            expect(line.type).toBe('action');
            expect(line.text).toBe(r.action);                          // the line written FROM this shot
            expect(r.scriptSpans?.[0]).toMatchObject({ lineId: line.id, quote: line.text });
            expect(r.source).toBe('user');                             // the script read never re-makes it
        }
        // ids, not positions: each scene's shots sit under that scene's heading
        const scene2 = useProjectStore.getState().project!.scenes.find((s) => s.heading === 'THE EMPTY PODIUM')!;
        const podium = rows.find((r) => r.sceneId === scene2.id)!;
        const hIdx = lines.findIndex((l) => l.text === 'THE EMPTY PODIUM');
        expect(lines.findIndex((l) => l.id === podium.sourceLineIds![0])).toBe(hIdx + 1);
        expect(res.ok && res.notes).toBeFalsy();                      // nothing to report
    });

    it('the script read makes NO second set — and neither does importing the same screenplay again (Oct 19 → Oct 25)', async () => {
        await developCommitHandler({ extraction: WR, surface: 'develop' } as never);
        const lines = linesNow();
        expect(scriptReadWouldMake(lines)).toBe(0);
        // the same screenplay imported again: same words, every line a NEW id
        const again = lines.map((l, i) => ({ ...l, id: `re-${i}` }));
        const report = useProjectStore.getState().reconnectShots(again);
        expect(report.retied).toHaveLength(3);
        for (const r of shots()) expect(again.some((l) => l.id === r.sourceLineIds![0] && l.text === r.action)).toBe(true);
        expect(scriptReadWouldMake(again)).toBe(0);
        expect(shots()).toHaveLength(3);
    });

    it('an addShotRow failure reaches the director (count + reason), not just the console', async () => {
        const real = useProjectStore.getState().addShotRow;
        useProjectStore.setState({
            addShotRow: ((sceneId: string, action: string, opts?: Partial<ShotRow>) => {
                if (action.startsWith('Focus on the violin')) throw new Error('the disk is full');
                return real(sceneId, action, opts);
            }) as never,
        });
        try {
            const res = await developCommitHandler({ extraction: WR, surface: 'develop' } as never);
            expect(res.ok).toBe(true);
            if (!res.ok) return;
            expect(res.notes?.[0]).toMatch(/^1 shot could not be made \(scene 1: the disk is full\)/);
            expect(res.toast).toMatch(/1 shot could not be made/);
            expect(shots()).toHaveLength(2);
        } finally {
            useProjectStore.setState({ addShotRow: real });
        }
    });
});

describe('a screenplay already there: each shot finds its line by its words (Klotho, Oct 25 script)', () => {
    const scenes = [{
        heading: 'INT. LARGE GLORIOUS SYMPHONY HALL',
        shots: [
            { action: "At the conductor's podium, the conductor taps his wand." },
            { action: 'Focus on the violin section and the cellist as their bows move together across the strings.' },
            { action: 'A dragon eats the moon.' },
        ],
    }];
    const text = (id: string | undefined) => KLOTHO_LINES.find((l) => l.id === id)?.text ?? '';

    it('same scene by heading, shots tied by words; the cellist goes to the violins line (not the drums)', () => {
        const plan = planScriptTies(scenes, KLOTHO_LINES);
        expect(plan.newLines).toBeNull();                              // the screenplay is not rewritten
        const [podium, violins, dragon] = plan.ties[0];
        expect(text(podium?.lineId)).toMatch(/conductor taps his wand/);
        expect(text(violins?.lineId)).toMatch(/^The violins, the Cello/);
        expect(dragon).toBeNull();                                     // not sure → untied, never guessed
    });

    it('the shared matcher alone: rare words beat common ones; < 2 shared real words → untied', () => {
        const m = matchShotToLines('Focus on the violin section and the cellist as their bows move together across the strings.', KLOTHO_LINES);
        expect(text(m.lineIds[0])).toMatch(/^The violins, the Cello/);
        expect(matchShotToLines('The section.', KLOTHO_LINES).lineIds).toEqual([]);
    });
});
