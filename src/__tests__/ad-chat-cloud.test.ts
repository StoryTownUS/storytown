/* AD-M1 — the AD chat in the cloud (ad-chat-cloud.ts + the store's numbering/window).
   An in-memory fake stands in for Supabase (same contract: insert-ignoring-existing, archive = set
   archived_at, NO delete). Covers: save order + batching, retry on failure (loud, never dropped),
   load last 50 + paging, Clear archives (nothing deleted), the one-time move (idempotent, failure
   leaves local intact), signed out = today's behaviour. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0,
    };
});
import { useADConversationStore, localWindowOf, AD_CHAT_WINDOW, type ADTurn } from '@/stores/ad-conversation-store';
import { createADChatCloud, installADChatCloud, _resetADChatCloudForTests, turnForCloud, type ADChatBackend, type ADChatRow } from '@/lib/assistant-director/ad-chat-cloud';
import { earlierRows, earlierLabel } from '@/components/assistant-director/ADEarlierChat';

/* ─── The fake cloud ─── */
function fakeCloud() {
    const rows = new Map<string, ADChatRow & { project: string }>();
    const k = (p: string, s: number) => `${p}:${s}`;
    const all = (p: string) => [...rows.values()].filter((r) => r.project === p);
    const calls = { insert: 0, archive: 0 };
    let failInsert: string | null = null;
    let user: string | null = 'u1';
    const strip = (r: ADChatRow & { project: string }): ADChatRow => ({ seq: r.seq, role: r.role, hidden: r.hidden, turn: r.turn, archived_at: r.archived_at });
    const backend: ADChatBackend = {
        userId: async () => user,
        insertIgnoringExisting: async (_u, p, list) => {
            calls.insert++;
            if (failInsert) throw new Error(failInsert);
            for (const r of list) if (!rows.has(k(p, r.seq))) rows.set(k(p, r.seq), { ...r, archived_at: null, project: p, turn: JSON.parse(JSON.stringify(r.turn)) });
        },
        rowsAt: async (_u, p, seqs) => seqs.map((s) => rows.get(k(p, s))).filter(Boolean).map((r) => strip(r!)),
        maxSeq: async (_u, p) => Math.max(-1, ...all(p).map((r) => r.seq)),
        maxArchivedSeq: async (_u, p) => Math.max(-1, ...all(p).filter((r) => r.archived_at).map((r) => r.seq)),
        latest: async (_u, p, limit, before, currentOnly) => all(p)
            .filter((r) => (before === null || r.seq < before) && (!currentOnly || !r.archived_at))
            .sort((a, b) => b.seq - a.seq).slice(0, limit).map(strip),
        countBefore: async (_u, p, before, currentOnly) => all(p).filter((r) => r.seq < before && (!currentOnly || !r.archived_at)).length,
        range: async (_u, p, from, to) => all(p).filter((r) => !r.archived_at && r.seq >= from && r.seq <= to).sort((a, b) => a.seq - b.seq).map(strip),
        archiveThrough: async (_u, p, through, at) => { calls.archive++; for (const r of all(p)) if (!r.archived_at && r.seq <= through) r.archived_at = at; },
        getSummary: async () => null,
        putSummary: async () => {},
    };
    return {
        backend, rows, calls, all,
        failInsertWith: (m: string | null) => { failInsert = m; },
        signOut: () => { user = null; },
        seed: (p: string, n: number, archivedThrough = -1) => {
            for (let s = 0; s < n; s++) rows.set(k(p, s), {
                project: p, seq: s, role: s % 2 ? 'assistant' : 'user', hidden: false,
                turn: { role: s % 2 ? 'assistant' : 'user', content: `m${s}` }, archived_at: s <= archivedThrough ? '2026-11-01T00:00:00Z' : null,
            });
        },
    };
}

const store = () => useADConversationStore.getState();
function resetStore(byProject: Record<string, ADTurn[]> = {}) {
    useADConversationStore.setState({
        activeProjectId: null, turns: [], byProject, seqNext: {}, panelStart: {}, cloudSaved: {}, chatSummary: {},
        earlier: [], earlierMore: 0, panelOlder: 0, chatSaveError: null, streaming: '', pending: null,
    });
}
const say = (content: string, role: 'user' | 'assistant' = 'user'): ADTurn => ({ role, content });

let notify: ReturnType<typeof vi.fn>;
beforeEach(() => {
    vi.useFakeTimers();
    _resetADChatCloudForTests();
    resetStore();
    notify = vi.fn();
});
afterEach(() => { vi.useRealTimers(); _resetADChatCloudForTests(); });

/** Open p1 signed in (empty cloud → a cloud chat with nothing yet). */
async function openSignedIn(f = fakeCloud()) {
    const cloud = installADChatCloud(f.backend, { notify, debounceMs: 1000, retryMs: [2000] });
    store().syncProject('p1');
    await cloud.openProject('p1');
    return { f, cloud };
}

