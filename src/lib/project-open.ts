/* ═══════════════════════════════════════════════════════════════
   Project menu actions — New project / Load project (AD-T6, 2026-11-06).
   ONE ACTION, TWO DOORS: the header's Project menu (AppHeader GlobalFileMenu) and the AD
   (listProjects / createProject / openProject) call THESE functions. Nothing else lists, opens
   or starts a project for them. Moved here from AppHeader word for word; the header keeps its
   own toasts and its own page change after New.
   ═══════════════════════════════════════════════════════════════ */
import { getRepository } from '@/lib/repository';
import { runWithLoader } from '@/components/ui/page-loader-store';
import { resetAllProjectScoped } from '@/lib/project-lifecycle';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { useADConversationStore, type ADTurn } from '@/stores/ad-conversation-store';

/** One row of the Load menu. `folderName` is the project id for an IDB record. */
export interface ProjectMenuEntry {
    name: string;
    folderName: string;
    modifiedAt: string;
    source?: 'disk' | 'idb';
    shotCount?: number;
    imageCount?: number;
}

/** The last list the menu (either door) read — sync readers (an ask card) may look at it. */
let lastList: ProjectMenuEntry[] | null = null;
export function lastProjectMenuList(): readonly ProjectMenuEntry[] | null { return lastList; }

/**
 * The Load menu's list: the disk API + the browser database (IDB) + the old localStorage list, one row
 * per NAME, newest first. Prefers the record with real content (never an empty 0-shot shell).
 * A source that can't be read is skipped (as the menu always did) and named in `problems`.
 */
export async function listProjectsForMenu(): Promise<{ projects: ProjectMenuEntry[]; problems: string[] }> {
    const problems: string[] = [];
    const seen = new Map<string, ProjectMenuEntry & { source: 'disk' | 'idb' }>();
    try {
        const res = await fetch('/api/project/list');
        if (res.ok) {
            const data = await res.json();
            for (const p of data.projects || []) {
                seen.set(p.name, { name: p.name, folderName: p.folderName || p.name, modifiedAt: p.savedAt || p.modifiedAt || '', source: 'disk' as const });
            }
        }
    } catch (e) { problems.push(`the disk list could not be read (${e instanceof Error ? e.message : String(e)})`); }
    try {
        const repo = getRepository();
        const idbProjects = await repo.listProjects();
        for (const p of idbProjects) {
            const existing = seen.get(p.name);
            const modifiedAt = p.updatedAt ? new Date(p.updatedAt).toISOString() : '';
            const pShots = (p as { shotCount?: number }).shotCount ?? 0;
            const exShots = existing?.shotCount ?? 0;
            // Prefer the record with real content; only use "newest" to break a tie.
            // (Failed loads left empty 0-shot shells with NEWER timestamps — they must
            // never shadow a real project in the Load menu.)
            const better = !existing
                || pShots > exShots
                || (pShots === exShots && new Date(modifiedAt) > new Date(existing.modifiedAt));
            if (better) {
                seen.set(p.name, { name: p.name, folderName: p.id, modifiedAt, source: 'idb', shotCount: pShots, imageCount: (p as { imageCount?: number }).imageCount });
            }
        }
    } catch (e) { problems.push(`the saved projects in this browser could not be read (${e instanceof Error ? e.message : String(e)})`); }
    try {
        const { getProjects } = await import('@/lib/projectStore');
        for (const p of getProjects()) {
            const existing = seen.get(p.name);
            // Legacy localStorage entries carry no shot data — only use them to fill in
            // names not already covered by IDB. Never let them override a real IDB record.
            if (!existing) {
                const modifiedAt = new Date(p.timestamp).toISOString();
                seen.set(p.name, { name: p.name, folderName: p.id, modifiedAt, source: 'disk' as const });
            }
        }
    } catch (e) { problems.push(`the old project list could not be read (${e instanceof Error ? e.message : String(e)})`); }
    if (problems.length) console.warn('[project-open] Load menu sources skipped:', problems);
    const projects = [...seen.values()].sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());
    lastList = projects;
    return { projects, problems };
}

/**
 * Open a project from the Load menu. Saves the open project first (resetAllProjectScoped → saveNow),
 * resets every project-scoped store, then loads. THROWS on failure — never makes an empty project: the
 * project that was open is put back first (the error says whether that worked).
 * Returns the name that was opened.
 */
export async function openProjectFromMenu(p: ProjectMenuEntry): Promise<{ name: string }> {
    // Slow internet (owner 2026-11-29): the horse with "Opening <name>…" — for the menu AND the AD's openProject.
    return runWithLoader(`Opening ${p.name}…`, () => openEntry(p));
}

async function openEntry(p: ProjectMenuEntry): Promise<{ name: string }> {
    const before = useProjectStore.getState().project;
    try {
        return await loadMenuEntry(p).then((r) => { syncChatNow(); welcomeIfEmpty(); return r; });
    } catch (err) {
        // The reset already swapped in a blank (never saved: a blank is only saved once it has something in it).
        // Put the project the director was in back, so a failed open leaves him where he was — and say so.
        const why = err instanceof Error ? err.message : String(err);
        if (!before) throw new Error(why);
        let back = false;
        try { back = await useProjectStore.getState().loadProjectByIdAsync(before.id); } catch (e) { console.error('[project-open] could not reopen', before.name, e); }
        throw new Error(back ? `${why} — "${before.name}" is open again` : `${why} — and "${before.name}" could not be reopened (open it from Load project)`);
    }
}

