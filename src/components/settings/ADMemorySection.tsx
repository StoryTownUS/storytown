'use client';

/* Settings → Assistant Director → Memory (AD-M2b, design §5).
   What the AD keeps between sessions, in three plain-word tabs:
     You            → the director sheet
     This project   → the production book + the chat summary (read-only)
     <AD's name>    → that personality's notes (a small picker for other personalities with notes)
   Each notebook: "1,240 / 4,000" · lines (text · date · who · Edit · Forget) · Show archived → Bring back ·
   Add a line. Bottom: Export (.md) · Delete all memory (type DELETE).
   ONE ACTION, TWO DOORS: every action is a function of ad-notebooks.ts (MEMORY_PANEL_ACTIONS), the same
   ones the AD's tools and the lines under its replies call. No copies. Minimal: plain text + numbers. */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    notebookLines, saveNotebookLine, editNotebookLine, archiveNotebookLine, bringBackNotebookLine,
    personasWithNotes, exportMemory, deleteAllMemory, usedChars, SIGNED_OUT_REFUSAL, DELETE_WORD,
    type NotebookId, type NotebookLine, type NotebookResult,
} from '@/lib/assistant-director/ad-notebooks';
import { NOTEBOOK_LIMITS } from '@/lib/assistant-director/ad-notebook-sizes';
import { AD_PERSONA_PRESETS, activeCharacterId } from '@/lib/assistant-director/ad-persona-presets';
import { useADSettingsStore } from '@/stores/ad-settings-store';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';

import { StSelect } from '@/components/ui/select';
import { LoadingLine } from '@/components/ui/loading-line';
/** Every panel action → the ad-notebooks.ts function it IS (a test checks they are the same functions). */
export const MEMORY_PANEL_ACTIONS = {
    list: notebookLines,
    add: saveNotebookLine,
    edit: editNotebookLine,
    forget: archiveNotebookLine,
    bringBack: bringBackNotebookLine,
    personas: personasWithNotes,
    exportAll: exportMemory,
    deleteAll: deleteAllMemory,
} as const;

export const SIGNED_OUT_LINE = "Sign in to see your AD's memory.";
export type MemoryTab = 'you' | 'project' | 'persona';

const fmt = (n: number) => n.toLocaleString('en-US');
/** "1,240 / 4,000" */
export function countLine(lines: readonly NotebookLine[], notebook: NotebookId): string {
    return `${fmt(usedChars(lines, notebook))} / ${fmt(NOTEBOOK_LIMITS[notebook])}`;
}
/** you / AD / tidy */
export function whoWrote(l: NotebookLine): string {
    return l.author === 'director' ? 'you' : l.author === 'ad' ? 'AD' : 'tidy';
}
const day = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
/** The name a personality goes by in the panel. */
export function personaLabel(id: string, activeId: string, activeName: string): string {
    if (id === activeId) return activeName.trim() || 'AD';
    return AD_PERSONA_PRESETS.find((p) => p.id === id)?.suggestedName ?? (id === 'custom' ? 'Your own AD' : id);
}

/* ─── Styles: plain text, no boxes ─── */
const small: React.CSSProperties = { fontSize: 12, color: 'var(--muted-foreground, #8b909a)' };
const link: React.CSSProperties = { font: 'inherit', fontSize: 12, padding: 0, background: 'none', border: 'none', color: 'var(--foreground)', textDecoration: 'underline', cursor: 'pointer' };
const tabStyle = (on: boolean): React.CSSProperties => ({
    font: 'inherit', fontSize: 13, padding: 0, background: 'none', border: 'none', cursor: 'pointer',
    color: on ? 'var(--foreground)' : 'var(--muted-foreground, #8b909a)', fontWeight: on ? 600 : 400,
});
const input: React.CSSProperties = {
    flex: 1, minWidth: 0, padding: '4px 0', border: 'none', borderBottom: '1px solid var(--border)',
    background: 'transparent', color: 'var(--foreground)', fontSize: 13, outline: 'none',
};
const err: React.CSSProperties = { fontSize: 12, color: 'var(--accent-red)', margin: '4px 0' };
const row: React.CSSProperties = { display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 6, padding: '3px 0', fontSize: 13 };

