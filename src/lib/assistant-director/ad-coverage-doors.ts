/* ─── coverage-page (owner GO 2026-11-25): AD doors for the Coverage page's kept actions that had none ───
   (audit docs/ad/coverage-doors.md). Background: the Floor plan tab's "Remove area" / "walk N ×" = removeGroupArea /
   removeGroupWalk → background-actions clearGroupArea / removeGroupWalkPath (the SAME functions the buttons call).
   The 🎬 Cinematographer:
   ONE ACTION, TWO DOORS: the Shots tab's 🎬 panel and these tools call the SAME
   components/cinematographer/cinematographer-actions functions:
     askCinematographer      = open the 🎬 panel (its proposal)      → cinematographerPlan      (READ_ONLY)
     useCinematographerPicks = tick shots + "Use ticked"              → applyCinematographerPicks (CONFIRMS: ad-read-backs-coverage)
   Free (rule-based, no AI). The Cinematographer PROPOSES, the director PICKS: the AD reads it out, then uses only the shots
   the director said (none named = the panel's own pre-ticked set). Shots by their shot-list names ("1C"), never ids; a name
   that is not a shot of this scene is refused with the scene's names. A hand-set shot ("yours") asks first. */
import type { ADTool, ADToolResult } from './ad-types';
import { sceneIdOf, groupIdOf, GROUP } from './ad-coverage-tools';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { shotListNames } from '@/lib/coverage/shot-truth';
import { setupLabel, SIZE_WORD } from '@/lib/cinematographer';
import { cinematographerPlan, applyCinematographerPicks } from '@/components/cinematographer/cinematographer-actions';

/** The shot-list names ("1C") — the same map as coverage-actions currentShotNames (sync here: `destroys` is sync). */
const names = () => {
    const p = useProjectStore.getState().project;
    return p ? shotListNames(p.scenes, p.shotRows, useScreenplayStore.getState().document?.lines ?? []) : new Map<string, string>();
};
const fail = (message: string, errorKind?: ADToolResult['errorKind']): ADToolResult => ({ ok: false, message, ...(errorKind ? { errorKind } : {}) });
const SCENE = { id: 'scene', type: 'string', required: true, description: 'The scene: its number in the script (1, 2…), its heading, or its scene id.' } as const;
const SHOTS = { id: 'shots', type: 'string', required: false, description: 'The shots the director picked, by name, comma-separated ("1A, 1C"). Missing = the panel\'s ticked shots (changed and not set by hand).' } as const;

/** The scene's id: a project scene id as is (the lookup already turned the words into it), else the coverage scene finder. */
const sceneOf = async (arg: unknown) => {
    const want = String(arg ?? '').trim();
    return useProjectStore.getState().project?.scenes.some((s) => s.id === want) ? want : sceneIdOf(want);
};
/** The scene's plan + each shot's name ("1C"). `sceneId` = an id (the lookup already turned the words into it). */
function planNamed(sceneId: string) {
    const { shots, plan } = cinematographerPlan(sceneId);
    const n = names();
    return { sceneId, shots, plan, nameOf: (id: string) => n.get(id) ?? '?' };
}
/** The shots to use: the director's names, or the panel's ticked set. */
const picksOf = (said: string, x: ReturnType<typeof planNamed>) =>
    said ? pickedIds(said, x.shots, x.nameOf) : { ids: x.plan.shots.filter((p) => p.ticked).map((p) => p.id) };

/** The director's words "1A, 1C" → those shots' ids in THIS scene. Refuses a name that is not one of them, with the list. */
export function pickedIds(said: string, shots: readonly { id: string }[], nameOf: (id: string) => string): { ids: string[] } | { error: string } {
    const want = said.split(/[,;]|\band\b/i).map((w) => w.trim().replace(/^shot\s+/i, '')).filter(Boolean);
    const ids: string[] = [], bad: string[] = [];
    for (const w of want) {
        const hit = shots.find((s) => s.id === w) ?? shots.find((s) => nameOf(s.id).toUpperCase() === w.toUpperCase());
        if (hit) { if (!ids.includes(hit.id)) ids.push(hit.id); } else bad.push(w);
    }
    if (bad.length) return { error: `${bad.map((b) => `"${b}"`).join(', ')} ${bad.length === 1 ? 'is' : 'are'} not a shot of this scene (its shots: ${shots.map((s) => nameOf(s.id)).join(', ') || 'none'}). Nothing was changed.` };
    return { ids };
}

