/* ═══════════════════════════════════════════════════════════════
   Assistant Director — listModels (GRID 4e)
   Owner rule: the AD knows EVERY model in the app's model grid — pictures,
   video, sound, upscale, lip-sync — not just the shot engines. One read-only
   tool over the Bridge GRID (ad-model-catalog.ts reads it; no copy here).
   The grid + its price functions load on first use (dynamic import), so the
   AD bundle stays light.
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import { RATES_NOT_PRICES } from './ad-job-quote';

const MEDIA = ['picture', 'video', 'sound', 'upscale', 'lipsync'];

/** The longest listModels note kept whole in the AD's history (ad-loop foldLimitFor). One shelf's compact
 *  table must fit under it — the video shelf (≈50 models) is the biggest; pinned in ad-list-models.test.ts. */
export const LIST_MODELS_FOLD = 4_500;

export const listModels: ADTool = {
    key: 'listModels',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: 'See every model in the app',
    description:
        "List every model in the app's model grid — pictures, video, sound, upscale, lip-sync — by the maker's own " +
        'name, grouped by maker. No filter = a short list of names. Pass medium or job for a compact table: one ' +
        'line per model, each door with its price and one status word (proven, untested, unconnected, closes), a ' +
        "line saying which doors the director's keys open, and a totals line. Pass maker for one maker or model in " +
        'full (every job, each door\'s full price, state and key). Models on the GPU (ComfyUI) are always their own ' +
        'group: they need the director\'s GPU connected and cost GPU rental time — never call them free. Use it for ' +
        'any "which models / what does X cost / can I use Y" question; for picking a shot\'s engine use ' +
        'listVideoEngines. Free.',
    classification: 'reversible',
    // One shelf's compact table stays whole in the AD's history (never folded mid-answer); each is pinned
    // under this in ad-list-models.test.ts.
    foldOverChars: LIST_MODELS_FOLD,
    params: [
        { id: 'medium', type: 'enum', options: MEDIA, description: 'Only one shelf: picture, video, sound, upscale or lipsync.' },
        { id: 'job', type: 'string', description: 'A job or a tool, e.g. text-to-video, image-to-video, text-to-image, image-edit, text-to-speech, text-to-music, upscale-image, lipsync, or a tool name like recast, matte, upscale, no-background picture. Gives that picker\'s exact engine list, best first.' },
        { id: 'maker', type: 'string', description: 'Only this maker or model, by name (e.g. "Kling", "Seedance", "ElevenLabs", "fal").' },
    ],
    run: async (args) => {
        const medium = typeof args.medium === 'string' && MEDIA.includes(args.medium) ? (args.medium as 'video') : undefined;
        if (args.medium != null && !medium) return { ok: false, message: `"${String(args.medium)}" is not a shelf. Use one of: ${MEDIA.join(', ')}.` };
        const job = typeof args.job === 'string' && args.job.trim() ? args.job.trim() : undefined;
        const maker = typeof args.maker === 'string' && args.maker.trim() ? args.maker.trim() : undefined;
        // The grid pulls in the Bridge registry (every manifest): imported here, lazily and guarded,
        // never at the top of a module the headless MCP server loads (MAP Traps: headless graph).
        let mods: [typeof import('./ad-model-catalog'), typeof import('@/lib/studio-bridge/browser-truth')];
        try {
            mods = await Promise.all([import('./ad-model-catalog'), import('@/lib/studio-bridge/browser-truth')]);
        } catch (e) {
            return { ok: false, message: `Couldn't read the app's model list here: ${e instanceof Error ? e.message : String(e)}` };
        }
        const [{ listModelsText, jobWords }, { browserTruthContext }] = mods;
        if (job) {
            // TOOLS-G3: a job (or a tool's name — "recast", "matte") is the SAME list the tool's picker shows:
            // studio-bridge toolEngines, its order and state, never the catalog's maker grouping.
            return toolEnginesResult(job, { maker });
        }
        // GRID-HONEST: this browser's keys + the live GPU answer — the same context the Models page judges with.
        const { text, models } = listModelsText(browserTruthContext(), { medium, job, maker });
        if (!models.length) {
            const what = [medium && `on the ${medium} shelf`, job && `for ${jobWords(job)}`, maker && `named "${maker}"`].filter(Boolean).join(' ');
            return { ok: false, message: `No model in the app's grid ${what}. Call listModels with no filter to see every model.` };
        }
        return { ok: true, message: `${text}\n${RATES_NOT_PRICES}`, data: { models: models.length } };
    },
};

/* ─── readToolEngines (TOOLS-G3) — a tool's engine picker, read by the AD from the SAME function ─── */

