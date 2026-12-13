/* take-reuse — "↺ Reuse this recipe" for a VIDEO take (owner GO 2026-12-11). The picture editor's own button, copied
   (ImageEditLightbox `loadRecipe` + its label and hint, verbatim): it PUTS BACK what made the take — the card / tool,
   model, prompt, settings, source take and size — onto the card that made it (a Change it card) or the shot (a shot
   generation). NOTHING runs, no Go-ahead fires, no network call: only canvas / shot writes.
   ONE action, three doors: the clip menu's TAKE row, the Bin item's right-click, the AD's reuseTakeRecipe — all call
   `reuseTake`. Where the recipe lives:
   · a Change it take → its Bin item's `lineage.recipe` (MuybridgeNodeGraph buildOnModifierRun: tool key, the card's
     params incl. preferredProvider + settings, and `sourceTake` = the take it SENT, by id);
   · a shot-generation take → the take's own `recipe` (use-segment-runner `shotTakeRecipe`: the shot's request + the pick that ran).
   A take with neither says so, loudly — never a guess. Lock: take-reuse-lock.test.ts. */
import type { Segment } from '@/lib/segments';
import type { BinAsset } from '@/lib/schema';
import type { ChangeCardKey } from '@/lib/clip-tools';

/** ImageEditLightbox's button words + hint, verbatim. */
export const REUSE_LABEL = '↺ Reuse this recipe';
export const REUSE_HINT = 'Puts the tool, prompt, references, model and resolution back. Nothing runs until you press the button.';

/** What a shot sends (its request), never its identity / place / run state. `duration` stays the timeline's. */
const SHOT_RECIPE_FIELDS = ['job', 'prompt', 'mentions', 'startFrom', 'refKeys', 'inputAudioKey', 'inputVideoKey', 'firstKey', 'lastKey',
    'cameraMotion', 'negativePrompt', 'seed', 'styleLora', 'styleLoraStrength', 'promptRewrite', 'promptStrength', 'aspect', 'resolution',
    'size', 'fps', 'syncAudio', 'makerDraft', 'enhancePrompt', 'bitrateMode', 'unionMode', 'unionStrength', 'unionClipKey', 'voiceId',
    'takeLengthSec', 'durationAuto', 'referenceAudioKey'] as const satisfies readonly (keyof Segment)[];

/** The take's own recipe, written by the shot runner when the take lands: the shot's request + the pick that ran. */
export function shotTakeRecipe(seg: Segment, pick: string): Record<string, unknown> {
    const out: Record<string, unknown> = { segmentId: seg.id, modelPick: pick };
    for (const f of SHOT_RECIPE_FIELDS) if (seg[f] !== undefined) out[f] = JSON.parse(JSON.stringify(seg[f]));
    return out;
}

type BinRecipe = NonNullable<NonNullable<BinAsset['lineage']>['recipe']>;
const CHANGE_KEYS: readonly ChangeCardKey[] = ['performance-reimagine', 'restyle', 'replace-char', 'relight', 'replace-bg-video', 'edit-video', 'vfx'];
/** Takes the clip menu made before Change it became a card (clip-ai changeVideo: tool 'Reimagine' / 'Restyle'). */
const OLD_MENU_TOOL: Record<string, ChangeCardKey> = { Reimagine: 'performance-reimagine', Restyle: 'restyle' };

export type ReusePlan =
    | { kind: 'change'; toolKey: ChangeCardKey; params: Record<string, unknown>; sourceTake?: { segmentId: string; key: string }; note?: string }
    | { kind: 'shot'; segmentId: string; patch: Partial<Segment> };

/** The plan from a take's own recipe, else its Bin item's. null = nothing was recorded for this take. */
export function reusePlanOf(takeRecipe: Record<string, unknown> | undefined, bin: BinRecipe | undefined): ReusePlan | null {
    if (takeRecipe && typeof takeRecipe.segmentId === 'string') {
        const { segmentId, ...patch } = takeRecipe;
        return { kind: 'shot', segmentId, patch: patch as Partial<Segment> };
    }
    if (!bin) return null;
    const old = OLD_MENU_TOOL[bin.tool];
    const toolKey = old ?? ((CHANGE_KEYS as readonly string[]).includes(bin.tool) ? bin.tool as ChangeCardKey : null);
    if (!toolKey) return null;
    // the Bin keeps a "[k]" marker where a big data: URL was (buildOnModifierRun) — never put a marker back as a value
    const params = Object.fromEntries(Object.entries(bin.params ?? {}).filter(([k, v]) => v !== `[${k}]` && k !== 'imageUrl'));
    if (old) {
        // the old menu recipe kept the provider + model NAME, not the card's engine id — the card asks for the model
        const name = typeof params.modelName === 'string' ? params.modelName : bin.engine;
        return { kind: 'change', toolKey, params: { prompt: params.prompt ?? '' }, note: `it was made with ${name} — pick that model on the card (this older take kept only its name)` };
    }
    return { kind: 'change', toolKey, params, ...(bin.sourceTake ? { sourceTake: bin.sourceTake } : {}) };
}

