/* ═══════════════════════════════════════════════════════════════
   Assistant Director — the NOTEBOOK door (AD-M2a, owner GO 2026-11-05)

   ONE action, TWO doors: these tools call the SAME functions as the app's own
   buttons (the "Saved … · Undo" and "Add to your director sheet? · Yes · No"
   lines under a reply, and the Settings → Memory panel in M2b), all in
   ad-notebooks.ts. No copied logic here: just the scope (which project,
   which AD personality) and the words.

   The app line under the reply is built by the APP from `data.notebookMemo`
   (ad-loop recordStep), never from the AI's words.
   Area 'project' = in the always set (every page). Lazy imports keep this
   module importable headless.
   ═══════════════════════════════════════════════════════════════ */

import type { ADNotebookMemo, ADTool, ADToolResult } from './ad-types';
import type { NotebookResult, NotebookScope } from './ad-notebooks';
import { aboutDirectorsWay, bookWantedIn } from './ad-notebook-filing';

const fail = (message: string): ADToolResult => ({ ok: false, message });
const textArg = (args: Record<string, unknown>) => String(args.text ?? '').trim();

/** Which notebooks are open now: this project + the AD personality picked in Settings. */
export async function currentNotebookScope(): Promise<NotebookScope> {
    const [{ useProjectStore }, { useADSettingsStore }, { activeCharacterId }] = await Promise.all([
        import('@/stores/project-store'),
        import('@/stores/ad-settings-store'),
        import('./ad-persona-presets'),
    ]);
    return {
        projectId: useProjectStore.getState().project?.id ?? null,
        personaId: activeCharacterId(),
        personaName: useADSettingsStore.getState().name.trim() || 'AD',
    };
}

/** The app's line for a saved note: "Saved to the production book: '…' · Undo". */
export function savedLine(memo: Extract<ADNotebookMemo, { kind: 'saved' }>): string {
    return `Saved to ${memo.where}: '${memo.text}'`;
}

/** A director-sheet suggestion: checked like a save (secret, full, signed out, already there) BEFORE the
 *  director is asked, so Yes never fails on something knowable now. NOT saved: the app asks Yes / No. */
async function propose(text: string): Promise<NotebookResult<{ memo: Extract<ADNotebookMemo, { kind: 'propose' }> }>> {
    const nb = await import('./ad-notebooks');
    const scope = await currentNotebookScope();
    const refused = await nb.checkNewLine('director', text, scope);
    if (refused) return { ok: false, reason: refused };
    return { ok: true, memo: { kind: 'propose', id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, text } };
}

const PROPOSED_MESSAGE = 'Not saved yet: the app now asks the director "Add to your director sheet? · Yes · No" under your reply, so do not repeat it or ask it again yourself. It is saved only if they say Yes.';

async function remember(notebook: 'production' | 'personality', args: Record<string, unknown>): Promise<ADToolResult> {
    const nb = await import('./ad-notebooks');
    const scope = await currentNotebookScope();
    const text = textArg(args);
    const where = nb.notebookName(notebook, scope.personaName);
    // AD-M3 M-1: a line about the director's way of working never lands in a personality's notes or the
    // book — it becomes the director-sheet Yes/No card (the same proposal proposeForDirectorSheet makes).
    if (aboutDirectorsWay(text)) {
        const p = await propose(text);
        if (!p.ok) return fail(p.reason);
        return {
            ok: true,
            message: `Not saved to ${where}: that line is about how the director works, so it belongs on their director sheet. ${PROPOSED_MESSAGE}`,
            say: "that's about how you work, so it goes on your director sheet only if you say Yes",
            data: { notebookMemo: p.memo, redirectedTo: 'director' },
        };
    }
    const r = await nb.saveNotebookLine(notebook, text, 'ad', scope);
    if (!r.ok) return fail(r.reason);
    const memo: ADNotebookMemo = { kind: 'saved', notebook, lineId: r.line.id, text: r.line.text, where };
    return {
        ok: true,
        message: `Saved to ${where} (line ${nb.shortLineId(r.line.id)}). The app already shows the director the saved line under your reply, with Undo, so do not repeat it or say again what you saved; just carry on with the answer.`,
        data: { lineId: r.line.id, notebookMemo: memo },
    };
}

