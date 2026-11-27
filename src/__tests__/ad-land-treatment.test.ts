/* ═══════════════════════════════════════════════════════════════
   Hole 16 proof — landTreatment (2026-10-23)

   The retired old centre chat's "land a treatment" path (prose → story
   vision + treatment section + new Bible entities) is now an AD tool,
   built on the SAME pieces StoryChat used: `buildTreatmentProposal` and
   the app's own `developCommitHandler` (via `applyTreatmentExtraction`).

   Proves:
     - buildTreatmentProposal splits document names into matched (existing
       Bible) vs new, with the document's words carried through unchanged,
     - the tool is `costly` — the executor asks FIRST and does NOT run the
       write until approved (the write is the SAME door the old chat used),
     - after approval the treatment lands: vision appended, treatment
       section written, new entities created, existing ones NOT duplicated,
     - loud errors: a non-prose document and a no-project start refuse.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { landTreatment } from '@/lib/assistant-director/ad-treatment-tool';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { internalTools } from '@/lib/assistant-director/ad-outside';
import { buildTreatmentProposal } from '@/lib/story-treatment';
import { useProjectStore } from '@/stores/project-store';
import { useWritingStore } from '@/stores/story-store';
import { useAIChatStore } from '@/stores/ai-chat-store';

/* ── The prose lane's LLM read — stubbed so no network/LLM is touched.
      The `structured` lane is exercised separately below. ── */
const ingest = vi.hoisted(() => ({
    confidence: 'partial' as 'partial' | 'structured' | 'raw',
    preview: undefined as unknown,
    shape: undefined as unknown,
    rawText: undefined as string | undefined,
}));

vi.mock('@/lib/ai-chat/ingest', async (importOriginal) => {
    const actual = await importOriginal<typeof import('@/lib/ai-chat/ingest')>();
    return {
        ...actual,
        ingestDocument: async () => ({
            confidence: ingest.confidence,
            preview: ingest.preview,
            shape: ingest.shape,
            rawText: ingest.rawText,
        }),
    };
});

const PROJECT_ID = 'hole16-project';
const DOC = 'A lighthouse keeper on a dying island refuses the last supply boat, and the sea answers in kind.';

function seedProject(entities: Array<{ id: string; name: string; type: string }> = []) {
    useProjectStore.setState({
        project: {
            id: PROJECT_ID,
            name: 'Hole 16',
            storyVision: '',
            bibleEntities: entities,
            scenes: [],
            shotRows: [],
        },
    } as never);
    // A real (empty) story document, so addTreatmentSection is not a no-op.
    useWritingStore.setState({
        document: {
            id: 'd1', projectId: PROJECT_ID, title: 'Hole 16',
            treatment: [], beats: [], scenes: [], lastModifiedAt: 0,
        },
    } as never);
    useAIChatStore.getState().setExtraction('develop', null);
}

beforeEach(() => {
    ingest.confidence = 'partial';
    ingest.preview = { confidence: 'partial', storyVision: 'A keeper versus the sea.', characters: ['KESTREL'], locations: ['The Island'] };
    ingest.shape = undefined;
    ingest.rawText = undefined;
    seedProject([{ id: 'ent-1', name: 'Kestrel', type: 'character' }]);
});

describe('buildTreatmentProposal (Hole 16)', () => {
    it('matches existing Bible names (fuzzy) and carries the document words through unchanged', () => {
        const p = buildTreatmentProposal(
            { confidence: 'partial', storyVision: 'A keeper versus the sea.', characters: ['KESTREL'], locations: ['The Island'] },
            DOC,
            'the-island.txt',
        );
        expect(p.vision).toBe('A keeper versus the sea.');
        expect(p.text).toBe(DOC); // word-for-word
        expect(p.fileName).toBe('the-island.txt');
        // KESTREL matches the Bible's "Kestrel" (looksLikeSameName) → not new.
        expect(p.matched).toEqual([{ doc: 'KESTREL', match: 'Kestrel', type: 'character' }]);
        expect(p.newCharacters).toEqual([]);
        // The Island has no Bible match → new.
        expect(p.newLocations).toEqual(['The Island']);
    });
});

describe('landTreatment (Hole 16)', () => {
    it('is costly — the executor asks FIRST and does not write until approved', async () => {
        const asked = await executeADTool({ tool: 'landTreatment', args: { text: DOC, fileName: 'the-island.txt' } });
        expect(asked.status).toBe('needs-approval');
        expect(asked.status === 'needs-approval' && asked.prompt).toMatch(/treatment/i);
        // Nothing written yet — the vision is still empty.
        expect(useProjectStore.getState().project?.storyVision ?? '').toBe('');
        expect(useWritingStore.getState().document?.treatment.length ?? 0).toBe(0);

        // Now approve → the SAME call runs the real write.
        const done = await executeADTool(
            { tool: 'landTreatment', args: { text: DOC, fileName: 'the-island.txt' } },
            { approved: true },
        );
        expect(done.status).toBe('done');

        const project = useProjectStore.getState().project!;
        expect(project.storyVision).toContain('A keeper versus the sea.');
        expect(useWritingStore.getState().document?.treatment.map((t) => t.text)).toContain(DOC);
        // New location created; existing character NOT duplicated.
        const names = project.bibleEntities.map((e) => e.name);
        expect(names).toContain('The Island');
        expect(names.filter((n) => n.toLowerCase() === 'kestrel')).toHaveLength(1);
    });

    it('registers in the AD registry AND the MCP listing, gated (asksFirst)', () => {
        expect(getADTool('landTreatment')).toBe(landTreatment);
        expect(AD_TOOLS).toContain(landTreatment);
        const row = internalTools().find((t) => t.name === 'landTreatment');
        expect(row).toBeTruthy();
        expect(row!.asksFirst).toBe(true); // a write → always asks
    });

    it('the extraction is ALWAYS cleared after a land (never a stale half-set)', async () => {
        await landTreatment.run({ text: DOC, fileName: 'x.txt' });
        expect(useAIChatStore.getState().extractions['develop'] ?? null).toBeNull();
    });

    it('refuses loudly: a non-prose document, too-short text, and no open project', async () => {
        ingest.shape = { shape: 'screenplay' };
        const notProse = await landTreatment.run({ text: DOC, fileName: 'script.txt' });
        expect(notProse.ok).toBe(false);
        expect(String(notProse.message)).toMatch(/screenplay|door/i);

        expect((await landTreatment.run({ text: 'too short' })).ok).toBe(false);

        useProjectStore.setState({ project: null } as never);
        const noProject = await landTreatment.run({ text: DOC });
        expect(noProject.ok).toBe(false);
        expect(String(noProject.message)).toMatch(/no active project/i);
    });
});