export interface ReuseDeps {
    /** THE Change it adder (muybridge-handle getModifierCardForClip — the clip menu's own). */
    addCard: ((toolKey: ChangeCardKey, clipId: string, init?: { prompt?: string; preferredProvider?: string; data?: Record<string, unknown> }) => { ok: true; cardId: string; reused: boolean } | { ok: false; error: string }) | null;
    segments: () => readonly Segment[];
    updateShot: (id: string, patch: Partial<Segment>) => void;
    /** Bring the card forward on the Canvas (landCardAndShow). */
    show: (cardId: string) => void;
}
/** `put` = what was written (a Change it card's `toolParams`, or the shot's `shot` patch) — the AD's read-back compares it. */
export type ReuseResult = { ok: true; cardId: string; words: string; put: { toolParams: Record<string, unknown> } | { segmentId: string; shot: Partial<Segment> } } | { ok: false; error: string };

/** Put the plan back. `clipId` = the clip the take is on (a Change it card is wired to it). Writes only — nothing runs. */
export function applyReusePlan(plan: ReusePlan, clipId: string | null | undefined, d: ReuseDeps): ReuseResult {
    if (plan.kind === 'shot') {
        const seg = d.segments().find((s) => s.id === plan.segmentId);
        if (!seg) return { ok: false, error: 'the shot that made this take is gone — there is nothing to put the recipe back on.' };
        d.updateShot(seg.id, plan.patch);
        d.show(`segment-${seg.id}`);
        return { ok: true, cardId: `segment-${seg.id}`, put: { segmentId: seg.id, shot: plan.patch }, words: `put the shot's model, prompt and settings back on its card${plan.patch.modelPick ? ` (model ${String(plan.patch.modelPick)})` : ''} — nothing runs until you press Make.` };
    }
    const clip = clipId || (plan.sourceTake ? d.segments().find((s) => s.id === plan.sourceTake!.segmentId)?.clipId : undefined);
    if (!clip) return { ok: false, error: 'this take is not on a clip on the open timeline — put the clip on the timeline first.' };
    if (!d.addCard) return { ok: false, error: 'the Canvas is not open — open Muybridge, then try again.' };
    const pp = typeof plan.params.preferredProvider === 'string' ? plan.params.preferredProvider : undefined;
    // the card the adder finds or makes gets the recipe's own values (a reused card's old values are replaced)
    const r = d.addCard(plan.toolKey, clip, { ...(typeof plan.params.prompt === 'string' ? { prompt: plan.params.prompt } : {}), ...(pp ? { preferredProvider: pp } : {}),
        data: { toolParams: plan.params, ...(plan.sourceTake ? { sourceTake: plan.sourceTake } : {}) } });
    if (!r.ok) return { ok: false, error: r.error };
    d.show(r.cardId);
    return { ok: true, cardId: r.cardId, put: { toolParams: plan.params }, words: `put the card back with its model, prompt and settings${plan.sourceTake ? ', wired to the take it changed' : ''} — nothing runs until you press Make it.${plan.note ? ` Note: ${plan.note}.` : ''}` };
}

/** Which take: a clip + its take number (1-based), or a file's vault key (a Bin item). */
export interface ReuseWhich { clipId?: string; take?: number; key?: string }

/** THE action every door calls. Reads the take's recipe live (the open timeline + the Bin) and puts it back. */
export async function reuseTake(which: ReuseWhich): Promise<ReuseResult> {
    const h = await import('./muybridge-handle');
    const { readBinAssets } = await import('@/lib/bin-store');
    const { useSegments } = await import('@/stores/segment-store');
    let { clipId, key } = which;
    if (!clipId && key) clipId = h.mediaWhereMap().get(key)?.clipId;
    const rec = clipId ? h.getClipKeyReader()?.(clipId) : null;
    const takes = rec?.takes ?? [];
    const t = which.take ? takes.find((x) => x.take === which.take) : key ? takes.find((x) => x.key === key) : takes.find((x) => x.active);
    key = key ?? t?.key ?? rec?.savedMediaKey ?? rec?.mediaKey ?? undefined;
    const bin = key ? readBinAssets().find((a) => a.mediaKey === key)?.lineage?.recipe : undefined;
    const plan = reusePlanOf(t?.recipe, bin);
    if (!plan) return { ok: false, error: `${t?.settings?.Model ? `this take (made by ${t.settings.Model})` : 'this take'} has no saved recipe to put back — only shots and Change it cards made since the recipe was kept have one.` };
    return applyReusePlan(plan, clipId, {
        addCard: h.getModifierCardForClip(),
        segments: () => useSegments.getState().segments,
        updateShot: (id, patch) => useSegments.getState().update(id, patch),
        show: h.landCardAndShow,
    });
}
