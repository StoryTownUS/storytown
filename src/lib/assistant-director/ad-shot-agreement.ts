/* shot-agrees-words — the thin AD door pieces (the actions themselves are the buttons' own functions).
   Kept out of ad-coverage-tools so its tools stay where the run map's code list says they are. */
import type { ADToolResult } from './ad-types';
import { newsMark, newsSince } from '@/lib/shot-agreement-said';

/** Run a tool and add what it did to who each shot sees — the same line the button's Bell shows. */
export async function saidWith(run: () => Promise<ADToolResult>): Promise<ADToolResult> {
    const mark = newsMark();
    const r = await run();
    const said = newsSince(mark);
    return said.length ? { ...r, message: `${r.message} ${said.join(' ')}` } : r;
}

const asked = (v: unknown): boolean | null => (/^(true|false)$/i.test(String(v ?? '').trim()) ? /^true$/i.test(String(v).trim()) : null);

const rowActions = () => import('@/components/coverage/shot-row-actions');
/** Step 9: the shot's clips and picked previs take (they live outside the project). */
export async function shotOutsideOf(shotId: string): Promise<import('@/lib/shot-agreement').ShotOutside> {
    const { useProjectStore } = await import('@/stores/project-store');
    const row = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId);
    return row ? (await import('@/components/coverage/shot-findings-now')).shotOutsideNow(row) : {};
}
const shotNamed = async (ref: unknown) => (await import('@/components/coverage/camera-actions')).findShot(String(ref ?? ''));

/** duplicateShot forWhatCameraSees = the orange line's "Split into a new shot"; atTheMove = "Split at the move";
 *  null = a plain duplicate. */
export async function splitAsked(args: Record<string, unknown>, shotId: string): Promise<ADToolResult | null> {
    const see = asked(args.forWhatCameraSees) === true, move = asked(args.atTheMove) === true;
    if (see && move) return { ok: false, message: 'Ask for one split at a time: forWhatCameraSees or atTheMove.' };
    if (move) {
        const got = (await rowActions()).splitShotAtMove(shotId);
        return { ok: true, message: got.words, data: { shotId: got.shotId, fromShotId: shotId, relinkedLineIds: got.relinked } };
    }
    if (!see) return null;
    const got = (await rowActions()).splitShotByCamera(shotId);
    return { ok: true, message: got.words, data: { shotId: got.shotId } };
}

/** The shot a camera door means: named by its own name ("1A"), else the only shot on that camera. Two shots = asked back. */
async function shotOfCamera(sceneId: string, setupId: string, ref: unknown): Promise<string> {
    const { readSceneCoverage, currentShotNames } = await import('@/components/coverage/coverage-actions');
    const names = currentShotNames(), want = String(ref ?? '').trim().toUpperCase();
    const on = [...new Set((readSceneCoverage(sceneId)?.lines ?? []).flatMap((l) => (l.setupId === setupId && l.shotId ? [l.shotId] : [])))];
    const hit = on.find((id) => id.toUpperCase() === want || names.get(id)?.toUpperCase() === want) ?? (on.length === 1 ? on[0] : undefined);
    if (!hit) throw new Error(on.length ? `That camera films ${on.map((id) => names.get(id)).join(', ')}. Name the shot.` : 'That camera films no shot yet.');
    return hit;
}

/** aimCoverageCamera holdEveryone = "Reframe to hold everyone"; atShotStart + one character = "Aim at …" on the orange line;
 *  null = a plain aim. */
export async function aimAsked(args: Record<string, unknown>, sceneId: string, setupId: string): Promise<ADToolResult | null> {
    const hold = asked(args.holdEveryone) === true, start = asked(args.atShotStart) === true;
    if (!hold && !start) return null;
    const a = await rowActions(), shotId = await shotOfCamera(sceneId, setupId, args.camera);
    if (hold) {
        const { words, ...data } = a.reframeShotToHoldEveryone(shotId);
        return { ok: true, message: words, data };
    }
    const who = String(args.character ?? '').trim();
    if (!who) return { ok: false, message: 'Say which one person to aim at.' };
    const { useProjectStore } = await import('@/stores/project-store');
    const { entityNameKey } = await import('@/lib/entity-name-key');
    const cast = (useProjectStore.getState().project?.bibleEntities ?? []).filter((e) => e.type === 'character');
    const found = cast.filter((e) => e.id === who || entityNameKey('character', e.name) === entityNameKey('character', who));
    if (found.length !== 1) return { ok: false, message: found.length ? `More than one person is called "${who}". Name one by id.` : `"${who}" is not one person in the Story Bible.` };
    const { words, ...data } = a.aimShotAt(shotId, found[0].id);
    return { ok: true, message: words, data };
}

