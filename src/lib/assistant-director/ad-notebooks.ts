/* ═══════════════════════════════════════════════════════════════
   ad-notebooks.ts — the AD's notebooks (AD-M2a, owner GO 2026-11-05)
   internal/ad-memory-design-2026-11-05.md §1, §3, §10.
   ───────────────────────────────────────────────────────────────
   Three small notebooks the AD reads on EVERY message (sent at the end
   of its instructions, ad-persona buildADSystemPromptParts `memory`):
     · director sheet   the director's standing preferences, seen by every
                        AD personality. The AD only PROPOSES a line; the
                        app asks "Add to your director sheet? · Yes · No".
     · personality notes one AD personality's own notes, across projects
                        (keyed by the persona id).
     · production book  this project's notes, kept when the personality
                        switches (keyed by the project id).
   The cloud is the only home (ad_notebook_lines, migration 021): signed
   out, every save refuses loudly ("Sign in to keep notes.") and nothing
   is sent.

   ONE action, TWO doors: the AD tools (ad-notebook-tools.ts) and the
   app's own buttons (the Undo / Yes / No line under a reply; the
   Settings → Memory panel, M2b) call THESE functions.

   Loud, never silent: a full notebook, a secret, a failed save — each
   comes back with the real reason; nothing is truncated or dropped.

   Authors: 'ad' = the AD saved it on its own (production book, its
   notes); 'director' = the director saved it OR said Yes to the AD's
   proposal (so every director-sheet line the AD proposed is 'director':
   it is in the sheet only because the director approved it).
   ═══════════════════════════════════════════════════════════════ */

import { create } from 'zustand';
import { looksLikeSecret } from './ad-secret-scrub';
import { NOTEBOOK_LIMITS } from './ad-notebook-sizes';
import { isPersonalMode } from '@/lib/personal-mode';

export { NOTEBOOK_LIMITS };

export type NotebookId = 'director' | 'personality' | 'production';
export type NotebookAuthor = 'director' | 'ad' | 'tidy';

/** The refusal for anything that looks like a key, password or card (card AD-M2a, word for word). */
export const SECRET_REFUSAL = "That looks like a key or password; I don't keep those.";
/** The refusal when signed out (the notebooks live only in the account). */
export const SIGNED_OUT_REFUSAL = isPersonalMode()
    ? 'The AD notebooks are kept in the online service — not in personal mode yet.'
    : 'Sign in to keep notes.';

export interface NotebookLine {
    id: string;
    notebook: NotebookId;
    projectId: string | null;
    personaId: string | null;
    text: string;
    author: NotebookAuthor;
    createdAt: string;
    /** Only on lines read from the archive (Settings → Memory "Show archived"): when it was archived. */
    archivedAt?: string;
}

/** Which lines of one notebook (Settings → Memory). production needs the project, personality the persona. */
export interface NotebookQuery {
    notebook: NotebookId;
    projectId?: string | null;
    personaId?: string | null;
    /** true = the archive; false = the live lines. */
    archived: boolean;
}

/** One project's written summary of its older AD chat (ad_chat_summaries), as the Memory panel shows it. */
export interface MemorySummary { projectId: string; text: string; words: number }

/** Whose notebooks are open: the project (production book) and the AD personality (its notes). */
export interface NotebookScope {
    projectId: string | null;
    personaId: string;
    /** The personality's name as the director sees it ("Pyotr"), for "Pyotr's notes". */
    personaName: string;
    /** M2b: the Settings → Memory panel looking at notebooks that may NOT be the AD's open ones (another
     *  personality's notes). Checks then read that notebook from the cloud instead of re-opening the AD's
     *  notebooks on it. The AD's tools never set this. */
    browse?: boolean;
}

/**
 * The cloud, as the notebooks need it. The real one is Supabase (supabaseNotebookBackend); tests pass a fake.
 * Every method THROWS an Error with the real reason on failure.
 */