async function loadMenuEntry(p: ProjectMenuEntry): Promise<{ name: string }> {
    // Reset ALL project-scoped stores before loading to prevent stale data leaking across projects (P31)
    await resetAllProjectScoped(p.name);
    if (p.source === 'idb') {
        const success = await useProjectStore.getState().loadProjectByIdAsync(p.folderName);
        if (!success) {
            // CRITICAL: do NOT fall through to newProject() on failure. That fabricates an
            // empty 0-shot project, autosaves it under a fresh id, and the shell then shadows
            // the real record in the Load menu. Fail honestly instead.
            throw new Error(`Could not load "${p.name}" from local storage`);
        }
        const loadedProj = useProjectStore.getState().project;
        if (loadedProj) {
            // Hydrate pipeline-ui-store editorial settings from flat project fields
            if (loadedProj.selectedConceptId != null) {
                useProjectStore.getState().setSelectedConceptId(loadedProj.selectedConceptId);
            }
        }
        return { name: p.name };
    }
    // Legacy localStorage fallback
    try {
        const { getProjects } = await import('@/lib/projectStore');
        const match = getProjects().find(lp => lp.id === p.folderName || lp.name === p.name);
        if (match) {
            // Hydrate project-store from legacy format
            useProjectStore.getState().newProject(match.name);
            const vision = (match as { form?: { anchor?: { storyVision?: string } } }).form?.anchor?.storyVision;
            if (vision) useProjectStore.getState().updateProjectMeta({ storyVision: vision });
            return { name: match.name };
        }
    } catch (e) { console.warn('[project-open] old project list could not be read — trying the disk', e); }
    // Disk API fallback
    const folderName = p.folderName || p.name;
    const res = await fetch(`/api/project/load?name=${encodeURIComponent(folderName)}`);
    if (!res.ok) throw new Error('Load failed');
    const data = await res.json();
    const manifest = data.manifest;
    if (!manifest) throw new Error('No manifest');
    // Hydrate project-store from disk manifest
    useProjectStore.getState().newProject(manifest.name || p.name);
    if (manifest.selectedConceptId !== undefined) useProjectStore.getState().setSelectedConceptId(manifest.selectedConceptId);
    if (manifest.storySection) usePipelineUIStore.getState().setStorySection(manifest.storySection);
    if (data.productionBibles) { import('@/stores/bible-store').then(({ useBibleStore }) => { useBibleStore.getState().setProductionBibles(data.productionBibles); }); }
    if (manifest.shotStates) { import('@/hooks/use-auto-save').then(({ syncVpbStates }) => { syncVpbStates(manifest.shotStates, manifest.videoStates || []); }); }
    return { name: manifest.name || p.name };
}

/**
 * New project: saves the open project, then starts a fresh one named `name` and opens it (every
 * project-scoped store switches to it). The caller decides about the page: the header goes to its
 * start page; the AD stays where the director is. A blank project is saved once it has something in it.
 */
export async function startNewProject(name = 'Untitled', opts?: { carry?: readonly ADTurn[] }): Promise<{ id: string; name: string }> {
    return runWithLoader('Starting a new project…', () => startNew(name, opts));
}

async function startNew(name: string, opts?: { carry?: readonly ADTurn[] }): Promise<{ id: string; name: string }> {
    await resetAllProjectScoped(name);
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('The new project did not open.');
    // AD-F6: the AD chat is per project. Switch it NOW, not later in the provider's effect, so every line
    // after this (the AD's step, the next step of its job) lands in the NEW project's chat. The provider's
    // effect (reload) is then a no-op. The old project's chat is not touched.
    const chat = useADConversationStore.getState();
    chat.syncProject(p.id);
    // The AD's createProject hands the director's request (with the script he pasted / dropped) along, so the
    // job goes on in the new project. Copies, numbered by the new chat (addTurn); the Project menu passes none.
    const carry = opts?.carry ?? [];
    for (const t of carry) chat.addTurn(freshCopy(t), p.id); // H-RUN-103: into the NEW chat, even mid-job
    if (!carry.length) welcomeIfEmpty(); // a carried request = a chat in progress, never the welcome over it
    return { id: p.id, name: p.name };
}

/** AD-F3: the project that just opened is empty → the AD opens large with the welcome (the owner's rule:
 *  an empty project opens the AD with the welcome), whatever the AD's auto-open history. Both doors (the
 *  Project menu and the AD's createProject / openProject) come through here; reload goes through the
 *  provider, the SAME store action (welcomeEmptyProject). A project with work → nothing. */
function welcomeIfEmpty(): void {
    useADConversationStore.getState().welcomeEmptyProject(useProjectStore.getState().project);
}

/** AD-F6: the AD chat follows the project that just opened at once (both doors), not later in a React effect. */
function syncChatNow(): void {
    useADConversationStore.getState().syncProject(useProjectStore.getState().project?.id ?? null);
}

/** A carried chat entry as a NEW entry of the new project's chat: its place (seq), its research record and the
 *  director's verdict belong to the old chat and stay there. */
function freshCopy(t: ADTurn): ADTurn {
    const copy: ADTurn = { ...t };
    delete copy.seq; delete copy.recId; delete copy.verdict; delete copy.archivedAt;
    return copy;
}
