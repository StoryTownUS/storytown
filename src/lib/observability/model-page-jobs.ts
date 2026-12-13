/* ═══════════════════════════════════════════════════════════════
   model-page-jobs — the Models page's JOB chips (owner GO 2026-12-11: "a way to only see the tools I need at
   that particular time … the same idea across the whole app's capabilities").
   SERVER-side (reads GRID + the registry through the app's own list functions; the browser gets JSON).

   Every chip = one app tool / card + the engine list ITS OWN menu shows, asked from the SAME function that menu
   calls — never a hand list here:
     Video · Make       → the shot card's Model menu: `rankModels(CAPABILITY_MAP, job, …)`
     Video · Extend     → the Extend Video card's Engine row: `toolEnginePicks(tool.gridJob, …)`
     Video · Change it  → every Change it CARD the clip menus land (`changeItCards`) → its Model menu `changeEngineRows`
                          (union over the rows that land it: a row's preset engine shows as that card's pick)
     Pictures           → each picture-editor tool's engine list (`getEditorProviderOptions(capability)`, below)
     Sound              → each sound job's engines `soundOptions` (the AD + the cards' sound menus)
     Finishing          → every clip-menu row that adds a finishing card → that card's `toolEngines(job, …)` call
   Order = what a browser with NO keys sees (the page then puts this browser's usable rows first, like the menus).
   Lock: src/__tests__/models-page-filters-lock.test.ts.
   ═══════════════════════════════════════════════════════════════ */

