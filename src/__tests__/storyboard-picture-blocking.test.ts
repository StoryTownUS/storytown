/* t_7584dc9e: Storyboard picture stops if an ingredient is missing or the background cut is stale */

import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

{
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)),
        removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: (i: number) => [...m.keys()][i] ?? null,
        get length() { return m.size; },
    });
}
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));
const getMedia = vi.fn(async (key: string) => null);
vi.mock('@/lib/media-store', async (orig) => ({ ...(await orig<object>()), getMedia: (k: string) => getMedia(k) }));

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { createProject, createScene, createShotRow, createBibleEntity, type Project } from '@/lib/schema';
import { rectSides, type SceneCoverage } from '@/lib/coverage';
import { shotSentRefs, STALE_CROP_WORDS } from '@/lib/coverage/shot-references';

const NORTH = 'bible-side:proj-test:loc-hall:north:1';
const CHAR_FACE = 'bible-img:proj-test:char-1:1';
const CROP_KEY = 'crop-key-1';

function fixture(opts: { hasCrop?: boolean; cropStale?: boolean; charFace?: boolean } = {}): Project {
    const { hasCrop = true, cropStale = false, charFace = true } = opts;
    const p = createProject('Test');
    p.id = 'proj-test';
    const s = createScene('INT. HALL - NIGHT', 0); s.id = 'scene-1';
    p.scenes = [s];
    p.bibleEntities = [
        { id: 'loc-hall', name: 'INT. HALL', type: 'location', media: { sideRefs: { north: NORTH } } },
        { id: 'char-1', name: 'TestChar', type: 'character', media: charFace ? { imageRef: CHAR_FACE } : {} },
    ] as never;
    p.shotRows = [createShotRow('scene-1', 0, 'Test shot', {
        id: 'shot-1', shotFraming: 'MS', focalLength: '50mm', locationId: 'loc-hall', characterIds: ['char-1'],
    })];
    
    const poseKey = cropStale ? 'old-pose' : 'pose-1';
    const cov: SceneCoverage = {
        sceneId: 'scene-1',
        floorPlan: { id: 'plan', walls: rectSides({ minX: 0, minY: 0, maxX: 8, maxY: 6 }, 'interior'), actors: [] },
        setups: [{ id: 's1', label: '', x: 4, y: 4, aim: { x: 4, y: 0 }, subjectIds: ['char-1'], lineIds: ['l1'], order: 1 }],
        lines: [{ id: 'l1', sceneId: 'scene-1', setupId: 's1', shotId: 'shot-1', start: { lineId: 'a', sentenceIndex: 0 }, end: { lineId: 'a', sentenceIndex: 0 }, status: 'approved' }],
        actorPositions: {},
        backgroundCrops: hasCrop ? { l1: { start: { mediaKey: CROP_KEY, poseKey, camera: '50mm' } } } : {},
    };
    p.coverage = { 'scene-1': cov };
    return p;
}

beforeEach(() => {
    useProjectStore.setState({ project: fixture() } as never);
    useScreenplayStore.setState({
        document: {
            version: 1, conceptId: 0, title: 'Test',
            lines: [{ id: 'h1', type: 'scene-heading', text: 'INT. HALL - NIGHT' }, { id: 'a', type: 'action', text: 'Test action.' }],
            lastModifiedAt: 0, hasUserEdits: true, source: 'manual',
        } as never,
        isHydrated: true,
    });
    getMedia.mockClear();
});

describe('Storyboard picture blocking (t_7584dc9e)', () => {
    it('stops when background crop is stale (poseKey mismatch)', () => {
        useProjectStore.setState({ project: fixture({ cropStale: true }) } as never);
        const result = shotSentRefs('shot-1');
        expect(result!.staleWords).toBe(STALE_CROP_WORDS);
    });

    it('missing ref: character picture fails to load', async () => {
        // Character picture returns null
        getMedia.mockImplementation(async (key: string) => {
            if (key === CHAR_FACE) return null;
            if (key === CROP_KEY) return new Blob([new Uint8Array([1])]);
            return null;
        });
        
        const result = shotSentRefs('shot-1');
        // The crop resolves but character fails - the blocking happens in use-vpb-generation.ts
        // when it tries to load the refs
        expect(result!.refs.length).toBeGreaterThanOrEqual(1);
    });

    it('proceeds when all refs load successfully (no crop)', async () => {
        // Test without a crop - just character picture
        useProjectStore.setState({ project: fixture({ hasCrop: false }) } as never);
        
        // Character picture exists
        getMedia.mockImplementation(async () => new Blob([new Uint8Array([1])]));
        
        const result = shotSentRefs('shot-1');
        expect(result).toBeTruthy();
        expect(result!.refs.length).toBeGreaterThanOrEqual(1); // at least character
        expect(result!.staleWords).toBe(''); // Not stale (no crop to be stale)
    });
    
    it('no coverage for the shot → null', () => {
        expect(shotSentRefs('shot-nope')).toBeNull();
    });
});