export const rememberInProductionBook: ADTool = {
    key: 'rememberInProductionBook',
    area: 'project',
    label: 'Note it in the production book',
    description:
        "Save one short fact about THIS project to its production book (kept across sessions, and every AD personality reads it after a switch). " +
        "Use for decisions the film depends on (\"Coo is a pigeon, never a dove\"). Not for how the director likes to work: that is proposeForDirectorSheet. " +
        "Saved at once; the director can Undo. The app shows the saved line under your reply; do not repeat it. " +
        "ONLY when the director asked for a note in this message (\"note it\", \"remember\") — never on your own after you make something.",
    classification: 'reversible',
    params: [{ id: 'text', type: 'string', description: 'The note, one short line in plain words.', required: true }],
    run: async (args) => {
        // H-RUN-34/78 (owner 2026-11-11): a book line is an app change — inside an AD move it needs the director's ask.
        const { currentADMove } = await import('@/lib/undo/ad-step-undo');
        const move = currentADMove();
        if (move !== null && !bookWantedIn(move)) {
            return { ok: false, errorKind: 'bad-params', message: 'Not saved: the production book is written only when the director asks for a note in this message. Ask them if they want it noted — do not say it was saved.' };
        }
        return remember('production', args);
    },
};

export const rememberInMyNotes: ADTool = {
    key: 'rememberInMyNotes',
    area: 'project',
    label: 'Note it in my own notes',
    description:
        "Save one short note to YOUR OWN notes as this AD personality (kept across every project; only you read them, " +
        "another personality never sees them). ONLY for your own take or your own style (\"I ask what the scene is about before any shot\"). " +
        "NEVER for the director's way of working or standing preferences (\"quick drafts first\"): propose those with proposeForDirectorSheet. " +
        "NEVER for facts about this project: rememberInProductionBook. Saved at once; the director can Undo. " +
        "The app shows the saved line under your reply; do not repeat it.",
    classification: 'reversible',
    params: [{ id: 'text', type: 'string', description: 'The note, one short line in plain words.', required: true }],
    run: (args) => remember('personality', args),
};

export const proposeForDirectorSheet: ADTool = {
    key: 'proposeForDirectorSheet',
    area: 'project',
    label: 'Suggest a line for the director sheet',
    description:
        "Suggest one standing preference about the DIRECTOR's way of working for their director sheet (\"quick drafts first\"; " +
        "seen by every AD personality, every project, so it survives a switch). This is where anything about how the director works goes. " +
        "NOT saved: the app asks the director Yes / No under your reply. Say you suggested it, never that it is saved.",
    classification: 'reversible',
    params: [{ id: 'text', type: 'string', description: 'The preference, one short line in plain words.', required: true }],
    run: async (args) => {
        const p = await propose(textArg(args));
        if (!p.ok) return fail(p.reason);
        return { ok: true, message: PROPOSED_MESSAGE, data: { notebookMemo: p.memo } };
    },
};

export const forgetLine: ADTool = {
    key: 'forgetLine',
    area: 'project',
    label: 'Move a note to the archive',
    description:
        'Move one line of your notebooks to the archive: it stops being sent to you, and the archive keeps it. ' +
        'Give the id in brackets from your notebooks.',
    classification: 'reversible',
    params: [{ id: 'id', type: 'string', description: 'The line id, as shown in brackets in your notebooks.', required: true }],
    run: async (args) => {
        const nb = await import('./ad-notebooks');
        const r = await nb.archiveNotebookLine(String(args.id ?? args.lineId ?? ''));
        if (!r.ok) return fail(r.reason);
        return {
            ok: true,
            message: r.text ? `Moved to the archive: '${r.text}'.` : `Moved line ${nb.shortLineId(r.id)} to the archive.`,
            data: { lineId: r.id },
        };
    },
};

export const AD_NOTEBOOK_TOOLS: ADTool[] = [rememberInProductionBook, rememberInMyNotes, proposeForDirectorSheet, forgetLine];
