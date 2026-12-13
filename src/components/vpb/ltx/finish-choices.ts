/* ═══════════════════════════════════════════════════════════════
   finish-choices — FINISH vs UPSCALE (owner GO 2026-12-08, after live mockups: "be model-specific").
   Both rows live first in the clip menus' "Finishing tools" group (clip right-click, shot card right-click, the
   Properties Tools tab, the shot panel's Finish button). Pure — every door lists THESE rows.

   FINISH…  = the SAME model that made the take re-makes it bigger (a new take; the draft stays — TAKES RULE). Only a
              model that has a finish gets the row (`finishMenu` → null = no row at all):
                • a maker draft (Seedance 2.5 draft → Draft Complete, FLUX 3 draft → Draft Enhance) — its finish sizes
                  in real pixels + format extras (Seedance mov) + "Draft made N days ago · N days left to finish";
                • LTX on your GPU — its own 2× second pass, and Tiled Fusion 3840 × 2160 / 7680 × 4320;
                • any Kling take — Kling O3 4K Edit ("keeps the shot") / Reference ("follows the shot") at 3840 × 2160.
   UPSCALE… = another model enlarges any clip: the engines from toolEngines('upscale-video') (never a hand list),
              grouped by door (fal … / Your GPU), each with its real top size + sizes; a pick ADDS an Upscale card with
              that engine + size preset — nothing runs until Make it on the card.
   A click goes to the ONE door: runFinish → 'storytown:upscale-segment-4k' → use-segment-runner `upscale4k` (the AD's
   finish tool calls the same function; addUpscaleCard is the AD's upscale door too).
   ═══════════════════════════════════════════════════════════════ */
import { makerDraftOf, draftExpiredWords, draftAge } from '@/lib/maker-draft';
import { getProviderById } from '@/lib/studio-bridge/registry';
import { videoLadder, pxWords } from '@/lib/studio-bridge/upres-ladder';
import { toolEngines, engineMenuEntry } from '@/lib/studio-bridge/tool-engines';
import type { TruthContext } from '@/lib/studio-bridge/cell-truth';
import { klingFinishRefusal } from '@/lib/studio-bridge/manifests/fal-kling-o3-edit';
import { finishSize, takeGrade } from '@/lib/draft-finish';
import { tiledOutputSize } from '@/lib/ltx-gpu-tools';
import { finishingSizes, FINISHING_CARDS } from '../finishing-cards';
import type { FinishTarget } from './use-segment-runner';
import { takeMadeSize } from './video-cell';
import { sourceSizeOf, SIZE_UNREAD, type MeasuredTake } from './source-size';
import { upscaleOutputs, upscaleRowOf, type UpscaleOutput } from '@/lib/studio-bridge/upscale-outputs';
import { bareCell } from '@/lib/make-box/make-engines';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { getToolCardAdder, getToolCardRunDeps, getClipKeyReader, landCardAndShow } from './muybridge-handle';

export interface FinishChoice { label: string; hint: string; target?: FinishTarget; off?: string;
    /** The small words on the row's right ("for editing", "keeps the shot"). */
    side?: string }

/** The Finish submenu: "FINISH WITH <model>", one plain line, the model's own sizes, a foot line (draft age / limits). */
export interface FinishMenu { header: string; note: string; rows: FinishChoice[]; foot?: string }

export const FINISH_NOTE = 'Same take, re-made bigger by the model that made it. A new take — the draft stays.';
export const DRAFT_EXPIRED = 'Draft expired — make a new draft';

/** The clip the menu is for: its MEASURED size + length. */
export interface ClipFacts { w?: number; h?: number; seconds?: number }

/** SOURCE-SIZE TRUTH: the take's own size + length for the menus — `sourceSizeOf` (its measured pixels, what its take
 *  label says), never its asked size, the shot's settings or the asset's first take. Unmeasured = no w/h (the rows then
 *  say SIZE_UNREAD). */
