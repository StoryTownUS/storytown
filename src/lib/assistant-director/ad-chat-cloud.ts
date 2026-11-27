/* ═══════════════════════════════════════════════════════════════
   ad-chat-cloud.ts — the AD chat in the cloud (AD-M1, design
   internal/ad-memory-design-2026-11-05.md §2). CLIENT ONLY.
   ───────────────────────────────────────────────────────────────
   Signed in, the cloud (`ad_chat_turns`, migration 019) is the source
   of truth; the browser keeps only the last 50 entries (fast start +
   offline buffer). Signed out, nothing here runs (today's behaviour).

   • save: every new turn is queued and sent in order, ~1 s after the
     last one (one batch at a time). A failure is LOUD (a line in the
     panel + the bell, with the reason) and the turn stays queued and
     is retried — never dropped.
   • open: on project open, any unsaved local turns are sent first,
     then the last 50 entries of the current chat are loaded.
   • earlier: "Show earlier messages" pages 50 older entries at a time
     (archived ones included).
   • archive: "Clear conversation" sets archived_at (nothing deleted).
   • move: the first signed-in open of a project whose chat is still
     only in this browser uploads it, in order, then trims local.
     Idempotent by seq; a failure leaves the browser chat intact.

   The store never imports this file: it calls the sink installed by
   installADChatCloud() (see ad-conversation-store setADChatSink).
   ═══════════════════════════════════════════════════════════════ */

import { useADConversationStore, setADChatSink, AD_CHAT_WINDOW, type ADTurn, type ADChatSummary } from '@/stores/ad-conversation-store';

/** One row of ad_chat_turns as the app reads it. */
export interface ADChatRow {
    seq: number;
    role: 'user' | 'assistant';
    hidden: boolean;
    turn: ADTurn;
    archived_at: string | null;
}

/**
 * The cloud, as the sync needs it. The real one is Supabase (supabaseChatBackend); tests pass a fake.
 * Every method THROWS an Error with the real reason on failure.
 */
export interface ADChatBackend {
    /** The signed-in user's id, or null when signed out. */
    userId(): Promise<string | null>;
    /** Insert rows; a row whose (user, project, seq) already exists is left as it is (never overwritten). */
    insertIgnoringExisting(userId: string, projectId: string, rows: Omit<ADChatRow, 'archived_at'>[]): Promise<void>;
    /** The rows with these numbers (archived or not). */
    rowsAt(userId: string, projectId: string, seqs: number[]): Promise<ADChatRow[]>;
    /** The highest number saved for this project (archived included), -1 when none. */
    maxSeq(userId: string, projectId: string): Promise<number>;
    /** The highest ARCHIVED number, -1 when nothing is archived. */
    maxArchivedSeq(userId: string, projectId: string): Promise<number>;
    /** Up to `limit` rows with seq < beforeSeq (or all when null), newest first. `currentOnly` = not archived. */
    latest(userId: string, projectId: string, limit: number, beforeSeq: number | null, currentOnly: boolean): Promise<ADChatRow[]>;
    /** How many rows have seq < beforeSeq. `currentOnly` = not archived. */
    countBefore(userId: string, projectId: string, beforeSeq: number, currentOnly: boolean): Promise<number>;
    /** Not-archived rows with fromSeq ≤ seq ≤ toSeq, oldest first (the summary's input). */
    range(userId: string, projectId: string, fromSeq: number, toSeq: number): Promise<ADChatRow[]>;
    /** Set archived_at on every not-archived row with seq ≤ throughSeq. Never deletes. */
    archiveThrough(userId: string, projectId: string, throughSeq: number, at: string): Promise<void>;
    getSummary(userId: string, projectId: string): Promise<ADChatSummary | null>;
    putSummary(userId: string, projectId: string, s: ADChatSummary): Promise<void>;
    /** AD-M2b: rewrite ONE saved turn (only a proposal's answer ever changes — migration 022 allows only that). */
    updateTurn(userId: string, projectId: string, seq: number, turn: ADTurn): Promise<void>;
}

