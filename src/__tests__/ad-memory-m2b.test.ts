/* AD-M2b · the two live fixes from Axon's M2a test (Maya Test) + the new notebook functions the Settings →
   Memory panel calls (ad-notebooks.ts: edit, bring back, list, export, delete all).
   F1: an answered director-sheet proposal keeps its answer after a reload (with the turn, local + cloud);
       an exact duplicate line is refused loudly in the save function itself.
   F2: the tool result tells the AD the app shows the saved line itself, so it must not repeat it. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0,
    };
});
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import {
    setNotebookBackend, _resetNotebooksForTests, useADNotebookStore, saveNotebookLine, answerDirectorProposal,
    archiveNotebookLine, editNotebookLine, bringBackNotebookLine, notebookLines, personasWithNotes,
    exportMemory, deleteAllMemory, duplicateMessage, NOTEBOOK_LIMITS, SECRET_REFUSAL, SIGNED_OUT_REFUSAL,
    DELETE_WORD, type NotebookScope,
} from '@/lib/assistant-director/ad-notebooks';
import { AD_NOTEBOOK_TOOLS } from '@/lib/assistant-director/ad-notebook-tools';
import { recordStep } from '@/lib/assistant-director/ad-loop';
import { useProjectStore } from '@/stores/project-store';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { AD_PERSONA_PRESETS } from '@/lib/assistant-director/ad-persona-presets';
import {
    useADConversationStore, partializeADConversation, mergeSavedADConversation, type ADTurn,
} from '@/stores/ad-conversation-store';
import { installADChatCloud, _resetADChatCloudForTests, type ADChatBackend, type ADChatRow } from '@/lib/assistant-director/ad-chat-cloud';
import type { ADToolResult, ADNotebookMemo } from '@/lib/assistant-director/ad-types';
import { ADNotebookLines, notebookMemosFor, proposalStatus, answerProposal } from '@/components/assistant-director/ADNotebookLines';
import { fakeCloud } from './ad-notebook-fake-cloud';

/* ─── The chat cloud fake (same contract as ad-chat-cloud.test.ts, + updateTurn) ─── */
function fakeChat() {
    const rows = new Map<number, ADChatRow>();
    const calls = { update: 0 };
    let failUpdate: string | null = null;
    const all = () => [...rows.values()];
    const backend: ADChatBackend = {
        userId: async () => 'u1',
        insertIgnoringExisting: async (_u, _p, list) => { for (const r of list) if (!rows.has(r.seq)) rows.set(r.seq, { ...r, archived_at: null, turn: JSON.parse(JSON.stringify(r.turn)) }); },
        rowsAt: async (_u, _p, seqs) => seqs.map((s) => rows.get(s)).filter(Boolean) as ADChatRow[],
        maxSeq: async () => Math.max(-1, ...all().map((r) => r.seq)),
        maxArchivedSeq: async () => Math.max(-1, ...all().filter((r) => r.archived_at).map((r) => r.seq)),
        latest: async (_u, _p, limit, before, currentOnly) => all()
            .filter((r) => (before === null || r.seq < before) && (!currentOnly || !r.archived_at))
            .sort((a, b) => b.seq - a.seq).slice(0, limit).map((r) => JSON.parse(JSON.stringify(r))),
        countBefore: async (_u, _p, before, currentOnly) => all().filter((r) => r.seq < before && (!currentOnly || !r.archived_at)).length,
        range: async () => [],
        archiveThrough: async () => {},
        getSummary: async () => null,
        putSummary: async () => {},
        updateTurn: async (_u, _p, seq, turn) => {
            calls.update++;
            if (failUpdate) throw new Error(failUpdate);
            const r = rows.get(seq);
            if (!r) throw new Error(`no message ${seq}`);
            r.turn = JSON.parse(JSON.stringify(turn));
        },
    };
    return { backend, rows, calls, failUpdateWith: (m: string | null) => { failUpdate = m; } };
}