export function clipFactsOf(take: MeasuredTake | null | undefined, seconds?: number): ClipFacts {
    const px = sourceSizeOf(take);
    return { ...(px ? { w: px.w, h: px.h } : {}), ...(seconds ? { seconds } : {}) };
}

/** Pure: the Finish submenu for one shot's SHOWN take, or null when the model that made it has no finish (no row).
 *  `pick` = the shot's engine (`manifestId|modelId`). */
export function finishMenu(args: { pick?: string; takeSettings?: Record<string, string> | null; aspect: string; clip?: ClipFacts; now?: number }): FinishMenu | null {
    const draft = makerDraftOf(args.takeSettings);
    const pick = bareCell(draft?.pick ?? args.pick); // a GPU machine prefix ("gpu:local|…") is not the model
    const [dm, dmodel] = pick.split('|');
    const manifest = getProviderById(dm);
    const spec = manifest?.models.find(m => m.id === dmodel);

    // 1. A maker draft → its maker's own finish door.
    if (draft && spec?.finish) {
        const ladder = videoLadder(dm, dmodel, args.aspect);
        if (!ladder.finish) return null;
        const age = draftAge(draft, spec.draft?.validDays, args.now);
        const expired = age.expired || !!(spec.draft && draftExpiredWords(draft, spec.draft.validDays, spec.name, args.now));
        const off = expired ? DRAFT_EXPIRED : undefined;
        const [fm, fmodel] = ladder.finish.door.split('|');
        const formats = getProviderById(fm)?.models.find(m => m.id === fmodel)?.outputOptions?.formats ?? [];
        const rows: FinishChoice[] = [];
        for (const z of ladder.finish.sizes) {
            const hint = `${ladder.finish.name} re-renders THIS draft at ${z.text} — same take, bigger; it comes back as a new take and the draft stays.`;
            rows.push({ label: z.text, hint, target: { setting: z.setting }, ...(off ? { off } : {}) });
            // the mov extra rides on the biggest size (owner's approved mockup: "3840 × 2160 · mov  for editing")
            if (formats.includes('mov') && z === ladder.finish.sizes[ladder.finish.sizes.length - 1]) rows.push({ label: `${z.text} · mov`, side: 'for editing', hint: `${hint} As a .mov for grading / compositing.`, target: { setting: z.setting, outputFormat: 'mov' }, ...(off ? { off } : {}) });
        }
        const foot = expired ? DRAFT_EXPIRED : age.made ? `${age.made}${age.daysLeft !== undefined ? ` · ${age.daysLeft} day${age.daysLeft === 1 ? '' : 's'} left to finish` : ''}` : undefined;
        return { header: `Finish with ${spec.name}`, note: FINISH_NOTE, rows, ...(foot ? { foot } : {}) };
    }

    // 2. LTX on your GPU → its own second pass (2×) and Tiled Fusion at 3840 × 2160 / 7680 × 4320.
    if (dm === 'comfyui') {
        const two = args.clip?.w && args.clip.h ? finishSize({ width: args.clip.w, height: args.clip.h }) : null;
        // SOURCE-SIZE TRUTH: Tiled Fusion's OWN size rule for the measured clip (ltx-gpu-tools `tiledOutputSize`, what the
        // run makes and reads back); unmeasured → the 16:9 sizes it names.
        const tiled = (outputSize: '4K' | '8K') => {
            if (args.clip?.w && args.clip.h) { const s = tiledOutputSize({ width: args.clip.w, height: args.clip.h }, outputSize); return { w: s.width, h: s.height }; }
            const [p] = finishingSizes(args.aspect, [outputSize === '8K' ? 4320 : 2160]); return p;
        };
        const k4 = tiled('4K'), k8 = tiled('8K');
        return {
            header: 'Finish with LTX · your GPU', note: FINISH_NOTE,
            rows: [
                { label: two ? pxWords(two.width, two.height) : "2 × the take's size", side: 'second pass',
                    hint: "LTX's own second pass on your GPU: a 2× latent upscale + refine steps of THIS take — same shot, more detail; a new take, the old one stays." },
                { label: pxWords(k4.w, k4.h), side: 'Tiled Fusion', target: { gpu: { tool: 'tiled-4k', outputSize: '4K' } },
                    hint: 'LTX Tiled Fusion re-renders this shot at real 4K on your GPU (~30 min on an A100) — a new take, the old one stays.' },
                { label: pxWords(k8.w, k8.h), side: 'Tiled Fusion', target: { gpu: { tool: 'tiled-4k', outputSize: '8K' } },
                    hint: 'LTX Tiled Fusion re-renders this shot at 8K on your GPU — a new take, the old one stays.' },
            ],
        };
    }

    // 3. Any Kling take → Kling O3 4K (Edit keeps the shot · Reference follows it), 3–15 s, long side 720–3840 px.
    if (/kling/i.test(manifest?.name ?? '') || /kling/i.test(spec?.name ?? '')) {
        const off = (!args.clip?.w || !args.clip.h ? SIZE_UNREAD : klingFinishRefusal({ seconds: args.clip?.seconds, width: args.clip?.w, height: args.clip?.h })) ?? undefined;
        // Kling's page gives no output pixels for a non-16:9 clip — it keeps the shape (proof 2026-12-08: a measured
        // 1472 × 624 take came back 4420 × 1872). So no fixed 3840 × 2160 promise: "4K", the size after the run.
        const px = '4K';
        const from = args.clip?.w && args.clip.h ? `from ${pxWords(args.clip.w, args.clip.h)}, ` : '';
        return {
            header: 'Finish with Kling O3 4K',
            note: `Kling re-makes this take in 4K ${from}keeping its shape (a 1472 × 624 take came back 4420 × 1872 — proof 2026-12-08); the exact size shows on the new take. It re-draws the shot, so small details can change.`,
            rows: [
                { label: `${px} · Edit`, side: 'keeps the shot', target: { kling: 'edit' }, ...(off ? { off } : {}),
                    hint: 'Kling O3 4K Edit re-makes this take with its own words — same framing, motion and performance. A new take; this one stays.' },
                { label: `${px} · Reference`, side: 'follows the shot', target: { kling: 'reference' }, ...(off ? { off } : {}),
                    hint: 'Kling O3 4K Reference re-makes this take following it as a reference — freer than Edit. A new take; this one stays.' },
            ],
            foot: 'Clip must be 3–15 s, its long side 720–3840 px.',
        };
    }
    return null;
}