/* ─── Turn ↔ row ─── */

/** What the cloud keeps of a turn: everything but the display URLs (blob: URLs die; the mediaKey is the durable value). */
export function turnForCloud(t: ADTurn): ADTurn {
    const { archivedAt: _a, ...rest } = t;
    const out: ADTurn = { ...rest };
    if (t.image) out.image = { ...t.image, url: '' };
    if (t.video) out.video = { ...t.video, url: '' };
    if (t.audio) out.audio = { ...t.audio, url: '' };
    return out;
}

/** A row back into a turn the panel can show (media without a display URL is not drawn). */
export function turnFromRow(r: ADChatRow): ADTurn {
    const t: ADTurn = { ...(r.turn ?? { content: '' }), role: r.role, seq: r.seq };
    if (r.hidden) t.hidden = true;
    if (typeof t.content !== 'string') t.content = String(t.content ?? '');
    for (const k of ['image', 'video', 'audio'] as const) if (t[k] && !t[k]!.url) delete t[k];
    if (r.archived_at) t.archivedAt = r.archived_at; else delete t.archivedAt;
    return t;
}

const rowOf = (t: ADTurn): Omit<ADChatRow, 'archived_at'> => ({ seq: t.seq as number, role: t.role, hidden: !!t.hidden, turn: turnForCloud(t) });

/** Same entry? (jsonb reorders keys, so compare what matters, not the JSON.) */
const sameEntry = (r: ADChatRow, t: ADTurn): boolean =>
    r.role === t.role && !!r.hidden === !!t.hidden && (r.turn?.content ?? '') === t.content && (r.turn?.step ?? '') === (t.step ?? '');

const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** A dropped connection, in the browser's / gateway's words ("Failed to fetch", "Load failed", "NetworkError…", 502/503/504). */
const DROPPED = /failed to fetch|load failed|networkerror|network request failed|\b50[234]\b/i;

/* ─── The sync ─── */

/** The plain words shown when the chat can't be saved (panel line + bell). */
export function saveFailedLine(reason: string): string {
    return `The AD chat could not be saved to your account (${reason}). It stays in this browser and the app keeps trying.`;
}

export interface ADChatCloudOptions {
    /** Debounce before a batch goes (ms). */
    debounceMs?: number;
    /** Wait before each retry after a failure (ms), last one repeats. */
    retryMs?: number[];
    /** The bell (plain words + kind). */
    notify?: (message: string, kind: 'error' | 'warning' | 'info' | 'success') => void;
    /** Wait before the ONE retry of a chat load whose connection dropped (ms, default 1500). */
    loadRetryMs?: number;
    /** Timers (tests pass fakes through vitest's fake timers; default = global). */
    now?: () => string;
}

export interface ADChatCloud {
    saveTurn(projectId: string, turn: ADTurn): void;
    archive(projectId: string, throughSeq: number): void;
    openProject(projectId: string): Promise<void>;
    /** "Show earlier messages": load the next 50 older entries above. */
    loadEarlier(projectId: string): Promise<void>;
    /** Send everything queued now (tests, page hide). */
    flush(): Promise<void>;
    /** Turns waiting to be saved (a project → count). */
    pending(): Record<string, number>;
    /** The rows the summary reads (not archived, by number). */
    range(projectId: string, fromSeq: number, toSeq: number): Promise<ADTurn[] | null>;
    putSummary(projectId: string, s: ADChatSummary): Promise<void>;
    /** AD-M2b: a saved turn changed (a director-sheet proposal got its answer). */
    updateTurn(projectId: string, turn: ADTurn): Promise<void>;
    backend: ADChatBackend;
}

