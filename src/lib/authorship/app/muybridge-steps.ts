/* Muybridge decisions the capture diff can't see (add-only types, ledger v1 unchanged).
   `muybridge.shot_relinked` (clip-relink, 2026-11-10): the director (or the AD) gave a shot card its clip back.
   The diff skips a card that just got its clip (`linked` changed — the load heal does that too, and a heal is
   not a decision), so the door that makes the decision records it here. Refs: the shot + the clip, ids only. */
import { getUserId } from '@/lib/user-storage';
import { isADWorking } from '@/lib/assistant-director/ad-recorder';
import { getKeeper } from './keeper.ts';
import { currentActor, currentCause } from './actor.ts';

/** Never throws (record() → the Bell). No account / no project = nothing recorded. */
export async function recordShotRelinked(projectId: string | null, shotId: string, clipId: string): Promise<void> {
    const uid = getUserId();
    if (!projectId || uid === 'anon') return;
    await getKeeper(uid).record(projectId, {
        type: 'muybridge.shot_relinked', w: 'edit', by: isADWorking() ? 'ad' : currentActor(), cause: currentCause(),
        refs: [{ role: 'shot', id: shotId }, { role: 'clip', id: clipId }],
    });
}