const tool = (key: string) => AD_NOTEBOOK_TOOLS.find((t) => t.key === key)!;
const run = async (key: string, args: Record<string, unknown>) => tool(key).run(args) as Promise<ADToolResult>;
const conv = () => useADConversationStore.getState();
function resetConversation() {
    useADConversationStore.setState({
        activeProjectId: null, turns: [], byProject: {}, seqNext: {}, panelStart: {}, cloudSaved: {}, chatSummary: {},
        earlier: [], earlierMore: 0, panelOlder: 0, chatSaveError: null, streaming: '', pending: null,
    });
}

let cloud: ReturnType<typeof fakeCloud>;
let pyotr: { id: string; name: string };
let scope: NotebookScope;
beforeEach(() => {
    _resetNotebooksForTests();
    _resetADChatCloudForTests();
    resetConversation();
    cloud = fakeCloud();
    setNotebookBackend(cloud.b);
    useProjectStore.setState({ project: { id: 'p1', name: 'Maya Test' } as never });
    const p = AD_PERSONA_PRESETS[0];
    useADSettingsStore.setState({ name: p.suggestedName, personalityNotes: p.notes } as never);
    pyotr = { id: p.id, name: p.suggestedName };
    scope = { projectId: 'p1', personaId: pyotr.id, personaName: pyotr.name };
});
afterEach(() => { vi.useRealTimers(); _resetADChatCloudForTests(); });

describe('F1 · a duplicate line is refused loudly in the save function itself', () => {
    it('the same line twice → "That\'s already on your director sheet", nothing added', async () => {
        expect((await saveNotebookLine('director', 'Wide lenses first', 'director', scope)).ok).toBe(true);
        const again = await saveNotebookLine('director', '  wide lenses   first ', 'director', scope);
        expect(again).toEqual({ ok: false, reason: "That's already on your director sheet." });
        expect(cloud.rows).toHaveLength(1);
    });
    it('each notebook says it in its own words; the AD tools get the same refusal', async () => {
        expect(duplicateMessage('production', 'Pyotr')).toBe("That's already in the production book.");
        expect(duplicateMessage('personality', 'Pyotr')).toBe("That's already in Pyotr's notes.");
        await run('rememberInProductionBook', { text: 'Coo is a pigeon' });
        const r = await run('rememberInProductionBook', { text: 'Coo is a pigeon' });
        expect(r).toMatchObject({ ok: false, message: "That's already in the production book." });
        await saveNotebookLine('director', 'No voice-over', 'director', scope);
        const p = await run('proposeForDirectorSheet', { text: 'No voice-over' });
        expect(p).toMatchObject({ ok: false, message: "That's already on your director sheet." });
    });
    it('an archived line with the same words is not a duplicate (it is not in the notebook any more)', async () => {
        const a = await saveNotebookLine('production', 'Rain in scene 4', 'ad', scope);
        if (!a.ok) throw new Error(a.reason);
        await archiveNotebookLine(a.line.id);
        expect((await saveNotebookLine('production', 'Rain in scene 4', 'ad', scope)).ok).toBe(true);
    });
    it('Yes on an old proposal whose line is already on the sheet is refused the same way', async () => {
        const memo = { kind: 'propose' as const, id: 'p-1', text: 'Wide lenses first' };
        expect((await answerDirectorProposal(memo.id, memo.text, 'yes', scope)).ok).toBe(true);
        const twice = await answerDirectorProposal(memo.id, memo.text, 'yes', scope);
        expect(twice).toEqual({ ok: false, reason: "That's already on your director sheet." });
        expect(cloud.rows).toHaveLength(1);
    });
});