export interface NotebookBackend {
    /** The signed-in user's id, or null when signed out. */
    userId(): Promise<string | null>;
    /** The LIVE lines of the director sheet, this persona's notes and this project's book, oldest first. */
    live(userId: string, scope: { projectId: string | null; personaId: string }): Promise<NotebookLine[]>;
    /** Insert one line and read it back (the saved row, with its id). */
    insert(userId: string, row: Omit<NotebookLine, 'id' | 'createdAt'>): Promise<NotebookLine>;
    /** Archive one live line (archived_at = at; never a delete). False when no live line has that id. */
    archive(userId: string, id: string, at: string): Promise<boolean>;
    /* ─── M2b: the Settings → Memory panel ─── */
    /** The lines of ONE notebook (live or archived), oldest first. Archived lines carry archivedAt. */
    lines(userId: string, q: NotebookQuery): Promise<NotebookLine[]>;
    /** Every line of this user, live and archived (Export). */
    all(userId: string): Promise<NotebookLine[]>;
    /** The persona ids that have live notes (the panel's personality picker). */
    personasWithNotes(userId: string): Promise<string[]>;
    /** Change a LIVE line's text + author; the saved row back, or null when no live line has that id. */
    update(userId: string, id: string, patch: { text: string; author: NotebookAuthor }): Promise<NotebookLine | null>;
    /** Bring an ARCHIVED line back (archived_at = null); the row back, or null when no archived line has that id. */
    unarchive(userId: string, id: string): Promise<NotebookLine | null>;
    /** Every chat summary of this user (Export). */
    summaries(userId: string): Promise<MemorySummary[]>;
    /** Delete every notebook line + chat summary of this user; how many rows the cloud says it deleted. */
    deleteAll(userId: string): Promise<{ lines: number; summaries: number }>;
}

export type NotebookResult<T> = { ok: true } & T | { ok: false; reason: string };

/* ─── The store (what the send path and the app's lines read) ─── */

interface NotebookState {
    /** The scope the lines below belong to (null = nothing loaded yet). */
    scope: { projectId: string | null; personaId: string } | null;
    status: 'idle' | 'loading' | 'ready' | 'signed-out' | 'error';
    /** The real reason the last load failed (status 'error'). */
    error: string | null;
    /** Live lines of the open scope, oldest first. */
    lines: NotebookLine[];
    /** Lines archived from the app's Undo this session (the line under the reply then reads "Undone"). */
    archivedIds: string[];
    /** Director-sheet proposals answered this session: id → 'yes' | 'no'. */
    answered: Record<string, 'yes' | 'no'>;
}

const EMPTY: NotebookState = { scope: null, status: 'idle', error: null, lines: [], archivedIds: [], answered: {} };
export const useADNotebookStore = create<NotebookState>(() => ({ ...EMPTY }));

/* ─── The backend (injected; Supabase by default) ─── */

let backend: NotebookBackend | null = null;
/** Tests (and nothing else) swap the cloud. */
export function setNotebookBackend(b: NotebookBackend | null): void { backend = b; }
function cloud(): NotebookBackend {
    if (!backend) backend = supabaseNotebookBackend();
    return backend;
}
/** Tests: forget everything (store + backend + in-flight load). */
export function _resetNotebooksForTests(): void {
    backend = null;
    loading = null;
    useADNotebookStore.setState({ ...EMPTY, answered: {}, archivedIds: [], lines: [] }, true);
}

/* ─── Words ─── */

const fmt = (n: number) => n.toLocaleString('en-US');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "the director sheet" / "Pyotr's notes" / "the production book". */
export function notebookName(notebook: NotebookId, personaName: string): string {
    if (notebook === 'director') return 'the director sheet';
    if (notebook === 'production') return 'the production book';
    return `${personaName.trim() || 'AD'}'s notes`;
}

/** "The production book is full (7,980 / 8,000). Tidy it or move old lines to the archive." */
export function fullMessage(notebook: NotebookId, used: number, personaName: string): string {
    const name = notebookName(notebook, personaName);
    const verb = notebook === 'personality' ? 'are' : 'is';
    return `${cap(name)} ${verb} full (${fmt(used)} / ${fmt(NOTEBOOK_LIMITS[notebook])}). Tidy it or move old lines to the archive.`;
}

/** Characters of live lines in one notebook (what the limit counts). */
export function usedChars(lines: readonly NotebookLine[], notebook: NotebookId): number {
    return lines.filter((l) => l.notebook === notebook).reduce((a, l) => a + l.text.length, 0);
}

