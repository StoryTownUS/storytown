/* AD-A7 · authorshipStatus — one action, two doors.
   Settings → Authorship and the AD's authorshipStatus tool both call `currentAuthorshipStatus(projectId)`
   and word it with `statusWords(status, projectName)` (lib/authorship/app/status). The tool copies no logic. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const currentAuthorshipStatus = vi.fn();
const statusWords = vi.fn();
vi.mock('@/lib/authorship/app/status', () => ({
    currentAuthorshipStatus: (...a: unknown[]) => currentAuthorshipStatus(...a),
    statusWords: (...a: unknown[]) => statusWords(...a),
}));

import { getADTool, toolsFor, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { READ_ONLY } from '@/lib/assistant-director/ad-change-check';
import { canDoNowLines } from '@/lib/assistant-director/ad-state-report';
import { useProjectStore } from '@/stores/project-store';

const STATUS = { key: null, waiting: 0, project: null };

function openProject(p: { id: string; name: string } | null) {
    useProjectStore.setState({ project: p as never });
}

beforeEach(() => {
    currentAuthorshipStatus.mockReset();
    statusWords.mockReset();
    openProject({ id: 'proj-1', name: 'Maya' });
});

describe('authorshipStatus is registered right', () => {
    it('registered once, area project, reversible, no ask, params [], change-check line', () => {
        expect(AD_TOOLS.filter((t) => t.key === 'authorshipStatus')).toHaveLength(1);
        const t = getADTool('authorshipStatus')!;
        expect(t.area).toBe('project');
        expect(t.label).toBe('Check the authorship record');
        expect(t.classification).toBe('reversible');
        expect(t.params).toEqual([]);
        expect(t.destroys).toBeUndefined();
        expect(READ_ONLY.has('authorshipStatus')).toBe(true); // truth checks: it changes nothing → read-only
    });
    it('shown on every page', () => {
        for (const page of AD_PAGES) expect(toolsFor(page).some((t) => t.key === 'authorshipStatus'), page).toBe(true);
    });
    it('the description says it reads only and words Bitcoin honestly', () => {
        const d = getADTool('authorshipStatus')!.description;
        expect(d).toMatch(/reads only/i);
        expect(d).toContain('sealed with your own key on this device');
        expect(d).toContain('witnessed by Story Town');
        expect(d).toContain('Sealed in Bitcoin');
        expect(d).toMatch(/fingerprint/);
        expect(d).toMatch(/never the work/);
        expect(d).toMatch(/not money/);
        // The forbidden phrasings may only appear inside the "never say" instruction.
        const outsideNever = d.replace(/never say "saved in Bitcoin" or "backed by Bitcoin"/i, '');
        expect(outsideNever).not.toMatch(/saved in Bitcoin/i);
        expect(outsideNever).not.toMatch(/backed by/i);
    });
    it('the state report names it by key', () => {
        const lines = canDoNowLines({
            projectName: 'Maya', path: '/write', timeline: null, openShotId: null, selectedShotIds: [],
            scenes: 1, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null,
        });
        expect(lines).toContain("  Authorship: you CAN check the project's authorship record (authorshipStatus): seals, witness, Bitcoin.");
    });
});

describe('authorshipStatus — the same function as Settings → Authorship', () => {
    it('returns the statusWords text and the status as data', async () => {
        currentAuthorshipStatus.mockResolvedValue(STATUS);
        statusWords.mockReturnValue(['Maya: record intact.', 'Sealed in Bitcoin: 1 of 1.']);
        const out = await executeADTool({ tool: 'authorshipStatus', args: {} });
        expect(currentAuthorshipStatus).toHaveBeenCalledWith('proj-1');
        expect(statusWords).toHaveBeenCalledWith(STATUS, 'Maya');
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toContain('Maya: record intact. Sealed in Bitcoin: 1 of 1.');
        expect(out.result.data).toEqual(STATUS);
    });
    it('no project open → ok:false "Open a project first."', async () => {
        openProject(null);
        const out = await executeADTool({ tool: 'authorshipStatus', args: {} });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toContain('Open a project first.');
        expect(currentAuthorshipStatus).not.toHaveBeenCalled();
    });
    it('a thrown error comes back as the REAL message', async () => {
        currentAuthorshipStatus.mockRejectedValue(new Error('IndexedDB is blocked in this browser'));
        const out = await executeADTool({ tool: 'authorshipStatus', args: {} });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toContain('IndexedDB is blocked in this browser');
        expect(out.result.message).not.toMatch(/an error occurred|try again/i);
    });
});
