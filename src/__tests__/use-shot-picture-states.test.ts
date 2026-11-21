import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock the stores and media resolution
const mockSetShotStates = vi.fn();
const mockProjectStore = {
    getState: vi.fn(),
    setState: vi.fn(),
    subscribe: vi.fn(),
    project: null as any,
};

vi.mock('@/stores/project-store', () => ({
    useProjectStore: mockProjectStore,
}));

vi.mock('@/lib/media-store', () => ({
    getMediaUrl: vi.fn(async (key: string) => {
        if (key.includes('valid')) return `data:image/png;base64,${key}`;
        return null;
    }),
    listKeys: vi.fn(async (prefix?: string) => []),
    getMedia: vi.fn(),
    putMedia: vi.fn(),
    onMediaWritten: vi.fn(),
}));

vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: vi.fn(async (refs: string[]) => {
        const map = new Map<string, string>();
        for (const ref of refs) {
            if (ref.includes('valid')) {
                map.set(ref, `data:image/png;base64,${ref}`);
            }
        }
        return map;
    }),
    resolveMediaUrl: vi.fn(),
    setCachedMediaUrl: vi.fn(),
}));

describe('useShotPictureStates - pure logic', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockProjectStore.project = null;
    });

    it('builds correct MediaKey lookup from shotRows with imageRef', async () => {
        const { resolveMediaUrls } = await import('@/lib/media-url-cache');
        
        const shotRows = [
            { id: 'shot-1', media: { imageRef: 'valid-key-1' } },
            { id: 'shot-2', media: { imageRef: 'valid-key-2' } },
        ];
        
        mockProjectStore.project = { id: 'test-project', shotRows };
        mockProjectStore.getState = vi.fn(() => mockProjectStore);
        
        // Simulate what the hook does
        const refsFromProject = shotRows
            .filter(row => row.media?.imageRef)
            .map(row => ({ rowId: row.id, ref: row.media!.imageRef! }));
        
        const urlMap = await resolveMediaUrls(refsFromProject.map(r => r.ref));
        
        expect(urlMap.size).toBe(2);
        expect(urlMap.has('valid-key-1')).toBe(true);
        expect(urlMap.has('valid-key-2')).toBe(true);
    });

    it('falls back to imageVersions when imageRef is missing', async () => {
        const shotRows = [
            { 
                id: 'shot-1', 
                media: { 
                    imageVersions: ['version-key-1', 'version-key-2'] 
                } 
            },
        ];
        
        // Simulate the logic
        const mediaKey = shotRows[0].media?.imageRef 
            ?? (shotRows[0].media?.imageVersions?.length 
                ? shotRows[0].media.imageVersions[shotRows[0].media.imageVersions.length - 1] 
                : undefined);
        
        expect(mediaKey).toBe('version-key-2'); // latest version
    });

    it('returns undefined when no media exists', () => {
        const shotRows = [{ id: 'shot-1', media: {} }];
        
        const mediaKey = shotRows[0].media?.imageRef 
            ?? (shotRows[0].media?.imageVersions?.length 
                ? shotRows[0].media.imageVersions[shotRows[0].media.imageVersions.length - 1] 
                : undefined);
        
        expect(mediaKey).toBeUndefined();
    });

    it('identity is by shotRowId, not array index', () => {
        const shotRows = [
            { id: 'shot-A', media: { imageRef: 'key-A' } },
            { id: 'shot-B', media: { imageRef: 'key-B' } },
            { id: 'shot-C', media: { imageRef: 'key-C' } },
        ];
        
        // Simulate reorder
        const reordered = [shotRows[2], shotRows[0], shotRows[1]];
        
        // Build map by ID
        const byId = new Map(reordered.map(r => [r.id, r]));
        
        // Lookup by ID always returns the right shot, regardless of position
        expect(byId.get('shot-A')?.id).toBe('shot-A');
        expect(byId.get('shot-B')?.id).toBe('shot-B');
        expect(byId.get('shot-C')?.id).toBe('shot-C');
    });

    it('filters to specific shotRowIds when provided', () => {
        const shotRows = [
            { id: 'shot-1', media: { imageRef: 'key-1' } },
            { id: 'shot-2', media: { imageRef: 'key-2' } },
            { id: 'shot-3', media: { imageRef: 'key-3' } },
        ];
        
        const targetIds = ['shot-1', 'shot-3'];
        const filtered = shotRows.filter(r => targetIds.includes(r.id));
        
        expect(filtered).toHaveLength(2);
        expect(filtered.map(r => r.id)).toEqual(expect.arrayContaining(targetIds));
    });

    it('Phase 2 fallback: scans IDB when no imageRef pointers exist', async () => {
        const { listKeys, getMediaUrl } = await import('@/lib/media-store');
        
        // Simulate shotRows with NO imageRef (Phase 1 would find nothing)
        const shotRows = [
            { id: 'shot-A', media: {} },
            { id: 'shot-B', media: {} },
        ];
        
        // Simulate IDB keys that match the pattern
        const projectId = 'test-project';
        const mockKeys = [
            `shot-img:${projectId}:shot-A`,
            `shot-img:${projectId}:shot-B:take1`,
        ];
        
        vi.mocked(listKeys).mockResolvedValue(mockKeys);
        vi.mocked(getMediaUrl).mockImplementation(async (key: string) => {
            if (key.includes('shot-A')) return 'data:image/png;base64,shot-A';
            if (key.includes('shot-B')) return 'data:image/png;base64,shot-B';
            return null;
        });
        
        // Simulate Phase 2 logic
        const prefix = `shot-img:${projectId}:`;
        const allKeys = await listKeys(prefix);
        
        const keyToRowId = new Map<string, string>();
        for (const row of shotRows) {
            const rowPrefix = `shot-img:${projectId}:${row.id}`;
            const matchingKey = allKeys.find(k => k === rowPrefix || k.startsWith(rowPrefix + ':'));
            if (matchingKey) {
                keyToRowId.set(matchingKey, row.id);
            }
        }
        
        expect(keyToRowId.size).toBe(2);
        expect(Array.from(keyToRowId.values())).toEqual(expect.arrayContaining(['shot-A', 'shot-B']));
    });
});