/** The short id the AD sees in the block (and may pass to forgetLine). */
export const shortLineId = (id: string) => id.replace(/-/g, '').slice(0, 8);

/* ─── Load ─── */

const sameScope = (a: NotebookState['scope'], b: { projectId: string | null; personaId: string }) =>
    !!a && a.projectId === b.projectId && a.personaId === b.personaId;

let loading: { key: string; p: Promise<void> } | null = null;

/**
 * Open the notebooks for this project + personality (loads from the cloud once per scope; a personality
 * switch reloads its notes, the production book stays with the project). Never throws: the outcome is in
 * the store (status 'ready' / 'signed-out' / 'error' + the real reason).
 */
export async function ensureNotebooks(scope: { projectId: string | null; personaId: string }, opts: { reload?: boolean } = {}): Promise<void> {
    const st = useADNotebookStore.getState();
    if (!opts.reload && sameScope(st.scope, scope) && (st.status === 'ready' || st.status === 'signed-out')) return;
    const key = `${scope.projectId ?? ''}\u0000${scope.personaId}`;
    if (loading && loading.key === key && !opts.reload) return loading.p;
    const p = (async () => {
        useADNotebookStore.setState({ status: 'loading', error: null });
        try {
            const uid = await cloud().userId();
            if (!uid) {
                useADNotebookStore.setState({ scope: { ...scope }, status: 'signed-out', lines: [], error: null });
                return;
            }
            const lines = await cloud().live(uid, scope);
            useADNotebookStore.setState({ scope: { ...scope }, status: 'ready', lines, error: null });
        } catch (e) {
            useADNotebookStore.setState({ scope: { ...scope }, status: 'error', lines: [], error: e instanceof Error ? e.message : String(e) });
        }
    })();
    loading = { key, p };
    try { await p; } finally { if (loading?.p === p) loading = null; }
}

/** Why the notebooks can't be used right now, or null when they're open. */
function notOpen(): string | null {
    const st = useADNotebookStore.getState();
    if (st.status === 'signed-out') return SIGNED_OUT_REFUSAL;
    if (st.status === 'error') return `The notebooks could not be opened (${st.error}).`;
    if (st.status !== 'ready') return 'The notebooks are not open yet.';
    return null;
}

/* ─── Check · save · archive (the ONE door) ─── */

/** Same words? (spaces and capitals don't make a different line). */
export function sameLineText(a: string, b: string): boolean {
    const n = (s: string) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    return n(a) === n(b);
}

/** "That's already on your director sheet." / "That's already in the production book." / "… in Pyotr's notes." */
export function duplicateMessage(notebook: NotebookId, personaName: string): string {
    if (notebook === 'director') return "That's already on your director sheet.";
    return `That's already in ${notebookName(notebook, personaName)}.`;
}

/** Is this line in the AD's open notebooks (the store)? */
function inOpenNotebooks(l: Pick<NotebookLine, 'notebook' | 'projectId' | 'personaId'>): boolean {
    const st = useADNotebookStore.getState();
    if (st.status !== 'ready' || !st.scope) return false;
    if (l.notebook === 'director') return true;
    if (l.notebook === 'production') return !!l.projectId && l.projectId === st.scope.projectId;
    return l.personaId === st.scope.personaId;
}

/** The live lines of one notebook, for the checks: the AD's open notebooks, or (browse) that notebook from the cloud. */
async function liveLinesOf(notebook: NotebookId, scope: NotebookScope): Promise<NotebookResult<{ lines: NotebookLine[] }>> {
    const key = { notebook, projectId: notebook === 'production' ? scope.projectId : null, personaId: notebook === 'personality' ? scope.personaId : null };
    if (!scope.browse || inOpenNotebooks(key)) {
        if (!scope.browse) await ensureNotebooks(scope);
        const why = notOpen();
        if (why) return { ok: false, reason: why };
        return { ok: true, lines: useADNotebookStore.getState().lines.filter((l) => l.notebook === notebook) };
    }
    try {
        const uid = await cloud().userId();
        if (!uid) return { ok: false, reason: SIGNED_OUT_REFUSAL };
        return { ok: true, lines: await cloud().lines(uid, { ...key, archived: false }) };
    } catch (e) {
        return { ok: false, reason: `The notebooks could not be opened (${e instanceof Error ? e.message : String(e)}).` };
    }
}