/* ─── The take's tag (owner GO 2026-12-08 mockups): an amber "DRAFT · 854 × 480 · 12 days to finish" on a draft take
   (timeline clip + light amber stripe, the shot card header, the takes list), "Finished 3840 × 2160" on a finished one.
   Read from the take's OWN record (maker draft rows / LTX recipe / "Finished from"); nothing known = no tag. ─── */
export function takeTag(settings: Record<string, string> | null | undefined, now = Date.now()): { kind: 'draft' | 'finished'; text: string } | null {
    if (!settings) return null;
    // the tag's size = the take's recorded Resolution row (its probe at landing), asked with its own engine name
    const m = takeMadeSize(settings, (settings.Model ?? '').split(' · ')[0])?.match(/^(\d+)×(\d+)$/);
    const f = m ? { w: Number(m[1]), h: Number(m[2]) } : {} as ClipFacts;
    const g = takeGrade(settings);
    const px = f.w && f.h ? pxWords(f.w, f.h) : g ? pxWords(g.width, g.height) : '';
    const d = makerDraftOf(settings);
    if (d) {
        const [m, model] = (d.pick ?? '').split('|');
        const age = draftAge(d, getProviderById(m)?.models.find(x => x.id === model)?.draft?.validDays, now);
        const left = age.expired ? ' · expired' : age.daysLeft !== undefined ? ` · ${age.daysLeft} day${age.daysLeft === 1 ? '' : 's'} to finish` : '';
        return { kind: 'draft', text: `DRAFT${px ? ` · ${px}` : ''}${left}` };
    }
    if (g?.grade === 'Draft') return { kind: 'draft', text: `DRAFT · ${px}` };
    if (settings['Finished from'] || g?.grade === 'Final') return px ? { kind: 'finished', text: `Finished ${px}` } : null;
    return null;
}

