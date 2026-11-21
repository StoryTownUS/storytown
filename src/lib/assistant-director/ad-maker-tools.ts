/**
 * AD doors for MAKER TRANSPARENCY (owner rule 2026-11-14). One action, two doors:
 *  - readRecipeSettings — the same rows the Properties "Maker settings" / GPU tool window draw (maker-choices settingRowsFor).
 *  - setRecipeSetting   — the same write the panel's controls / ↺ call (maker-choices setMakerChoice); read back by
 *                         MAKER_READ_BACKS from where it was stored (the shot, or the clip + recipe).
 *  - readTakeWords      — the same reader the take panel uses (maker-readback takeWordsOf): the words that reached the
 *                         model, the typed words, StoryTown's own rewrites, the settings that ran.
 * The run read-backs (makeSegment / runGpuTool) carry `madeWith` (settings that ran + effective words) — madeWithLine.
 */
import type { ADTool, ADToolResult } from './ad-types';
import { type Confirm, yes, no, data, str } from './ad-read-back-kit';
import type { ChoiceTarget } from '@/lib/maker-choices';
import type { MakerSetting, MakerValue, MakerSettingKey } from '@/lib/maker-settings';
import type { ClipToolId } from '@/lib/clip-tools';

const choices = () => import('@/lib/maker-choices');