export const askCinematographer: ADTool = {
    key: 'askCinematographer',
    area: 'coverage',
    label: 'Ask the Cinematographer',
    description: "The Cinematographer's proposal for one scene — the same as the 🎬 button on the Shots tab: the plan in one line, " +
        'the sizes now → proposed, and per shot (by name) its Size · Angle · Lens now → proposed, with the reason. "ticked" = the panel ' +
        'ticks it (changed, not set by hand); "yours" = the director set that camera by hand; "same" = nothing to change. ' +
        'Free (rule-based, no AI); changes nothing. Read it to the director; they pick — then useCinematographerPicks.',
    classification: 'reversible',
    params: [SCENE],
    run: async (args) => {
        try {
            const { sceneId, shots, plan, nameOf } = planNamed(await sceneOf(args.scene));
            if (!shots.length) return { ok: true, message: 'This scene has no shots yet — write it in the script first.', data: { sceneId, shots: [] } };
            const mix = (m: Record<string, number>) => Object.entries(m).filter(([, v]) => v).map(([k, v]) => `${v} ${(SIZE_WORD as Record<string, string>)[k].toLowerCase()}`).join(' · ') || '—';
            const rows = plan.shots.map((p) => {
                const r = shots.find((s) => s.id === p.id)!;
                const mark = p.same ? 'same' : p.yours ? 'yours' : p.ticked ? 'ticked' : 'not ticked';
                return `${nameOf(p.id)}: ${p.same ? setupLabel(p) : `${setupLabel(r)} → ${setupLabel(p)}`} (${p.reason}) [${mark}]`;
            });
            return {
                ok: true,
                message: `Cinematographer for this scene (${plan.style}): ${plan.plan}. Sizes now ${mix(plan.mixBefore)} → proposed ${mix(plan.mixAfter)}.\n${rows.join('\n')}`,
                data: { sceneId, style: plan.style, shots: plan.shots.map((p) => ({ shot: nameOf(p.id), id: p.id, proposed: setupLabel(p), same: p.same, ticked: p.ticked, yours: p.yours })) },
            };
        } catch (e) { return fail(e instanceof Error ? e.message : String(e), 'wrong-target'); }
    },
};

export const useCinematographerPicksTool: ADTool = {
    key: 'useCinematographerPicks',
    area: 'coverage',
    label: "Use the Cinematographer's picks",
    description: "Put the Cinematographer's proposed Size · Angle · Lens on the shots the director picked — the same as ticking them in " +
        'the 🎬 panel and "Use ticked". Read askCinematographer first and let the director pick; `shots` = their names ("1A, 1C"), ' +
        'missing = the panel\'s ticked shots. A shot the director set by hand asks first. Free; one Ctrl+Z puts them back.',
    classification: 'reversible',
    params: [SCENE, SHOTS],
    destroys: (args) => {
        try {
            const x = planNamed(String(args.scene ?? '').trim()), { plan, nameOf } = x;
            const picked = picksOf(String(args.shots ?? '').trim(), x);
            if ('error' in picked) return null;
            const yours = plan.shots.filter((p) => p.yours && !p.same && picked.ids.includes(p.id)).map((p) => nameOf(p.id));
            return yours.length ? `Replace the camera you set by hand on ${yours.join(', ')} with the Cinematographer's? Ctrl+Z puts it back.` : null;
        } catch { return null; } // the run says what is wrong, loudly
    },
    run: async (args) => {
        try {
            const x = planNamed(await sceneOf(args.scene)), { sceneId, plan, nameOf } = x;
            const picked = picksOf(String(args.shots ?? '').trim(), x);
            if ('error' in picked) return fail(picked.error, 'wrong-target');
            if (!picked.ids.length) return fail('The Cinematographer has nothing ticked in this scene (every shot is the same or set by hand). Name the shots to use. Nothing was changed.', 'bad-params');
            applyCinematographerPicks(sceneId, picked.ids);
            const used = plan.shots.filter((p) => picked.ids.includes(p.id));
            return {
                ok: true,
                message: `Used the Cinematographer's picks on ${used.map((p) => `${nameOf(p.id)} (${setupLabel(p)})`).join(', ')}.`,
                data: { sceneId, picks: used.map((p) => ({ id: p.id, shot: nameOf(p.id), shotFraming: p.shotFraming, cameraAngle: p.cameraAngle, focalLength: p.focalLength })) },
            };
        } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`, 'wrong-target'); }
    },
};

/* ─── Background groups on the Floor plan tab ─── */
const bg = () => import('@/components/coverage/background-actions');
const groupName = (id: string) => useProjectStore.getState().project?.bibleEntities.find((e) => e.id === id)?.name ?? 'the group';
const walksOf = (sceneId: string, groupId: string) => (useProjectStore.getState().project?.coverage?.[sceneId]?.paths ?? []).filter((w) => w.groupId === groupId);

/** The area to remove (scene + group, and it IS there), or the plain refusal — run by precheck AND run. */
async function areaOf(args: Record<string, unknown>): Promise<{ sceneId: string; groupId: string } | { error: string }> {
    try {
        const sceneId = await sceneOf(args.scene), groupId = await groupIdOf(args.group);
        if (!useProjectStore.getState().project?.coverage?.[sceneId]?.groupAreas?.[groupId]) return { error: `${groupName(groupId)} has no area on this scene's floor plan. Nothing was changed.` };
        return { sceneId, groupId };
    } catch (e) { return { error: `${e instanceof Error ? e.message : String(e)} Nothing was changed.` }; }
}
/** The walk to remove (by its number beside the group), or the plain refusal — run by precheck AND run. */
async function walkOf(args: Record<string, unknown>): Promise<{ sceneId: string; groupId: string; walks: ReturnType<typeof walksOf>; name: string; i: number } | { error: string; kind: ADToolResult['errorKind'] }> {
    try {
        const sceneId = await sceneOf(args.scene), groupId = await groupIdOf(args.group);
        const walks = walksOf(sceneId, groupId), name = groupName(groupId);
        const said = String(args.walk ?? '').trim(), n = Number(said.replace(/^walk\s*/i, ''));
        if (!walks.length) return { error: `${name} has no walk on this scene's floor plan. Nothing was changed.`, kind: 'wrong-target' };
        if (!said && walks.length > 1) return { error: `Ask the director which walk: ${name} has ${walks.length} (walk 1 … walk ${walks.length}). Nothing was changed.`, kind: 'bad-params' };
        const i = said ? n - 1 : 0;
        if (!Number.isInteger(i) || !walks[i]) return { error: `${name} has no walk ${said} (it has walk 1${walks.length > 1 ? ` … walk ${walks.length}` : ''}). Nothing was changed.`, kind: 'wrong-target' };
        return { sceneId, groupId, walks, name, i };
    } catch (e) { return { error: `${e instanceof Error ? e.message : String(e)} Nothing was changed.`, kind: 'wrong-target' }; }
}