describe('save: every new turn, batched (~1 s), in order', () => {
    it('three quick turns → ONE batch after the debounce, numbered 0,1,2 in order', async () => {
        const { f, cloud } = await openSignedIn();
        store().addTurn(say('one')); store().addTurn(say('two', 'assistant')); store().addTurn(say('three'));
        expect(f.rows.size).toBe(0); // nothing before the debounce
        await vi.advanceTimersByTimeAsync(999);
        expect(f.rows.size).toBe(0);
        await vi.advanceTimersByTimeAsync(1);
        await cloud.flush();
        expect(f.calls.insert).toBe(1);
        expect(f.all('p1').sort((a, b) => a.seq - b.seq).map((r) => [r.seq, r.role, r.turn.content])).toEqual([
            [0, 'user', 'one'], [1, 'assistant', 'two'], [2, 'user', 'three'],
        ]);
        expect(store().cloudSaved.p1).toBe(2);
    });

    it('a failed save is LOUD (panel line + bell with the reason), stays queued, and is retried — never dropped', async () => {
        const { f, cloud } = await openSignedIn();
        f.failInsertWith('network is down');
        store().addTurn(say('keep me'));
        await vi.advanceTimersByTimeAsync(1000);
        await cloud.flush();
        expect(store().chatSaveError).toContain('network is down');
        expect(notify).toHaveBeenCalledWith(expect.stringContaining('network is down'), 'error');
        expect(cloud.pending().p1).toBe(1);
        // the browser still holds it — and its save keeps it even past the 50-entry window
        expect(store().turns.map((t) => t.content)).toEqual(['keep me']);
        // the cloud comes back → the retry lands it, the line clears
        f.failInsertWith(null);
        await vi.advanceTimersByTimeAsync(2000);
        await cloud.flush();
        expect(f.all('p1').map((r) => r.turn.content)).toEqual(['keep me']);
        expect(store().chatSaveError).toBeNull();
        expect(cloud.pending().p1).toBeUndefined();
    });

    it('the bell rings once per reason, not on every retry', async () => {
        const { f, cloud } = await openSignedIn();
        f.failInsertWith('network is down');
        store().addTurn(say('x'));
        for (let i = 0; i < 4; i++) { await vi.advanceTimersByTimeAsync(2000); await cloud.flush(); }
        expect(notify.mock.calls.filter((c) => c[1] === 'error')).toHaveLength(1);
    });

    it('the browser keeps the last 50 + every unsaved turn (offline buffer), never the whole saved history', () => {
        const turns: ADTurn[] = Array.from({ length: 120 }, (_, i) => ({ ...say(`m${i}`), seq: i }));
        expect(localWindowOf(turns, undefined)).toHaveLength(120); // browser-only chat = today's behaviour
        expect(localWindowOf(turns, 119).map((t) => t.seq)).toEqual(turns.slice(-AD_CHAT_WINDOW).map((t) => t.seq));
        // saved only through 9 → 10..69 are unsaved and must stay too
        expect(localWindowOf(turns, 9)).toHaveLength(110);
    });

    it('the cloud copy drops display URLs (blob: dies) but keeps the durable media key', () => {
        const t: ADTurn = { role: 'assistant', content: 'here', seq: 3, image: { url: 'blob:x', prompt: 'a', mediaKey: 'mk1' } as ADTurn['image'] };
        expect(turnForCloud(t).image).toEqual({ url: '', prompt: 'a', mediaKey: 'mk1' });
    });
});

describe('load: the last 50 on open, then 50 more per click', () => {
    it('opens on the latest 50 not-archived entries; "Show earlier" pages 50, then the rest', async () => {
        const f = fakeCloud();
        f.seed('p1', 120);
        const cloud = createADChatCloud(f.backend, { notify });
        store().syncProject('p1');
        await cloud.openProject('p1');
        expect(store().turns.map((t) => t.seq)).toEqual(Array.from({ length: 50 }, (_, i) => 70 + i));
        expect(store().earlierMore).toBe(70);
        expect(store().panelOlder).toBe(70);
        expect(store().seqNext.p1).toBe(120);
        await cloud.loadEarlier('p1');
        expect(store().earlier.map((t) => t.seq)).toEqual(Array.from({ length: 50 }, (_, i) => 20 + i));
        expect(store().earlierMore).toBe(20);
        await cloud.loadEarlier('p1');
        expect(store().earlier).toHaveLength(70);
        expect(store().earlierMore).toBe(0);
        expect(earlierLabel(20)).toBe('Show earlier messages · 20 more');
    });

    it('a new turn after loading continues the numbering (never reuses a number)', async () => {
        const f = fakeCloud();
        f.seed('p1', 60);
        const cloud = installADChatCloud(f.backend, { notify, debounceMs: 10 });
        store().syncProject('p1');
        await cloud.openProject('p1');
        store().addTurn(say('next'));
        expect(store().turns.at(-1)?.seq).toBe(60);
        await vi.advanceTimersByTimeAsync(10); await cloud.flush();
        expect(f.rows.get('p1:60')?.turn.content).toBe('next');
    });
});