/** Which recipe + where its choices live: a shot (segmentId) on your GPU, or a GPU tool on a clip (clipId + tool). */
async function targetOf(args: Record<string, unknown>): Promise<{ target: ChoiceTarget; recipe: string } | { error: string }> {
    const segmentId = str(args.segmentId).trim(), clipId = str(args.clipId).trim(), tool = str(args.tool).trim(), cardId = str(args.cardId).trim();
    if (cardId) {
        // A canvas tool card (Upscale…) on a your-GPU engine: its choices live by card id — the card's "Maker settings" writes the same.
        const { getCanvasCardDoors } = await import('@/components/vpb/ltx/muybridge-handle');
        const doors = getCanvasCardDoors();
        if (!doors) return { error: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.' };
        const card = doors.read(cardId);
        if (!card) return { error: `There is no card ${cardId} on the canvas (readCanvas lists them).` };
        const recipe = (await choices()).cardRecipeId(card.data);
        if (!recipe) return { error: `Card ${cardId} does not run on your GPU, so it has no maker recipe settings.` };
        return { target: { runId: cardId }, recipe };
    }
    if (segmentId) {
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
        if (!seg) return { error: `There is no shot ${segmentId} (readTimeline lists them).` };
        const recipe = (await choices()).shotRecipeId(seg);
        if (!recipe) return { error: `Shot ${segmentId} does not run on your GPU, so it has no maker recipe settings (its engine's own settings are setShotSettings).` };
        return { target: { shotId: segmentId }, recipe };
    }
    if (clipId && tool) {
        const { gpuTool, gpuToolSized } = await import('@/lib/ltx-gpu-tools');
        const base = gpuTool(tool as ClipToolId);
        if (!base) return { error: `There is no GPU tool "${tool}" (listGpuTools).` };
        const spec = gpuToolSized(base, str(args.outputSize) === '4K' ? '4K' : undefined);
        if ('error' in spec) return { error: `${tool}: ${spec.error}.` };
        return { target: { clipId }, recipe: spec.recipe };
    }
    return { error: 'Name the shot (segmentId), the clip + GPU tool (clipId + tool), or the canvas tool card (cardId).' };
}

/** The AD's words → the setting's own type (the panel's controls give typed values; the AD gives words). */
export function parseSettingValue(s: MakerSetting, raw: unknown): MakerValue {
    const opt = s.options?.find((o) => String(o.value).toLowerCase() === String(raw).trim().toLowerCase()
        || o.label.toLowerCase() === String(raw).trim().toLowerCase());
    if (opt) return opt.value;
    if (typeof s.makerDefault === 'boolean') {
        const w = String(raw).trim().toLowerCase();
        if (['on', 'true', 'yes'].includes(w)) return true;
        if (['off', 'false', 'no'].includes(w)) return false;
        throw new Error(`${s.label} is on or off (you gave "${String(raw)}").`);
    }
    if (typeof s.makerDefault === 'number') {
        const n = Number(raw);
        if (!Number.isFinite(n)) throw new Error(`${s.label} must be a number (you gave "${String(raw)}").`);
        return n;
    }
    return String(raw ?? ''); // words (a trigger phrase); options were matched above, else resolveMakerValue refuses it
}

const TARGET_PARAMS = [
    { id: 'segmentId', type: 'string', description: 'A shot (segment) on your GPU (readTimeline).' },
    { id: 'clipId', type: 'string', description: 'Or: a timeline clip, with `tool` = the GPU tool id (listGpuTools).' },
    { id: 'tool', type: 'string', description: 'The GPU tool id when clipId is given.' },
    { id: 'outputSize', type: 'enum', options: ['FullHD', '4K', '8K'], description: 'The tool\'s size choice (4K picks its 4K recipe).' },
    { id: 'cardId', type: 'string', description: 'Or: a canvas tool card (Upscale…) whose engine is on your GPU (readCanvas).' },
] as const;

export const readRecipeSettings: ADTool = {
    key: 'readRecipeSettings',
    area: 'muybridge',
    reads: true,
    label: 'Read the GPU recipe settings',
    description:
        'Read the manufacturer\'s settings of the recipe a GPU shot or GPU clip tool runs — the SAME rows as Properties → ' +
        'Advanced → Maker settings / the GPU tool window: key, label, what runs now (the director\'s choice or the MAKER default), ' +
        'the maker default, its range or choices, and the doc it comes from; plus whether the recipe reports the final words it sent ' +
        '(Prompt Enhance). Changes nothing. Free.',
    classification: 'reversible',
    params: TARGET_PARAMS,
    run: async (args): Promise<ADToolResult> => {
        try {
            const t = await targetOf(args);
            if ('error' in t) return { ok: false, message: t.error, errorKind: 'wrong-target' };
            const c = await choices();
            const m = await c.recipeManifest(t.recipe);
            const rows = c.settingRowsFor(m, c.choicesFor(t.target, t.recipe));
            const words = m.effectivePromptNode ? 'It reports the exact words it sends to the model (shown on each take; readTakeWords).'
                : 'It does NOT report its final words — say so; never say the typed words are what ran.';
            return { ok: true, message: [`Recipe ${t.recipe}${rows.length ? '' : ' has no maker settings'}:`, ...rows.map(c.settingRowLine), words].join('\n'),
                data: { recipe: t.recipe, settings: rows.map((r) => ({ key: r.setting.key, value: r.value, makerDefault: r.setting.makerDefault, changed: r.changed })) } };
        } catch (e) {
            return { ok: false, message: e instanceof Error ? e.message : String(e), errorKind: 'tool-failed' };
        }
    },
};

export const setRecipeSetting: ADTool = {
    key: 'setRecipeSetting',
    area: 'muybridge',
    label: 'Set a GPU recipe setting',
    description:
        'Set ONE manufacturer setting of the recipe a GPU shot (segmentId) or a GPU clip tool (clipId + tool) runs — the SAME write as ' +
        'the Maker settings controls; reset:true (or value "maker") = back to the maker\'s default. readRecipeSettings first for the keys, ' +
        'ranges and choices. A value outside the maker\'s range or not one of its choices is REFUSED in plain words — say it. ' +
        'Nothing runs: the choice is used by the next Make it (shot) or runGpuTool (clip tool), and its take says which settings ran. Free.',
    classification: 'reversible',
    params: [
        ...TARGET_PARAMS,
        { id: 'key', type: 'string', required: true, description: 'The setting key (readRecipeSettings), e.g. enhancePrompt, cfg, modelBuild.' },
        { id: 'value', type: 'string', description: 'The new value: a number, on/off, or one of the choices (its value or its label).' },
        { id: 'reset', type: 'boolean', description: 'true = back to the maker\'s default.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        try {
            const t = await targetOf(args);
            if ('error' in t) return { ok: false, message: t.error, errorKind: 'wrong-target' };
            const c = await choices();
            const m = await c.recipeManifest(t.recipe);
            const key = str(args.key).trim() as MakerSettingKey;
            const s = m.settings?.find((x) => x.key === key);
            if (!s) return { ok: false, message: `Recipe ${t.recipe} has no setting "${key}" (it has: ${(m.settings ?? []).map((x) => x.key).join(', ') || 'none'}).`, errorKind: 'bad-params' };
            const reset = args.reset === true || str(args.value).trim().toLowerCase() === 'maker';
            if (!reset && (args.value === undefined || args.value === null || args.value === '')) return { ok: false, message: `Give a value for ${s.label} (or reset:true).`, errorKind: 'bad-params' };
            const r = c.setMakerChoice(t.target, m, key, reset ? undefined : parseSettingValue(s, args.value));
            const tg = t.target;
            const where = 'shotId' in tg ? `shot ${tg.shotId}` : 'clipId' in tg ? `clip ${tg.clipId} (${str(args.tool)})` : `card ${tg.runId}`;
            return { ok: true, message: `${s.label} on ${where} is now ${r.words}${r.atMaker ? ' (the maker\'s default)' : ''}. Used by the next run.`,
                data: { recipe: t.recipe, key, value: r.value, ...('shotId' in tg ? { segmentId: tg.shotId } : 'clipId' in tg ? { clipId: tg.clipId, tool: str(args.tool) } : { cardId: tg.runId }) } };
        } catch (e) {
            return { ok: false, message: e instanceof Error ? e.message : String(e), errorKind: 'bad-params' };
        }
    },
};

export const readTakeWords: ADTool = {
    key: 'readTakeWords',
    area: 'muybridge',
    reads: true,
    label: 'Read the words a take sent',
    description:
        'Read what a clip\'s take REALLY sent — the same record the take panel shows ("Words sent to the model"): the exact words that ' +
        'reached the model (after Prompt Enhance on your GPU, read from the GPU\'s own record), the words typed, every StoryTown rewrite ' +
        '(Enhance prompt, beat line, @names), and the maker settings that ran. A recipe that does not report its final words says so — ' +
        'never say the typed words ran. take = the take number (default: the one the clip shows). Changes nothing. Free.',
    classification: 'reversible',
    params: [
        { id: 'clipId', type: 'string', required: true, description: 'The timeline clip id (readTimeline).' },
        { id: 'take', type: 'number', description: 'The take number (1 = first; checkClipTakes lists them).' },
    ],
    run: async (args): Promise<ADToolResult> => {
        const clipId = str(args.clipId).trim();
        const { getClipKeyReader } = await import('@/components/vpb/ltx/muybridge-handle');
        const reader = getClipKeyReader();
        if (!reader) return { ok: false, message: 'Muybridge is not open. Open Muybridge first (openSection muybridge), then ask again.', errorKind: 'tool-unavailable' };
        const takes = reader(clipId)?.takes;
        if (!takes?.length) return { ok: false, message: `Clip ${clipId} has no takes on this timeline.`, errorKind: 'wrong-target' };
        const n = Number(args.take);
        const take = Number.isInteger(n) && n >= 1 ? takes.find((t) => t.take === n) : takes.find((t) => t.active) ?? takes[takes.length - 1];
        if (!take) return { ok: false, message: `Clip ${clipId} has no take ${n} (it has ${takes.length}).`, errorKind: 'wrong-target' };
        const { takeWordsOf } = await import('@/lib/maker-readback');
        const { takeGrade, draftLine } = await import('@/lib/draft-finish');
        const w = takeWordsOf(take.settings);
        if (!w.sent && !w.app) return { ok: true, message: `Take ${take.take} of clip ${clipId} has no words record (made before this was recorded) — say you can't tell which words ran.`, data: { clipId, take: take.take } };
        const grade = takeGrade(take.settings); // draft-finish: Draft / Final from the take's recipe + real pixels
        const lines = [
            `Take ${take.take} of clip ${clipId}${grade ? ` — ${grade.label}` : ''}:`,
            ...(draftLine(grade) ? [draftLine(grade)] : []),
            `Words sent to the model: ${w.sent ?? '(not recorded)'}`,
            ...(w.typed ? [`Words typed: ${w.typed}`] : []),
            ...(w.rewrite ? [`StoryTown rewrite: ${w.rewrite}`, ...(w.app ? [`Words StoryTown sent: ${w.app}`] : [])] : []),
            ...(w.enhancer ? [`The GPU's Prompt Enhance used the maker's ${w.enhancer} instructions.`] : []),
            ...(w.length ? [`Length made: ${w.length}`] : []),
            ...w.settings.map(([k, v]) => `${k}: ${v}`),
        ];
        return { ok: true, message: lines.join('\n'), data: { clipId, take: take.take, sent: w.sent, typed: w.typed, ...(grade ? { grade: grade.grade, width: grade.width, height: grade.height } : {}) } };
    },
};

/** setRecipeSetting's read-back: the choice is read again from where it was STORED (the shot by id / the clip + recipe). */
export const MAKER_READ_BACKS: Readonly<Record<string, Confirm>> = {
    setRecipeSetting: async (_args, r) => {
        const d = data(r);
        const c = await choices();
        const target: ChoiceTarget = d.segmentId ? { shotId: str(d.segmentId) } : d.cardId ? { runId: str(d.cardId) } : { clipId: str(d.clipId) };
        const m = await c.recipeManifest(str(d.recipe));
        const row = c.settingRowsFor(m, c.choicesFor(target, str(d.recipe))).find((x) => x.setting.key === d.key);
        if (!row) return no(`setting ${str(d.key)} is not on recipe ${str(d.recipe)}`);
        return row.value === d.value ? yes(`the stored choice reads ${row.words}`) : no(`the stored choice reads ${row.words}, not ${String(d.value)}`);
    },
};