/* ─── The view (pure: data in, handlers out — renders headless) ─── */

export interface NotebookView {
    notebook: NotebookId;
    title: string;
    lines: NotebookLine[];
    /** Loaded when "Show archived" was opened; undefined = not loaded yet. */
    archived?: NotebookLine[];
    /** Why the notebook could not be read (said plainly). */
    error?: string | null;
}

export interface MemoryHandlers {
    add(nb: NotebookId, text: string): Promise<NotebookResult<object>>;
    edit(line: NotebookLine, text: string): Promise<NotebookResult<object>>;
    forget(line: NotebookLine): Promise<NotebookResult<object>>;
    bringBack(line: NotebookLine): Promise<NotebookResult<object>>;
    showArchived(nb: NotebookId): void;
    pickPersona(id: string): void;
    exportAll(): Promise<NotebookResult<object>>;
    deleteAll(typed: string): Promise<NotebookResult<{ lines: number; summaries: number }>>;
}

export interface ADMemoryViewProps {
    signedIn: boolean;
    loading?: boolean;
    director: NotebookView;
    /** null = no project open. */
    production: NotebookView | null;
    chatSummary?: string | null;
    persona: NotebookView;
    personaName: string;
    personaId: string;
    /** Other personalities with notes, for the picker. */
    personaChoices: { id: string; name: string }[];
    handlers: MemoryHandlers;
    initialTab?: MemoryTab;
    initialTyped?: string;
}

type Act = (fn: () => Promise<{ ok: boolean; reason?: string }>) => Promise<boolean>;

function useAct(): [Act, string | null, boolean] {
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const act: Act = useCallback(async (fn) => {
        setBusy(true); setProblem(null);
        try {
            const r = await fn();
            if (!r.ok) { setProblem(r.reason ?? 'It did not work.'); return false; }
            return true;
        } catch (e) {
            setProblem(e instanceof Error ? e.message : String(e));
            return false;
        } finally {
            setBusy(false);
        }
    }, []);
    return [act, problem, busy];
}

function LineRow({ line, handlers }: { line: NotebookLine; handlers: MemoryHandlers }) {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(line.text);
    const [act, problem, busy] = useAct();
    if (editing) {
        return (
            <div>
                <div style={row}>
                    <input aria-label="Edit the line" style={input} value={text} onChange={(e) => setText(e.target.value)} />
                    <button type="button" style={link} disabled={busy}
                        onClick={() => void act(() => handlers.edit(line, text)).then((ok) => { if (ok) setEditing(false); })}>Save</button>
                    · <button type="button" style={link} onClick={() => { setEditing(false); setText(line.text); }}>Cancel</button>
                </div>
                {problem && <div role="alert" style={err}>{problem}</div>}
            </div>
        );
    }
    return (
        <div data-line={line.id}>
            <div style={row}>
                <span>{line.text}</span>
                <span style={small}>· {day(line.createdAt)} · {whoWrote(line)} ·</span>
                <button type="button" style={link} disabled={busy} onClick={() => { setText(line.text); setEditing(true); }}>Edit</button>
                · <button type="button" style={link} disabled={busy} onClick={() => void act(() => handlers.forget(line))}>Forget</button>
            </div>
            {problem && <div role="alert" style={err}>{problem}</div>}
        </div>
    );
}

function ArchivedRow({ line, handlers }: { line: NotebookLine; handlers: MemoryHandlers }) {
    const [act, problem, busy] = useAct();
    return (
        <div data-archived-line={line.id}>
            <div style={{ ...row, color: 'var(--muted-foreground, #8b909a)' }}>
                <span>{line.text}</span>
                <span style={small}>· {day(line.createdAt)} · {whoWrote(line)} · archived {day(line.archivedAt)} ·</span>
                <button type="button" style={link} disabled={busy} onClick={() => void act(() => handlers.bringBack(line))}>Bring back</button>
            </div>
            {problem && <div role="alert" style={err}>{problem}</div>}
        </div>
    );
}