/* ─── UPSCALE… ─── */
export const UPSCALE_NOTE = 'Another model makes this clip bigger. Works on any clip.';

export interface UpscaleSize { label: string; w: number; h: number; target?: string; confirmed: boolean }
export interface UpscaleEngine { id: string; name: string; top: string; off?: string; sizes: UpscaleSize[] }
export interface UpscaleGroup { title: string; engines: UpscaleEngine[] }

/** Pure: every Upscale engine (toolEngines — never a hand list), grouped by door, with EVERY size it can make from this
 *  clip's MEASURED pixels in the clip's own shape (upscale-outputs `upscaleOutputs` — the engine's maker rule). A GPU /
 *  keyless engine is listed with its usual not-connected words; an unmeasured clip says SIZE_UNREAD. */
export function upscaleMenu(args: { aspect: string; clip?: ClipFacts; ctx: TruthContext }): UpscaleGroup[] {
    const src = args.clip?.w && args.clip.h ? { w: args.clip.w, h: args.clip.h } : null;
    const groups = new Map<string, UpscaleEngine[]>();
    for (const e of toolEngines(FINISHING_CARDS.upscale.job, args.ctx)) {
        const entry = engineMenuEntry(e);
        const rows = src ? upscaleOutputs(`${e.manifestId}|${e.modelId}`, src) : [];
        const sizes = rows.map(sizeOfRow);
        const last = rows[rows.length - 1];
        const title = e.manifestId === 'comfyui' ? 'Your GPU' : e.doorName;
        const list = groups.get(title) ?? [];
        list.push({ id: entry.id, name: e.name, top: last ? pxWords(last.w, last.h) : src ? 'nothing bigger' : 'size unknown',
            ...(entry.disabled ? { off: entry.unlock ?? 'not connected' } : !src ? { off: SIZE_UNREAD } : !sizes.length ? { off: `${e.name} makes nothing bigger than this clip (${pxWords(src.w, src.h)})` } : {}), sizes });
        groups.set(title, list);
    }
    // fal first, your GPU last (the mockup's order); other doors between.
    return [...groups.entries()].sort(([a], [b]) => (a === 'Your GPU' ? 1 : b === 'Your GPU' ? -1 : /fal/i.test(a) ? -1 : /fal/i.test(b) ? 1 : 0))
        .map(([title, engines]) => ({ title, engines }));
}

const sizeOfRow = (r: UpscaleOutput): UpscaleSize => ({ label: r.label, w: r.w, h: r.h, confirmed: r.confirmed, ...(r.target ? { target: r.target } : {}) });

/** The measured source of the clip (its shown take), or of the take named BY ID (its vault key) — never switching it. */
function measuredSourceOf(clipId: string, takeKey?: string): { w: number; h: number } | { error: string } {
    const rec = getClipKeyReader()?.(clipId);
    if (!rec) return { error: 'Muybridge is not open — open it, then try again.' };
    if (takeKey) {
        const t = rec.takes?.find(x => x.key === takeKey);
        if (!t) return { error: `That take (${takeKey}) is not on clip ${clipId} — checkClipTakes lists its takes.` };
        return sourceSizeOf(t) ?? { error: SIZE_UNREAD };
    }
    return sourceSizeOf(rec) ?? { error: SIZE_UNREAD };
}

/** THE one Upscale-card door (owner GO 2026-12-08: "you must be able to select which model upscales"): adds an Upscale
 *  card wired to the clip with the picked engine (else the best on the keys that can make the size) and the size preset.
 *  SOURCE-SIZE TRUTH: the size must be one the engine makes from THIS clip's measured pixels (`upscaleOutputs`); no
 *  size = the engine's smallest. `takeKey` = upscale THAT take (by id) without switching the shot's shown take.
 *  Never runs — Make it on the card does. Called by the Upscale… rows, the runner's `upscale4k` and the AD. */