describe('F1 · the answer stays with the turn after a reload', () => {
    /** The AD proposes; the step turn (with the memo) goes into the real conversation store. */
    async function propose(text: string) {
        conv().addTurn({ role: 'user', content: 'I always want wide lenses first' });
        const res = await run('proposeForDirectorSheet', { text });
        recordStep({ addTurn: (t) => conv().addTurn(t as ADTurn) }, { tool: 'proposeForDirectorSheet', args: { text } }, res);
        conv().addTurn({ role: 'assistant', content: 'I suggested it for your director sheet.' });
        return (res.data as { notebookMemo: ADNotebookMemo & { kind: 'propose' } }).notebookMemo;
    }
    const memosNow = () => { const ts = conv().turns; return notebookMemosFor(ts, ts.length - 1); };

    it('Yes → "Added" is on the turn, in the browser save AND in the cloud row; a reload shows "Added", not Yes · No', async () => {
        vi.useFakeTimers();
        const chat = fakeChat();
        const notify = vi.fn();
        const c = installADChatCloud(chat.backend, { notify, debounceMs: 10, retryMs: [20] });
        conv().syncProject('p1');
        await c.openProject('p1');
        const memo = await propose('Wide lenses first');
        await vi.advanceTimersByTimeAsync(20);

        const r = await answerProposal(memo, 'yes');
        expect(r.ok).toBe(true);
        expect(memosNow()[0]).toMatchObject({ kind: 'propose', id: memo.id, answer: 'added' });
        // the browser save keeps it
        const saved = JSON.parse(JSON.stringify(partializeADConversation(conv())));
        expect(JSON.stringify(saved)).toContain('"answer":"added"');
        // the cloud row keeps it
        await vi.advanceTimersByTimeAsync(20);
        const row = [...chat.rows.values()].find((x) => x.turn.notebookMemo);
        expect(row?.turn.notebookMemo).toMatchObject({ answer: 'added' });
        expect(notify).not.toHaveBeenCalled();

        // reload: a fresh store + the window from the cloud
        resetConversation();
        _resetNotebooksForTests(); setNotebookBackend(cloud.b);
        conv().syncProject('p1');
        await c.openProject('p1');
        const html = renderToStaticMarkup(createElement(ADNotebookLines, { memos: memosNow() }));
        expect(html).toContain('· Added');
        expect(html).not.toContain('>Yes<');
        expect(cloud.rows).toHaveLength(1);
    });

    it('No → "Not added" survives the browser save round trip (signed-out-of-cloud chat)', async () => {
        conv().syncProject('p1');
        const memo = await propose('Always handheld');
        expect((await answerProposal(memo, 'no')).ok).toBe(true);
        expect(cloud.rows).toHaveLength(0);
        const merged = mergeSavedADConversation(JSON.parse(JSON.stringify(partializeADConversation(conv()))), conv());
        const ts = merged.byProject.p1;
        const after = notebookMemosFor(ts, ts.length - 1);
        expect(after[0]).toMatchObject({ answer: 'not-added' });
        expect(renderToStaticMarkup(createElement(ADNotebookLines, { memos: after }))).toContain('· Not added');
    });

    it('the cloud refusing the answer is said plainly (with the reason), and not retried forever', async () => {
        vi.useFakeTimers();
        const chat = fakeChat();
        chat.failUpdateWith('ad_chat_turns: only archived_at can be changed');
        const notify = vi.fn();
        const c = installADChatCloud(chat.backend, { notify, debounceMs: 10, retryMs: [20] });
        conv().syncProject('p1');
        await c.openProject('p1');
        const memo = await propose('Wide lenses first');
        await vi.advanceTimersByTimeAsync(20);
        await answerProposal(memo, 'yes');
        await vi.advanceTimersByTimeAsync(200);
        expect(chat.calls.update).toBe(1);
        expect(notify).toHaveBeenCalledTimes(1);
        const [msg, kind] = notify.mock.calls[0];
        expect(kind).toBe('warning');
        expect(msg).toContain('022_ad_notebooks_delete.sql');
        expect(msg).toContain('the line is saved on your director sheet');
        // the chat itself is not marked as failing
        expect(conv().chatSaveError).toBeNull();
    });

    it('without a stored answer, a proposal whose line is already on the sheet reads "Added" (never Yes · No again)', () => {
        const memo = { kind: 'propose' as const, id: 'p-9', text: 'Wide lenses first' };
        const sheet = [{ id: 'x', notebook: 'director' as const, projectId: null, personaId: null, text: 'Wide lenses first', author: 'director' as const, createdAt: '' }];
        expect(proposalStatus(memo, {}, sheet)).toBe('added');
        expect(proposalStatus(memo, {}, [])).toBe('ask');
        expect(proposalStatus({ ...memo, answer: 'not-added' }, {}, sheet)).toBe('not-added');
        expect(proposalStatus(memo, { 'p-9': 'no' }, [])).toBe('not-added');
    });
});

