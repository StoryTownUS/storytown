/* AD-M1b — the written summary after a RELOAD (the live miss, Maya Test 2026-11-05).
   State: a long cloud chat; the browser reloads and keeps only the last 50 entries; the older ones live
   only in the cloud. Once ≥20 entries are out of the AD's window, the send path must ASK for a summary
   (POST /api/ad-chat-summary), and every "no summary, no note" path must be loud (console.error + bell).
   The live miss: after the reload the in-memory `panelOlder` was 0 (it is not saved; only a finished cloud
   load sets it), so the window saw nothing dropped → no summary, no droppedNote, no word said. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
const h = vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0,
    };
    return { mem, bell: vi.fn() };
});
vi.mock('@/stores/error-log-store', () => ({ bell: h.bell }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({ openai: 'user-key' }) }));

import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';
import { installADChatCloud, _resetADChatCloudForTests, type ADChatBackend, type ADChatRow } from '@/lib/assistant-director/ad-chat-cloud';
import { olderForSend, _resetSummaryFailuresForTests, SUMMARY_EVERY } from '@/lib/assistant-director/ad-chat-summary';
import { sendWindow, olderOnlyInCloud, droppedNote, SUMMARY_PREFIX } from '@/lib/assistant-director/ad-send-order';

function fakeCloud() {
    const rows = new Map<number, ADChatRow>();
    const all = () => [...rows.values()];
    const backend: ADChatBackend = {
        userId: async () => 'u1',
        insertIgnoringExisting: async (_u, _p, list) => { for (const r of list) if (!rows.has(r.seq)) rows.set(r.seq, { ...r, archived_at: null, turn: JSON.parse(JSON.stringify(r.turn)) }); },
        rowsAt: async (_u, _p, seqs) => seqs.map((s) => rows.get(s)).filter(Boolean) as ADChatRow[],
        maxSeq: async () => Math.max(-1, ...all().map((r) => r.seq)),
        maxArchivedSeq: async () => Math.max(-1, ...all().filter((r) => r.archived_at).map((r) => r.seq)),
        latest: async (_u, _p, limit, before, currentOnly) => all()
            .filter((r) => (before === null || r.seq < before) && (!currentOnly || !r.archived_at))
            .sort((a, b) => b.seq - a.seq).slice(0, limit),
        countBefore: async (_u, _p, before, currentOnly) => all().filter((r) => r.seq < before && (!currentOnly || !r.archived_at)).length,
        range: async (_u, _p, from, to) => all().filter((r) => !r.archived_at && r.seq >= from && r.seq <= to).sort((a, b) => a.seq - b.seq),
        archiveThrough: async () => {},
        getSummary: async () => null,
        putSummary: async () => {},
    };
    return { backend, rows };
}

const store = () => useADConversationStore.getState();
const fresh = () => useADConversationStore.setState({
    activeProjectId: null, turns: [], byProject: {}, seqNext: {}, panelStart: {}, cloudSaved: {}, chatSummary: {},
    earlier: [], earlierMore: 0, panelOlder: 0, chatSaveError: null, streaming: '', pending: null,
});

/** The live chat: quick notes ("Noted N", no tools) and every third one a tool question (step line + studio note). */
function talk(n: number) {
    for (let i = 0; i < n; i++) {
        store().addTurn({ role: 'user', content: `Quick note ${i}: the rain scene stays blue. Reply 'Noted ${i}', no tools.` });
        if (i % 3 === 2) {
            store().addTurn({ role: 'assistant', content: '', step: `Reading scene ${i}` });
            store().addTurn({ role: 'user', content: `[studio] readScene done: scene ${i} has 4 lines.`, hidden: true });
        }
        store().addTurn({ role: 'assistant', content: `Noted ${i}.` });
    }
}

/** EXACTLY what use-assistant-director's send path does for the older part. */
async function olderPart() {
    const conv = store();
    const pid = conv.activeProjectId;
    const older = olderOnlyInCloud({
        panelOlder: conv.panelOlder,
        panelStart: pid ? conv.panelStart[pid] : undefined,
        inCloud: !!pid && conv.cloudSaved[pid] !== undefined,
        firstHeldSeq: conv.turns.find((t) => typeof t.seq === 'number')?.seq,
    });
    const win = sendWindow(conv.turns.filter((t) => !t.step), older);
    return { win, ...(await olderForSend(pid, win)) };
}

const okSummary = { text: 'Decisions: the rain scene stays blue.', words: 6, inputTokens: 1, outputTokens: 1, cost: 0, model: 'm', provider: 'p' };
let fetchMock: ReturnType<typeof vi.fn>;
let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    vi.useFakeTimers();
    _resetADChatCloudForTests(); _resetSummaryFailuresForTests();
    h.mem.clear(); h.bell.mockReset(); fresh();
    fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => okSummary }));
    vi.stubGlobal('fetch', fetchMock);
    errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); errSpy.mockRestore(); _resetADChatCloudForTests(); });

/** Build a cloud chat, then RELOAD: the persisted browser copy (the last 50) comes back. `openCloud` = whether
 *  the cloud load then finishes (sets panelOlder) — live it did not. */
async function buildThenReload(exchanges: number, openCloud: boolean) {
    const f = fakeCloud();
    let cloud = installADChatCloud(f.backend, { debounceMs: 10 });
    store().syncProject('p1');
    await cloud.openProject('p1');
    talk(exchanges);
    await vi.advanceTimersByTimeAsync(20); await cloud.flush();
    // ── reload ──
    const saved = h.mem.get('storytown-ad-conversation')!;
    _resetADChatCloudForTests(); fresh();
    h.mem.set('storytown-ad-conversation', saved);
    await useADConversationStore.persist.rehydrate();
    expect(store().turns.length).toBe(50);              // the browser kept the last 50
    expect(store().panelOlder).toBe(0);                  // in memory only: nothing knows the older ones yet
    expect(store().cloudSaved.p1).toBe(f.rows.size - 1); // a cloud chat, everything saved
    cloud = installADChatCloud(f.backend, { debounceMs: 10 });
    if (openCloud) await cloud.openProject('p1');
    return { f, cloud };
}