/** Every check a new line must pass before it is saved (or proposed). Null = fine.
 *  `exceptId`: an edit, the line itself does not count (neither its size nor as a duplicate). */
export async function checkNewLine(notebook: NotebookId, rawText: string, scope: NotebookScope, opts: { exceptId?: string } = {}): Promise<string | null> {
    const text = String(rawText ?? '').trim();
    if (!text) return 'Nothing to save: the note is empty.';
    if (looksLikeSecret(text)) return SECRET_REFUSAL;
    if (notebook === 'production' && !scope.projectId) return 'Open a project first: the production book belongs to a project.';
    const live = await liveLinesOf(notebook, scope);
    if (!live.ok) return live.reason;
    const others = live.lines.filter((l) => l.id !== opts.exceptId);
    // F1 (M2b): an exact duplicate is refused here, in the ONE save door (a second Yes, a repeat by the AD).
    if (others.some((l) => sameLineText(l.text, text))) return duplicateMessage(notebook, scope.personaName);
    const used = usedChars(others, notebook);
    if (used + text.length > NOTEBOOK_LIMITS[notebook]) return fullMessage(notebook, used, scope.personaName);
    return null;
}

/** Into the AD's open notebooks, when the line belongs there (oldest first). */
function showInOpen(line: NotebookLine): void {
    if (!inOpenNotebooks(line)) return;
    const { archivedAt: _a, ...live } = line;
    useADNotebookStore.setState((s) => ({
        lines: [...s.lines.filter((l) => l.id !== live.id), live].sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
        archivedIds: s.archivedIds.filter((id) => id !== live.id),
    }));
}

