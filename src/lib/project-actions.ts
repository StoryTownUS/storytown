/* ═══════════════════════════════════════════════════════════════
   Project actions — ONE function per thing you can do to the open project (2026-10-18).
   The header, the Studio toolbar and the AD (renameProject) all call these; nothing writes the
   project's name any other way. the owner: "we should not have two doors".
   ═══════════════════════════════════════════════════════════════ */
import { useProjectStore } from '@/stores/project-store';

export type RenameResult = { ok: true; old: string; name: string } | { ok: false; error: string };

/** Rename the open project and save it now. Trims, caps at 120 characters. */
export function renameOpenProject(raw: string): RenameResult {
    const name = raw.trim().slice(0, 120);
    if (!name) return { ok: false, error: 'Give the project a name.' };
    const st = useProjectStore.getState();
    if (!st.project) return { ok: false, error: 'No project is open.' };
    const old = st.project.name || 'Untitled';
    if (name === old) return { ok: true, old, name };
    st.updateProjectMeta({ name });
    st.saveNow();
    return { ok: true, old, name };
}