/* Owner 2026-12-04: ONLY THE DIRECTOR MARKS A WARNING "On purpose". The AD's markCoverageRuleOnPurpose is `directorOnly`: it
   always stops on this card (every approval mode), and only the director's Mark press runs it (ctx.card) — saved by 'director'. */
export const ONLY_DIRECTOR_MARKS = 'Only the director marks a warning "On purpose" — press Mark on the card (or the warning\'s own "On purpose" button). Nothing was marked.';
/** The card's words: "Mark 1A's warning as on purpose? <reason>" (a film rule: "Mark the 180° line warning on 1B, 1C as on purpose? …"). */
export function onPurposeAsk(args: Record<string, unknown>): string {
    const setups = String(args.setups ?? '').trim(), reason = String(args.reason ?? '').trim();
    const shot = /^shot[ -]/i.test(String(args.rule ?? '').trim());
    const what = shot ? `${setups || 'this shot'}'s warning` : `the "${String(args.rule ?? '').trim()}" warning${setups ? ` on ${setups}` : ''}`;
    return `Mark ${what} as on purpose? ${reason}`.trim();
}
/** No reason = no card (the director would be asked to approve nothing). */
export const onPurposeReasonMissing = (args: Record<string, unknown>): string | null =>
    (String(args.reason ?? '').trim() ? null : 'Say why it is on purpose (the reason goes on the director\'s card). Nothing was marked.');

/** markCoverageRuleOnPurpose / undoCoverageRuleOnPurpose with rule "shot frame" / "shot size" / "shot picture" / "shot previs" / "shot lengths" = the orange line's "On
 *  purpose" / "Undo" for ONE shot; null = a film rule. */
export async function shotMarkAsked(args: Record<string, unknown>, sceneId: string, mark: boolean): Promise<ADToolResult | null> {
    const rule = /^shot[ -](frame|size|picture|previs|lengths?)$/i.exec(String(args.rule ?? '').trim());
    if (!rule) return null;
    const word = rule[1].toLowerCase();
    const finding = word === 'frame' ? 'first-frame' as const : word === 'length' ? 'lengths' as const : word as 'size' | 'picture' | 'previs' | 'lengths';
    const reason = String(args.reason ?? '').trim();
    if (mark && !reason) return { ok: false, message: 'Say why the director wants it this way (ask them first).' };
    const shot = await shotNamed(args.setups);
    if (shot.sceneId !== sceneId) return { ok: false, message: 'That shot is not in this scene.' };
    const a = await rowActions(), outside = await shotOutsideOf(shot.id);
    if (mark) {
        const got = a.markShotOnPurpose(shot.id, finding, reason, 'director', outside);   // only after the director's Mark press
        return { ok: true, message: got.words, data: { sceneId, shotId: shot.id, finding, markId: got.markId } };
    }
    return { ok: true, message: a.clearShotOnPurpose(shot.id, finding, outside).words, data: { sceneId, shotId: shot.id, finding } };
}

/** setCharacterStartInShot inRoom = the person menu's "Not in the room in this shot" / "In the room"; null = not asked. */
export async function inRoomAsked(args: Record<string, unknown>, sceneId: string, lineId: string, who: { id: string; name: string }): Promise<ADToolResult | null> {
    const inRoom = asked(args.inRoom);
    if (inRoom === null || String(args.at ?? '').trim()) return null;
    (await import('@/components/coverage/coverage-actions')).setShotActorInRoom(sceneId, lineId, who.id, inRoom);
    return { ok: true, message: `${who.name.replace(/^./, (c) => c.toUpperCase())} is ${inRoom ? 'in the room' : 'not in the room'} in this shot.`, data: { sceneId, lineId, actorId: who.id } };
}

/** back=true also takes off a hand "in / not in the room" mark. True = there is still a hand start to take off. */
export async function backToScript(sceneId: string, lineId: string, actorId: string): Promise<boolean> {
    const a = await import('@/components/coverage/coverage-actions');
    if (a.readSceneCoverage(sceneId)?.offSet?.[lineId]?.[actorId]?.by !== 'hand') return true;
    a.setShotActorInRoom(sceneId, lineId, actorId, null);
    return !!a.readSceneCoverage(sceneId)?.actorStarts?.[lineId]?.[actorId];
}
