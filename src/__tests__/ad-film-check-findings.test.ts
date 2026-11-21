/* AD-F1 — the AD runs the SAME Film Check as the toolbar button, waits for it, and gets the
   real findings back (live hole 2026-11-04: it only opened the Writer's Room and said
   "started"). It no longer moves the director to another page. readFilmCheck reads the saved
   findings for free and says when the script changed since. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const fetchAI = vi.fn();
vi.mock('@/lib/fetchAI', () => ({
    fetchAI: (url: string, init?: RequestInit) => fetchAI(url, init),
    recordUsageFromResponse: () => {},
}));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({}), getSelectedBrain: () => undefined }));

type Line = { id: string; type: string; text: string };
let lines: Line[] = [];
vi.mock('@/stores/screenplay-store', () => ({
    useScreenplayStore: { getState: () => ({ document: { lines } }) },
}));

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
});

import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { LOOK_ONLY_TOOLS } from '@/lib/assistant-director/ad-honesty';
import { useProjectStore } from '@/stores/project-store';
import { _resetFilmCheckRunState, subscribeFilmCheck, readSavedFilmCheck, filmCheckProjectKey, type FilmCheckEvent } from '@/lib/film-check-run';
import { screenplayPrintout } from '@/lib/screenplay-record';

const finding = (i: number) => ({
    quote: `She remembers summer ${i}`, reason: 'A memory is not visible.', suggestion: `She holds photo ${i}.`, kind: 'idea', severity: 'warning',
});
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
const SCRIPT: Line[] = [
    { id: 'l1', type: 'scene-heading', text: 'INT. KITCHEN - DAY' },
    { id: 'l2', type: 'action', text: 'Maya remembers summer 1.' },
];
const keyNow = () => {
    const p = useProjectStore.getState().project!;
    return filmCheckProjectKey(p.id, p.concepts?.find((c) => c.id === p.selectedConceptId)?.id)!;
};

describe('runFilmCheck — the AD gets the real findings back', () => {
    beforeEach(() => {
        mem.clear(); fetchAI.mockReset(); _resetFilmCheckRunState();
        lines = SCRIPT.map((l) => ({ ...l }));
        useProjectStore.getState().newProject('Maya Test');
    });

    it('still asks first (it uses the AI)', async () => {
        const t = getADTool('runFilmCheck')!;
        expect(t.classification).toBe('costly');
        expect((await executeADTool({ tool: 'runFilmCheck', args: {} })).status).toBe('needs-approval');
        expect(fetchAI).not.toHaveBeenCalled();
    });

    it('sends the button\'s script text, waits, and returns the count + up to 8 findings', async () => {
        fetchAI.mockResolvedValue(reply({ findings: Array.from({ length: 11 }, (_, i) => finding(i + 1)), truncated: false }));
        const events: FilmCheckEvent[] = [];
        const off = subscribeFilmCheck((e) => events.push(e));
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        off();
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        const body = JSON.parse(String(fetchAI.mock.calls[0][1].body));
        expect(body.screenplay).toBe(screenplayPrintout(SCRIPT as never));   // the SAME text the button sends
        const data = out.result.data as { count: number; findings: Array<Record<string, string>> };
        expect(data.count).toBe(11);
        expect(data.findings).toHaveLength(8);
        expect(data.findings[0]).toEqual({ quote: 'She remembers summer 1', reason: 'A memory is not visible.', suggestion: 'She holds photo 1.' });
        expect(out.result.message).toMatch(/found 11 things a camera can't shoot/);
        expect(out.result.message).toContain('"She remembers summer 1"');
        expect(out.result.message).toMatch(/\+3 more/);
        // saved where the Film Check panel reads it, and a mounted panel heard it
        expect(readSavedFilmCheck(keyNow())!.findings).toHaveLength(11);
        expect(events.map((e) => e.kind)).toEqual(['start', 'done']);
        expect(events[0].projectKey).toBe(keyNow());
    });

    it('no longer moves the director to another page', async () => {
        fetchAI.mockResolvedValue(reply({ findings: [] }));
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(out.status).toBe('done');
        if (out.status !== 'done') return;
        expect(JSON.stringify(out.result.data ?? {})).not.toContain('navigateTo');
        expect(out.result.message).toMatch(/found nothing a camera can't shoot/);
    });

    it('a failed check is loud and real — never "try again"', async () => {
        fetchAI.mockResolvedValue(reply({ error: 'Your script AI key was refused by the provider.' }, 401));
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(out.status).toBe('error');
        if (out.status !== 'error') return;
        expect(out.result.message).toBe('Film Check did not run: Your script AI key was refused by the provider.');
        expect(out.result.message).not.toMatch(/try again/i);
    });

    it('a check already running → says so, sends nothing new', async () => {
        let release!: (v: unknown) => void;
        fetchAI.mockReturnValue(new Promise((res) => { release = res; }));
        const first = executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        await vi.waitFor(() => expect(fetchAI).toHaveBeenCalledTimes(1));
        const second = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(second.status).toBe('error');
        if (second.status === 'error') expect(second.result.message).toMatch(/already running/);
        release(reply({ findings: [] }));
        expect((await first).status).toBe('done');
        expect(fetchAI).toHaveBeenCalledTimes(1);
    });

    it('refuses with no screenplay', async () => {
        lines = [];
        const out = await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        expect(out.status).toBe('error');
        expect(fetchAI).not.toHaveBeenCalled();
    });
});

describe('readFilmCheck — the saved findings, free', () => {
    beforeEach(() => {
        mem.clear(); fetchAI.mockReset(); _resetFilmCheckRunState();
        lines = SCRIPT.map((l) => ({ ...l }));
        useProjectStore.getState().newProject('Maya Test');
    });

    it('is a free reading tool in the write department, shown on every page', () => {
        const t = getADTool('readFilmCheck')!;
        expect(t.classification).toBe('reversible');
        expect(t.reads).toBe(true);
        expect(t.area).toBe('write');
        expect(LOOK_ONLY_TOOLS.has('readFilmCheck')).toBe(true);
    });

    it('says when Film Check never ran', async () => {
        const out = await executeADTool({ tool: 'readFilmCheck', args: {} });
        expect(out.status).toBe('done');
        if (out.status === 'done') expect(out.result.message).toMatch(/has not been run/);
    });

    it('reads the findings back, then reports stale after a script change — with no AI call', async () => {
        fetchAI.mockResolvedValue(reply({ findings: [finding(1), finding(2)] }));
        await executeADTool({ tool: 'runFilmCheck', args: {} }, { approved: true });
        fetchAI.mockReset();

        const fresh = await executeADTool({ tool: 'readFilmCheck', args: {} });
        expect(fresh.status).toBe('done');
        if (fresh.status !== 'done') return;
        expect(fresh.result.data).toMatchObject({ ran: true, changedSince: false, count: 2 });
        expect(fresh.result.message).toMatch(/2 open findings/);

        lines.push({ id: 'l3', type: 'action', text: 'She feels lost.' });
        const stale = await executeADTool({ tool: 'readFilmCheck', args: {} });
        if (stale.status !== 'done') throw new Error('readFilmCheck failed');
        expect(stale.result.data).toMatchObject({ ran: true, changedSince: true, count: 2 });
        expect(stale.result.message).toMatch(/changed since that check/);
        expect(fetchAI).not.toHaveBeenCalled();
    });
});
