// @vitest-environment jsdom
/* AD-M2b · Settings → Assistant Director → Memory panel (ADMemorySection.tsx).
   Rendered headless with react-dom/server; the actions are checked to BE the ad-notebooks.ts functions. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
        getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); },
        removeItem: (k: string) => { mem.delete(k); }, clear: () => mem.clear(), key: () => null, length: 0,
    };
});
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import * as nb from '@/lib/assistant-director/ad-notebooks';
import { setNotebookBackend, _resetNotebooksForTests, type NotebookLine } from '@/lib/assistant-director/ad-notebooks';
import {
    ADMemoryView, MEMORY_PANEL_ACTIONS, SIGNED_OUT_LINE, countLine, whoWrote, type ADMemoryViewProps, type MemoryHandlers,
} from '@/components/settings/ADMemorySection';
import ADSettingsTab from '@/components/settings/ADSettingsTab';
import { fakeCloud } from './ad-notebook-fake-cloud';
import { mountForMenus, stOptions, stPick } from './st-select-helpers';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const L = (id: string, notebook: NotebookLine['notebook'], text: string, author: NotebookLine['author'] = 'ad', extra: Partial<NotebookLine> = {}): NotebookLine =>
    ({ id, notebook, projectId: notebook === 'production' ? 'p1' : null, personaId: notebook === 'personality' ? 'pyotr' : null, text, author, createdAt: '2026-11-05T10:00:00Z', ...extra });

const noop = async () => ({ ok: true as const });
const handlers: MemoryHandlers = {
    add: noop, edit: noop, forget: noop, bringBack: noop, showArchived: () => {}, pickPersona: () => {}, exportAll: noop,
    deleteAll: async () => ({ ok: true as const, lines: 0, summaries: 0 }),
};
function props(over: Partial<ADMemoryViewProps> = {}): ADMemoryViewProps {
    return {
        signedIn: true,
        director: { notebook: 'director', title: 'Director sheet', lines: [L('d1', 'director', 'x'.repeat(1240), 'director')] },
        production: { notebook: 'production', title: 'Production book · Maya Test', lines: [L('b1', 'production', 'Coo is a pigeon')] },
        chatSummary: 'They talked about Coo.',
        persona: { notebook: 'personality', title: "Pyotr's notes", lines: [L('n1', 'personality', 'Short answers', 'tidy')] },
        personaName: 'Pyotr', personaId: 'pyotr',
        personaChoices: [{ id: 'pyotr', name: 'Pyotr' }, { id: 'walt', name: 'Walt' }],
        handlers,
        ...over,
    };
}
const html = (over: Partial<ADMemoryViewProps> = {}) => renderToStaticMarkup(createElement(ADMemoryView, props(over)));

describe('the Memory panel renders', () => {
    it('three plain-word tabs, each with its count "used / limit"', () => {
        const h = html();
        expect(h.match(/role="tab"/g)).toHaveLength(3);
        expect(h).toContain('You <span');
        expect(h).toContain('1,240 / 4,000');
        expect(h).toContain('This project <span');
        expect(h).toContain(`15 / ${nb.NOTEBOOK_LIMITS.production.toLocaleString('en-US')}`);
        expect(h).toContain('Pyotr <span');
        expect(h).toContain(`13 / ${nb.NOTEBOOK_LIMITS.personality.toLocaleString('en-US')}`);
        expect(countLine([L('a', 'director', 'x'.repeat(1240))], 'director')).toBe('1,240 / 4,000');
    });

    it('a line: text · date · who wrote it · Edit · Forget; Show archived; Add', () => {
        const h = html({ director: { notebook: 'director', title: 'Director sheet', lines: [L('d1', 'director', 'Wide lenses first', 'director')] } });
        expect(h).toContain('Wide lenses first');
        expect(h).toContain('Nov 5, 2026');
        expect(h).toContain('· you ·');
        expect(h).toContain('>Edit<');
        expect(h).toContain('>Forget<');
        expect(h).toContain('>Show archived<');
        expect(h).toContain('placeholder="Add a line yourself"');
        expect(h).toContain('>Add<');
        expect(whoWrote(L('a', 'director', 'a', 'ad'))).toBe('AD');
        expect(whoWrote(L('a', 'director', 'a', 'tidy'))).toBe('tidy');
    });

    it('This project: production book + the chat summary (read-only, no Edit on it)', () => {
        const h = html({ initialTab: 'project' });
        expect(h).toContain('Production book · Maya Test');
        expect(h).toContain('Coo is a pigeon');
        expect(h).toContain('Chat summary');
        expect(h).toContain('read-only');
        expect(h).toContain('They talked about Coo.');
        expect(h).not.toContain('Wide lenses');
        expect(html({ initialTab: 'project', production: null })).toContain('Open a project to see its production book.');
    });

    it('the personality tab: its notes + a small picker for other personalities with notes', () => {
        const h = html({ initialTab: 'persona' });
        expect(h).toContain("Pyotr&#x27;s notes");
        expect(h).toContain('Short answers');
        expect(h).toContain('· tidy ·');
        expect(h).toMatch(/<button[^>]*aria-label="Whose notes"/);   // THE shared drop-down (StSelect)
        expect(html({ initialTab: 'persona', personaChoices: [] })).not.toContain('aria-label="Whose notes"');
    });

    it('the personality picker lists the other personalities with notes (opened like a person would)', async () => {
        const m = await mountForMenus(createElement(ADMemoryView, props({ initialTab: 'persona' })));
        const rows = await stOptions(stPick(m.host, 'Whose notes')!);
        expect(rows.map(r => r.text)).toContain('Walt');
        m.unmount();
    });

    it('bottom: Export and Delete all memory (disabled until DELETE is typed)', () => {
        const h = html();
        expect(h).toContain('>Export<');
        expect(h).toMatch(/<button[^>]*disabled=""[^>]*data-delete-all[^>]*>Delete all memory</);
        const typed = html({ initialTyped: 'DELETE' });
        expect(typed).not.toMatch(/<button[^>]*disabled=""[^>]*data-delete-all/);
        expect(html({ initialTyped: 'delete' })).toMatch(/<button[^>]*disabled=""[^>]*data-delete-all/);
    });

    it('signed out: one plain line, nothing else', () => {
        const h = html({ signedIn: false });
        expect(h).toContain(SIGNED_OUT_LINE.replace("'", '&#x27;'));
        expect(SIGNED_OUT_LINE).toBe("Sign in to see your AD's memory.");
        expect(h).not.toContain('role="tab"');
    });

    it('no boxes, bars or switches: no role=switch, no progress bar', () => {
        const h = html();
        expect(h).not.toContain('role="switch"');
        expect(h).not.toContain('<progress');
        expect(h).not.toContain('role="progressbar"');
    });

    it('is a "Memory" section of Settings → Assistant Director', () => {
        const h = renderToStaticMarkup(createElement(ADSettingsTab));
        expect(h).toContain('data-testid="ad-memory"');
        expect(h).toContain('>Memory<');
    });
});

describe('ONE ACTION, TWO DOORS: every panel action IS an ad-notebooks.ts function', () => {
    it('the action map points at the same functions the AD tools call', () => {
        expect(MEMORY_PANEL_ACTIONS.list).toBe(nb.notebookLines);
        expect(MEMORY_PANEL_ACTIONS.add).toBe(nb.saveNotebookLine);
        expect(MEMORY_PANEL_ACTIONS.edit).toBe(nb.editNotebookLine);
        expect(MEMORY_PANEL_ACTIONS.forget).toBe(nb.archiveNotebookLine);
        expect(MEMORY_PANEL_ACTIONS.bringBack).toBe(nb.bringBackNotebookLine);
        expect(MEMORY_PANEL_ACTIONS.personas).toBe(nb.personasWithNotes);
        expect(MEMORY_PANEL_ACTIONS.exportAll).toBe(nb.exportMemory);
        expect(MEMORY_PANEL_ACTIONS.deleteAll).toBe(nb.deleteAllMemory);
    });
    it('the panel file talks to the cloud only through ad-notebooks.ts (no supabase, no copies)', () => {
        const src = readFileSync(join(__dirname, '..', 'components', 'settings', 'ADMemorySection.tsx'), 'utf8');
        expect(src).not.toMatch(/supabase|from\('ad_notebook_lines'\)|ad_chat_summaries/);
        // every handler goes through MEMORY_PANEL_ACTIONS
        const handlerBlock = src.slice(src.indexOf('const handlers: MemoryHandlers'), src.indexOf('const choices'));
        for (const a of ['add', 'edit', 'forget', 'bringBack', 'exportAll', 'deleteAll']) {
            expect(handlerBlock).toContain(`MEMORY_PANEL_ACTIONS.${a}(`);
        }
    });
});

describe('the panel actions, through the engine (fake cloud)', () => {
    let cloud: ReturnType<typeof fakeCloud>;
    const scope = { projectId: 'p1', personaId: 'pyotr', personaName: 'Pyotr', browse: true };
    beforeEach(() => { _resetNotebooksForTests(); cloud = fakeCloud(); setNotebookBackend(cloud.b); });

    it('Add a line yourself: author director; too big for the notebook is refused with the count', async () => {
        const ok = await MEMORY_PANEL_ACTIONS.add('director', 'Wide lenses first', 'director', scope);
        expect(ok.ok).toBe(true);
        expect(cloud.rows[0]).toMatchObject({ author: 'director', notebook: 'director' });
        const big = await MEMORY_PANEL_ACTIONS.add('director', 'y'.repeat(nb.NOTEBOOK_LIMITS.director), 'director', scope);
        expect(big.ok).toBe(false);
        if (!big.ok) expect(big.reason).toBe('The director sheet is full (17 / 4,000). Tidy it or move old lines to the archive.');
        expect(cloud.rows).toHaveLength(1);
    });

    it('Edit: the author becomes director', async () => {
        const s = await MEMORY_PANEL_ACTIONS.add('production', 'Coo is a dove', 'ad', scope);
        if (!s.ok) throw new Error(s.reason);
        const e = await MEMORY_PANEL_ACTIONS.edit(s.line, 'Coo is a pigeon', 'Pyotr');
        expect(e.ok && e.line).toMatchObject({ text: 'Coo is a pigeon', author: 'director' });
    });

    it('Forget → Show archived → Bring back', async () => {
        const s = await MEMORY_PANEL_ACTIONS.add('personality', 'Short answers', 'ad', scope);
        if (!s.ok) throw new Error(s.reason);
        expect((await MEMORY_PANEL_ACTIONS.forget(s.line.id)).ok).toBe(true);
        const live = await MEMORY_PANEL_ACTIONS.list({ notebook: 'personality', personaId: 'pyotr', archived: false });
        expect(live.ok && live.lines).toEqual([]);
        const arch = await MEMORY_PANEL_ACTIONS.list({ notebook: 'personality', personaId: 'pyotr', archived: true });
        if (!arch.ok) throw new Error(arch.reason);
        expect(arch.lines.map((l) => l.text)).toEqual(['Short answers']);
        expect((await MEMORY_PANEL_ACTIONS.bringBack(arch.lines[0], 'Pyotr')).ok).toBe(true);
        const after = await MEMORY_PANEL_ACTIONS.list({ notebook: 'personality', personaId: 'pyotr', archived: false });
        expect(after.ok && after.lines.map((l) => l.text)).toEqual(['Short answers']);
    });

    it('Delete all memory: nothing happens without DELETE typed exactly', async () => {
        await MEMORY_PANEL_ACTIONS.add('director', 'Wide lenses first', 'director', scope);
        expect(await MEMORY_PANEL_ACTIONS.deleteAll('delete')).toEqual({ ok: false, reason: 'Type DELETE to confirm.' });
        expect(cloud.rows).toHaveLength(1);
        expect((await MEMORY_PANEL_ACTIONS.deleteAll('DELETE')).ok).toBe(true);
        expect(cloud.rows).toHaveLength(0);
    });

    it('signed out: the list says so (the panel turns that into its one line)', async () => {
        cloud.state.user = null;
        const r = await MEMORY_PANEL_ACTIONS.list({ notebook: 'director', archived: false });
        expect(r).toEqual({ ok: false, reason: nb.SIGNED_OUT_REFUSAL });
    });
});
