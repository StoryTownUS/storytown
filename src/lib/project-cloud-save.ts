/* SAVE TO THE CLOUD — the AD's door to the app's OWN save (job gpu-smoke-fixes-2, item 12; live 2026-11-15 the AD said
   "saving to the cloud isn't open to me yet" and sent the director to a menu that doesn't exist).
   ONE action, two doors: Project menu (the project name, top left) → Save Project (⌘S) calls project-store `saveNow`;
   signed in, that save goes to the director's account online too (supabase-repository, 3 s after the save). This calls
   the SAME `saveNow`, then READS THE CLOUD COPY BACK by its own edit clock — never "saved" on the click alone. */
import { isPersonalMode } from './personal-mode';
import { useProjectStore } from '@/stores/project-store';
import { getUserId } from './user-storage';
import { isDevLocalProject } from './dev-local-project';
import { getSupabase } from './supabase';

/** The real menu path (the AD's directions say exactly this). */
export const SAVE_MENU_PATH = 'Project menu (the project name, top left) → Save Project (⌘S)';
/** How long the read-back waits for the cloud copy (the save itself goes 3 s after the click). */
export const CLOUD_READ_BACK_MS = 25_000;

/** The cloud copy's own edit clock (project_data.updatedAt); null = no cloud row for this project yet. */
export async function cloudEditedAt(projectId: string): Promise<number | null> {
  const { data, error } = await getSupabase().from('projects').select('project_data->updatedAt').eq('id', projectId).eq('user_id', getUserId()).maybeSingle();
  if (error) throw new Error(`Could not read your account online: ${error.message}`);
  if (!data) return null;
  return Number((data as { updatedAt?: number }).updatedAt ?? 0);
}

/** Pure: what the cloud copy's clock says about OUR save. */
export function cloudVerdict(local: number, cloud: number | null): 'saved' | 'newer-elsewhere' | 'not-yet' {
  if (cloud === null || cloud < local) return 'not-yet';
  return cloud === local ? 'saved' : 'newer-elsewhere';
}

/** Save the open project (the button's own save) and wait until the cloud copy is this one. Throws plain words. */
export async function saveProjectToCloud(waitMs = CLOUD_READ_BACK_MS): Promise<{ name: string; id: string; editedAt: number }> {
  const st = useProjectStore.getState();
  const p = st.project;
  if (!p) throw new Error('No project is open, so there is nothing to save.');
  if (isPersonalMode()) throw new Error(`Personal mode: the project is saved on this computer only (${SAVE_MENU_PATH}) — there is no online account.`);
  if (getUserId() === 'anon') throw new Error(`You're not signed in, so the project saves only on this computer (${SAVE_MENU_PATH}). Sign in to save it to your account online.`);
  if (isDevLocalProject(p.id)) throw new Error('This is the test film: it is kept on this computer only and never goes online.');
  st.saveNow();
  const local = useProjectStore.getState().project?.updatedAt ?? p.updatedAt ?? 0;
  const until = Date.now() + waitMs;
  let v: ReturnType<typeof cloudVerdict> = 'not-yet';
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 1500));
    v = cloudVerdict(local, await cloudEditedAt(p.id));
    if (v !== 'not-yet') break;
  }
  if (v === 'newer-elsewhere') throw new Error('Not saved online: your account has newer work on this project from another computer. Reload the page to get it first — saving now would erase it. It is saved on this computer.');
  if (v === 'not-yet') throw new Error(`Saved on this computer, but your account online does not have it yet after ${Math.round(waitMs / 1000)} s (the Bell says why if the save failed). Try ${SAVE_MENU_PATH} again.`);
  return { name: p.name, id: p.id, editedAt: local };
}