describe('F2 · the AD is told the app shows the saved line, so it does not repeat it', () => {
    it('the result text says so, without quoting the note back', async () => {
        for (const key of ['rememberInProductionBook', 'rememberInMyNotes']) {
            const r = await run(key, { text: `A note for ${key}` });
            expect(r.ok).toBe(true);
            expect(r.message).toMatch(/The app already shows the director the saved line/);
            expect(r.message).toMatch(/do not repeat it/i);
            expect(r.message).not.toContain(`A note for ${key}`);
        }
    });
    it('the tool descriptions say it too', () => {
        for (const key of ['rememberInProductionBook', 'rememberInMyNotes']) {
            expect(tool(key).description).toMatch(/the app shows the saved line under your reply; do not repeat it/i);
        }
    });
    it('the proposal result tells it not to repeat the question either', async () => {
        const r = await run('proposeForDirectorSheet', { text: 'Short takes' });
        expect(r.message).toMatch(/do not repeat it/i);
    });
});

describe('the panel functions (ad-notebooks.ts, the one door)', () => {
    it('edit: new text, author becomes director, same size/secret/duplicate rules', async () => {
        const a = await saveNotebookLine('production', 'Coo is a dove', 'ad', scope);
        const b = await saveNotebookLine('production', 'Maya is 9', 'ad', scope);
        if (!a.ok || !b.ok) throw new Error('save');
        const e = await editNotebookLine(a.line, 'Coo is a pigeon', pyotr.name);
        expect(e.ok).toBe(true);
        expect(cloud.rows[0]).toMatchObject({ text: 'Coo is a pigeon', author: 'director' });
        expect(useADNotebookStore.getState().lines.find((l) => l.id === a.line.id)).toMatchObject({ text: 'Coo is a pigeon', author: 'director' });
        expect(await editNotebookLine(a.line, 'Maya is 9', pyotr.name)).toEqual({ ok: false, reason: "That's already in the production book." });
        expect(await editNotebookLine(a.line, 'sk-proj-abcdefghijklmnop1234567890', pyotr.name)).toEqual({ ok: false, reason: SECRET_REFUSAL });
        expect((await editNotebookLine(a.line, '   ', pyotr.name)).ok).toBe(false);
        const big = 'x'.repeat(NOTEBOOK_LIMITS.production - 'Maya is 9'.length + 1);
        const tooBig = await editNotebookLine(a.line, big, pyotr.name);
        expect(tooBig.ok).toBe(false);
        if (!tooBig.ok) expect(tooBig.reason).toContain('/ 8,000');
        // its own old length does not count against it
        const fits = 'y'.repeat(NOTEBOOK_LIMITS.production - 'Maya is 9'.length);
        expect((await editNotebookLine({ ...a.line, text: 'Coo is a pigeon' }, fits, pyotr.name)).ok).toBe(true);
    });

    it('forget → archived list → bring back (live again, sent to the AD again)', async () => {
        const a = await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        if (!a.ok) throw new Error(a.reason);
        await archiveNotebookLine(a.line.id);
        const arch = await notebookLines({ notebook: 'director', archived: true });
        expect(arch.ok && arch.lines.map((l) => l.text)).toEqual(['Wide lenses first']);
        expect(arch.ok && arch.lines[0].archivedAt).toBeTruthy();
        const back = await bringBackNotebookLine(arch.ok ? arch.lines[0] : a.line, pyotr.name);
        expect(back.ok).toBe(true);
        expect(cloud.rows[0].archivedAt).toBeNull();
        expect(useADNotebookStore.getState().lines.map((l) => l.text)).toEqual(['Wide lenses first']);
        const live = await notebookLines({ notebook: 'director', archived: false });
        expect(live.ok && live.lines).toHaveLength(1);
    });

    it('bring back respects the size and duplicates (loud)', async () => {
        const a = await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        if (!a.ok) throw new Error(a.reason);
        await archiveNotebookLine(a.line.id);
        await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        const archived = { ...a.line, archivedAt: 'x' };
        expect(await bringBackNotebookLine(archived, pyotr.name)).toEqual({ ok: false, reason: "That's already on your director sheet." });
    });

    it("another personality's notes: listed, added to and edited without switching the AD's open notebooks", async () => {
        const other = AD_PERSONA_PRESETS[1];
        const otherScope = { projectId: 'p1', personaId: other.id, personaName: other.suggestedName, browse: true };
        await saveNotebookLine('personality', 'Mine', 'ad', scope);
        const s = await saveNotebookLine('personality', 'Theirs', 'director', otherScope);
        expect(s.ok).toBe(true);
        expect(useADNotebookStore.getState().scope?.personaId).toBe(pyotr.id);
        expect(useADNotebookStore.getState().lines.map((l) => l.text)).toEqual(['Mine']);
        const ids = await personasWithNotes();
        expect(ids.ok && [...ids.ids].sort()).toEqual([pyotr.id, other.id].sort());
        const theirs = await notebookLines({ notebook: 'personality', personaId: other.id, archived: false });
        expect(theirs.ok && theirs.lines.map((l) => l.text)).toEqual(['Theirs']);
        // a duplicate check uses THAT notebook
        expect((await saveNotebookLine('personality', 'Theirs', 'director', otherScope)).ok).toBe(false);
        expect((await saveNotebookLine('personality', 'Theirs', 'ad', scope)).ok).toBe(true);
    });

    it('export: every notebook (live + archived) and the chat summaries, as plain text', async () => {
        await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        await saveNotebookLine('production', 'Coo is a pigeon', 'ad', scope);
        const g = await saveNotebookLine('personality', 'Short answers', 'ad', scope);
        if (g.ok) await archiveNotebookLine(g.line.id);
        cloud.summaries.push({ userId: 'u1', projectId: 'p1', text: 'They talked about Coo.', words: 4 });
        const ex = await exportMemory({ projectName: (id) => (id === 'p1' ? 'Maya Test' : id), personaName: () => pyotr.name });
        expect(ex.ok).toBe(true);
        if (!ex.ok) return;
        expect(ex.filename).toMatch(/^storytown-ad-memory-\d{4}-\d{2}-\d{2}\.md$/);
        for (const s of ['Director sheet', 'Wide lenses first', 'Production book · Maya Test', 'Coo is a pigeon', `${pyotr.name}'s notes`, 'Short answers', '(archived', 'Chat summary · Maya Test', 'They talked about Coo.']) {
            expect(ex.text, s).toContain(s);
        }
    });

    it(`delete all needs ${'DELETE'} typed; then nothing is left (notes + summaries); the open notebooks empty`, async () => {
        await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        cloud.summaries.push({ userId: 'u1', projectId: 'p1', text: 'S', words: 1 });
        useADConversationStore.setState({ chatSummary: { p1: { text: 'S', coversThroughSeq: 3, words: 1 } } });
        expect(DELETE_WORD).toBe('DELETE');
        for (const typed of ['', 'delete', 'DELET', ' DELETE x']) {
            const r = await deleteAllMemory(typed);
            expect(r).toEqual({ ok: false, reason: 'Type DELETE to confirm.' });
        }
        expect(cloud.rows).toHaveLength(1);
        const r = await deleteAllMemory('DELETE');
        expect(r).toEqual({ ok: true, lines: 1, summaries: 1 });
        expect(cloud.rows).toHaveLength(0);
        expect(cloud.summaries).toHaveLength(0);
        expect(useADNotebookStore.getState().lines).toEqual([]);
        expect(useADConversationStore.getState().chatSummary).toEqual({});
    });

    it('delete all is loud when the cloud deleted nothing (the delete permission is not set up yet)', async () => {
        await saveNotebookLine('director', 'Wide lenses first', 'director', scope);
        cloud.state.deleteRefused = true;
        const r = await deleteAllMemory('DELETE');
        expect(r.ok).toBe(false);
        if (!r.ok) {
            expect(r.reason).toContain('1 note is still in your account');
            expect(r.reason).toContain('022_ad_notebooks_delete.sql');
        }
    });

    it('signed out: every panel function refuses with the sign-in line', async () => {
        cloud.state.user = null;
        expect(await notebookLines({ notebook: 'director', archived: false })).toEqual({ ok: false, reason: SIGNED_OUT_REFUSAL });
        expect(await deleteAllMemory('DELETE')).toEqual({ ok: false, reason: SIGNED_OUT_REFUSAL });
        expect((await exportMemory()).ok).toBe(false);
        expect((await personasWithNotes()).ok).toBe(false);
    });
});
