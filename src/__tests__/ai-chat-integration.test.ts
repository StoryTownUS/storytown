/* ═══════════════════════════════════════════════════════════════
   AI Chat — Integration Canary Test
   
   Phase A's whole point is "infrastructure that proves Phase B
   will work." This test simulates the full flow:
   
   1. Mock LLM response with ---EXTRACT---{...}---/EXTRACT---
   2. Send a user message containing "build it"
   3. Assert: extraction parsed → commit-intent detected →
      develop commit handler fires → wizard-store reflects write
   
   If this test passes, Phase B is mechanical.
   If it can't be written cleanly, the abstractions need refinement.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { detectCommitIntent } from '@/lib/ai-chat/commit-intent';
import { parseExtraction } from '@/lib/story-chat-prompt';
import { developExtractionSchema, type DevelopExtraction } from '@/lib/ai-chat/prompts/develop-producer';
import { developCommitHandler, type DevelopCommitExtraction } from '@/lib/ai-chat/handlers/develop-commit';
import { useAIChatStore } from '@/stores/ai-chat-store';

/* ─── Mock wizard-store and project-store ─── */

// The commit writes to project-store (wizard-store was retired 2026-05-21, 56d822f).
// Hoisted: story-store subscribes to project-store while modules load.
const m = vi.hoisted(() => {
    const state: { project: any } = { project: null };
    return { state };
});
const mockSetPhase = vi.fn();
const mockAddConcept = vi.fn();
const mockSetSelectedConceptId = vi.fn();
const mockUpdateProjectMeta = vi.fn();
const mockSetEditorialSettings = vi.fn();

vi.mock('@/stores/project-store', () => ({
    useProjectStore: {
        subscribe: () => () => {},
        getState: () => ({
            project: m.state.project,
            isHydrated: true,
            newProject: (name: string) => { m.state.project = { id: 'p-1', name, concepts: [], scenes: [], shotRows: [], bibleEntities: [] }; },
            loadProjectByIdAsync: async () => false,
            addConcept: (...a: unknown[]) => mockAddConcept(...a),
            updateConcept: vi.fn(),
            setSelectedConceptId: (...a: unknown[]) => mockSetSelectedConceptId(...a),
            setPhase: (...a: unknown[]) => mockSetPhase(...a),
            updateProjectMeta: (...a: unknown[]) => mockUpdateProjectMeta(...a),
            setSequenceMode: vi.fn(),
            saveNow: vi.fn(),
        }),
    },
    isUnsavedBlankProject: () => false,
}));

vi.mock('@/stores/pipeline-ui-store', () => ({
    usePipelineUIStore: { getState: () => ({ setEditorialSettings: (...a: unknown[]) => mockSetEditorialSettings(...a) }) },
}));

vi.mock('@/lib/repository', () => ({ getRepository: () => ({ saveProject: async () => {}, loadProject: async () => null }) }));