export function createADChatCloud(backend: ADChatBackend, opts: ADChatCloudOptions = {}): ADChatCloud {
    const debounceMs = opts.debounceMs ?? 1000;
    const retryMs = opts.retryMs ?? [2000, 5000, 15000, 30000, 60000];
    const notify = opts.notify ?? (() => {});
    const now = opts.now ?? (() => new Date().toISOString());
    const store = useADConversationStore;

    /** Per project, the turns waiting to be saved, in number order. */
    const queue = new Map<string, ADTurn[]>();
    /** Projects whose archive (Clear) still has to reach the cloud → through which number. */
    const archiveQueue = new Map<string, number>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running: Promise<void> | null = null;
    let failures = 0;
    let lastBelled = '';

    const schedule = (ms: number) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => { timer = null; void flush(); }, ms);
    };

    const fail = (reason: string) => {
        store.getState().setChatSaveError(reason);
        // The bell once per distinct reason (a retry loop must not ring every few seconds).
        if (reason !== lastBelled) { notify(saveFailedLine(reason), 'error'); lastBelled = reason; }
        schedule(retryMs[Math.min(failures, retryMs.length - 1)]);
        failures += 1;
    };
    const ok = () => {
        failures = 0;
        if (store.getState().chatSaveError) {
            store.getState().setChatSaveError(null);
            if (lastBelled) notify('The AD chat is saved to your account again.', 'success');
        }
        lastBelled = '';
    };

    /**
     * Save turns in order. Rows that already exist are not overwritten; each is then checked: the same entry
     * (an earlier try that did land) counts as saved, a DIFFERENT entry (another device used that number)
     * makes this turn take the next free numbers, and it is sent again.
     */
    async function saveBatch(uid: string, pid: string, turns: ADTurn[]): Promise<void> {
        let batch = turns;
        for (let attempt = 0; attempt < 3 && batch.length; attempt++) {
            await backend.insertIgnoringExisting(uid, pid, batch.map(rowOf));
            const stored = await backend.rowsAt(uid, pid, batch.map((t) => t.seq as number));
            const bySeq = new Map(stored.map((r) => [r.seq, r]));
            const missing = batch.filter((t) => !bySeq.has(t.seq as number));
            if (missing.length) throw new Error(`the cloud did not keep ${missing.length} message${missing.length === 1 ? '' : 's'}`);
            const clashed = batch.filter((t) => !sameEntry(bySeq.get(t.seq as number)!, t));
            if (!clashed.length) {
                store.getState().markSaved(pid, Math.max(...batch.map((t) => t.seq as number)));
                return;
            }
            const done = batch.filter((t) => !clashed.includes(t));
            if (done.length) store.getState().markSaved(pid, Math.max(...done.map((t) => t.seq as number)));
            const top = Math.max(await backend.maxSeq(uid, pid), store.getState().seqNext[pid] - 1);
            const map: Record<number, number> = {};
            clashed.forEach((t, i) => { map[t.seq as number] = top + 1 + i; });
            store.getState().renumberTurns(pid, map);
            batch = clashed.map((t) => ({ ...t, seq: map[t.seq as number] }));
            // Re-key the queue too, so a retry sends the new numbers.
            const q = queue.get(pid);
            if (q) queue.set(pid, q.map((t) => (map[t.seq as number] !== undefined && clashed.some((c) => c.seq === t.seq) ? { ...t, seq: map[t.seq as number] } : t)));
        }
        if (batch.length) throw new Error('another device kept using the same message numbers');
    }

    async function flushOnce(): Promise<void> {
        const uid = await backend.userId();
        if (!uid) {
            // Signed out: today's behaviour. Nothing is lost — the store keeps every unsaved turn in this
            // browser (localWindowOf) and the next signed-in open of the project sends them first.
            queue.clear();
            archiveQueue.clear();
            return;
        }
        for (const [pid, turns] of [...queue.entries()]) {
            if (!turns.length) { queue.delete(pid); continue; }
            const batch = [...turns];
            await saveBatch(uid, pid, batch);
            // Remove what was sent (turns queued meanwhile stay, in order).
            const sent = new Set(batch.map((t) => t.seq));
            const after = (queue.get(pid) ?? []).filter((t) => !sent.has(t.seq));
            if (after.length) queue.set(pid, after); else queue.delete(pid);
        }
        for (const [pid, through] of [...archiveQueue.entries()]) {
            await backend.archiveThrough(uid, pid, through, now());
            archiveQueue.delete(pid);
        }
    }

    async function flush(): Promise<void> {
        if (running) { await running; if (!queue.size && !archiveQueue.size) return; }
        running = (async () => {
            try {
                await flushOnce();
                if (queue.size || archiveQueue.size) schedule(debounceMs); else ok();
            } catch (e) {
                fail(reasonOf(e));
            } finally {
                running = null;
            }
        })();
        await running;
    }

    const enqueue = (pid: string, turns: ADTurn[]) => {
        const q = queue.get(pid) ?? [];
        const have = new Set(q.map((t) => t.seq));
        for (const t of turns) if (typeof t.seq === 'number' && !have.has(t.seq)) q.push(t);
        q.sort((a, b) => (a.seq as number) - (b.seq as number));
        queue.set(pid, q);
    };

    function saveTurn(pid: string, turn: ADTurn): void {
        // Only chats that live in the cloud are saved there; a browser-only chat (signed out / not moved) is not.
        if (store.getState().cloudSaved[pid] === undefined) return;
        enqueue(pid, [turn]);
        schedule(debounceMs);
    }

    function archive(pid: string, throughSeq: number): void {
        archiveQueue.set(pid, Math.max(throughSeq, archiveQueue.get(pid) ?? -1));
        schedule(0);
    }

    /** Load the last window of the current chat into the store. */
    async function loadWindow(uid: string, pid: string): Promise<void> {
        // A Clear made here that never reached the cloud (offline, reload, signed out): apply it first, so the
        // archived chat doesn't come back as the current one.
        const localStart = store.getState().panelStart[pid] ?? 0;
        if (localStart > 0 && (await backend.maxArchivedSeq(uid, pid)) < localStart - 1) {
            await backend.archiveThrough(uid, pid, localStart - 1, now());
        }
        const [rows, cloudMax, archivedMax] = await Promise.all([
            backend.latest(uid, pid, AD_CHAT_WINDOW, null, true),
            backend.maxSeq(uid, pid),
            backend.maxArchivedSeq(uid, pid),
        ]);
        const turns = rows.map(turnFromRow).sort((a, b) => (a.seq as number) - (b.seq as number));
        const oldest = turns[0]?.seq ?? cloudMax + 1;
        const [earlierMore, panelOlder] = await Promise.all([
            backend.countBefore(uid, pid, oldest as number, false),
            backend.countBefore(uid, pid, oldest as number, true),
        ]);
        if (store.getState().activeProjectId !== pid) return; // the director moved on meanwhile
        store.getState().loadCloudWindow(pid, { turns, cloudMax, panelStart: archivedMax + 1, earlierMore, panelOlder });
        try {
            const summary = await backend.getSummary(uid, pid);
            store.getState().setChatSummary(pid, summary);
        } catch (e) {
            // The chat still works without it (the AD gets the plain "not resent" line) — but say so.
            notify(`The AD's summary of the older chat could not be read (${reasonOf(e)}). It is told those messages aren't resent instead.`, 'warning');
        }
    }

    async function openProject(pid: string): Promise<void> {
        let uid: string | null;
        try { uid = await backend.userId(); } catch (e) { notify(`The AD chat could not reach your account (${reasonOf(e)}). It stays in this browser for now.`, 'warning'); return; }
        if (!uid) return; // signed out → today's behaviour
        const s = store.getState();
        const local = (s.byProject[pid] ?? []).filter((t) => typeof t.seq === 'number');
        if (s.cloudSaved[pid] === undefined) {
            // One-time move: this project's chat so far lived only in this browser.
            if (local.length) {
                try {
                    await saveBatch(uid, pid, local);
                } catch (e) {
                    notify(`Your earlier AD chat could not be moved to your account (${reasonOf(e)}). It is still here in this browser — the app will try again next time.`, 'error');
                    return; // local stays intact and browser-only
                }
            }
            store.getState().markSaved(pid, Math.max(-1, ...local.map((t) => t.seq as number)));
        } else {
            // Turns written while offline / before a reload: send them first, so the cloud holds everything.
            const savedThrough = s.cloudSaved[pid];
            const unsaved = local.filter((t) => (t.seq as number) > savedThrough);
            if (unsaved.length) {
                enqueue(pid, unsaved);
                await flush();
                // Not saved → the error line + bell are up; keep the local view. (A turn added DURING the flush is not
                // a failure: load the window anyway — loadCloudWindow keeps the newer turns. AD-M1b: skipping the load
                // here left panelOlder 0 with no word said.)
                if (store.getState().chatSaveError) return;
            }
        }
        try {
            await loadWindow(uid, pid);
        } catch (e) {
            // ai-fallback-honest B (live: "could not be loaded … (TypeError: Failed to fetch)"): a dropped connection
            // is tried ONCE more after a short wait (a read — safe to repeat); anything else, or a second drop, is said.
            if (!DROPPED.test(reasonOf(e))) {
                notify(`The AD chat could not be loaded from your account (${reasonOf(e)}). Showing what this browser has.`, 'warning');
                return;
            }
            console.warn(`[ad-chat-cloud] connection dropped loading the chat (${reasonOf(e)}) — trying again`);
            await new Promise((r) => setTimeout(r, opts.loadRetryMs ?? 1_500));
            try {
                await loadWindow(uid, pid);
            } catch (e2) {
                notify(`The AD chat could not be loaded from your account (${reasonOf(e2)}; tried twice). Showing what this browser has.`, 'warning');
            }
        }
    }

    async function loadEarlier(pid: string): Promise<void> {
        const uid = await backend.userId();
        if (!uid) throw new Error('you are signed out');
        const s = store.getState();
        const oldest = s.earlier[0]?.seq ?? s.turns.find((t) => typeof t.seq === 'number')?.seq ?? s.seqNext[pid] ?? 0;
        const rows = await backend.latest(uid, pid, AD_CHAT_WINDOW, oldest as number, false);
        const older = rows.map(turnFromRow).sort((a, b) => (a.seq as number) - (b.seq as number));
        const first = older[0]?.seq ?? (oldest as number);
        const more = await backend.countBefore(uid, pid, first as number, false);
        store.getState().prependEarlier(pid, older, more);
    }

    async function range(pid: string, fromSeq: number, toSeq: number): Promise<ADTurn[] | null> {
        const uid = await backend.userId();
        if (!uid) return null;
        return (await backend.range(uid, pid, fromSeq, toSeq)).map(turnFromRow);
    }

    async function putSummary(pid: string, sm: ADChatSummary): Promise<void> {
        const uid = await backend.userId();
        if (!uid) throw new Error('you are signed out');
        await backend.putSummary(uid, pid, sm);
    }

    const pending = () => Object.fromEntries([...queue.entries()].map(([k, v]) => [k, v.length]));

    /**
     * AD-M2b F1: a proposal's answer goes into the turn's cloud row. Still waiting to be saved → the queued
     * copy just takes the new turn (the insert carries the answer). Already saved → one update; a failure is
     * said once (warning, with the reason) and not retried in a loop: the answer is still in this browser,
     * and a director-sheet line already saved reads "Added" from the sheet itself.
     */
    async function updateTurn(pid: string, turn: ADTurn): Promise<void> {
        if (typeof turn.seq !== 'number') return;
        if (running) await running.catch(() => {});
        const q = queue.get(pid);
        if (q?.some((t) => t.seq === turn.seq)) {
            queue.set(pid, q.map((t) => (t.seq === turn.seq ? turn : t)));
            return;
        }
        try {
            const uid = await backend.userId();
            if (!uid) return;
            await backend.updateTurn(uid, pid, turn.seq, turnForCloud(turn));
        } catch (e) {
            notify(answerNotKeptLine(turn, reasonOf(e)), 'warning');
        }
    }

    return { saveTurn, archive, openProject, loadEarlier, flush, pending, range, putSummary, updateTurn, backend };
}