function AddLine({ notebook, handlers }: { notebook: NotebookId; handlers: MemoryHandlers }) {
    const [text, setText] = useState('');
    const [act, problem, busy] = useAct();
    const add = () => void act(() => handlers.add(notebook, text)).then((ok) => { if (ok) setText(''); });
    return (
        <div>
            <div style={{ ...row, marginTop: 4 }}>
                <input aria-label="Add a line yourself" placeholder="Add a line yourself" style={input} value={text}
                    onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
                <button type="button" style={link} disabled={busy || !text.trim()} onClick={add}>Add</button>
            </div>
            {problem && <div role="alert" style={err}>{problem}</div>}
        </div>
    );
}

function Notebook({ view, handlers, loading }: { view: NotebookView; handlers: MemoryHandlers; loading?: boolean }) {
    const [showArchived, setShowArchived] = useState(false);
    return (
        <section data-notebook={view.notebook} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>{view.title}</span>
                <span style={small} data-count>{loading ? '' : countLine(view.lines, view.notebook)}</span>
                <span style={{ flex: 1 }} />
                <button type="button" style={link} onClick={() => {
                    const next = !showArchived;
                    setShowArchived(next);
                    if (next) handlers.showArchived(view.notebook);
                }}>{showArchived ? 'Hide archived' : 'Show archived'}</button>
            </div>
            {view.error && <div role="alert" style={err}>{view.error}</div>}
            {!view.error && !loading && view.lines.length === 0 && <div style={small}>Nothing here yet.</div>}
            {view.lines.map((l) => <LineRow key={l.id} line={l} handlers={handlers} />)}
            <AddLine notebook={view.notebook} handlers={handlers} />
            {showArchived && (
                <div style={{ marginTop: 6 }}>
                    <div style={small}>Archived (not sent to the AD)</div>
                    {view.archived === undefined ? <div style={small}><LoadingLine /></div>
                        : view.archived.length === 0 ? <div style={small}>Nothing archived.</div>
                        : view.archived.map((l) => <ArchivedRow key={l.id} line={l} handlers={handlers} />)}
                </div>
            )}
        </section>
    );
}

function DeleteAll({ handlers, initialTyped = '' }: { handlers: MemoryHandlers; initialTyped?: string }) {
    const [typed, setTyped] = useState(initialTyped);
    const [act, problem, busy] = useAct();
    const [done, setDone] = useState<string | null>(null);
    const ready = typed === DELETE_WORD;
    return (
        <div style={{ marginTop: 8 }}>
            <div style={row}>
                <span>Delete all memory</span>
                <span style={small}>· every notebook and chat summary, for good · type {DELETE_WORD} to confirm</span>
            </div>
            <div style={row}>
                <input aria-label={`Type ${DELETE_WORD} to confirm`} style={{ ...input, flex: '0 0 120px' }} value={typed}
                    onChange={(e) => { setTyped(e.target.value); setDone(null); }} />
                <button type="button" style={{ ...link, color: ready ? 'var(--accent-red)' : 'var(--muted-foreground, #8b909a)' }}
                    disabled={!ready || busy} data-delete-all
                    onClick={() => void act(async () => {
                        const r = await handlers.deleteAll(typed);
                        if (r.ok) { setTyped(''); setDone(`Deleted ${fmt(r.lines)} note${r.lines === 1 ? '' : 's'} and ${fmt(r.summaries)} chat summar${r.summaries === 1 ? 'y' : 'ies'}.`); }
                        return r;
                    })}>Delete all memory</button>
            </div>
            {done && <div style={small}>{done}</div>}
            {problem && <div role="alert" style={err}>{problem}</div>}
        </div>
    );
}

