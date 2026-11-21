/* ASK BEFORE REPLACING (Job 3, 2026-11-09) — THE one copy of the Coverage page's "ask first" steps, shared by every door
   that shows a floor plan: the Coverage page (CoveragePage), the Muybridge location's floor plan window
   (vpb/LocationSteps LocationPlanWindow) and the Coverage & Blocking window (vpb/CoverageBlockingWindow).
   Each action throws `RoomReplaceNeeded` when the director's own work would go; we ask (askConfirm, danger) and only
   then call it again with `{ replace: true }`. No → nothing changes. Any other error → a loud toast, never silent. */

import { askConfirm } from '@/components/ui/confirm-host';
import { appToast } from '@/hooks/use-app-toast';
import { pickRoom, readRoomFromSet, reblockFromScript, RoomReplaceNeeded } from './coverage-actions';

/** Where the toast is filed: the Coverage page or the Muybridge canvas. */
export type AskWhere = 'Coverage' | 'muybridge';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Try; on RoomReplaceNeeded ask, then try again with replace. `fail` gets every other error. */
export async function askBeforeReplace<T>(
    attempt: (replace: boolean) => T | Promise<T>,
    ask: { title: string; okLabel: string },
    done: (out: T) => void,
    fail: (e: unknown) => void,
): Promise<void> {
    let out: T;
    try { out = await attempt(false); }
    catch (e) {
        if (!(e instanceof RoomReplaceNeeded)) { fail(e); return; }
        if (!(await askConfirm({ title: ask.title, message: e.question, okLabel: ask.okLabel, danger: true }))) return;
        try { out = await attempt(true); }
        catch (e2) { fail(e2); return; }
    }
    done(out);
}

/** The Floor plan's "Ready room" list: pick a ready room; ask first if it would replace what the director placed. */
export function pickRoomAsking(sceneId: string, roomId: string, where: AskWhere): Promise<void> {
    return askBeforeReplace((replace) => pickRoom(sceneId, roomId, replace ? { replace } : undefined),
        { title: 'Replace what you placed?', okLabel: 'Replace' },
        (got) => appToast.success(got.words, undefined, where),
        (e) => appToast.error('Could not pick the room', errText(e), where));
}

/** t_6e5c9cf8 "Read the room": same ask-first card as pickRoom's replace; one AI call on the user's keys. */
export function readRoomAsking(sceneId: string, where: AskWhere): Promise<void> {
    appToast.success(`Reading the room from the ${where === 'muybridge' ? 'world' : '3D set'}… (about a minute)`, undefined, where);
    return askBeforeReplace((replace) => readRoomFromSet(sceneId, replace ? { replace } : undefined),
        { title: 'Replace what you placed?', okLabel: 'Replace' },
        (got) => appToast.success(got.words, undefined, where),
        (e) => appToast.error('Could not read the room', errText(e), where));
}

/** t_0683287c: Re-block from the script — the same ask-first card when someone was placed by hand. */
export function reblockAsking(sceneId: string, where: AskWhere): Promise<void> {
    return askBeforeReplace((replace) => reblockFromScript(sceneId, replace ? { replace } : undefined),
        { title: 'Move what you placed?', okLabel: 'Re-block' },
        (got) => appToast.success(got.words, undefined, where),
        (e) => appToast.error('Could not re-block from the script', errText(e), where));
}