/** Save one line to a notebook (checked first; refuses loudly). Returns the saved line. */
export async function saveNotebookLine(
    notebook: NotebookId, rawText: string, author: NotebookAuthor, scope: NotebookScope,
): Promise<NotebookResult<{ line: NotebookLine }>> {
    const refused = await checkNewLine(notebook, rawText, scope);
    if (refused) return { ok: false, reason: refused };
    const text = String(rawText).trim();
    try {
        const uid = await cloud().userId();
        if (!uid) {
            useADNotebookStore.setState({ status: 'signed-out', lines: [] });
            return { ok: false, reason: SIGNED_OUT_REFUSAL };
        }
        const line = await cloud().insert(uid, {
            notebook, text, author,
            projectId: notebook === 'production' ? scope.projectId : null,
            personaId: notebook === 'personality' ? scope.personaId : null,
        });
        if (!line?.id) return { ok: false, reason: `The note was not saved: the cloud did not give the saved line back.` };
        // Only into the open notebooks' lines (a save for another scope never shows here).
        showInOpen(line);
        return { ok: true, line };
    } catch (e) {
        return { ok: false, reason: `The note was not saved: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/** A line id as given (the full id, or the short id from the block) → the full id of a LIVE line. */
export function resolveLineId(idOrShort: string): NotebookResult<{ id: string }> {
    const want = String(idOrShort ?? '').trim().replace(/^\(|\)$/g, '');
    if (!want) return { ok: false, reason: 'Say which note: give its id (the one in brackets in your notebooks).' };
    const lines = useADNotebookStore.getState().lines;
    const exact = lines.find((l) => l.id === want);
    if (exact) return { ok: true, id: exact.id };
    const short = want.replace(/-/g, '').toLowerCase();
    const hits = short.length >= 6 ? lines.filter((l) => l.id.replace(/-/g, '').toLowerCase().startsWith(short)) : [];
    if (hits.length === 1) return { ok: true, id: hits[0].id };
    if (hits.length > 1) return { ok: false, reason: `More than one note starts with "${want}"; give the whole id.` };
    // A full uuid not in the open lines (another scope, or the Undo of an older reply) still goes to the cloud.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(want)) return { ok: true, id: want };
    return { ok: false, reason: `No live note has the id "${want}" (it may already be in the archive).` };
}

/** Move one line to the archive (Undo, forgetLine). Never a delete. */
export async function archiveNotebookLine(idOrShort: string): Promise<NotebookResult<{ id: string; text: string | null }>> {
    const r = resolveLineId(idOrShort);
    if (!r.ok) return r;
    try {
        const uid = await cloud().userId();
        if (!uid) return { ok: false, reason: SIGNED_OUT_REFUSAL };
        const text = useADNotebookStore.getState().lines.find((l) => l.id === r.id)?.text ?? null;
        const done = await cloud().archive(uid, r.id, new Date().toISOString());
        if (!done) return { ok: false, reason: 'That note is already in the archive (or it does not exist).' };
        useADNotebookStore.setState((s) => ({
            lines: s.lines.filter((l) => l.id !== r.id),
            archivedIds: s.archivedIds.includes(r.id) ? s.archivedIds : [...s.archivedIds, r.id],
        }));
        return { ok: true, id: r.id, text };
    } catch (e) {
        return { ok: false, reason: `The note was not moved to the archive: ${e instanceof Error ? e.message : String(e)}` };
    }
}

/** The director's answer to "Add to your director sheet: '…'?". Yes saves it (author 'director'); No saves nothing. */
export async function answerDirectorProposal(id: string, text: string, answer: 'yes' | 'no', scope: NotebookScope): Promise<NotebookResult<{ line?: NotebookLine }>> {
    if (answer === 'no') {
        useADNotebookStore.setState((s) => ({ answered: { ...s.answered, [id]: 'no' } }));
        return { ok: true };
    }
    const saved = await saveNotebookLine('director', text, 'director', scope);
    if (!saved.ok) return saved;
    useADNotebookStore.setState((s) => ({ answered: { ...s.answered, [id]: 'yes' } }));
    return { ok: true, line: saved.line };
}

/* ─── M2b: the Settings → Memory panel (the same door; the AD's tools use the functions above) ─── */

/** The signed-in user, or the sign-in refusal. */
async function signedIn(): Promise<NotebookResult<{ uid: string }>> {
    const uid = await cloud().userId();
    return uid ? { ok: true, uid } : { ok: false, reason: SIGNED_OUT_REFUSAL };
}
const failed = (what: string, e: unknown) => ({ ok: false as const, reason: `${what}: ${e instanceof Error ? e.message : String(e)}` });

/** The scope a line's checks run in (its own notebook, never the AD's open ones by accident). */
function scopeOfLine(l: Pick<NotebookLine, 'notebook' | 'projectId' | 'personaId'>, personaName: string): NotebookScope {
    return { projectId: l.projectId, personaId: l.personaId ?? '', personaName, browse: true };
}

/** The lines of one notebook, live or archived (Settings → Memory). */
export async function notebookLines(q: NotebookQuery): Promise<NotebookResult<{ lines: NotebookLine[] }>> {
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        if (q.notebook === 'production' && !q.projectId) return { ok: false, reason: 'Open a project first: the production book belongs to a project.' };
        if (q.notebook === 'personality' && !q.personaId) return { ok: false, reason: 'Pick an AD personality first.' };
        return { ok: true, lines: await cloud().lines(u.uid, q) };
    } catch (e) {
        return failed('The notebook could not be read', e);
    }
}

/** The AD personalities that have notes (the panel's picker). */
export async function personasWithNotes(): Promise<NotebookResult<{ ids: string[] }>> {
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        return { ok: true, ids: await cloud().personasWithNotes(u.uid) };
    } catch (e) {
        return failed('The AD personalities with notes could not be read', e);
    }
}

/** Edit a live line (the director did it: author becomes 'director'). Same checks as a new line. */
export async function editNotebookLine(line: NotebookLine, rawText: string, personaName: string): Promise<NotebookResult<{ line: NotebookLine }>> {
    const refused = await checkNewLine(line.notebook, rawText, scopeOfLine(line, personaName), { exceptId: line.id });
    if (refused) return { ok: false, reason: refused };
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        const saved = await cloud().update(u.uid, line.id, { text: String(rawText).trim(), author: 'director' });
        if (!saved) return { ok: false, reason: 'That note is not in the notebook any more (it may be in the archive).' };
        if (inOpenNotebooks(saved)) {
            useADNotebookStore.setState((s) => ({ lines: s.lines.map((l) => (l.id === saved.id ? saved : l)) }));
        }
        return { ok: true, line: saved };
    } catch (e) {
        return failed('The note was not changed', e);
    }
}

/** Bring an archived line back into its notebook (it is sent to the AD again). Same size + duplicate checks. */
export async function bringBackNotebookLine(line: NotebookLine, personaName: string): Promise<NotebookResult<{ line: NotebookLine }>> {
    const refused = await checkNewLine(line.notebook, line.text, scopeOfLine(line, personaName));
    if (refused) return { ok: false, reason: refused };
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        const back = await cloud().unarchive(u.uid, line.id);
        if (!back) return { ok: false, reason: 'That note is not in the archive any more.' };
        showInOpen(back);
        return { ok: true, line: back };
    } catch (e) {
        return failed('The note was not brought back', e);
    }
}

/** What the export names things by (the panel knows the project and personality names). */
export interface ExportNames {
    projectName?: (projectId: string) => string;
    personaName?: (personaId: string) => string;
}

/** Every notebook (live + archived) and every chat summary, as one plain .md file. */
export async function exportMemory(names: ExportNames = {}): Promise<NotebookResult<{ text: string; filename: string }>> {
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        const [lines, sums] = await Promise.all([cloud().all(u.uid), cloud().summaries(u.uid)]);
        const proj = (id: string) => names.projectName?.(id) || id;
        const pers = (id: string) => names.personaName?.(id) || id;
        const day = (iso: string) => (iso ? iso.slice(0, 10) : '');
        const row = (l: NotebookLine) => `- ${l.text.replace(/\s*\n+\s*/g, ' ')} · ${day(l.createdAt)} · ${l.author === 'director' ? 'you' : l.author === 'ad' ? 'AD' : 'tidy'}`
            + (l.archivedAt ? ` (archived ${day(l.archivedAt)})` : '');
        const groups = new Map<string, NotebookLine[]>();
        const add = (title: string, l: NotebookLine) => { groups.set(title, [...(groups.get(title) ?? []), l]); };
        for (const l of [...lines].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
            if (l.notebook === 'director') add('Director sheet', l);
            else if (l.notebook === 'personality') add(`${pers(l.personaId ?? '')}'s notes`, l);
            else add(`Production book · ${proj(l.projectId ?? '')}`, l);
        }
        const today = new Date().toISOString().slice(0, 10);
        const out = [`# Your AD's memory · ${today}`, ''];
        if (!groups.size && !sums.length) out.push('Nothing saved yet.', '');
        for (const [title, ls] of groups) out.push(`## ${title}`, '', ...ls.map(row), '');
        for (const s of sums) out.push(`## Chat summary · ${proj(s.projectId)}`, '', s.text, '');
        return { ok: true, text: out.join('\n'), filename: `storytown-ad-memory-${today}.md` };
    } catch (e) {
        return failed('The memory could not be exported', e);
    }
}

