/* ═══════════════════════════════════════════════════════════════
   Doral Storyboard E2E Canary

   End-to-end test for structured document ingestion:
   1. Mock /api/extract-document → return Doral fixture
   2. Fire structured commit handler
   3. Assert project-store reflects 9 scenes with shots
   4. Assert bible entities created for characters/locations

   This is the acceptance test for Phase B's structured path.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { developCommitHandler, type StructuredDocumentExtraction } from '@/lib/ai-chat/handlers/develop-commit';

/* ─── Mock stores ─── */

const mockUpdateAnchor = vi.fn();
const mockSetOutput = vi.fn();
const mockSetSelectedConceptId = vi.fn();
const mockSetEditorialSettings = vi.fn();

vi.mock('@/stores/wizard-store', () => ({
    useWizardStore: {
        getState: () => ({
            form: { anchor: {} },
            updateAnchor: mockUpdateAnchor,
            setOutput: mockSetOutput,
            setSelectedConceptId: mockSetSelectedConceptId,
            setEditorialSettings: mockSetEditorialSettings,
            setCurrentStep: vi.fn(),
            selectedConcept: () => null,
        }),
    },
}));

/* Mock project-store with actual data tracking */
// Hoisted: the store mock below is read while modules load (story-store subscribes at import).
const projectState = vi.hoisted(() => ({
    project: { scenes: [], shotRows: [], bibleEntities: [] } as { scenes: any[]; shotRows: any[]; bibleEntities: any[] },
}));

const resetProjectState = () => {
    projectState.project = { scenes: [], shotRows: [], bibleEntities: [] };
};

vi.mock('@/stores/project-store', () => ({
    useProjectStore: {
        subscribe: () => () => {},
        getState: () => ({
            project: projectState.project,
            newProject: (name: string) => {
                projectState.project = { scenes: [], shotRows: [], bibleEntities: [] };
            },
            updateProjectMeta: vi.fn(),
            setSequenceMode: vi.fn(),
            addScene: (heading: string) => {
                const scene = { id: `scene-${projectState.project.scenes.length}`, heading, createdAt: Date.now() };
                projectState.project.scenes.push(scene);
                return scene;
            },
            updateScene: (sceneId: string, updates: any) => {
                const scene = projectState.project.scenes.find((s: any) => s.id === sceneId);
                if (scene) Object.assign(scene, updates);
            },
            addShotRow: (sceneId: string, action: string, opts?: any) => {
                const shot = { id: `shot-${projectState.project.shotRows.length}`, sceneId, action, ...opts };
                projectState.project.shotRows.push(shot);
                return shot;
            },
            addBibleEntity: (type: string, name: string, desc?: string, overrides?: any) => {
                const entity = { id: `entity-${projectState.project.bibleEntities.length}`, type, name, description: desc };
                projectState.project.bibleEntities.push(entity);
                return entity;
            },
            updateShotRow: (shotId: string, updates: any) => {
                const shot = projectState.project.shotRows.find((s: any) => s.id === shotId);
                if (shot) Object.assign(shot, updates);
            },
            entitiesByType: (type: string) => {
                return projectState.project.bibleEntities.filter((e: any) => e.type === type);
            },
            setPhase: vi.fn(),
            saveNow: vi.fn(),
        }),
    },
}));

/* ─── Doral Fixture ─── */

const DORAL_EXTRACTION: StructuredDocumentExtraction = {
    kind: 'structured',
    confidence: 'structured',
    projectName: 'Doral School Zone Safety',
    storyVision: 'A dynamic visual story capturing school zone safety through vibrant scenes of children crossing, police officers managing traffic, and community vigilance.',
    keywords: ['safety', 'school zone', 'community', 'police'],
    characters: ['OFFICER', 'CHILD 1', 'CROSSING GUARD'],
    locations: ['Doral, Florida', 'School Zone Crosswalk', 'Elementary School'],
    scenes: [
        {
            heading: 'HOOK',
            order: 1,
            timeStartSec: 0,
            timeEndSec: 7,
            description: 'Slow motion child walking across crosswalk',
            shots: [
                { action: 'Low angle slow motion of child feet stepping on crosswalk paint', framing: 'CU', dialogue: undefined, voiceover: 'Every day, our children walk to school.' },
            ],
        },
        {
            heading: 'POLICE INTRO',
            order: 2,
            timeStartSec: 8,
            timeEndSec: 15,
            description: 'Medium shot of Doral police officer in front of school zone sign',
            shots: [
                { action: 'Officer stands confidently next to school zone sign, uniform catching morning light', framing: 'MS' },
            ],
        },
        {
            heading: 'CROSSING ACTION',
            order: 3,
            timeStartSec: 16,
            timeEndSec: 22,
            description: 'Wide establishing shot of the full crosswalk operation',
            shots: [
                { action: 'Wide shot of busy crossing — officer directing, crossing guard signaling, children moving safely', framing: 'WS' },
            ],
        },
        {
            heading: 'PARENT DROP-OFF',
            order: 4,
            timeStartSec: 23,
            timeEndSec: 28,
            description: 'Cars slowing down as they enter the school zone',
            shots: [
                { action: 'Medium shot of car slowing, driver looking cautiously, speed limit sign in foreground', framing: 'MS', dialogue: 'Thanks for driving safe today!' },
            ],
        },
        {
            heading: 'COMMUNITY',
            order: 5,
            timeStartSec: 29,
            timeEndSec: 35,
            description: 'Neighbors and volunteers helping with school zone traffic',
            shots: [
                { action: 'Volunteer in orange vest waves children forward', framing: 'MCU' },
            ],
        },
        {
            heading: 'SAFETY CHECK',
            order: 6,
            timeStartSec: 36,
            timeEndSec: 42,
            description: 'Officer checks radar gun, monitors speed',
            shots: [
                { action: 'Close-up of radar gun display showing 15 mph, officer nods approvingly', framing: 'CU' },
            ],
        },
        {
            heading: 'SCHOOL BELL',
            order: 7,
            timeStartSec: 43,
            timeEndSec: 48,
            description: 'Children enter the school building safely',
            shots: [
                { action: 'Children pour through school entrance, laughing, backpacks bouncing', framing: 'MS' },
            ],
        },
        {
            heading: 'WRAP-UP',
            order: 8,
            timeStartSec: 49,
            timeEndSec: 54,
            description: 'Officer smiles, thumbs-up to camera',
            shots: [
                { action: 'Officer turns to camera, gives a thumbs-up and a warm smile', framing: 'MCU', dialogue: 'Another safe morning. That\'s what it\'s all about.' },
            ],
        },
        {
            heading: 'END CARD',
            order: 9,
            timeStartSec: 55,
            timeEndSec: 60,
            description: 'City of Doral logo and safety message',
            shots: [
                { action: 'Fade to clean title card: City of Doral — School Zone Safety', framing: 'WS', voiceover: 'City of Doral. Protecting what matters most.' },
            ],
        },
    ],
};