export function ADMemoryView(p: ADMemoryViewProps) {
    const [tab, setTab] = useState<MemoryTab>(p.initialTab ?? 'you');
    const [act, problem] = useAct();
    if (!p.signedIn) return <div style={small} data-memory-signed-out>{SIGNED_OUT_LINE}</div>;

    const tabs: { id: MemoryTab; label: string; count: string }[] = [
        { id: 'you', label: 'You', count: countLine(p.director.lines, 'director') },
        { id: 'project', label: 'This project', count: p.production ? countLine(p.production.lines, 'production') : '—' },
        { id: 'persona', label: p.personaName, count: countLine(p.persona.lines, 'personality') },
    ];
    return (
        <div data-memory-panel>
            <p style={{ ...small, marginTop: 0 }}>What your AD keeps between sessions. It reads these notebooks before every answer.</p>
            <div role="tablist" style={{ display: 'flex', gap: 16, marginBottom: 10, alignItems: 'baseline' }}>
                {tabs.map((t) => (
                    <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} style={tabStyle(t.id === tab)} onClick={() => setTab(t.id)}>
                        {t.label} <span style={small}>{t.count}</span>
                    </button>
                ))}
            </div>
            {p.loading && <div style={small}><LoadingLine /></div>}

            {tab === 'you' && <Notebook view={p.director} handlers={p.handlers} loading={p.loading} />}
            {tab === 'project' && (p.production
                ? <>
                    <Notebook view={p.production} handlers={p.handlers} loading={p.loading} />
                    <section data-chat-summary>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>Chat summary <span style={{ ...small, fontWeight: 400 }}>· read-only, written by the AD from older messages</span></div>
                        <div style={{ ...small, whiteSpace: 'pre-wrap', marginTop: 4 }}>{p.chatSummary?.trim() || 'No summary yet.'}</div>
                    </section>
                </>
                : <div style={small}>Open a project to see its production book.</div>)}
            {tab === 'persona' && (
                <>
                    {p.personaChoices.length > 0 && (
                        <div style={{ ...row, marginBottom: 6 }}>
                            <span style={small}>Notes of</span>
                            <StSelect aria-label="Whose notes" value={p.personaId} onChange={(e) => p.handlers.pickPersona(e.target.value)}
                               >
                                {p.personaChoices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </StSelect>
                        </div>
                    )}
                    <Notebook view={p.persona} handlers={p.handlers} loading={p.loading} />
                </>
            )}

            <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                <div style={row}>
                    <button type="button" style={link} onClick={() => void act(() => p.handlers.exportAll())}>Export</button>
                    <span style={small}>· every notebook and chat summary, as a text file</span>
                </div>
                {problem && <div role="alert" style={err}>{problem}</div>}
                <DeleteAll handlers={p.handlers} initialTyped={p.initialTyped} />
            </div>
        </div>
    );
}

/* ─── The container: loads through ad-notebooks.ts, and wires every action to it ─── */

interface Loaded { lines: NotebookLine[]; archived?: NotebookLine[]; error?: string | null }
const empty: Loaded = { lines: [] };