describe('AI Chat Integration Canary', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        m.state.project = null;
        useAIChatStore.getState().resetAll();
    });

    /* ─── Full flow: LLM response → extraction → commit intent → handler ─── */
    describe('develop surface: full commit flow', () => {
        it('parses extraction, detects commit intent, and fires handler', async () => {
            // ── Step 1: Simulate a complete LLM response with extraction ──
            const llmResponse = `Here's how I see it: A police officer giving a speech at a school zone. Kids crossing safely. The community watches. It's about responsibility, trust, and the quiet heroism of everyday safety.

This is the one. Let's build it.

---EXTRACT---
{"projectName":"School Zone Safety","storyVision":"A dynamic visual story capturing school zone safety through vibrant scenes of children crossing, police officers managing traffic, and community vigilance.","storyWorld":"Urban school zone, crossing guards, morning rush","sequenceMode":"freeform","duration":60,"emotionalArc":"hope","treatment":"A police officer stands at a school crossing as children walk to school. Cars slow down. The officer waves, smiles. A mother nods in gratitude. The community works together — calmness, responsibility, protection. The camera captures it all: wide shots of the street, close-ups of small hands holding bigger ones, the badge catching morning light.","characters":["Officer Martinez","Maria"],"locations":["School Zone","Community Center"],"readiness":0.9}
---/EXTRACT---`;

            // ── Step 2: Parse extraction (same function StoryChat uses today) ──
            const { message, extraction } = parseExtraction(llmResponse);

            // Verify extraction was parsed correctly
            expect(message).toContain("Here's how I see it");
            expect(message).not.toContain('---EXTRACT---');
            expect(extraction).not.toBeNull();
            expect(extraction!.projectName).toBe('School Zone Safety');
            expect(extraction!.sequenceMode).toBe('freeform');
            expect(extraction!.treatment).toBeDefined();
            expect(extraction!.characters).toContain('Officer Martinez');
            expect(extraction!.readiness).toBe(0.9);

            // ── Step 3: Check extraction is committable ──
            const isCommittable = developExtractionSchema.isCommittable(
                extraction as DevelopExtraction,
            );
            expect(isCommittable).toBe(true);

            // ── Step 4: User types "build it" — detect commit intent ──
            const userMessage = 'build it';
            const hasIntent = detectCommitIntent(userMessage);
            expect(hasIntent).toBe(true);

            // ── Step 5: Fire the commit handler ──
            const result = await developCommitHandler({
                extraction: { ...extraction, kind: 'conversational' } as DevelopCommitExtraction,
                surface: 'develop',
            });

            // ── Step 6: Assert the commit succeeded ──
            expect(result.ok).toBe(true);
            if (result.ok) {
                expect(result.toast).toContain('Treatment locked in');
                expect(result.destination).toBe('writers-room');
            }

            // ── Step 7: Assert the story landed in the project (project-store) ──
            expect(mockAddConcept).toHaveBeenCalledWith(
                expect.objectContaining({
                    title: 'School Zone Safety',
                    treatment: expect.stringContaining('police officer'),
                    storySummary: expect.stringContaining('school zone safety'),
                }),
            );
            expect(mockSetSelectedConceptId).toHaveBeenCalledWith(0);
            expect(mockSetEditorialSettings).toHaveBeenCalledWith({ targetDuration: 60 });
            expect(m.state.project?.name).toBe('School Zone Safety');

            // ── Step 8: Assert project phase was advanced ──
            expect(mockSetPhase).toHaveBeenCalledWith('design');
        });

        it('does NOT fire commit when extraction is incomplete', async () => {
            // Extraction missing sequenceMode — not committable
            const incompleteExtraction: DevelopExtraction = {
                projectName: 'Test',
                storyVision: 'A test story',
                // sequenceMode missing
            };

            const isCommittable = developExtractionSchema.isCommittable(incompleteExtraction);
            expect(isCommittable).toBe(false);

            // Even with commit intent, handler should reject
            const result = await developCommitHandler({
                extraction: { ...incompleteExtraction, kind: 'conversational' } as DevelopCommitExtraction,
                surface: 'develop',
            });

            expect(result.ok).toBe(false);
            if (!result.ok) {
                expect(result.reason).toContain('mode');
                expect(result.retryable).toBe(true);
            }

            // Wizard-store should NOT be touched
            expect(mockAddConcept).not.toHaveBeenCalled();
            expect(mockSetPhase).not.toHaveBeenCalled();
        });

        it('does NOT fire commit for non-intent messages', () => {
            const nonIntentMessages = [
                'tell me more about the story',
                'what about adding a car chase?',
                'make it more dramatic',
                'I like the school zone idea',
            ];

            for (const msg of nonIntentMessages) {
                expect(detectCommitIntent(msg)).toBe(false);
            }
        });
    });

    /* ─── Store integration ─── */
    describe('ai-chat-store integration', () => {
        it('stores extraction by surface', () => {
            const extraction: DevelopExtraction = {
                projectName: 'Test',
                storyVision: 'A test',
                sequenceMode: 'narrative',
            };

            useAIChatStore.getState().setExtraction('develop', extraction);

            const stored = useAIChatStore.getState().extractions['develop'] as DevelopExtraction;
            expect(stored).toEqual(extraction);
            expect(stored.projectName).toBe('Test');
        });

        it('stores messages by surface', () => {
            useAIChatStore.getState().addMessage('develop', {
                id: 'test-1',
                role: 'user',
                content: 'hello',
            });

            useAIChatStore.getState().addMessage('shot', {
                id: 'test-2',
                role: 'user',
                content: 'different surface',
            });

            const developMsgs = useAIChatStore.getState().getMessages('develop');
            const shotMsgs = useAIChatStore.getState().getMessages('shot');

            expect(developMsgs).toHaveLength(1);
            expect(developMsgs[0].content).toBe('hello');
            expect(shotMsgs).toHaveLength(1);
            expect(shotMsgs[0].content).toBe('different surface');
        });

        it('resets only one surface', () => {
            useAIChatStore.getState().addMessage('develop', { id: '1', role: 'user', content: 'a' });
            useAIChatStore.getState().addMessage('shot', { id: '2', role: 'user', content: 'b' });

            useAIChatStore.getState().resetSurface('develop');

            expect(useAIChatStore.getState().getMessages('develop')).toHaveLength(0);
            expect(useAIChatStore.getState().getMessages('shot')).toHaveLength(1);
        });

        it('records last commit', () => {
            const extraction = { projectName: 'Test' };
            useAIChatStore.getState().setLastCommit('develop', {
                extraction,
                at: Date.now(),
            });

            const lastCommit = useAIChatStore.getState().lastCommits['develop'];
            expect(lastCommit).toBeDefined();
            expect(lastCommit!.extraction).toEqual(extraction);
        });
    });

    /* ─── Extraction parsing robustness ─── */
    describe('extraction parsing edge cases', () => {
        it('handles truncated JSON with repair (missing closing brace)', () => {
            // The repair logic can handle missing closing braces/brackets
            const truncated = `Great story concept!

---EXTRACT---
{"projectName":"Test","storyVision":"A test story","sequenceMode":"narrative","readiness":0.5`;
            // Missing closing brace — repair should add it

            const { message, extraction } = parseExtraction(truncated);
            expect(message).toBe('Great story concept!');
            // The repair logic should close the brace
            expect(extraction).not.toBeNull();
            if (extraction) {
                expect(extraction.projectName).toBe('Test');
                expect(extraction.sequenceMode).toBe('narrative');
            }
        });

        it('handles response with no extraction block', () => {
            const noBlock = 'Just a normal response without any extraction.';
            const { message, extraction } = parseExtraction(noBlock);
            expect(message).toBe(noBlock);
            expect(extraction).toBeNull();
        });

        it('handles empty extraction block', () => {
            const empty = 'Response\n\n---EXTRACT---\n---/EXTRACT---';
            const { message, extraction } = parseExtraction(empty);
            expect(message).toBe('Response');
            expect(extraction).toBeNull();
        });
    });
});