/** The word the director types to confirm Delete all memory. */
export const DELETE_WORD = 'DELETE';

/** Delete EVERY notebook line and chat summary of this account (typed DELETE). Then checks nothing is left. */
export async function deleteAllMemory(typed: string): Promise<NotebookResult<{ lines: number; summaries: number }>> {
    if (String(typed ?? '') !== DELETE_WORD) return { ok: false, reason: `Type ${DELETE_WORD} to confirm.` };
    try {
        const u = await signedIn();
        if (!u.ok) return u;
        const done = await cloud().deleteAll(u.uid);
        // Supabase deletes nothing (and says nothing) when the delete permission is missing: look again.
        const [left, leftSums] = await Promise.all([cloud().all(u.uid), cloud().summaries(u.uid)]);
        // What is gone is gone: the AD's open notebooks and the local summaries follow the cloud.
        const gone = new Set(left.map((l) => l.id));
        useADNotebookStore.setState((s) => ({ lines: s.lines.filter((l) => gone.has(l.id)) }));
        if (!leftSums.length) {
            const { useADConversationStore } = await import('@/stores/ad-conversation-store');
            useADConversationStore.setState({ chatSummary: {} });
        }
        if (left.length || leftSums.length) {
            const parts = [
                left.length ? `${fmt(left.length)} note${left.length === 1 ? ' is' : 's are'}` : '',
                leftSums.length ? `${fmt(leftSums.length)} chat summar${leftSums.length === 1 ? 'y is' : 'ies are'}` : '',
            ].filter(Boolean).join(' and ');
            return {
                ok: false,
                reason: `Not everything was deleted: ${parts} still in your account. The StoryTown cloud does not allow the delete yet (run supabase/migrations/022_ad_notebooks_delete.sql).`,
            };
        }
        return { ok: true, lines: done.lines, summaries: done.summaries };
    } catch (e) {
        return failed('The memory was not deleted', e);
    }
}

