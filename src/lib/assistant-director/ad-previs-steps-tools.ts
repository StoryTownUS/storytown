/* ─── previs-2c-steps (owner GO 2026-11-30): "actions add up over time" — the AD's doors to a person's STEPS in a shot and
   a shot's middle CAMERA KEYS. ONE ACTION, TWO DOORS — each tool calls the SAME function the room / lanes / 2D box call
   (components/coverage/step-actions.ts, blocking-3d-actions addRoomCameraKey). "Deke sits, at 2 seconds stands up, then
   walks to the door" = three addPersonStep calls. Honesty: each action reads itself back; ad-change-check CONFIRMS reads
   the saved step / key again before the AD may say it happened. Free, Ctrl+Z (one step each). */
import type { ADTool, ADToolResult } from './ad-types';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const guard = (fn: (args: Record<string, unknown>) => Promise<ADToolResult>) => async (args: Record<string, unknown>) => {
    try { return await fn(args); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};
const steps = () => import('@/components/coverage/step-actions');
const SCENE = { id: 'scene', type: 'string', required: true, description: 'The scene: its number in the script (1, 2…) or its scene id.' } as const;
const SHOT = { id: 'shot', type: 'string', required: true, description: 'The shot: its shot-list name ("1C").' } as const;
const CHARACTER = { id: 'character', type: 'string', required: true, description: 'The character: their name or Bible id.' } as const;
const AT = { id: 'at', type: 'number', required: true, description: 'When, in seconds into the shot (0 = from the start: changes what they do from the start).' } as const;

async function where(args: Record<string, unknown>) {
    const [{ sceneIdOf, actorIdOf }, d] = await Promise.all([import('./ad-coverage-tools'), import('@/components/coverage/dance-actions')]);
    const sceneId = await sceneIdOf(args.scene);
    const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
    return { sceneId, lineId, actorId: await actorIdOf(sceneId, args.character) };
}

export const addPersonStep: ADTool = {
    key: 'addPersonStep',
    area: 'coverage',
    label: 'Add a step for a character in a shot (what they do from a given second)',
    description: 'Actions add up over time: a character\'s STEP at a second of one shot — an action from the movement library ("stands up", "sits", "draws a pistol"), a walk to a place ("the door"), and/or which way they face. '
        + 'Each step starts where the step before left them. "Deke sits, at 2 seconds stands up, then walks to the door" = three calls (at 0 "sits"; at 2 "stands up"; at e.g. 3.5 walkTo "the door"). '
        + 'At 0 it changes what they do from the start. Sitting → a walk puts Stand up in by itself. The same as right-clicking the person at that second in the 3D room. Free and reversible (Ctrl+Z, one step). '
        + 'If no movement fits the words it says so: ask the director which one they mean.',
    classification: 'reversible',
    params: [SCENE, SHOT, CHARACTER, AT,
        { id: 'action', type: 'string', required: false, description: 'What they do, as the movement\'s name or the script\'s words ("stands up", "sits", "swims"). Leave out for a plain walk / turn.' },
        { id: 'walkTo', type: 'string', required: false, description: 'Where they walk to during this step, in words ("the door", "the piano", "west"); "x,y" only if no place fits.' },
        { id: 'path', type: 'string', required: false, description: 'The walk\'s shape: "straight" (default), "curve", "zigzag".' },
        { id: 'face', type: 'string', required: false, description: 'A place they turn to face ("the window").' }],
    run: guard(async (args) => {
        const [{ sceneId, lineId, actorId }, S, M, L, A] = await Promise.all([where(args), steps(), import('@/lib/set3d/movements'), import('@/lib/coverage'), import('@/components/coverage/coverage-actions')]);
        const atS = Number(args.at);
        if (!Number.isFinite(atS) || atS < 0) return fail('Say when, in seconds into the shot (0 or more).');
        const said = String(args.action ?? '').trim();
        const mv = said ? M.findMovement(said) : null;
        if (said && !mv) return fail(`No movement in the library fits "${said}". Ask the director which one they mean (${M.MOVEMENT_GROUPS.map((g) => g.label.toLowerCase()).join(', ')}).`);
        const cov = A.readSceneCoverage(sceneId)!;
        const walkTo = String(args.walkTo ?? '').trim() ? L.placeOnPlan(cov, String(args.walkTo), {}, undefined, 'person').point : undefined;
        const facePlace = String(args.face ?? '').trim() ? L.placeOnPlan(cov, String(args.face)).point : undefined;
        let face: number | undefined;
        if (facePlace) {
            const at = walkTo ?? S.personSpotAt(sceneId, lineId, actorId, atS);
            face = Math.atan2(facePlace.y - at.y, facePlace.x - at.x) * 180 / Math.PI;
        }
        if (!mv && !walkTo && face === undefined) return fail('Say what they do at that second: an action, a place they walk to, or a place they face.');
        const shape = L.parseWalkShape(String(args.path ?? ''));
        const step = S.addPersonStep(sceneId, lineId, actorId, atS, {
            ...(mv ? { movementId: mv.id } : {}), ...(walkTo ? { walkTo, walkShape: shape } : {}), ...(face !== undefined ? { face } : {}),
        });
        const r = S.personStepsInShot(sceneId, lineId, actorId);
        const name = M.movementOf(step.movementId)?.name ?? step.movementId;
        const fast = r.fast.includes(step.id) ? ' Walks fast — that walk needs more time to look natural.' : '';
        // shot-lengths: a step at / past the previs end is said loudly (asked 5 s on a 3 s previs lands at 3.0 s — unseen)
        const past = (await import('@/components/coverage/shot-length-actions')).stepsPastLengthOf(sceneId, lineId);
        const clipped = atS > r.lengthS + 1e-6 ? ` You asked for ${atS} s, but the previs is only ${r.lengthS} s long, so it sits at its end.` : '';
        const warn = `${clipped}${past.length ? ` ${past.join(' ')}` : ''}`;
        return ok(`From ${step.atS.toFixed(1)} s: ${name}${step.walkTo ? `, walking to ${String(args.walkTo)}` : ''}${face !== undefined ? `, facing ${String(args.face)}` : ''}. They now have ${r.steps.length} step${r.steps.length === 1 ? '' : 's'} in that shot (${r.steps.map((s) => `${s.atS.toFixed(1)} s ${M.movementOf(s.movementId)?.name ?? ''}`).join(' → ')}).${fast}${warn}`,
            { sceneId, lineId, actorId, stepId: step.id, atS: step.atS, movementId: step.movementId, ...(past.length ? { warnings: past } : {}) });
    }),
};

export const removePersonStep: ADTool = {
    key: 'removePersonStep',
    area: 'coverage',
    label: 'Remove a character\'s step in a shot',
    description: 'Remove one of a character\'s later steps in a shot, named by the second it starts at ("the step at 2 seconds"). The first step (what they do from the start) can be changed with addPersonStep at 0, not removed. '
        + 'The same as "Remove" on the step\'s block under the 3D room\'s play bar. Free and reversible (Ctrl+Z, one step).',
    classification: 'reversible',
    params: [SCENE, SHOT, CHARACTER, { id: 'step', type: 'string', required: true, description: 'The step: the second it starts at ("2", "3.5 s").' }],
    run: guard(async (args) => {
        const [{ sceneId, lineId, actorId }, S] = await Promise.all([where(args), steps()]);
        const stepId = S.stepIdOf(sceneId, lineId, actorId, String(args.step ?? ''));
        S.removePersonStep(sceneId, lineId, actorId, stepId);
        const left = S.personStepsInShot(sceneId, lineId, actorId).steps;
        return ok(`Removed. They now have ${left.length} step${left.length === 1 ? '' : 's'} in that shot.`, { sceneId, lineId, actorId, stepId });
    }),
};

export const addCameraKey: ADTool = {
    key: 'addCameraKey',
    area: 'coverage',
    label: 'Add a camera key at a second (from the 3D room)',
    description: 'In the open 3D room (Shot mode), where the director stands and looks NOW becomes a camera KEY at a second of the shot: the camera move passes through it on a smooth curve (start → keys → end). '
        + 'The same as the room\'s "Add camera key" (K). Needs the room open on that shot (seeShotInRoom first). Set start / Set end stay setShotCameraInRoom. Free and reversible (Ctrl+Z, one step).',
    classification: 'reversible',
    params: [{ id: 'at', type: 'number', required: true, description: 'When, in seconds into the shot (between its start and its end).' },
        { id: 'shot', type: 'string', required: false, description: 'The shot the room shows ("1C") — checked, never switched.' }],
    run: guard(async (args) => {
        const { addRoomCameraKey } = await import('@/components/coverage/blocking-3d-actions');
        const out = addRoomCameraKey(Number(args.at), args.shot ? String(args.shot) : undefined);
        return ok(out.words, { sceneId: out.sceneId, lineId: out.lineId, keyId: out.keyId, atS: out.atS });
    }),
};

export const removeCameraKey: ADTool = {
    key: 'removeCameraKey',
    area: 'coverage',
    label: 'Remove a camera key',
    description: 'Remove one of a shot\'s middle camera keys, named by its second. The same as "Remove" on the key under the 3D room\'s play bar. Free and reversible (Ctrl+Z, one step).',
    classification: 'reversible',
    params: [SCENE, SHOT, { id: 'key', type: 'string', required: true, description: 'The key: the second it is at ("2.5").' }],
    run: guard(async (args) => {
        const [{ sceneIdOf }, d, S] = await Promise.all([import('./ad-coverage-tools'), import('@/components/coverage/dance-actions'), steps()]);
        const sceneId = await sceneIdOf(args.scene);
        const lineId = d.lineIdOfShot(sceneId, String(args.shot ?? ''));
        const keyId = S.cameraKeyIdOf(sceneId, lineId, String(args.key ?? ''));
        S.removeCameraKey(sceneId, lineId, keyId);
        return ok('Camera key removed.', { sceneId, lineId, keyId });
    }),
};

/** In registry order (appended LAST in AD_TOOLS so the cached tool prefix stays byte-identical). */
export const AD_PREVIS_STEP_TOOLS: ADTool[] = [addPersonStep, removePersonStep, addCameraKey, removeCameraKey];
