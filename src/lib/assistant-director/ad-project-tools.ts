/* ═══════════════════════════════════════════════════════════════
   Assistant Director — list / make / open a project (AD-T6, 2026-11-06)
   ───────────────────────────────────────────────────────────────
   ONE ACTION, TWO DOORS: the header's Project menu (New project, Load project) and these tools call
   the SAME functions in lib/project-open: listProjectsForMenu, startNewProject, openProjectFromMenu.
   ASK FIRST: making or opening a project swaps the open project, so `destroys` always returns the
   plain question (the open project is saved first by the store's own save). Ctrl+Z can't swap a
   project back — the question says how to go back (open it again).
   NEVER GUESS: a name that matches two projects → a loud "which one?" with both dates; nothing opens.
   The AD stays on the page the director is on (no jump to a start page).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { runWithLoader } from '@/components/ui/page-loader-store';
import { listProjectsForMenu, openProjectFromMenu, startNewProject, lastProjectMenuList, type ProjectMenuEntry } from '@/lib/project-open';
import { useProjectStore } from '@/stores/project-store';
import { useADConversationStore, jobTurns, type ADTurn } from '@/stores/ad-conversation-store';
import { classifyDocumentShape } from '@/lib/ai-chat/shape-classifier';
import { holdPastedDocument, droppedFileNames } from './ad-script-tools';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** "Nov 5, 3:12 PM" — the last-saved stamp the director reads; '' when unknown. */
export function savedWhen(iso: string): string {
    const t = Date.parse(iso);
    if (!iso || Number.isNaN(t)) return '';
    return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The open project, in the words of the ask card. */
function openNow(): string {
    const p = useProjectStore.getState().project;
    return p ? `"${p.name}"` : '';
}
const savedFirst = () => (openNow() ? ` ${openNow()} is saved first and stays in Load project.` : '');

/**
 * Which menu row does `ref` name? Pure. An id (folderName) wins; then the exact name (any case); then the
 * one name that contains it. Two or more → `choices` (never pick one). None → `error`.
 */
export function pickProject(list: readonly ProjectMenuEntry[], ref: string):
    { entry: ProjectMenuEntry } | { choices: ProjectMenuEntry[] } | { error: string } {
    const r = ref.trim();
    if (!r) return { error: 'Name the project to open (its name or id). Nothing was opened.' };
    const byId = list.find((p) => p.folderName === r);
    if (byId) return { entry: byId };
    const exact = list.filter((p) => norm(p.name) === norm(r));
    if (exact.length === 1) return { entry: exact[0] };
    if (exact.length > 1) return { choices: exact };
    // AD-CALL-1: a name that differs only by spaces / punctuation ("ModelTests" for "Model Tests") is that one.
    const squashed = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const same = squashed(r) ? list.filter((p) => squashed(p.name) === squashed(r)) : [];
    if (same.length === 1) return { entry: same[0] };
    if (same.length > 1) return { choices: same };
    const part = list.filter((p) => norm(p.name).includes(norm(r)));
    if (part.length === 1) return { entry: part[0] };
    if (part.length > 1) return { choices: part };
    return { error: `There is no project called "${r}" in Load project. Read the list (listProjects) — nothing was opened.` };
}

const choiceLine = (c: readonly ProjectMenuEntry[]) =>
    c.map((p) => `"${p.name}" (${savedWhen(p.modifiedAt) ? `last saved ${savedWhen(p.modifiedAt)}` : 'no save date'}, id ${p.folderName})`).join('; ');

export const listProjects: ADTool = {
    key: 'listProjects',
    area: 'project',
    reads: true,
    label: 'List the projects',
    description:
        'Read the director\'s projects — the SAME list as Project menu → Load project: name, id, when it was last saved, ' +
        'how many storyboard shots. Newest first. Changes nothing. Use it before openProject. Free.',
    classification: 'reversible',
    params: [],
    run: async () => {
        const { projects, problems } = await listProjectsForMenu();
        const open = useProjectStore.getState().project;
        const rows = projects.map((p) => ({
            name: p.name, id: p.folderName, lastSaved: savedWhen(p.modifiedAt) || null,
            ...(p.shotCount != null ? { shots: p.shotCount } : {}),
            ...(open && (open.id === p.folderName) ? { open: true } : {}),
        }));
        const skipped = problems.length ? ` Not read: ${problems.join('; ')}.` : '';
        if (!rows.length) return ok(`No saved projects found in Load project.${skipped}`, { projects: [], problems });
        return ok(`${rows.length} project${rows.length === 1 ? '' : 's'} in Load project (newest first).${skipped}`, { projects: rows, problems });
    },
};

/** The lead of the hidden note a dropped / pasted document becomes (ad-loop documentNote). */
const DOCUMENT_NOTE_LEAD = '[studio] The director dropped a document';

/** A director's message that IS a document (a script pasted into the box): a scene heading / beat / look
 *  section shape, or simply long. A sentence like "make a new project" is not. */
function isDocumentText(text: string): boolean {
    return classifyDocumentShape(text).shape !== 'prose' || text.trim().length >= 1500;
}

/**
 * AD-F6: what createProject carries into the new project's chat — the director's LAST message and what came
 * after it (the AD's lines, step notes); when that message is not itself a document but a document was dropped
 * just before it ("📄 file" + its hidden note), from the drop on.
 * Only when there IS a document (pasted in that message, or dropped): a plain "make a new project" carries
 * nothing, so the new project opens empty with its welcome. Pure apart from holding a pasted script in the
 * reader + File map the paste door fills (holdDocument, AD-F12), so the next step can open it. Copies: seq/verdict are dropped
 * by startNewProject; the old chat is never changed.
 */
export function carryForNewProject(turns: readonly ADTurn[]): ADTurn[] {
    const said = (t: ADTurn) => t.role === 'user' && !t.hidden && !t.step && !!t.content?.trim();
    const saidAt: number[] = [];
    turns.forEach((t, i) => { if (said(t)) saidAt.push(i); });
    const last = saidAt[saidAt.length - 1];
    if (last == null) return [];
    if (isDocumentText(turns[last].content)) {
        holdPastedDocument(turns[last].content); // held like a dropped file, under its own name (AD-F12)
        return turns.slice(last);
    }
    // A document dropped just before ("📄 file" → its hidden note → "make a new project for this"): from the drop on.
    const prev = saidAt.length > 1 ? saidAt[saidAt.length - 2] : -1;
    const isNote = (t: ADTurn) => !!t.hidden && t.content.startsWith(DOCUMENT_NOTE_LEAD);
    if (turns.slice(prev + 1).some(isNote)) return turns.slice(Math.max(prev, 0));
    return [];
}

/** AD-F12: the names the carried document(s) are held under for importScreenplay — "📄 <name>" turns, and a
 *  script pasted IN the message (holdPastedDocument keeps the name it already has). Only names really held. */
function carriedDocumentNames(carry: readonly ADTurn[]): string[] {
    const names: string[] = [];
    for (const t of carry) {
        if (t.role !== 'user' || t.hidden || t.step || !t.content?.trim()) continue;
        const name = t.content.startsWith('📄 ') ? t.content.slice(2).trim()
            : isDocumentText(t.content) ? holdPastedDocument(t.content) : '';
        if (name && droppedFileNames().includes(name) && !names.includes(name)) names.push(name);
    }
    return names;
}

/** KR5-6 (Klotho rerun 5): "Open the project Klotho Rerun 5" ran createProject (an old "make a new project" request
 *  replayed from the chat's history) → an empty duplicate. createProject runs only when the director's LAST message asks
 *  for a NEW project; "open / load / switch to" or a name already in Load project → refused, pointing at the open. */
const ASKS_NEW = /\b(?:new|create|creating|make|making|start|starting|another)\b/i;
const ASKS_OPEN = /\b(?:open|load|switch|go back|back to|reopen)\b/i;
export async function newProjectNotAsked(args: Record<string, unknown>): Promise<string | null> {
    const last = [...jobTurns()].reverse().find((t) => t.role === 'user' && !t.hidden && !t.step);
    if (!last || ASKS_NEW.test(last.content)) return null; // an app-run call, or the director asked for a new one
    const name = String(args.name ?? '').trim();
    let exists = false;
    try { exists = (await listProjectsForMenu()).projects.some((p) => norm(p.name) === norm(name)); }
    catch { exists = (lastProjectMenuList() ?? []).some((p) => norm(p.name) === norm(name)); }
    if (!exists && !ASKS_OPEN.test(last.content)) return null;
    return `Nothing was made: the director did not ask for a NEW project${exists ? ` and "${name}" already exists in Load project` : ''}. ` +
        `They asked to open one — open it by its name (openProject, project = "${name}"). An earlier request in the chat is already done; never redo it.`;
}

export const createProject: ADTool = {
    key: 'createProject',
    area: 'project',
    label: 'Make a new project',
    description:
        'ONLY when the director asks for a NEW project in their last message ("make a new project called …"). "Open / load / ' +
        'switch to the project X" is openProject (by its name), never this — and an old request in the chat is never redone. ' +
        'Make a NEW, empty project and open it — the same as Project menu → New project. The open project is saved first and ' +
        'stays in Load project. The director stays on this page. `name` = the new project\'s name. The app asks the director ' +
        'first — never ask in words as well. After it opens, the chat belongs to the new project. When the director\'s ' +
        'request goes on (e.g. a script he pasted or dropped to bring in), his request and the script come along into ' +
        'the new project\'s chat: go on with the next step of the job. Otherwise say the one line and stop.',
    classification: 'reversible',
    params: [{ id: 'name', type: 'string', required: true, description: 'The new project\'s name.' }],
    precheck: newProjectNotAsked,
    destroys: (args) => {
        const name = String(args.name ?? '').trim() || 'Untitled';
        return `Make a new project "${name}" and open it?${savedFirst()} To go back, open it again from Load project.`;
    },
    run: async (args) => {
        const name = String(args.name ?? '').trim();
        if (!name) return fail('Give the new project a name. Nothing was made.');
        const was = useProjectStore.getState().project;
        // AD-F6: the director's request + its script go along into the new project's chat (the chat is per project).
        const carry = carryForNewProject(useADConversationStore.getState().turns);
        const made = carry.length ? await startNewProject(name, { carry }) : await startNewProject(name);
        const now = useProjectStore.getState().project;
        if (!now || now.id !== made.id || (was && now.id === was.id)) return fail(`The new project "${name}" did not open. Nothing changed.`);
        useADConversationStore.getState().followJobProject(made.id); // H-RUN-103: the AD's own switch — its job goes on there
        const held = carriedDocumentNames(carry);
        const came = carry.length
            ? ' Your request and the script came along into its chat — go on with the next step (it asks first if it needs to).' +
              (held.length ? ` The script is held as ${held.map((n) => `"${n}"`).join(', ')} (that is the fileName to bring it in).` : '')
            : '';
        return ok(`Made and opened ${made.name}.${came}`, {
            id: made.id, name: made.name, previous: was ? { id: was.id, name: was.name } : null,
            ...(carry.length ? { carried: carry.length } : {}),
        });
    },
};

export const openProject: ADTool = {
    key: 'openProject',
    area: 'project',
    label: 'Open a project',
    description:
        'Open one of the director\'s saved projects — the same as Project menu → Load project. The open project is saved first. ' +
        '`project` = its id (from listProjects) or its name. A name that fits two projects is NOT opened — the app answers ' +
        'with both (dates + ids): ask the director which. The app asks the director first — never ask in words as well. ' +
        'After it opens, the chat belongs to that project: say the one line and stop.',
    classification: 'reversible',
    params: [{ id: 'project', type: 'string', required: true, description: 'The project id (listProjects id) or its name.' }],
    destroys: (args) => {
        const ref = String(args.project ?? '').trim();
        const list = lastProjectMenuList();
        if (list) {
            const pick = pickProject(list, ref);
            // Always a question: the list read here may be older than the one run() reads, so "no question" could
            // let an open slip through unasked. Two / no matches → the plain question; run() then refuses loudly.
            if (!('entry' in pick)) return `Open the project "${ref}"?${savedFirst()} To go back, open it again from Load project.`;
            const when = savedWhen(pick.entry.modifiedAt);
            return `Open "${pick.entry.name}"${when ? ` (last saved ${when})` : ''}?${savedFirst()} To go back, open it again from Load project.`;
        }
        return `Open the project "${ref}"?${savedFirst()} To go back, open it again from Load project.`;
    },
    // Slow internet (owner 2026-11-29): the project list read runs BEFORE the open — one horse covers both, no blank wait.
    run: (args) => runWithLoader(`Opening ${String(args.project ?? '').trim() || 'the project'}…`, async () => {
        const ref = String(args.project ?? '').trim();
        const { projects, problems } = await listProjectsForMenu();
        const pick = pickProject(projects, ref);
        const unread = problems.length ? ` (Not read: ${problems.join('; ')}.)` : '';
        if ('error' in pick) return fail(pick.error + unread);
        if ('choices' in pick) {
            return fail(`${pick.choices.length} projects fit "${ref}": ${choiceLine(pick.choices)}. Ask the director which one — nothing was opened.`);
        }
        const open = useProjectStore.getState().project;
        if (open && open.id === pick.entry.folderName) return ok(`"${pick.entry.name}" is already open.`, { id: open.id, name: open.name, already: true });
        try {
            const { name } = await openProjectFromMenu(pick.entry);
            const now = useProjectStore.getState().project;
            // H-RT-1 (2026-11-13): read back against the project ASKED for, never against whatever is open now.
            if (!now || now.id !== pick.entry.folderName) {
                return fail(`"${pick.entry.name}" did not open — ${now ? `"${now.name}" is open` : 'no project is open'}.`);
            }
            // H-RT-1: NO followJobProject here (createProject still carries its request on purpose). The job that asked
            // stays in the OLD project's chat: resuming it in the new project's chat read the new chat's own history
            // and said "the wrong project opened" + offered to switch back (a ping-pong).
            return ok(`Opened ${name}. This chat stays with the project you left; the director now talks in ${name}'s chat.`,
                { id: pick.entry.folderName, name, previous: open ? { id: open.id, name: open.name } : null });
        } catch (e) {
            return fail(`"${pick.entry.name}" could not be opened: ${e instanceof Error ? e.message : String(e)}. No empty project was saved in its place.`);
        }
    }),
};

/** Registry order (newest tools go last — the cache order stays). */
export const AD_PROJECT_TOOLS: readonly ADTool[] = [listProjects, createProject, openProject];

/** GPU smoke 2026-11-15 (item 12): Save to the cloud — the Save Project button's own save (lib/project-cloud-save), the
 *  cloud copy read back by its edit clock. Registered LAST in AD_TOOLS (cache order); read-back in ad-change-check. */
export const saveProjectToCloudTool: ADTool = {
    key: 'saveProjectToCloud',
    area: 'project',
    label: 'Save the project to the cloud',
    description:
        'Save the open project to the director\'s account online — the SAME save as Project menu (the project name, top left) → ' +
        'Save Project (⌘S): it saves on this computer and, signed in, online. Says "saved" only after the online copy was read ' +
        'back. Signed out / the test film / newer work from another computer → it says so and leaves the newer copy alone. Free.',
    classification: 'reversible',
    params: [],
    run: async () => {
        try {
            const { saveProjectToCloud, SAVE_MENU_PATH } = await import('@/lib/project-cloud-save');
            const r = await saveProjectToCloud();
            return ok(`Saved "${r.name}" to your account online — checked: the online copy is this one. (Same as ${SAVE_MENU_PATH}.)`, { id: r.id, editedAt: r.editedAt });
        } catch (e) {
            return { ok: false, message: (e as Error).message, errorKind: 'tool-failed' };
        }
    },
};

/* ─── REPORTS-C: "Report a bug" — the app menu's own door (lib/reports) ───
   ONE ACTION, TWO DOORS: the menu dialog and this tool both call `sendBugReport` (lib/reports/client);
   the screen picture is the same `captureScreen` (lib/reports/capture). It sends the director's words
   OUTSIDE the app, so it asks first (NO_SPEND_ASK_FIRST: a plain yes/no, never money). The server's
   ok + messageId is the check (SELF_CHECKED). A picture that fails → the words still go, and it says
   why; a send that fails → ok:false with the real words, never "sent". Lazy imports: headless-safe. */

/** The director's words, trimmed. */
const bugWords = (args: Record<string, unknown>) => String(args.text ?? '').trim();
/** Default true; the model may send false or "false". */
const wantsPicture = (args: Record<string, unknown>) => args.includeScreenshot !== false && args.includeScreenshot !== 'false';
const NO_WORDS = "What went wrong? Tell me in your own words what happened, and I'll send it to the Story Town team.";
const why = (e: unknown) => (e instanceof Error && e.message ? e.message : String(e));

export const reportBug: ADTool = {
    key: 'reportBug',
    area: 'project',
    label: 'Report a bug',
    description:
        "Send a bug report to the Story Town team, the same as the app menu's Report a bug. " +
        "`text` = what went wrong, in the director's own words: you may tidy the grammar, never invent or add details. " +
        '`includeScreenshot` (default true) adds a picture of the current screen. ' +
        'Asks the director first (it leaves the app); free.',
    classification: 'costly', // ask-first: it sends the director's words outside the app (NO_SPEND_ASK_FIRST — no money)
    params: [
        { id: 'text', type: 'string', required: true, description: "What went wrong, in the director's own words." },
        { id: 'includeScreenshot', type: 'boolean', required: false, description: 'true (default) = add a picture of the current screen.' },
    ],
    precheck: (args) => (bugWords(args) ? null : NO_WORDS),
    ask: (args) =>
        `Send this bug report to the Story Town team? "${bugWords(args).slice(0, 140)}"` +
        (wantsPicture(args) ? ' (with a picture of your screen)' : ''),
    run: async (args) => {
        const text = bugWords(args);
        if (!text) return fail(NO_WORDS);
        let screenshot: string | undefined;
        let pictureProblem = '';
        if (wantsPicture(args)) {
            try {
                const { captureScreen } = await import('@/lib/reports/capture');
                screenshot = await captureScreen();
            } catch (e) {
                pictureProblem = why(e); // the words still go; the result says why there is no picture
            }
        }
        try {
            const { sendBugReport } = await import('@/lib/reports/client');
            const res = await sendBugReport(screenshot ? { text, screenshot, via: 'ad' } : { text, via: 'ad' });
            const data = { messageId: res.messageId };
            if (pictureProblem) {
                const said = `Bug report sent without a picture: ${pictureProblem}`;
                return { ok: true, message: `${said} (the words reached the Story Town team).`, say: said, data };
            }
            return { ok: true, message: `Bug report sent to the Story Town team${screenshot ? ' with a picture of the screen' : ''}.`, say: 'Bug report sent — thanks.', data };
        } catch (e) {
            return fail(`Couldn't send the bug report: ${why(e)}`);
        }
    },
};
