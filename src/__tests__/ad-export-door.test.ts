/* AD-E1 · Export gets an AD door — one action, two doors.
   Live hole 2026-11-04: "export this project as a .storytown file" → the AD answered "project handoff isn't
   open to me". The File menu's Export .storytown and the AD's exportProject now call the SAME
   `exportProjectFile()` (lib/storytown-project); the screenplay exports (menu via useFountainIO, AD via
   exportScreenplay) call the SAME plain `exportScreenplay(format)` (lib/screenplay-export). */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const exportProjectFile = vi.fn();
const exportScreenplay = vi.fn();
vi.mock('@/lib/storytown-project', () => ({ exportProjectFile: (...a: unknown[]) => exportProjectFile(...a) }));
vi.mock('@/lib/screenplay-export', async (orig) => ({
    ...(await orig<typeof import('@/lib/screenplay-export')>()),
    exportScreenplay: (...a: unknown[]) => exportScreenplay(...a),
}));

import { getADTool, toolsFor, AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { AD_PAGES } from '@/lib/assistant-director/ad-areas';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { SELF_CHECKED } from '@/lib/assistant-director/ad-change-check';
import { canDoNowLines } from '@/lib/assistant-director/ad-state-report';
import { useFountainIO } from '@/hooks/use-fountain-io';
import { useToastStore } from '@/stores/toast-store';

const KEYS = ['exportProject', 'exportScreenplay'] as const;

beforeEach(() => { exportProjectFile.mockReset(); exportScreenplay.mockReset(); });

describe('the two export tools are registered right', () => {
    it('area project, not reads, reversible, no ask, self-checked', () => {
        for (const k of KEYS) {
            const t = getADTool(k)!;
            expect(t, k).toBeTruthy();
            expect(t.area).toBe('project');
            expect(t.reads).not.toBe(true);
            expect(t.classification).toBe('reversible');
            expect(t.destroys).toBeUndefined();
            expect(SELF_CHECKED[k], k).toBeTruthy();
        }
    });
    it('shown on every page', () => {
        for (const page of AD_PAGES) for (const k of KEYS) expect(toolsFor(page).some((t) => t.key === k), `${k} on ${page}`).toBe(true);
    });
    it('the descriptions say plainly: a download to the director\'s computer, authorship sealed, nothing uploaded', () => {
        const p = getADTool('exportProject')!.description;
        expect(p).toMatch(/director's computer/);
        expect(p).toMatch(/authorship record/i);
        expect(p).toMatch(/does NOT upload or share/);
        expect(getADTool('exportScreenplay')!.description).toMatch(/does NOT upload or share/);
    });
    it('registered once each', () => {
        for (const k of KEYS) expect(AD_TOOLS.filter((t) => t.key === k)).toHaveLength(1);
    });
});

describe('exportProject — the same function as File → Export .storytown', () => {
    it('the AD tool calls exportProjectFile and returns the file name + size', async () => {
        exportProjectFile.mockResolvedValue({ fileName: 'Maya.storytown', sizeBytes: 2_621_440, via: 'download' });
        const out = await executeADTool({ tool: 'exportProject', args: {} });
        expect(exportProjectFile).toHaveBeenCalledTimes(1);
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toContain('Maya.storytown');
        expect(out.result.message).toContain('2.5 MB');
        expect(out.result.data).toMatchObject({ fileName: 'Maya.storytown', sizeBytes: 2_621_440 });
    });
    it('a thrown error comes back as the REAL message', async () => {
        exportProjectFile.mockRejectedValue(new Error('QuotaExceededError: the disk is full'));
        const out = await executeADTool({ tool: 'exportProject', args: {} });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toContain('QuotaExceededError: the disk is full');
        expect(out.result.message).not.toMatch(/an error occurred|try again/i);
    });
    it('a closed save window is not called saved', async () => {
        exportProjectFile.mockResolvedValue({ fileName: 'Maya.storytown', sizeBytes: null, via: 'cancelled' });
        const out = await executeADTool({ tool: 'exportProject', args: {} });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toMatch(/nothing was saved/i);
    });
    it('the File menu button calls exportProjectFile and toasts the real error', () => {
        const src = readFileSync(join(process.cwd(), 'src/components/AppHeader.tsx'), 'utf8');
        const start = src.indexOf('const handleExportStorytownFile');
        const body = src.slice(start, src.indexOf('};', start));
        expect(body).toContain('exportProjectFile(');
        expect(body).not.toContain("showToast('Export failed'");
        expect(body).toMatch(/catch \(err\)/);
        expect(body).toMatch(/err instanceof Error \? err\.message/);
    });
});

describe('exportScreenplay — the same function as the File menu PDF / FDX / Fountain', () => {
    function menuDoor() {
        let io: ReturnType<typeof useFountainIO> | null = null;
        const Probe = () => { io = useFountainIO(); return null; };
        renderToStaticMarkup(createElement(Probe));
        return io!;
    }

    it('the menu (useFountainIO) and the AD both call exportScreenplay(format)', async () => {
        exportScreenplay.mockReturnValue({ format: 'fdx', fileName: 'Maya.fdx', sizeBytes: 1200, via: 'download' });
        const io = menuDoor();
        io.exportFdx(); io.exportFountain(); io.exportPdf();
        expect(exportScreenplay.mock.calls.map((c) => c[0])).toEqual(['fdx', 'fountain', 'pdf']);
        exportScreenplay.mockClear();
        const out = await executeADTool({ tool: 'exportScreenplay', args: { format: 'fdx' } });
        expect(exportScreenplay).toHaveBeenCalledWith('fdx');
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toContain('Maya.fdx');
    });
    it('the menu toasts the REAL error (loud)', () => {
        exportScreenplay.mockImplementation(() => { throw new Error('There is no screenplay open to export.'); });
        const show = vi.spyOn(useToastStore.getState(), 'showToast');
        menuDoor().exportFountain();
        expect(show).toHaveBeenCalledWith(expect.stringContaining('There is no screenplay open to export.'), 'error');
        show.mockRestore();
    });
    it('the AD gets the REAL error', async () => {
        exportScreenplay.mockImplementation(() => { throw new Error('There is no screenplay open to export.'); });
        const out = await executeADTool({ tool: 'exportScreenplay', args: { format: 'fountain' } });
        expect(out.result.ok).toBe(false);
        expect(out.result.message).toContain('There is no screenplay open to export.');
    });
    it('PDF says the print window opened (no file name invented)', async () => {
        exportScreenplay.mockReturnValue({ format: 'pdf', fileName: null, sizeBytes: null, via: 'print-window' });
        const out = await executeADTool({ tool: 'exportScreenplay', args: { format: 'pdf' } });
        expect(out.result.ok).toBe(true);
        expect(out.result.message).toMatch(/Save as PDF/);
    });
    it('format validation: only pdf, fdx, fountain', async () => {
        for (const bad of ['docx', '']) {
            const out = await executeADTool({ tool: 'exportScreenplay', args: { format: bad } });
            expect(out.result.ok, bad).toBe(false);
        }
        expect(exportScreenplay).not.toHaveBeenCalled();
        const out = await executeADTool({ tool: 'exportScreenplay', args: { format: 'docx' } });
        expect(out.result.message).toMatch(/pdf, fdx, fountain/);
    });
    it('AD-CALL-1: "PDF " clearly means pdf → runs as pdf and says which it used', async () => {
        exportScreenplay.mockReturnValue({ format: 'pdf', fileName: null, sizeBytes: null, via: 'print-window' });
        const out = await executeADTool({ tool: 'exportScreenplay', args: { format: 'PDF ' } });
        expect(exportScreenplay.mock.calls[0][0]).toBe('pdf');
        expect(out.result.message).toMatch(/\(format: used "pdf" for "PDF "\)$/);
    });
});

describe('the plain exportScreenplay refuses a bad format itself (the hook door has no schema)', () => {
    it('throws the real reason', async () => {
        const real = await vi.importActual<typeof import('@/lib/screenplay-export')>('@/lib/screenplay-export');
        expect(() => real.exportScreenplay('docx' as never)).toThrow(/pdf, fdx or fountain/);
    });
});

describe('state report names the export tools by key (no "export isn\'t open to me")', () => {
    it('a files line naming exportProject + exportScreenplay', () => {
        const lines = canDoNowLines({
            projectName: 'Maya', path: '/write', timeline: null, openShotId: null, selectedShotIds: [],
            scenes: 1, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null,
        });
        const line = lines.find((l) => /exportProject/.test(l));
        expect(line).toBeTruthy();
        expect(line).toContain('exportScreenplay');
        expect(line).not.toMatch(/not possible/i);
    });
});
