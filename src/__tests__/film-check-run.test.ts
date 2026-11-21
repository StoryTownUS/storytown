/* AD-F1 — Film Check: ONE run (src/lib/film-check-run.ts) behind two doors (the toolbar
   button's hook and the AD). It sends the same request the hook always sent, saves to the
   same localStorage key/shape, and tells every listener when a run starts / ends. */

import { describe, it, expect, beforeEach, vi } from 'vitest';

const fetchAI = vi.fn();
vi.mock('@/lib/fetchAI', () => ({
    fetchAI: (url: string, init?: RequestInit) => fetchAI(url, init),
    recordUsageFromResponse: () => {},
}));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({ openai: 'k' }), getSelectedBrain: () => undefined }));

import {
    runFilmCheck, subscribeFilmCheck, readSavedFilmCheck, saveFilmCheck, filmCheckStorageKey, filmCheckProjectKey,
    isFilmCheckRunning, FilmCheckBusyError, _resetFilmCheckRunState, type FilmCheckEvent,
} from '@/lib/film-check-run';
import { findingKey } from '@/lib/film-check-marks';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
});

const F1 = { quote: 'She remembers her childhood', reason: 'A memory is not visible.', suggestion: 'She stares at an old photo.', kind: 'idea', severity: 'warning' };
const F2 = { quote: 'He feels lost', reason: 'A feeling is not visible.', suggestion: 'He turns in circles at the crossroads.', kind: 'idea', severity: 'warning' };
const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });

describe('film-check-run — the one Film Check', () => {
    beforeEach(() => { mem.clear(); fetchAI.mockReset(); _resetFilmCheckRunState(); });

    it('keys findings by project + version, exactly like the hook always did', () => {
        expect(filmCheckProjectKey('p1', 3)).toBe('p1:3');
        expect(filmCheckProjectKey('p1', undefined)).toBe('p1:0');
        expect(filmCheckProjectKey(undefined, 3)).toBeUndefined();
        expect(filmCheckStorageKey('p1:3')).toBe('storytown-filmcheck-p1:3');
    });

    it('sends the same request, persists the same shape, and notifies listeners', async () => {
        fetchAI.mockResolvedValue(reply({ findings: [F1, F2], truncated: false }));
        const events: FilmCheckEvent[] = [];
        const off = subscribeFilmCheck((e) => events.push(e));
        const r = await runFilmCheck('p1:0', 'INT. HOUSE - DAY\n\nShe remembers her childhood.', { force: true });
        off();

        expect(r.findings).toHaveLength(2);
        expect(fetchAI).toHaveBeenCalledTimes(1);
        const [url, init] = fetchAI.mock.calls[0];
        expect(url).toBe('/api/film-spell-check');
        const body = JSON.parse(String(init.body));
        expect(body.screenplay).toContain('She remembers her childhood');
        expect(body.llmKeys).toEqual({ openai: 'k' });

        const saved = JSON.parse(mem.get('storytown-filmcheck-p1:0')!);
        expect(saved.findings).toHaveLength(2);
        expect(saved.checkedText).toBe('INT. HOUSE - DAY\n\nShe remembers her childhood.');
        expect(typeof saved.at).toBe('number');
        expect(saved.left).toEqual([]);

        expect(events.map((e) => e.kind)).toEqual(['start', 'done']);
        expect(events[1]).toMatchObject({ projectKey: 'p1:0', findings: [F1, F2] });
    });

    it('never raises a phrase the writer chose to keep ("Leave it")', async () => {
        saveFilmCheck('p1:0', [], { checkedText: 'old', left: [findingKey(F1 as never)] });
        fetchAI.mockResolvedValue(reply({ findings: [F1, F2] }));
        const r = await runFilmCheck('p1:0', 'new script', { force: true });
        expect(r.findings.map((f) => f.quote)).toEqual(['He feels lost']);
        expect(readSavedFilmCheck('p1:0')!.left).toEqual([findingKey(F1 as never)]);
    });

    it('throws the REAL error (route message / HTTP status) and notifies it', async () => {
        fetchAI.mockResolvedValue(reply({ error: 'No AI key for scripts — add one in Settings.' }, 400));
        const events: FilmCheckEvent[] = [];
        const off = subscribeFilmCheck((e) => events.push(e));
        await expect(runFilmCheck('p1:0', 'x', { force: true })).rejects.toThrow('No AI key for scripts — add one in Settings.');
        off();
        expect(events.at(-1)).toMatchObject({ kind: 'error', error: 'No AI key for scripts — add one in Settings.' });
        fetchAI.mockResolvedValue({ ok: false, status: 502, json: async () => { throw new Error('not json'); } });
        await expect(runFilmCheck('p1:0', 'x', { force: true })).rejects.toThrow('HTTP 502');
        expect(isFilmCheckRunning('p1:0')).toBe(false);
    });

    it('refuses a second run while one is in flight (busy), and frees the slot after', async () => {
        let release!: (v: unknown) => void;
        fetchAI.mockReturnValue(new Promise((res) => { release = res; }));
        const first = runFilmCheck('p1:0', 'x', { force: true });
        expect(isFilmCheckRunning('p1:0')).toBe(true);
        await expect(runFilmCheck('p1:0', 'x', { force: true })).rejects.toBeInstanceOf(FilmCheckBusyError);
        release(reply({ findings: [] }));
        await first;
        expect(isFilmCheckRunning('p1:0')).toBe(false);
    });

    it('an autosave (not forced) skips an unchanged script and a run within 90 s', async () => {
        fetchAI.mockResolvedValue(reply({ findings: [F1] }));
        await runFilmCheck('p1:0', 'same', { force: true });
        expect((await runFilmCheck('p1:0', 'same')).skipped).toBe('unchanged');
        expect((await runFilmCheck('p1:0', 'changed')).skipped).toBe('too-soon');
        expect(fetchAI).toHaveBeenCalledTimes(1);
    });
});