/* ─── Tests ─── */

describe('Doral E2E Structured Commit', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetProjectState();
    });

    it('creates 9 scenes from Doral extraction', async () => {
        const result = await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        expect(result.ok).toBe(true);
        expect(projectState.project.scenes).toHaveLength(9);
        expect(projectState.project.scenes[0].heading).toBe('HOOK');
        expect(projectState.project.scenes[8].heading).toBe('END CARD');
    });

    it('creates shot rows with correct scene FKs', async () => {
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        // 9 scenes, each with 1 shot = 9 shots
        expect(projectState.project.shotRows).toHaveLength(9);

        // First shot belongs to first scene
        expect(projectState.project.shotRows[0].sceneId).toBe('scene-0');
        expect(projectState.project.shotRows[0].action).toContain('child feet');

        // Last shot belongs to last scene
        expect(projectState.project.shotRows[8].sceneId).toBe('scene-8');
        expect(projectState.project.shotRows[8].action).toContain('Fade to clean title card');
    });

    it('populates shot fields: scriptText, voiceover, framing', async () => {
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        // Shot 0: has voiceover, no dialogue
        const shot0 = projectState.project.shotRows[0];
        expect(shot0.voiceover).toBe('Every day, our children walk to school.');
        expect(shot0.scriptText).toBeUndefined();

        // Shot 3: has dialogue
        const shot3 = projectState.project.shotRows[3];
        expect(shot3.scriptText).toBe('Thanks for driving safe today!');

        // All shots should have framing
        for (const shot of projectState.project.shotRows) {
            expect(shot.shotFraming).toBeDefined();
        }
    });

    it('calculates shot durations from scene timecodes', async () => {
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        // Scene 1: 0-7s = 7s, 1 shot = 7s per shot
        expect(projectState.project.shotRows[0].durationSeconds).toBe(7);

        // Scene 2: 8-15s = 7s, 1 shot = 7s per shot
        expect(projectState.project.shotRows[1].durationSeconds).toBe(7);

        // Scene 9: 55-60s = 5s, 1 shot = 5s per shot
        expect(projectState.project.shotRows[8].durationSeconds).toBe(5);
    });

    it('creates bible entities for characters and locations', async () => {
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        const characters = projectState.project.bibleEntities.filter((e: any) => e.type === 'character');
        const locations = projectState.project.bibleEntities.filter((e: any) => e.type === 'location');

        expect(characters).toHaveLength(3);
        expect(characters.map((c: any) => c.name)).toContain('OFFICER');
        expect(characters.map((c: any) => c.name)).toContain('CHILD 1');

        expect(locations).toHaveLength(3);
        expect(locations.map((l: any) => l.name)).toContain('Doral, Florida');
    });

    it('deduplicates bible entities on re-ingest', async () => {
        // First ingest
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        // Manually clear scenes so the collision guard doesn't block
        projectState.project.scenes = [];

        // Second ingest — entities should not duplicate
        await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        const characters = projectState.project.bibleEntities.filter((e: any) => e.type === 'character');
        // Should still be 3, not 6
        expect(characters).toHaveLength(3);
    });

    it('returns destination: storyboard for structured commits', async () => {
        const result = await developCommitHandler({
            extraction: DORAL_EXTRACTION,
            surface: 'develop',
        });

        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.destination).toBe('storyboard');
            expect(result.toast).toContain('9 scenes');
        }
    });

    // NOTE: The collision guard test was removed. develop-commit.ts L177 documents
    // that newProject() replaces whatever's loaded — no collision guard exists.
    // The original test false-positived on cold start (default project has scenes).
});