/** The plain words when a proposal's answer could not be kept with the cloud chat. */
export function answerNotKeptLine(turn: ADTurn, reason: string): string {
    const added = turn.notebookMemo?.kind === 'propose' && turn.notebookMemo.answer === 'added';
    const fix = /only archived_at/i.test(reason) ? ' Run supabase/migrations/022_ad_notebooks_delete.sql to fix it.' : '';
    return (added ? 'Your answer worked: the line is saved on your director sheet. ' : 'Your answer worked: nothing was added. ')
        + `But the AD chat in your account could not keep the answer with that message (${reason}), so after a reload it may ask again.${fix}`;
}

/* ─── The real cloud: Supabase, the user's own session (RLS: own rows only) ─── */

const TABLE_MISSING = /(ad_chat_turns|ad_chat_summaries).*(does not exist|schema cache|Could not find)|(does not exist|schema cache|Could not find).*(ad_chat_turns|ad_chat_summaries)/i;
const cloudError = (e: { message: string } | null | undefined): Error => new Error(
    e && TABLE_MISSING.test(e.message)
        ? 'the chat table is not set up in the StoryTown cloud yet (run supabase/migrations/019_ad_chat.sql)'
        : `the StoryTown cloud said: ${e?.message ?? 'no answer'}`,
);