/** The shot a price is for: its real length + size from the timeline (never args defaults). */
async function readShot(shotId: string): Promise<{ ok: true; shot: import('./ad-tool-engines').ShotFacts } | { ok: false; message: string }> {
    let segments: readonly { id: string; timelineId?: string; start: number; duration: number; resolution?: string; aspect?: string; modelPick?: string; prompt?: string; mentions?: import('@/lib/segments').Segment['mentions'] }[];
    try {
        const { useSegments } = await import('@/stores/segment-store');
        segments = useSegments.getState().segments;
    } catch (e) {
        return { ok: false, message: `Couldn't read the timeline here: ${e instanceof Error ? e.message : String(e)}` };
    }
    const seg = segments.find((s) => s.id === shotId);
    if (!seg) return { ok: false, message: `There is no shot with id "${shotId}" on the timeline. Use readTimeline to get the shot's id, or leave shotId out for the plain list.` };
    const { shotName } = await import('./ad-plain-names');
    // TOOLS-H5: the shot's REAL pixels — its own picked engine's size at its setting (pixel-table, the
    // one size door). "Best available" (no pick) or an unmeasured size → none; the header then says
    // "<label>, exact size shown after the first take", never the label as if it were the size.
    let px: { w: number; h: number } | null = null;
    const [pickManifest, pickModel] = String(seg.modelPick ?? '').split('|');
    if (pickManifest) {
        try {
            const { pixelSize } = await import('@/lib/studio-bridge/pixel-table');
            px = pixelSize(pickManifest, pickModel || undefined, seg.resolution, seg.aspect);
        } catch (e) {
            console.warn('[AD readToolEngines] could not read the shot\'s pixel size — the list will say "exact size shown after the first take"', e);
        }
    }
    // The Story Bible entries the shot's words name — their pictures can switch the door that runs
    // (shotPriceOf → shotRunDoor), so the list prices THAT door.
    let refNames: string[] = [];
    // Job 4: with its Story Bible / camera cables (segmentWithCables — the runner's own read)
    const runSeg = (await import('@/components/vpb/canvas-cables')).segmentWithCables(seg).seg;
    if (runSeg.prompt?.includes('@')) {
        const [{ mentionsIn }, { useProjectStore }] = await Promise.all([import('@/lib/bible-mentions'), import('@/stores/project-store')]);
        refNames = mentionsIn(runSeg.prompt, runSeg.mentions, useProjectStore.getState().project?.bibleEntities ?? []).found.map((f) => f.entity.name);
    }
    return { ok: true, shot: { name: shotName(seg.id, segments), durationSec: seg.duration, resolution: seg.resolution, aspect: seg.aspect, ...(px ? { width: px.w, height: px.h } : {}), ...(refNames.length ? { refNames } : {}) } };
}

/** listModels(job) and readToolEngines share this: ONE answer for a tool or job. */
async function toolEnginesResult(word: string, opts: { maker?: string; shotId?: string } = {}): Promise<import('./ad-types').ADToolResult> {
    let mods: [typeof import('./ad-tool-engines'), typeof import('@/lib/studio-bridge/browser-truth')];
    try {
        mods = await Promise.all([import('./ad-tool-engines'), import('@/lib/studio-bridge/browser-truth')]);
    } catch (e) {
        return { ok: false, message: `Couldn't read the app's engine lists here: ${e instanceof Error ? e.message : String(e)}` };
    }
    const [{ toolEnginesText }, { browserTruthContext }] = mods;
    let shot: import('./ad-tool-engines').ShotFacts | undefined;
    if (opts.shotId) {
        const s = await readShot(opts.shotId);
        if (!s.ok) return { ok: false, message: s.message, errorKind: 'wrong-target' };
        shot = s.shot;
    }
    // The SAME truth context the pickers judge with (browserTruthContext: this browser's keys + the GPU answer).
    const res = toolEnginesText(word, browserTruthContext(), { shot, maker: opts.maker });
    if (!res.ok) return { ok: false, message: res.text, errorKind: 'bad-params' };
    if (opts.maker && res.lists.length && res.lists.every((l) => !l.rows.length)) {
        return { ok: false, message: `No engine named "${opts.maker}" in that list. Ask again without maker for the whole list.` };
    }
    return {
        ok: true, message: `${res.text}\n${RATES_NOT_PRICES}`,
        data: { lists: res.lists.map((l) => ({ list: l.query.label, engines: l.rows.map((r) => ({ id: r.id, name: r.name, usable: r.usable, status: r.status })) })) },
    };
}

export const readToolEngines: ADTool = {
    key: 'readToolEngines',
    reads: true, // a reading tool: shown on every page (AD-T2)
    area: 'project',
    label: "See a tool's engines",
    description:
        "The exact engine list a tool's picker shows — Recast, Matte, upscale, a picture or clip with no background, or any job " +
        '(text-to-video, image-edit …) — in the picker\'s own order, each engine greyed or usable exactly as the ' +
        "picker shows it, with its price. Pass shotId to price each engine for that shot's real length and size. " +
        'Tools with no engine to pick (Merge) say so. Use it for any "which engines does <tool> offer" question. Free.',
    classification: 'reversible',
    foldOverChars: LIST_MODELS_FOLD,
    params: [
        { id: 'tool', type: 'string', required: true, description: 'The tool or job, by name: recast, matte, merge, upscale, no background, restyle a clip, text-to-video, image-edit …' },
        { id: 'shotId', type: 'string', description: 'A timeline shot id (from readTimeline): prices each engine for that shot\'s length and size.' },
    ],
    run: async (args) => {
        const tool = typeof args.tool === 'string' ? args.tool.trim() : '';
        const shotId = typeof args.shotId === 'string' && args.shotId.trim() ? args.shotId.trim() : undefined;
        if (!tool) {
            const { unknownToolMessage } = await import('./ad-tool-engines');
            return { ok: false, message: `Say which tool. ${unknownToolMessage('')}`, errorKind: 'bad-params' };
        }
        return toolEnginesResult(tool, { shotId });
    },
};