/* ─── The block sent to the AI ─── */

/** One line as the AD reads it: "- (a1b2c3d4) Coo is a pigeon, never a dove". */
const blockLine = (l: NotebookLine) => `- (${shortLineId(l.id)}) ${l.text.replace(/\s*\n+\s*/g, ' ')}`;

/** The heading of each notebook in the block (plain, the card's words). */
export function notebookHeading(notebook: NotebookId, personaName: string): string {
    if (notebook === 'director') return "DIRECTOR SHEET (the director's standing preferences)";
    if (notebook === 'production') return 'PRODUCTION BOOK (this project)';
    return `${(personaName.trim() || 'AD').toUpperCase()}'S NOTES (your own notes, across all projects)`;
}

/** The lead line of the block: what these are, and that the house rules still win. */
export const NOTEBOOK_BLOCK_LEAD =
    'YOUR NOTEBOOKS (saved notes, kept across sessions; the house rules above always win; ' +
    // GPU TEST H5 (2026-11-14): the AD saved "Two-Stage is text-only" and could have read it back after the fix.
    'a note about the app — an engine\'s jobs, lengths, sizes, prices — can be out of date: what a tool reads NOW wins; ' +
    'when they disagree, trust the tool, say so, and fix the note; ' +
    'forget a line with forgetLine and the id in brackets)';

/**
 * The three notebooks as ONE block, sent at the END of the AD's instructions. Only non-empty notebooks
 * appear; all empty → '' (nothing sent, costs nothing).
 */
export function notebookBlock(lines: readonly NotebookLine[], personaName: string): string {
    const parts = (['director', 'personality', 'production'] as const)
        .map((nb) => {
            const ls = lines.filter((l) => l.notebook === nb);
            return ls.length ? `${notebookHeading(nb, personaName)}\n${ls.map(blockLine).join('\n')}` : '';
        })
        .filter(Boolean);
    return parts.length ? `${NOTEBOOK_BLOCK_LEAD}\n\n${parts.join('\n\n')}` : '';
}

/** The block for the scope the AD is about to be asked in (loads the notebooks first; '' when none / signed out / failed). */
export async function notebookBlockFor(scope: NotebookScope): Promise<{ block: string; problem: string | null }> {
    await ensureNotebooks(scope);
    const st = useADNotebookStore.getState();
    if (st.status === 'error') return { block: '', problem: `The AD's notebooks could not be opened (${st.error}); this message goes without them.` };
    if (st.status !== 'ready') return { block: '', problem: null };
    return { block: notebookBlock(st.lines, scope.personaName), problem: null };
}

/* ─── Supabase ─── */

const TABLE_MISSING = /relation .*ad_notebook_lines.* does not exist|Could not find the table/i;
const cloudError = (e: { message: string } | null | undefined): Error => new Error(
    e && TABLE_MISSING.test(e.message)
        ? 'the notebooks table is not set up in the StoryTown cloud yet (run supabase/migrations/021_ad_notebooks.sql)'
        : `the StoryTown cloud said: ${e?.message ?? 'no answer'}`,
);

interface LineRow {
    id: string; notebook: NotebookId; project_id: string | null; persona_id: string | null;
    text: string; author: NotebookAuthor; created_at: string; archived_at?: string | null;
}
const COLS = 'id,notebook,project_id,persona_id,text,author,created_at';
const fromRow = (r: LineRow): NotebookLine => ({
    id: r.id, notebook: r.notebook, projectId: r.project_id, personaId: r.persona_id,
    text: String(r.text ?? ''), author: r.author, createdAt: r.created_at,
    ...(r.archived_at ? { archivedAt: r.archived_at } : {}),
});

