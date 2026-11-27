/* ═══════════════════════════════════════════════════════════════
   Tests for setShotCurrentTake and setShotTake AD tool
   ───────────────────────────────────────────────────────────────
   Render-free tests only (no @testing-library).
   Tests the data shape from the live hole: shot 1E with takes A–F.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { setShotCurrentTake, findTakeRefByUrl } from '@/lib/shot-picture-edit';
import { setShotTake } from '@/lib/assistant-director/ad-shot-picture';
import type { ShotRow } from '@/lib/schema';

// Mock the store
vi.mock('@/stores/project-store', () => ({
    useProjectStore: {
        getState: vi.fn(),
        setState: vi.fn(),
        subscribe: vi.fn(),
    },
}));

const mockUpdateShotRow = vi.fn();

function makeShotRow(id: string, order: number, takes: string[], labels?: string[]): ShotRow {
    const useLabels = labels || takes.map((_, i) => `Take ${String.fromCharCode(65 + i)}`);
    return {
        id,
        order,
        sceneId: 'scene-1',
        beatLabel: `Shot ${id}`,
        characterIds: [],
        locationId: undefined,
        propIds: [],
        media: {
            imageRef: takes[takes.length - 1], // current is last
            imageVersions: [...takes],
            imageVersionMeta: takes.map((ref, i) => ({
                ref,
                generatedAt: Date.now() - i * 1000,
                provider: 'test',
                label: useLabels[i],
            })),
        },
    } as ShotRow;
}

describe('setShotCurrentTake', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Mock the store with updateShotRow method
        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: null,
            updateShotRow: mockUpdateShotRow,
        } as any);
    });

    it('picks take B by letter and sets imageRef to refB', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const shotRow = makeShotRow('shot-1E', 0, [refA, refB, refC]);

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', 'B');

        expect(result).toBe(refB);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refB,
            },
        });
    });

    it('picks take by full ref', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const shotRow = makeShotRow('shot-1E', 0, [refA, refB]);

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', refB);

        expect(result).toBe(refB);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refB,
            },
        });
    });

    it('picks take by label "Take B"', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const shotRow = makeShotRow('shot-1E', 0, [refA, refB, refC]);

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', 'Take B');

        expect(result).toBe(refB);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refB,
            },
        });
    });

    it('throws with list of takes when take not found', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const shotRow = makeShotRow('shot-1E', 0, [refA, refB]);

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        expect(() => setShotCurrentTake('shot-1E', 'G')).toThrow(
            /Shot has Take A, Take B; no take matching "G"/
        );
    });

    it('throws when shot not found', () => {
        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [],
                scenes: [],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        expect(() => setShotCurrentTake('shot-999', 'B')).toThrow(
            /Shot "shot-999" not found/
        );
    });

    it('throws when shot has no takes', () => {
        const shotRow: ShotRow = {
            id: 'shot-no-takes',
            order: 0,
            sceneId: 'scene-1',
            beatLabel: 'Shot X',
            characterIds: [],
            media: {},
        } as ShotRow;

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        expect(() => setShotCurrentTake('shot-no-takes', 'B')).toThrow(
            /has no takes/
        );
    });

    it('matches letter "C" to "Take C (edited)"', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const refD = 'shot-img:p1:s1:100-d';
        const shotRow = makeShotRow(
            'shot-1E',
            0,
            [refA, refB, refC, refD],
            ['Take A', 'Take B', 'Take C (edited)', 'Take D (edited)']
        );

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', 'C');

        expect(result).toBe(refC);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refC,
            },
        });
    });

    it('matches "Take D" to "Take D (edited)"', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const refD = 'shot-img:p1:s1:100-d';
        const shotRow = makeShotRow(
            'shot-1E',
            0,
            [refA, refB, refC, refD],
            ['Take A', 'Take B', 'Take C (edited)', 'Take D (edited)']
        );

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', 'Take D');

        expect(result).toBe(refD);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refD,
            },
        });
    });

    it('matches lowercase "take c" to "Take C (edited)"', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const refD = 'shot-img:p1:s1:100-d';
        const shotRow = makeShotRow(
            'shot-1E',
            0,
            [refA, refB, refC, refD],
            ['Take A', 'Take B', 'Take C (edited)', 'Take D (edited)']
        );

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = setShotCurrentTake('shot-1E', 'take c');

        expect(result).toBe(refC);
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refC,
            },
        });
    });
});

describe('findTakeRefByUrl', () => {
    it('returns the ref whose looked-up url equals the clicked url', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const urlA = 'data:image/png;base64,a';
        const urlB = 'data:image/png;base64,b';
        const urlC = 'data:image/png;base64,c';

        const lookup = vi.fn((ref: string) => {
            if (ref === refA) return urlA;
            if (ref === refB) return urlB;
            if (ref === refC) return urlC;
            return undefined;
        });

        // Clicked url is urlC, but we search from the start
        const result = findTakeRefByUrl([refA, refB, refC], urlC, lookup);

        expect(result).toBe(refC);
        expect(lookup).toHaveBeenCalledTimes(3);
    });

    it('returns undefined when no match', () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const urlA = 'data:image/png;base64,a';
        const urlB = 'data:image/png;base64,b';
        const urlX = 'data:image/png;base64,x';

        const lookup = vi.fn((ref: string) => {
            if (ref === refA) return urlA;
            if (ref === refB) return urlB;
            return undefined;
        });

        const result = findTakeRefByUrl([refA, refB], urlX, lookup);

        expect(result).toBeUndefined();
    });

    it('handles mismatched indices correctly', () => {
        // Simulates the real bug: imageHistory[0] has url of refC, not refA
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const urlA = 'data:image/png;base64,a';
        const urlB = 'data:image/png;base64,b';
        const urlC = 'data:image/png;base64,c';

        const lookup = vi.fn((ref: string) => {
            if (ref === refA) return urlA;
            if (ref === refB) return urlB;
            if (ref === refC) return urlC;
            return undefined;
        });

        // Clicked url is urlC (from imageHistory[0]), versions are [refA, refB, refC]
        // Old code would have picked refA (index 0), new code finds refC by URL
        const result = findTakeRefByUrl([refA, refB, refC], urlC, lookup);

        expect(result).toBe(refC);
    });
});

describe('setShotTake AD tool', () => {
    it('runs setShotTake with real mock and verifies updateShotRow called with refB', async () => {
        const refA = 'shot-img:p1:s1:100-a';
        const refB = 'shot-img:p1:s1:100-b';
        const refC = 'shot-img:p1:s1:100-c';
        const shotRow = makeShotRow('shot-1E', 0, [refA, refB, refC]);

        vi.mocked(useProjectStore.getState).mockReturnValue({
            project: {
                id: 'p1',
                shotRows: [shotRow],
                scenes: [{ id: 'scene-1', heading: 'INT. ROOM - DAY' }],
                bibleEntities: [],
                binAssets: [],
            } as any,
            updateShotRow: mockUpdateShotRow,
        } as any);

        const result = await setShotTake.run({ shotId: 'shot-1E', take: 'B' });

        expect(result.ok).toBe(true);
        expect(result.message).toContain('Take B is now the current take');
        expect(mockUpdateShotRow).toHaveBeenCalledWith('shot-1E', {
            media: {
                ...shotRow.media,
                imageRef: refB,
            },
        });
    });
});