export function supabaseChatBackend(): ADChatBackend {
    const sb = async () => (await import('@/lib/supabase')).getSupabase();
    return {
        async userId() {
            // Personal mode: no account in the cloud — same as signed out (this browser only).
            if ((await import('@/lib/personal-mode')).isPersonalMode()) return null;
            const { data, error } = await (await sb()).auth.getSession();
            if (error) throw cloudError(error);
            return data.session?.user?.id ?? null;
        },
        async insertIgnoringExisting(userId, projectId, rows) {
            const { error } = await (await sb()).from('ad_chat_turns')
                .upsert(rows.map((r) => ({ ...r, user_id: userId, project_id: projectId })), { onConflict: 'user_id,project_id,seq', ignoreDuplicates: true });
            if (error) throw cloudError(error);
        },
        async rowsAt(userId, projectId, seqs) {
            const { data, error } = await (await sb()).from('ad_chat_turns').select('seq,role,hidden,turn,archived_at')
                .eq('user_id', userId).eq('project_id', projectId).in('seq', seqs);
            if (error) throw cloudError(error);
            return (data ?? []) as ADChatRow[];
        },
        async maxSeq(userId, projectId) {
            const { data, error } = await (await sb()).from('ad_chat_turns').select('seq')
                .eq('user_id', userId).eq('project_id', projectId).order('seq', { ascending: false }).limit(1);
            if (error) throw cloudError(error);
            return (data?.[0]?.seq as number | undefined) ?? -1;
        },
        async maxArchivedSeq(userId, projectId) {
            const { data, error } = await (await sb()).from('ad_chat_turns').select('seq')
                .eq('user_id', userId).eq('project_id', projectId).not('archived_at', 'is', null).order('seq', { ascending: false }).limit(1);
            if (error) throw cloudError(error);
            return (data?.[0]?.seq as number | undefined) ?? -1;
        },
        async latest(userId, projectId, limit, beforeSeq, currentOnly) {
            let q = (await sb()).from('ad_chat_turns').select('seq,role,hidden,turn,archived_at')
                .eq('user_id', userId).eq('project_id', projectId);
            if (beforeSeq !== null) q = q.lt('seq', beforeSeq);
            if (currentOnly) q = q.is('archived_at', null);
            const { data, error } = await q.order('seq', { ascending: false }).limit(limit);
            if (error) throw cloudError(error);
            return (data ?? []) as ADChatRow[];
        },
        async countBefore(userId, projectId, beforeSeq, currentOnly) {
            let q = (await sb()).from('ad_chat_turns').select('seq', { count: 'exact', head: true })
                .eq('user_id', userId).eq('project_id', projectId).lt('seq', beforeSeq);
            if (currentOnly) q = q.is('archived_at', null);
            const { count, error } = await q;
            if (error) throw cloudError(error);
            return count ?? 0;
        },
        async range(userId, projectId, fromSeq, toSeq) {
            const { data, error } = await (await sb()).from('ad_chat_turns').select('seq,role,hidden,turn,archived_at')
                .eq('user_id', userId).eq('project_id', projectId).is('archived_at', null)
                .gte('seq', fromSeq).lte('seq', toSeq).order('seq', { ascending: true }).limit(2000);
            if (error) throw cloudError(error);
            return (data ?? []) as ADChatRow[];
        },
        async archiveThrough(userId, projectId, throughSeq, at) {
            // Only archived_at is sent (the table refuses any other change — migration 019 trigger).
            const { error } = await (await sb()).from('ad_chat_turns').update({ archived_at: at })
                .eq('user_id', userId).eq('project_id', projectId).is('archived_at', null).lte('seq', throughSeq);
            if (error) throw cloudError(error);
        },
        async getSummary(userId, projectId) {
            const { data, error } = await (await sb()).from('ad_chat_summaries').select('text,covers_through_seq,words')
                .eq('user_id', userId).eq('project_id', projectId).maybeSingle();
            if (error) throw cloudError(error);
            if (!data) return null;
            return { text: String(data.text ?? ''), coversThroughSeq: Number(data.covers_through_seq), words: Number(data.words) || 0 };
        },
        async putSummary(userId, projectId, s) {
            const { error } = await (await sb()).from('ad_chat_summaries').upsert({
                user_id: userId, project_id: projectId, text: s.text, covers_through_seq: s.coversThroughSeq,
                words: s.words, updated_at: new Date().toISOString(),
            }, { onConflict: 'user_id,project_id' });
            if (error) throw cloudError(error);
        },
        async updateTurn(userId, projectId, seq, turn) {
            // Only `turn` is sent; migration 022 lets it change ONLY in turn.notebookMemo.answer.
            const { data, error } = await (await sb()).from('ad_chat_turns').update({ turn })
                .eq('user_id', userId).eq('project_id', projectId).eq('seq', seq).select('seq');
            if (error) throw cloudError(error);
            if (!(data ?? []).length) throw new Error('that message is not in your account');
        },
    };
}

/* ─── Install (once, in the browser) ─── */

let installed: ADChatCloud | null = null;

/** The running cloud sync, if installed (the summary + the panel's "Show earlier messages" use it). */
export function adChatCloud(): ADChatCloud | null { return installed; }

/** Install the cloud sync into the AD store (idempotent). Returns it. */
export function installADChatCloud(backend: ADChatBackend = supabaseChatBackend(), opts: ADChatCloudOptions = {}): ADChatCloud {
    if (installed) return installed;
    const notify = opts.notify ?? ((m: string, k: 'error' | 'warning' | 'info' | 'success') => {
        void import('@/stores/error-log-store').then(({ bell }) => bell(m, k, undefined, 'assistant-director'));
    });
    const cloud = createADChatCloud(backend, { ...opts, notify });
    installed = cloud;
    setADChatSink({
        saveTurn: (pid, t) => cloud.saveTurn(pid, t),
        archive: (pid, through) => cloud.archive(pid, through),
        openProject: (pid) => { void cloud.openProject(pid); },
        updateTurn: (pid, t) => { void cloud.updateTurn(pid, t); },
    });
    return cloud;
}

/** Tests: forget the installed sync. */
export function _resetADChatCloudForTests(): void { installed = null; setADChatSink(null); }