export function addUpscaleCard(clipId: string, a: { w?: number; h?: number; engine?: string; target?: string; takeKey?: string }): { ok: true; cardId: string; engine: string; message: string } | { ok: false; error: string } {
    const src = measuredSourceOf(clipId, a.takeKey);
    if ('error' in src) return { ok: false, error: `${src.error}. Nothing was added.` };
    const engines = toolEngines(FINISHING_CARDS.upscale.job, browserTruthContext());
    const named = a.engine ? engines.find(e => `${e.manifestId}|${e.modelId}` === a.engine) : undefined;
    if (a.engine && !named) return { ok: false, error: `${a.engine} is not an Upscale engine in StoryTown — pick one from the Upscale… list. Nothing was added.` };
    const rowFor = (id: string): UpscaleOutput | null => {
        const rows = upscaleOutputs(id, src);
        return a.w && a.h ? upscaleRowOf(rows, { w: a.w, h: a.h, target: a.target }) : rows[0] ?? null;
    };
    if (named && !rowFor(a.engine!)) {
        const list = upscaleOutputs(a.engine!, src).map(r => r.label).join(' / ');
        return { ok: false, error: `${named.name} can't make ${a.w && a.h ? pxWords(a.w, a.h) : 'anything bigger'} from this ${pxWords(src.w, src.h)} clip${list ? ` — it makes: ${list}` : ''}. Nothing was added.` };
    }
    const reaches = engines.filter(e => !!rowFor(`${e.manifestId}|${e.modelId}`));
    if (!named && engines.length && !reaches.length) return { ok: false, error: `No upscale engine makes ${a.w && a.h ? pxWords(a.w, a.h) : 'anything bigger'} from this ${pxWords(src.w, src.h)} clip — Upscale… lists what each engine makes. Nothing was added.` };
    const adder = getToolCardAdder();
    if (!adder) return { ok: false, error: 'Muybridge is not open — open it, then try again.' };
    const added = adder('upscale', clipId);
    if (!added.ok) return { ok: false, error: added.error };
    landCardAndShow(added.cardId);   // owner 2026-12-08: the Canvas comes forward with the new card framed + flashed
    const best = named ?? reaches[0]; // toolEngines sorts usable-first, proven-first.
    const row = best ? rowFor(`${best.manifestId}|${best.modelId}`) : null;
    const size = row ?? (a.w && a.h ? { w: a.w, h: a.h } : null);
    const settings = { ...(size ? { width: size.w, height: size.h } : {}), ...(row?.target ? { upscaleTarget: row.target } : {}) };
    // H-RUN-98 ("the Upscale card setting did not hold"): never skip this write silently — no card door = say so.
    const runDeps = getToolCardRunDeps();
    if (!runDeps) return { ok: false, error: `The Upscale card was added (${added.cardId}) but its engine and size could NOT be set — the canvas isn't ready. Set them on the card, or ask again.` };
    const pin = a.takeKey ? { sourceTakeKey: a.takeKey } : {};
    runDeps.updateCardData(added.cardId, best ? { engine: { manifestId: best.manifestId, modelId: best.modelId }, settings, ...pin } : { settings, ...pin });
    const message = best
        ? `Added an Upscale card wired to this ${a.takeKey ? 'take' : 'clip'} — ${best.name}, ${pxWords(src.w, src.h)} → ${row ? row.label : 'its own size'}. Nothing runs until Make it is pressed on the card.`
        : 'Added an Upscale card wired to this clip — no upscale engine on your keys yet; the card says which key opens one.';
    return { ok: true, cardId: added.cardId, engine: best?.name ?? 'none', message };
}

/** The ONE door every Finish row clicks (the runner's `upscale4k`). An Upscale engine pick sends `target.upscale`. */
export function runFinish(segmentId: string, target?: FinishTarget): void {
    window.dispatchEvent(new CustomEvent('storytown:upscale-segment-4k', { detail: { id: segmentId, ...(target ? { target } : {}) } }));
}
