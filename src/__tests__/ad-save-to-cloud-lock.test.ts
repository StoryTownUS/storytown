/* LOCK — THE AD CAN SAVE TO THE CLOUD, WITH THE BUTTON'S OWN SAVE (owner 2026-11-15, item 12; live: "saving to the
   cloud isn't open to me yet" + directions to a "Project menu → Save to cloud" that doesn't exist). LOCKS.md row
   "AD SAVE TO CLOUD". One action, two doors: Project menu → Save Project (⌘S) = project-store `saveNow`; the tool calls
   the SAME saveNow, then reads the cloud copy back by its own edit clock (never "saved" on the click). Its directions
   name the real menu path. Appended LAST in AD_TOOLS; its read-back is ONE CONFIRMS entry. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

const h = vi.hoisted(() => ({ user: 'u1', cloud: null as number | null, saveNow: vi.fn() }));
vi.mock('@/lib/user-storage', async (orig) => ({ ...(await orig<object>()), getUserId: () => h.user }));
vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.cloud === null ? null : { updatedAt: h.cloud }, error: null }) }; return q; } }),
}));

import { useProjectStore } from '@/stores/project-store';
import { saveProjectToCloud, cloudVerdict, SAVE_MENU_PATH } from '@/lib/project-cloud-save';
import { AD_TOOLS, getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS, SELF_CHECKED, MEDIA_CHECKED, READ_ONLY } from '@/lib/assistant-director/ad-change-check';

beforeEach(() => {
  h.user = 'u1'; h.cloud = null; h.saveNow.mockReset();
  useProjectStore.setState({ project: { id: 'p1', name: 'Waitress', updatedAt: 1000 } as never, saveNow: h.saveNow } as never);
});

describe('item 12 · AD save to cloud', () => {
  it('is ONE tool, appended LAST, with exactly one check (a CONFIRMS read-back)', () => {
    expect(AD_TOOLS.at(-68)?.key).toBe('saveProjectToCloud'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength); previs-4-card +1 2026-11-30 (cablePrevisToShot); previs-3-print +2 2026-11-30 (printShotPrevis, listPrevisTakes); previs-2c +4 2026-11-30 (addPersonStep, removePersonStep, addCameraKey, removeCameraKey); previs-2-play +2 2026-11-30 (playShotInRoom, playSceneInRoom); coat-versions +1 2026-11-26 (setBiblePictureVersion); leftovers-ad +1 2026-11-26 (keepShotTake); muybridge-playhead +1 2026-11-26 (setPlayhead); bible-page +4 2026-11-26 (renameBibleCard, setPersonOnScreen, setLocationDetails, setLookRows); coverage-page +4 2026-11-25 (askCinematographer, useCinematographerPicks, removeGroupArea, removeGroupWalk); storyboard-doors-3 +5 2026-11-25; F-9 +switchTimeline 2026-11-24; Step 2 (2026-11-16) appended readScriptAgain after it, Step 3 the 11 technical-script tools, S24 the 5 voice / line-read tools, AD-FIX F2 listLineReads + setApproval, Training captionTrainingClips; Long trainings +continueTraining 2026-11-19; Finish the film +finishFilm 2026-11-23; rehearsal-5 +1 2026-11-28 (setClipOn); set-viewer +2 2026-11-29 (openLocationSet, takeSetPicture); previs-1 +1 2026-11-30 (setPersonAction)
    expect(AD_TOOLS.filter((t) => t.key === 'saveProjectToCloud')).toHaveLength(1);
    expect(typeof CONFIRMS.saveProjectToCloud).toBe('function');
    expect([SELF_CHECKED.saveProjectToCloud, MEDIA_CHECKED.has('saveProjectToCloud'), READ_ONLY.has('saveProjectToCloud')]).toEqual([undefined, false, false]);
  });
  it('calls the button\'s own save (saveNow) and says saved ONLY when the cloud copy is this one', async () => {
    h.cloud = 1000;
    const r = await getADTool('saveProjectToCloud')!.run({});
    expect(h.saveNow).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(true);
    expect(r.message).toMatch(/^Saved "Waitress" to your account online — checked/);
    expect(await CONFIRMS.saveProjectToCloud({}, r, {} as never)).toMatchObject({ ok: true });
  });
  it('never a silent pass: newer work elsewhere, not saved yet, signed out — each says so', async () => {
    h.cloud = 2000;
    await expect(saveProjectToCloud(10)).rejects.toThrow(/newer work on this project from another computer/);
    h.cloud = 500;
    await expect(saveProjectToCloud(10)).rejects.toThrow(/does not have it yet/);
    h.user = 'anon';
    await expect(saveProjectToCloud(10)).rejects.toThrow(/not signed in/);
    expect([cloudVerdict(5, null), cloudVerdict(5, 4), cloudVerdict(5, 5), cloudVerdict(5, 6)]).toEqual(['not-yet', 'not-yet', 'saved', 'newer-elsewhere']);
  });
  it('the AD\'s directions name the REAL menu path (Project menu → Save Project), never "Save to cloud"', () => {
    expect(SAVE_MENU_PATH).toBe('Project menu (the project name, top left) → Save Project (⌘S)');
    expect(readFileSync('src/components/AppHeader.tsx', 'utf8')).toMatch(/title="Project menu"[\s\S]*'Save Project'/);
    const report = readFileSync('src/lib/assistant-director/ad-state-report.ts', 'utf8');
    expect(report).toMatch(/saveProjectToCloud — the same save as Project menu \(the project name, top left\) → Save Project/);
    for (const f of ['src/lib/assistant-director/ad-state-report.ts', 'src/lib/assistant-director/ad-skills.ts', 'src/lib/assistant-director/ad-project-tools.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/→ Save to cloud/);
    }
  });
});