describe('AD-M1b: the summary after a reload (local window of 50, older ones only in the cloud)', () => {
    it('reload, the cloud load never set panelOlder (the live state) → a summary is still requested once ≥20 entries are out of the window', async () => {
        await buildThenReload(40, false);
        const firstHeld = store().turns[0].seq as number;
        expect(firstHeld).toBeGreaterThanOrEqual(SUMMARY_EVERY);
        expect(store().panelOlder).toBe(0);
        const { win, note, summaryChars } = await olderPart();
        expect(win.dropped).toBeGreaterThanOrEqual(firstHeld);
        expect(win.droppedThroughSeq).toBeGreaterThanOrEqual(firstHeld - 1);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(String(fetchMock.mock.calls[0][0])).toBe('/api/ad-chat-summary');
        const body = JSON.parse((fetchMock.mock.calls[0][1] as { body: string }).body);
        expect(body.llmKeys).toEqual({ openai: 'user-key' });   // the user's own key → route() on the server
        expect(body.transcript).toMatch(/^Director: Quick note 0:/); // the very first entry (from the cloud)
        expect(note.startsWith(SUMMARY_PREFIX)).toBe(true);
        expect(summaryChars).toBe(note.length);
        expect(store().chatSummary.p1?.coversThroughSeq).toBeLessThanOrEqual(win.droppedThroughSeq as number);
        expect(h.bell).not.toHaveBeenCalled();
        // the next message: covered → no second call
        await olderPart();
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('reload with the cloud load done → same: a summary is requested', async () => {
        await buildThenReload(40, true);
        expect(store().panelOlder).toBe(store().turns[0].seq);
        const { note } = await olderPart();
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(note.startsWith(SUMMARY_PREFIX)).toBe(true);
    });

    it('fewer than 20 out of the window → no summary yet, but the AD still gets the plain note (never nothing)', async () => {
        await buildThenReload(24, false);
        expect(store().turns[0].seq).toBeLessThan(SUMMARY_EVERY);
        expect(store().turns[0].seq).toBeGreaterThan(0);
        const { win, note } = await olderPart();
        expect(win.dropped).toBeGreaterThan(0);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(note).toBe(droppedNote(win.dropped));
    });

    it('the summary fails → loud (console.error + bell, the real reason) and the plain note is sent', async () => {
        fetchMock.mockImplementation(async () => ({ ok: false, status: 400, json: async () => ({ error: 'no AI key is set up for writing text' }) }));
        await buildThenReload(40, false);
        const { win, note } = await olderPart();
        await vi.runAllTimersAsync();
        expect(note).toBe(droppedNote(win.dropped));
        expect(h.bell).toHaveBeenCalledWith(expect.stringContaining('no AI key is set up for writing text'), 'error', undefined, 'assistant-director');
        expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('no AI key is set up for writing text'));
    });

    it('the chat is not connected to the account yet → loud once, the plain note is sent', async () => {
        await buildThenReload(40, false);
        _resetADChatCloudForTests();
        const a = await olderPart();
        const b = await olderPart();
        await vi.runAllTimersAsync();
        expect(a.note).toBe(droppedNote(a.win.dropped));
        expect(b.note).toBe(droppedNote(b.win.dropped));
        expect(fetchMock).not.toHaveBeenCalled();
        expect(h.bell).toHaveBeenCalledTimes(1);
        expect(h.bell.mock.calls[0][0]).toContain('not connected to your account');
        expect(errSpy).toHaveBeenCalled();
    });

    it('the cloud gives none of the older entries back → loud, not a silent no-summary', async () => {
        const { f } = await buildThenReload(40, false);
        f.backend.range = async () => [];
        const { note, win } = await olderPart();
        await vi.runAllTimersAsync();
        expect(note).toBe(droppedNote(win.dropped));
        expect(h.bell).toHaveBeenCalledWith(expect.stringContaining('came back from your account'), 'error', undefined, 'assistant-director');
    });
});

describe('olderOnlyInCloud (the numbers, not only the in-memory count)', () => {
    it('cloud chat: first held seq − chat start; never below the loaded count', () => {
        expect(olderOnlyInCloud({ panelOlder: 0, panelStart: 0, inCloud: true, firstHeldSeq: 50 })).toBe(50);
        expect(olderOnlyInCloud({ panelOlder: 50, panelStart: 0, inCloud: true, firstHeldSeq: 50 })).toBe(50);
        expect(olderOnlyInCloud({ panelOlder: 0, panelStart: 30, inCloud: true, firstHeldSeq: 80 })).toBe(50);
        expect(olderOnlyInCloud({ panelOlder: 0, panelStart: 30, inCloud: true, firstHeldSeq: undefined })).toBe(0);
    });
    it('a browser-only chat holds everything → 0 (today\'s behaviour)', () => {
        expect(olderOnlyInCloud({ panelOlder: 0, panelStart: 0, inCloud: false, firstHeldSeq: 50 })).toBe(0);
    });
    it('whatever the window, something left out always gets a note', async () => {
        const turns: ADTurn[] = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}`, seq: 70 + i }));
        const win = sendWindow(turns, olderOnlyInCloud({ panelOlder: 0, panelStart: 0, inCloud: true, firstHeldSeq: 70 }));
        expect(win.dropped).toBe(70);
        expect((await olderForSend(null, win)).note).toBe(droppedNote(70));
    });
});