export const removeGroupArea: ADTool = {
    key: 'removeGroupArea',
    area: 'coverage',
    label: "Remove a background group's area",
    description: 'Take a background group\'s shaded area off one scene\'s floor plan — the same as "Remove area" beside the group on the Floor plan tab. ' +
        'The group stays in the Story Bible and its walks stay. Asks first; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [SCENE, GROUP],
    // leftovers-ad 9 (live: the ask card showed BEFORE "no such group/area"): the same checks run before the ask.
    precheck: async (args) => { const a = await areaOf(args); return 'error' in a ? a.error : null; },
    destroys: (args) => `Remove ${groupName(String(args.group ?? ''))}'s area from this scene's floor plan? Ctrl+Z puts it back.`,
    run: async (args) => {
        try {
            const a = await areaOf(args);
            if ('error' in a) return fail(a.error, 'wrong-target');
            const { sceneId, groupId } = a;
            (await bg()).clearGroupArea(sceneId, groupId);
            return { ok: true, message: `${groupName(groupId)}'s area is off this scene's floor plan.`, data: { sceneId, groupId } };
        } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`, 'wrong-target'); }
    },
};

export const removeGroupWalk: ADTool = {
    key: 'removeGroupWalk',
    area: 'coverage',
    label: "Remove a background group's walk",
    description: 'Take one walk-through of a background group off one scene\'s floor plan — the same as "walk N ×" beside the group on the Floor plan tab. ' +
        '`walk` = its number there ("2" = walk 2 of that group); a group with one walk needs none. Asks first; one Ctrl+Z puts it back.',
    classification: 'reversible',
    params: [SCENE, GROUP, { id: 'walk', type: 'string', required: false, description: 'The walk\'s number beside the group ("2"). Missing = its only walk.' }],
    precheck: async (args) => { const w = await walkOf(args); return 'error' in w ? w.error : null; }, // leftovers-ad 9: before the ask
    destroys: (args) => `Remove ${groupName(String(args.group ?? ''))}'s walk${String(args.walk ?? '').trim() ? ` ${String(args.walk).replace(/\D/g, '')}` : ''} from this scene's floor plan? Ctrl+Z puts it back.`,
    run: async (args) => {
        try {
            const w = await walkOf(args);
            if ('error' in w) return fail(w.error, w.kind);
            const { sceneId, groupId, walks, name, i } = w;
            (await bg()).removeGroupWalkPath(sceneId, walks[i].id);
            return { ok: true, message: `Removed walk ${i + 1} of ${name} from this scene's floor plan (${walks.length - 1} left).`, data: { sceneId, groupId, pathId: walks[i].id } };
        } catch (e) { return fail(`${e instanceof Error ? e.message : String(e)} Nothing was changed.`, 'wrong-target'); }
    },
};

export const AD_COVERAGE_DOOR_TOOLS: readonly ADTool[] = [askCinematographer, useCinematographerPicksTool, removeGroupArea, removeGroupWalk];