export function supabaseNotebookBackend(): NotebookBackend {
    const sb = async () => (await import('@/lib/supabase')).getSupabase();
    return {
        async userId() {
            // Personal mode: no account in the cloud — same as signed out (this browser only).
            if ((await import('@/lib/personal-mode')).isPersonalMode()) return null;
            const { data, error } = await (await sb()).auth.getSession();
            if (error) throw cloudError(error);
            return data.session?.user?.id ?? null;
        },
        async live(userId, scope) {
            // One query: the director sheet + this persona's notes + this project's book.
            const ors = ['notebook.eq.director', `and(notebook.eq.personality,persona_id.eq.${JSON.stringify(scope.personaId)})`];
            if (scope.projectId) ors.push(`and(notebook.eq.production,project_id.eq.${JSON.stringify(scope.projectId)})`);
            const { data, error } = await (await sb()).from('ad_notebook_lines').select(COLS)
                .eq('user_id', userId).is('archived_at', null).or(ors.join(','))
                .order('created_at', { ascending: true }).limit(2000);
            if (error) throw cloudError(error);
            return ((data ?? []) as LineRow[]).map(fromRow);
        },
        async insert(userId, row) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').insert({
                user_id: userId, notebook: row.notebook, project_id: row.projectId, persona_id: row.personaId,
                text: row.text, author: row.author,
            }).select(COLS).single();
            if (error) throw cloudError(error);
            return fromRow(data as LineRow);
        },
        async archive(userId, id, at) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').update({ archived_at: at })
                .eq('user_id', userId).eq('id', id).is('archived_at', null).select('id');
            if (error) throw cloudError(error);
            return (data ?? []).length > 0;
        },
        async lines(userId, q) {
            let query = (await sb()).from('ad_notebook_lines').select(`${COLS},archived_at`)
                .eq('user_id', userId).eq('notebook', q.notebook);
            query = q.archived ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
            if (q.notebook === 'production') query = query.eq('project_id', q.projectId ?? '');
            if (q.notebook === 'personality') query = query.eq('persona_id', q.personaId ?? '');
            const { data, error } = await query.order('created_at', { ascending: true }).limit(2000);
            if (error) throw cloudError(error);
            return ((data ?? []) as LineRow[]).map(fromRow);
        },
        async all(userId) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').select(`${COLS},archived_at`)
                .eq('user_id', userId).order('created_at', { ascending: true }).limit(10000);
            if (error) throw cloudError(error);
            return ((data ?? []) as LineRow[]).map(fromRow);
        },
        async personasWithNotes(userId) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').select('persona_id')
                .eq('user_id', userId).eq('notebook', 'personality').is('archived_at', null).limit(5000);
            if (error) throw cloudError(error);
            return [...new Set(((data ?? []) as { persona_id: string | null }[]).map((r) => r.persona_id).filter((x): x is string => !!x))];
        },
        async update(userId, id, patch) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').update({ text: patch.text, author: patch.author })
                .eq('user_id', userId).eq('id', id).is('archived_at', null).select(COLS);
            if (error) throw cloudError(error);
            const r = (data ?? []) as LineRow[];
            return r.length ? fromRow(r[0]) : null;
        },
        async unarchive(userId, id) {
            const { data, error } = await (await sb()).from('ad_notebook_lines').update({ archived_at: null })
                .eq('user_id', userId).eq('id', id).not('archived_at', 'is', null).select(COLS);
            if (error) throw cloudError(error);
            const r = (data ?? []) as LineRow[];
            return r.length ? fromRow(r[0]) : null;
        },
        async summaries(userId) {
            const { data, error } = await (await sb()).from('ad_chat_summaries').select('project_id,text,words')
                .eq('user_id', userId);
            if (error) throw cloudError(error);
            return ((data ?? []) as { project_id: string; text: string; words: number }[])
                .map((r) => ({ projectId: r.project_id, text: String(r.text ?? ''), words: Number(r.words) || 0 }));
        },
        async deleteAll(userId) {
            const db = await sb();
            const a = await db.from('ad_notebook_lines').delete().eq('user_id', userId).select('id');
            if (a.error) throw cloudError(a.error);
            const b = await db.from('ad_chat_summaries').delete().eq('user_id', userId).select('project_id');
            if (b.error) throw cloudError(b.error);
            return { lines: (a.data ?? []).length, summaries: (b.data ?? []).length };
        },
    };
}