export default function ADMemorySection() {
    const activeName = useADSettingsStore((s) => s.name);
    const notes = useADSettingsStore((s) => s.personalityNotes);
    const activeId = useMemo(() => activeCharacterId(), [notes]); // eslint-disable-line react-hooks/exhaustive-deps
    const project = useProjectStore((s) => s.project);
    const projectId = project?.id ?? null;
    const chatSummary = useADConversationStore((s) => (projectId ? s.chatSummary[projectId]?.text ?? null : null));

    const [signedIn, setSignedIn] = useState(true);
    const [loading, setLoading] = useState(true);
    const [personaId, setPersonaId] = useState(activeId);
    const [withNotes, setWithNotes] = useState<string[]>([]);
    const [data, setData] = useState<Record<NotebookId, Loaded>>({ director: empty, production: empty, personality: empty });
    const [openArchives, setOpenArchives] = useState<Set<NotebookId>>(new Set());

    useEffect(() => { setPersonaId(activeId); }, [activeId]);
    const nameOf = useCallback((id: string) => personaLabel(id, activeId, activeName), [activeId, activeName]);

    const queryOf = useCallback((nb: NotebookId, archived: boolean) => ({
        notebook: nb, archived,
        projectId: nb === 'production' ? projectId : null,
        personaId: nb === 'personality' ? personaId : null,
    }), [projectId, personaId]);

    const load = useCallback(async (nb: NotebookId) => {
        if (nb === 'production' && !projectId) return;
        const live = await MEMORY_PANEL_ACTIONS.list(queryOf(nb, false));
        if (!live.ok && live.reason === SIGNED_OUT_REFUSAL) { setSignedIn(false); return; }
        const arch = openArchives.has(nb) ? await MEMORY_PANEL_ACTIONS.list(queryOf(nb, true)) : null;
        setData((d) => ({
            ...d,
            [nb]: {
                lines: live.ok ? live.lines : [],
                error: live.ok ? (arch && !arch.ok ? arch.reason : null) : live.reason,
                archived: arch ? (arch.ok ? arch.lines : []) : undefined,
            },
        }));
    }, [projectId, queryOf, openArchives]);

    const loadAll = useCallback(async () => {
        setLoading(true);
        try {
            await Promise.all((['director', 'production', 'personality'] as NotebookId[]).map(load));
            const ids = await MEMORY_PANEL_ACTIONS.personas();
            if (ids.ok) setWithNotes(ids.ids);
            else if (ids.reason === SIGNED_OUT_REFUSAL) setSignedIn(false);
        } finally {
            setLoading(false);
        }
    }, [load]);

    useEffect(() => { void loadAll(); }, [loadAll]);

    const afterChange = useCallback(<T,>(nb: NotebookId) => async (r: NotebookResult<T>) => {
        await load(nb);
        if (nb === 'personality') { const ids = await MEMORY_PANEL_ACTIONS.personas(); if (ids.ok) setWithNotes(ids.ids); }
        return r;
    }, [load]);

    const handlers: MemoryHandlers = {
        add: async (nb, text) => afterChange(nb)(await MEMORY_PANEL_ACTIONS.add(nb, text, 'director', {
            projectId, personaId, personaName: nameOf(personaId), browse: true,
        })),
        edit: async (line, text) => afterChange(line.notebook)(await MEMORY_PANEL_ACTIONS.edit(line, text, nameOf(line.personaId ?? ''))),
        forget: async (line) => afterChange(line.notebook)(await MEMORY_PANEL_ACTIONS.forget(line.id)),
        bringBack: async (line) => afterChange(line.notebook)(await MEMORY_PANEL_ACTIONS.bringBack(line, nameOf(line.personaId ?? ''))),
        showArchived: (nb) => {
            setOpenArchives((s) => new Set(s).add(nb));
            void MEMORY_PANEL_ACTIONS.list(queryOf(nb, true)).then((r) => setData((d) => ({
                ...d, [nb]: { ...d[nb], archived: r.ok ? r.lines : [], error: r.ok ? d[nb].error : r.reason },
            })));
        },
        pickPersona: (id) => setPersonaId(id),
        exportAll: async () => {
            const r = await MEMORY_PANEL_ACTIONS.exportAll({ projectName: (id) => (id === projectId ? project?.name || id : id), personaName: nameOf });
            if (r.ok) {
                const url = URL.createObjectURL(new Blob([r.text], { type: 'text/markdown' }));
                const a = document.createElement('a');
                a.href = url; a.download = r.filename;
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
            return r;
        },
        deleteAll: async (typed) => {
            const r = await MEMORY_PANEL_ACTIONS.deleteAll(typed);
            await loadAll();
            return r;
        },
    };

    const choices = [...new Set([activeId, ...withNotes])].map((id) => ({ id, name: nameOf(id) }));
    return (
        <ADMemoryView
            signedIn={signedIn}
            loading={loading}
            director={{ notebook: 'director', title: 'Director sheet', ...data.director }}
            production={projectId ? { notebook: 'production', title: `Production book · ${project?.name || 'this project'}`, ...data.production } : null}
            chatSummary={chatSummary}
            persona={{ notebook: 'personality', title: `${nameOf(personaId)}'s notes`, ...data.personality }}
            personaName={nameOf(activeId)}
            personaId={personaId}
            personaChoices={choices.length > 1 ? choices : []}
            handlers={handlers}
        />
    );
}