import { GRID } from '@/lib/studio-bridge/grid';
import { getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { toolEngines } from '@/lib/studio-bridge/tool-engines';
import { soundOptions, SOUND_GRID_JOB, type SoundJob } from '@/lib/studio-bridge/sound-cell';
import type { Capability } from '@/lib/studio-bridge/types';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { rankModels, type Job } from '@/lib/capability-map';
import { CAPABILITY_MAP } from '@/lib/menu-models';
import { makesPictures } from '@/lib/menu-models-builder';
import { CLIP_MENU_TOOLS, type ChangeCardKey, type ClipTool } from '@/lib/clip-tools';
import { TOOL_BY_KEY } from '@/components/vpb/tool-manifest';
import { toolEnginePicks } from '@/components/vpb/tool-engine-picks';
import { changeEngineRows } from '@/components/vpb/change-card-facts';
import { FINISHING_CARDS } from '@/components/vpb/finishing-cards';
import { GRADE_CARD } from '@/components/vpb/grade-card';
import { KIND_JOBS, TOOL_LABEL, type JobChip, type JobGroup, type MatrixKind } from './model-matrix-shape';

/** A browser with no keys and no GPU: the menus' own order before "usable first" moves anything. */
export const NO_KEYS = (today = new Date().toISOString().slice(0, 10)): TruthContext => ({ keyBag: new Set(), gpuReachable: false, today });

/** The picture editor's tools (ImageEditLightbox: button words + MODE_CAPABILITY). The lock reads that file and fails
 *  if a tool is added / renamed / re-pointed there and not here. Extras / Crop / Adjust / Layers run no model. */
export const PICTURE_TOOLS: readonly { mode: string; label: string; capability: Capability }[] = [
    { mode: 'describe', label: 'Generate', capability: 'text-to-image' },
    { mode: 'change', label: 'Change', capability: 'instruct-edit' },
    { mode: 'area', label: 'Inpaint', capability: 'inpaint' },
    { mode: 'expand', label: 'Expand', capability: 'outpaint' },
    { mode: 'angle', label: 'Angle', capability: 'character-angle' },
    { mode: 'coverage', label: 'Coverage', capability: 'character-angle' },
    { mode: 'recreate', label: 'Recreate', capability: 'character-composite' },
    { mode: 'face', label: 'Face', capability: 'image-edit' },
    { mode: 'relight', label: 'Relight', capability: 'relight' },
    { mode: 'upscale', label: 'Upscale', capability: 'upscale' },
    { mode: 'removebg', label: 'Remove background', capability: 'remove-background' },
];

/** The picture editor's engine list for a capability with EVERY key (image-editor-providers `getEditorProviderOptions`
 *  — a 'use client' file this route can't import; its manifest + model filters copied verbatim, the lock compares the
 *  two lists id for id). */
export function pictureEngineIds(capability: Capability): string[] {
    const pictureModels = (m: ReturnType<typeof getProvidersForCapability>[number]) => (m.videoControls ? m.models.filter(x => x.unit === 'per-image') : m.models).filter(x => makesPictures(m, x));
    const manifests = getProvidersForCapability(capability)
        .filter(m => !m.videoControls || pictureModels(m).length > 0)
        .sort((a, b) => Number(b.wireVerified) - Number(a.wireVerified));
    return manifests.flatMap((m) => {
        const all = m.models.length > 0 ? pictureModels(m) : [{ id: m.id, supportedFeatures: [] as string[] }];
        const models = m.local
            // The editor also keeps comfyui.ts's hand-coded fallback graph for text-to-image — the one local model with NO
            // `capability:*` tag (named by id there; model ids live only in the Bridge, so it is found by that fact here).
            ? all.filter(model => (model.supportedFeatures || []).includes(`capability:${capability}`)
                || (capability === 'text-to-image' && !(model.supportedFeatures || []).some((t) => t.startsWith('capability:'))))
            : all;
        return models.map((model) => `${m.id}|${model.id}`);
    });
}

/** A finishing clip-menu row's card → the exact engine call that card's Engine row makes. Merge runs no model. */
export function finishingCardEngines(card: NonNullable<ClipTool['card']>, ctx: TruthContext): { ids: string[]; job: Job } | null {
    const ids = (job: Job, opts?: Parameters<typeof toolEngines>[2]) => ({ ids: toolEngines(job, ctx, opts).map((e) => `${e.manifestId}|${e.modelId}`), job });
    switch (card) {
        case 'upscale': case 'refine': case 'decompress': return ids(FINISHING_CARDS[card].job);   // MuybridgeFinishingNode
        case 'matte': return ids('video-matte');                                                   // MuybridgeMatteNode
        case 'grade': return ids(GRADE_CARD.job, { medium: 'video' });                             // MuybridgeGradeNode
        case 'merge': return null;
    }
}

/** Every Change it CARD the clip menus land (canvas shot card + timeline: CLIP_MENU_TOOLS "Change it" rows → `modifier`),
 *  menu order, with the rows that land it. models-page-fixes (2026-12-11): the chips were one per ROW, so a card reached
 *  only through preset rows (Edit Video ← Clean Plate / Instant Shave / Cross-Eyed) had no chip of its own name. */
export function changeItCards(): { key: ChangeCardKey; rows: ClipTool[] }[] {
    const out = new Map<ChangeCardKey, ClipTool[]>();
    for (const t of CLIP_MENU_TOOLS) if (t.group === 'Change it' && t.modifier) out.set(t.modifier, [...(out.get(t.modifier) ?? []), t]);
    return [...out].map(([key, rows]) => ({ key, rows }));
}

const MAKE_JOBS: Job[] = KIND_JOBS.video.filter((j) => j !== 'extend' && j !== 'video-to-video');

/** Every job chip, per kind tab. `onTab(kind)` = the engine ids that tab has a row for (default: every grid cell);
 *  `offGrid` names the card's engines with no row on that tab — said on the page, never dropped. */
export function buildPageJobs(ctx: TruthContext = NO_KEYS(), onTab?: (kind: MatrixKind) => ReadonlySet<string>): Record<MatrixKind, JobGroup[]> {
    const gridName = new Map<string, string>(GRID.flatMap((r) => r.cells.map((c) => [`${c.door.manifestId}|${c.doorModelId}`, `${r.name} (${c.door.doorName})`] as const)));
    const all = new Set(gridName.keys());
    const mk = (kind: MatrixKind) => (id: string, label: string, rows: { id: string; label?: string }[], job?: Job): JobChip => {
        const here = onTab?.(kind) ?? all;
        return {
            id, label, engines: [...new Set(rows.map((r) => r.id))], ...(job ? { job } : {}),
            offGrid: [...new Set(rows.filter((r) => !here.has(r.id)).map((r) => r.label ?? gridName.get(r.id) ?? r.id))],
        };
    };

    const extend = TOOL_BY_KEY['extend-video'];
    let chip = mk('video');
    const video: JobGroup[] = [
        { id: 'make', label: 'Make', chips: MAKE_JOBS.map((j) => chip(j, TOOL_LABEL[j], rankModels(CAPABILITY_MAP, j, ctx).map((r) => ({ id: `${r.model.manifestId}|${r.model.modelId}`, label: r.model.name })), j)) },
        { id: 'extend', label: 'Extend', chips: [chip(extend.key, 'Extend', toolEnginePicks(extend.gridJob!, ctx, 'auto').filter((p) => p.id !== 'auto'), 'extend')] },
        { id: 'change', label: 'Change it', chips: changeItCards().map(({ key, rows }) => {
            // change-chips-both (owner GO 2026-12-11): the card chip = union of its rows + one sub-chip per clip-menu row
            // (the row's own words; its models = the Model menu that row opens, i.e. with its preset engine). The page
            // shows the sub-line only for a card with 2+ rows; old saved row picks (day-to-night, water …) map through it.
            const per = rows.map((t) => ({ t, list: changeEngineRows(TOOL_BY_KEY[key], ctx, t.engine ?? '') }));
            return { ...chip(key, TOOL_BY_KEY[key].label, per.flatMap((x) => x.list)), rows: per.map(({ t, list }) => chip(t.id, t.name, list)) };
        }) },
    ];
    chip = mk('pictures');
    const pictures: JobGroup[] = [{ id: 'picture', label: 'Picture tools', chips: PICTURE_TOOLS.map((t) => chip(t.mode, t.label, pictureEngineIds(t.capability).map((id) => ({ id })))) }];
    chip = mk('sound');
    const sound: JobGroup[] = [{ id: 'sound', label: 'Sound', chips: (Object.keys(SOUND_GRID_JOB) as SoundJob[]).map((s) =>
        chip(s, TOOL_LABEL[SOUND_GRID_JOB[s]], soundOptions(s, { characters: 1000, seconds: 8 }, ctx).map((o) => ({ id: o.cellId, label: o.words })), SOUND_GRID_JOB[s])) }];
    chip = mk('finishing');
    const finishing: JobGroup[] = (['Finishing tools', 'Repair'] as const).map((g) => ({
        id: g === 'Repair' ? 'repair' : 'finishing', label: g,
        chips: CLIP_MENU_TOOLS.filter((t) => t.group === g && t.card).flatMap((t) => {
            const e = finishingCardEngines(t.card!, ctx);
            return e ? [chip(t.id, t.name.replace(/…$/, ''), e.ids.map((id) => ({ id })), e.job)] : [];
        }),
    })).filter((g) => g.chips.length);
    return { video, pictures, sound, finishing };
}
