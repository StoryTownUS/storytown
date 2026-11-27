/* AD TRUTH stage 1 — State report + "ask before destroying" (2026-10-25). */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildStateReport, sectionFor, REPORT_MAX_SHOTS, type StateReportInput } from '@/lib/assistant-director/ad-state-report';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { useProjectStore } from '@/stores/project-store';

const tl = (n: number) => ({
    shots: Array.from({ length: n }, (_, k) => `#${k + 1} seg-${k}  ${k}–${k + 1} s · Image to Video · MiniMax · linked to music: no · made`),
    timeline: { id: 'tl1', name: 'Klotho' }, otherTimelines: [], tracks: [], clips: [],
    segments: Array.from({ length: n }, (_, k) => ({ id: `seg-${k}`, job: 'i2v', trackId: 't', start: k, end: k + 1, status: 'done', prompt: '', engine: null, clipId: null })),
    pictures: [], drafts: 0, playhead: 2, inPoint: null, outPoint: null, selectedClipIds: [], length: n,
});
const base = (o: Partial<StateReportInput> = {}): StateReportInput => ({
    projectName: 'Klotho', path: '/muybridge', timeline: null, openShotId: null, selectedShotIds: [],
    scenes: 3, storyboardShots: 21, storyboardShotsWithPicture: 20, askedAboutShot: null, ...o,
});

describe('State report', () => {
    it('names the real section from the address, never "studio"', () => {
        expect(sectionFor('/muybridge')).toBe('Muybridge');
        expect(sectionFor('/visualize')).toBe('Visualize');
        expect(sectionFor('/write')).toBe('Write');
    });
    it('says Muybridge is not open when it is not', () => {
        expect(buildStateReport(base())).toMatch(/Muybridge: not open/);
    });
    it('names the open and selected cards by the card own name (H-RUN-42: A, B, C … in film order)', () => {
        const r = buildStateReport(base({ timeline: tl(4) as never, openShotId: 'seg-2', selectedShotIds: ['seg-0', 'seg-3'] }));
        expect(r).toMatch(/Open shot card: Shot C \(seg-2\)/);
        expect(r).toMatch(/Selected shot cards: Shot A \(seg-0\), Shot D \(seg-3\)/);
        expect(r).toMatch(/4 shots · length 4 s · playhead 2 s/);
        expect(r).toMatch(/Storyboard: 3 scenes · 21 shots: 20 with a picture, 1 not/);
    });
    it('length counts shots not made yet (live: said 0 s for a 5 s shot)', () => {
        const t = { ...tl(1), length: 0, segments: [{ ...tl(1).segments[0], end: 5 }] };
        expect(buildStateReport(base({ timeline: t as never }))).toMatch(/length 5 s/);
    });
    it('flags a selected card that is not on this timeline instead of inventing a number', () => {
        expect(buildStateReport(base({ timeline: tl(2) as never, selectedShotIds: ['ghost'] }))).toMatch(/a shot not on this timeline \(ghost\)/);
    });
    it('stays small: caps the shot list and points to readTimeline', () => {
        const r = buildStateReport(base({ timeline: tl(REPORT_MAX_SHOTS + 5) as never }));
        expect(r).toMatch(/… 5 more — call readTimeline/);
        expect(r.length).toBeLessThan(6000);
    });
    it('carries the "which shot" and plain-names rules', () => {
        const r = buildStateReport(base());
        expect(r).toMatch(/never guess/);
        expect(r).toMatch(/never by id/);
    });
});

describe('Ask before destroying work', () => {
    beforeEach(() => {
        useProjectStore.setState({ project: { id: 'p1', name: 'T', scenes: [], bibleEntities: [], shotRows: [
            { id: 'mine', action: 'She hides the letter.', source: 'user' },
            { id: 'auto', action: 'Wide of the street.', source: 'auto' },
            { id: 'empty', action: '', source: 'user' },
        ] } as never });
    });
    it('replacing words the DIRECTOR wrote asks first and changes nothing yet', async () => {
        const out = await executeADTool({ tool: 'updateShotAction', args: { shotId: 'mine', action: 'New text' } }, {});
        expect(out.status).toBe('needs-approval');
        expect(useProjectStore.getState().project!.shotRows.find((s) => s.id === 'mine')!.action).toBe('She hides the letter.');
    });
    it('after the director says yes, it runs', async () => {
        const out = await executeADTool({ tool: 'updateShotAction', args: { shotId: 'mine', action: 'New text' } }, { approved: true });
        expect(out.status).toBe('done');
    });
    it('an empty description does not ask; app-written words do (H3 KR-10)', async () => {
        expect((await executeADTool({ tool: 'updateShotAction', args: { shotId: 'auto', action: 'x' } }, {})).status).toBe('needs-approval');
        expect((await executeADTool({ tool: 'updateShotAction', args: { shotId: 'empty', action: 'x' } }, {})).status).toBe('done');
    });
    it('Make it 4K is costly (it always asks)', () => {
        expect(getADTool('makeIt4k')?.classification).toBe('costly');
    });
});