describe('Clear conversation = archive (nothing deleted)', () => {
    it('sets archived_at on the panel\'s entries; every row stays; they come back under "Archived"', async () => {
        const { f, cloud } = await openSignedIn();
        for (const m of ['a', 'b', 'c']) store().addTurn(say(m));
        await vi.advanceTimersByTimeAsync(1000); await cloud.flush();
        store().clearThread();
        await vi.advanceTimersByTimeAsync(0); await cloud.flush();
        expect(f.rows.size).toBe(3);                                  // nothing deleted
        expect(f.all('p1').every((r) => r.archived_at)).toBe(true);    // all archived
        expect(store().turns).toEqual([]);
        expect(store().panelStart.p1).toBe(3);
        expect(store().earlierMore).toBe(3);                           // still one click away
        // the backend has no delete at all (the table has no delete policy either)
        expect(Object.keys(f.backend).some((k) => /delete|remove/i.test(k))).toBe(false);
        // a fresh open: the panel is empty, the archive is reachable
        await cloud.openProject('p1');
        expect(store().turns).toEqual([]);
        await cloud.loadEarlier('p1');
        expect(earlierRows(store().earlier).map((r) => r.kind === 'divider' ? `— ${r.label}` : r.turn.content))
            .toEqual(['— Archived', 'a', 'b', 'c', '— Current chat']);
        // the next turn is numbered after the archive
        store().addTurn(say('fresh'));
        expect(store().turns[0].seq).toBe(3);
    });

    it('a Clear that never reached the cloud is applied on the next open (the old chat does not come back)', async () => {
        const f = fakeCloud();
        f.seed('p1', 5);
        const cloud = createADChatCloud(f.backend, { notify });
        store().syncProject('p1');
        useADConversationStore.setState({ panelStart: { p1: 5 }, cloudSaved: { p1: 4 }, seqNext: { p1: 5 } });
        await cloud.openProject('p1');
        expect(f.all('p1').every((r) => r.archived_at)).toBe(true);
        expect(store().turns).toEqual([]);
    });
});

describe('one-time move of the browser chat', () => {
    const local = (): ADTurn[] => [say('first'), say('second', 'assistant'), say('third')].map((t, i) => ({ ...t, seq: i }));

    it('uploads the browser chat in order, then marks it a cloud chat (trim to 50 on the next save)', async () => {
        const f = fakeCloud();
        resetStore({ p1: local() });
        const cloud = createADChatCloud(f.backend, { notify });
        store().syncProject('p1');
        await cloud.openProject('p1');
        expect(f.all('p1').sort((a, b) => a.seq - b.seq).map((r) => r.turn.content)).toEqual(['first', 'second', 'third']);
        expect(store().cloudSaved.p1).toBe(2);
        expect(store().turns.map((t) => t.content)).toEqual(['first', 'second', 'third']);
    });

    it('is idempotent: running it again adds nothing', async () => {
        const f = fakeCloud();
        resetStore({ p1: local() });
        const cloud = createADChatCloud(f.backend, { notify });
        store().syncProject('p1');
        await cloud.openProject('p1');
        // as if the "moved" mark were lost (another tab, a crash): the move runs again
        useADConversationStore.setState({ cloudSaved: {} });
        await cloud.openProject('p1');
        expect(f.rows.size).toBe(3);
        expect(store().turns).toHaveLength(3);
    });

    it('a failure leaves the browser chat intact and says so', async () => {
        const f = fakeCloud();
        f.failInsertWith('the chat table is not set up');
        resetStore({ p1: local() });
        const cloud = createADChatCloud(f.backend, { notify });
        store().syncProject('p1');
        await cloud.openProject('p1');
        expect(store().cloudSaved.p1).toBeUndefined();          // still a browser-only chat
        expect(store().byProject.p1.map((t) => t.content)).toEqual(['first', 'second', 'third']);
        expect(notify).toHaveBeenCalledWith(expect.stringMatching(/could not be moved.*not set up.*still here/), 'error');
    });
});

describe('signed out = today\'s behaviour', () => {
    it('nothing is sent; the chat stays whole in the browser', async () => {
        const f = fakeCloud();
        f.signOut();
        const cloud = installADChatCloud(f.backend, { notify, debounceMs: 10 });
        store().syncProject('p1');
        await cloud.openProject('p1');
        for (let i = 0; i < 70; i++) store().addTurn(say(`m${i}`));
        await vi.advanceTimersByTimeAsync(50); await cloud.flush();
        expect(f.rows.size).toBe(0);
        expect(store().cloudSaved.p1).toBeUndefined();
        expect(localWindowOf(store().byProject.p1, store().cloudSaved.p1)).toHaveLength(70);
        expect(notify).not.toHaveBeenCalled();
    });
});
