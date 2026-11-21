/* ═══════════════════════════════════════════════════════════════
   pictureCell — THE one answer to "which picture engine runs, on which provider, at what price"
   (MONEY-GRID, owner 2026-11-11: "the engine the director picks = the one that RUNS = the price
   shown BEFORE = what the usage ledger records. Never a silent swap.")

   (job, wanted engine, the user's keys) → ONE grid cell → its price, from THAT cell's own
   manifest costEstimator on the request AS SENT (model + size + shape + scale). The pay card
   words, the run and the ledger all read this one answer:
     - `want` named → exactly that engine, or a LOUD refusal listing what the keys CAN run.
       Never "not found → use the picked one".
     - no `want` → the button's own pick (the picture editor's Model menu, `pictureEngine`),
       named on the card, so the director sees what will run before paying.
     - the grid gate (`runGate`, key-access.ts) must allow the cell; a local GPU engine is $0
       and skips it (ponytail: GPU cells are not money; add the gate when GPU time is billed).
   After the run, `assertRanCell` refuses an answer from another provider (it would be a swap).
   ═══════════════════════════════════════════════════════════════ */

import type { Capability } from '@/lib/studio-bridge/types';
import { getProviderById, getProvidersForCapability } from '@/lib/studio-bridge/registry';
import { runGate } from '@/lib/studio-bridge/key-access';
import { browserTruthContext } from '@/lib/studio-bridge/browser-truth';
import { useOutputTarget } from '@/stores/output-target-store';
import { targetToImageSize, TARGET_MIN_EDGE, type ResTarget } from '@/lib/resolution-floor';
import { missingKeyLine, type EditorProviderOption } from '@/components/image-editor-providers';
import { pictureEngine } from './picture-actions';
import { pixelOffers, pixelSize } from '@/lib/studio-bridge/pixel-sizes';

/** The request fields that change the price — the SAME ones the sender puts on the wire. */
export interface PricedSend {
    aspectRatio?: string;
    resolution?: '1K' | '2K' | '4K';
    providerOptions?: Record<string, unknown>;
}

export interface PictureCell {
    engine: EditorProviderOption;
    /** "manifestId|modelId" — the grid cell id (identity by id, never position). */
    cellId: string;
    /** "Nano Banana 2 · via OpenRouter" — what the pay card names. */
    words: string;
    /** USD for ONE run of this send, or null (only when the maker publishes no price at all). */
    usd: number | null;
    /** True when `usd` is the model's LISTED price (no estimator answer for this exact send). */
    listed: boolean;
    /** Every engine this job offers with the user's keys (the editor's list) — for naming a swap. */
    options?: EditorProviderOption[];
}

export type PictureCellAnswer = PictureCell | { error: string; options?: EditorProviderOption[] };

/** The resolution makePicture sends when the caller names none (the Output target) — priced the same. */
export function defaultPictureResolution(): '1K' | '2K' | '4K' {
    return targetToImageSize(useOutputTarget.getState().target);
}

/** What the AD's "Make an image" (generateImage) sends that changes the price — ONE object for its pay card
 *  (ad-budget), the Generate sheet AND the run (`adGenerateImage` spreads it into makePicture), so the price
 *  shown is the price of the request sent (H-RUN-77: priced 1K, sent 2K). */
// HD (the tool's default) = 2K, 4k = 4K — fixed words, never the Output target (H-RUN-79: a 4K Output target turned
// "HD" into a 4K send → $0.15 quoted for OpenRouter Nano Banana 2, whose HD 2K send is $0.1008).
export function makeImageSend(aspectRatio?: string, quality?: 'hd' | '4k'): Required<Pick<PricedSend, 'aspectRatio' | 'resolution'>> {
    return { aspectRatio: aspectRatio ?? '16:9', resolution: quality === '4k' ? '4K' : '2K' };
}

/** "$0.1008" → "$0.101" — the ONE way a picture price is written: the AD's quote AND the Generate sheet. */
export function pictureUsd(n: number): string {
    if (n > 0 && n < 0.01) return `$${n.toFixed(4)}`;
    return `$${n.toFixed(3).replace(/(\.\d\d)0$/, '$1')}`;
}

/** The REAL pixel size this send makes on this engine ("2752×1536"), or null when not measured. The engine's
 *  own size setting when it has the sent tier, else its one fixed size (OpenAI: the shape alone decides). */
export function sendPixels(engine: Pick<EditorProviderOption, 'providerId' | 'modelId'>, send: PricedSend): string | null {
    const offer = pixelOffers().find((o) => o.manifestId === engine.providerId && o.modelId === engine.modelId);
    const setting = offer && send.resolution && offer.settings.includes(send.resolution) ? send.resolution : offer?.settings[0] ?? send.resolution;
    const p = pixelSize(engine.providerId, engine.modelId, setting, send.aspectRatio);
    return p ? `${p.w}×${p.h}` : null;
}

const ratioOf = (a: string) => { const [x, y] = a.split(':').map(Number); return x > 0 && y > 0 ? x / y : NaN; };

/** Step 4c: the shape this engine really makes for the film's shape — the film's own when the engine offers it,
 *  else its CLOSEST offered shape (by ratio). This is the shape SENT, so the pixels shown are the pixels made
 *  (live: fal Nano Banana 2 has no 2.39:1; its wire quietly made 16:9 while the card said "2.39:1"). */
export function engineShape(engine: Pick<EditorProviderOption, 'providerId' | 'modelId'>, want: string): string {
    const offer = pixelOffers().find((o) => o.manifestId === engine.providerId && o.modelId === engine.modelId);
    // A guessed shape list (the manifest declares none) is not a fact — send the asked shape as-is.
    const aspects = offer && !offer.shapesGuessed ? offer.aspects : [];
    const r = ratioOf(want);
    if (!aspects.length || aspects.includes(want) || !Number.isFinite(r)) return want;
    const off = (a: string) => Math.abs(Math.log(ratioOf(a) / r));
    return aspects.filter((a) => Number.isFinite(ratioOf(a))).reduce((best, a) => (off(a) < off(best) ? a : best), aspects[0]);
}

export interface FilmPictureSize {
    /** The send: the engine's shape (engineShape) + the size setting — what goes on the wire. */
    send: { aspectRatio: string; resolution: '1K' | '2K' | '4K' };
    /** "3168×1344", or "3168×1344 — Nano Banana 2 can't make 2.39:1; the closest shape to 2.39:1 is 21:9". "short side
     *  N px" (film) / "exact size shown after the first take" (Make an image) only when the engine's real size is not known. */
    text: string;
}

/** Step 4d — THE core: the shape this engine really makes for the asked one + its real pixels + the plain notice when
 *  it differs (said BEFORE spending, never a quiet 16:9). filmPictureSize and makeImageCell both read it. */
export function shapeOnEngine(engine: Pick<EditorProviderOption, 'providerId' | 'modelId' | 'modelName'> | undefined, want: string, resolution: '1K' | '2K' | '4K', unknown: string): FilmPictureSize {
    const aspectRatio = engine ? engineShape(engine, want) : want;
    const send = { aspectRatio, resolution };
    const px = engine ? sendPixels(engine, send) : null;
    const lacks = aspectRatio !== want && engine ? ` — ${plainName(engine)} can't make ${want}; the closest shape to ${want} is ${aspectRatio}` : '';
    return { send, text: `${px ?? unknown}${lacks}` };
}

/** Step 4c — THE answer to "what will this engine make for this film shape?". The Storyboard top bar, the shot
 *  card, the AD's confirm and the storyboard's request ALL read it, so they can't disagree. No engine → the film
 *  shape as asked + the short-side floor. ponytail: no crop/letterbox step exists, so a shape the engine lacks is
 *  said plainly (the closest shape named); add the framing words when a crop-to-film step ships. */
export function filmPictureSize(engine: Pick<EditorProviderOption, 'providerId' | 'modelId' | 'modelName'> | undefined, target: ResTarget, filmAspect = '16:9', resolution?: '1K' | '2K' | '4K'): FilmPictureSize {
    return shapeOnEngine(engine, filmAspect, resolution ?? targetToImageSize(target), `short side ${TARGET_MIN_EDGE[target]} px`);
}

/* ─── AD-FIX F1 (H8/KR-9): a size the director ASKED for on a storyboard picture ───
   The engine has it → that setting (the card shows its real pixels, the run sends it). It doesn't → a plain
   refusal BEFORE the card naming what it can make. Never dropped silently. No size asked → today's default. */

type Tier = '1K' | '2K' | '4K';
const TIERS: readonly Tier[] = ['1K', '2K', '4K'];
const SMALL = /^(smallest|small|lowest|low|min(imum)?|tiny|cheapest|draft)$/;
const BIG = /^(largest|biggest|big|large|highest|high|max(imum)?|best)$/;

/** The asked size on this engine for this film shape → the setting to send, or the plain refusal. */
export function shotPictureSize(
    engine: Pick<EditorProviderOption, 'providerId' | 'modelId' | 'modelName'> | undefined, filmAspect: string, asked: string,
): { resolution: Tier; pixels: string } | { error: string } {
    const want = asked.trim().toLowerCase().replace(/\s+(size|resolution)$/, '').replace(/\s+/g, '').replace(/(\d)[x*](\d)/, '$1×$2');
    const name = engine ? plainName(engine) : 'The picture engine';
    const offer = engine && pixelOffers().find((o) => o.manifestId === engine.providerId && o.modelId === engine.modelId);
    const tiers = TIERS.filter((t) => offer?.settings.includes(t));
    if (!engine || !tiers.length) return { error: `${name} has no size setting — it makes one size. Nothing was made. Make it at its own size?` };
    const px = (t: Tier) => shapeOnEngine(engine, filmAspect, t, '').text.split(' — ')[0];
    const shape = engineShape(engine, filmAspect);
    const forShape = shape === filmAspect ? filmAspect : `${filmAspect} (it makes ${shape})`;
    let pick: Tier | undefined;
    if (SMALL.test(want)) pick = tiers[0];
    else if (BIG.test(want)) pick = tiers[tiers.length - 1];
    else pick = tiers.find((t) => t.toLowerCase() === want || px(t) === want);
    if (pick) return { resolution: pick, pixels: px(pick) };
    const all = tiers.map((t) => `${px(t)} (${t})`).join(', ');
    return { error: `${name} makes ${px(tiers[0])} at its smallest for ${forShape} — use that? It makes ${all}; "${asked}" is not one of them. Nothing was made.` };
}

/** AD-FIX H3 (KR4-11): a size asked on a Story Bible picture — the SAME `shotPictureSize` on the card's own shape
 *  (BIBLE_PICTURE_ASPECT: portrait person, landscape place, 4:3 prop) → the output target bible-auto-roll takes
 *  (1K→720p, 2K→1080p, 4K→4k; the inverse of targetToImageSize), or the plain refusal. */
export function biblePictureSize(
    engine: Pick<EditorProviderOption, 'providerId' | 'modelId' | 'modelName'> | undefined, aspect: string, asked: string,
): { target: ResTarget; resolution: Tier; pixels: string } | { error: string } {
    const r = shotPictureSize(engine, aspect, asked);
    if ('error' in r) return r;
    return { ...r, target: r.resolution === '4K' ? '4k' : r.resolution === '2K' ? '1080p' : '720p' };
}

/** The size the AD's makeShotPicture asked for, pinned on ONE shot (by id) for the storyboard's next render of it.
 *  ponytail: a module map (one browser, one render per shot at a time); a per-run option when generateShotImage takes one. */
const shotSizePins = new Map<string, Tier>();
export function pinShotPictureSize(shotId: string, resolution: Tier | null): void {
    if (resolution) shotSizePins.set(shotId, resolution); else shotSizePins.delete(shotId);
}
export const shotPictureSizePin = (shotId: string): Tier | undefined => shotSizePins.get(shotId);

/** Step 4d — "Make an image" (the AD tool, the Generate sheet, the Make box): the decider's cell, re-priced on the
 *  engine's OWN shape when it lacks the asked one, + the size words (with the closest-shape notice). The run spreads
 *  `send`, so what is shown is what is sent. */
export function makeImageCell(want: string | undefined, aspectRatio?: string, quality?: 'hd' | '4k', toolName = 'Make an image'): { cell: PictureCellAnswer; send: PricedSend; text: string | null } {
    const asked = makeImageSend(aspectRatio, quality);
    const first = pictureCell('text-to-image', want, asked, toolName);
    if ('error' in first) return { cell: first, send: asked, text: null };
    const fit = shapeOnEngine(first.engine, asked.aspectRatio, asked.resolution, `${asked.aspectRatio} · exact size shown after the first take`);
    const cell = fit.send.aspectRatio === asked.aspectRatio ? first : pictureCell('text-to-image', first.cellId, fit.send, toolName);
    return { cell, send: fit.send, text: fit.text };
}

/** filmPictureSize on the picked picture engine (the Model menu) — what the shot card + Film menus print. */
export function filmPixels(target: ResTarget, aspectRatio = '16:9'): string {
    let engine: EditorProviderOption | undefined;
    try { engine = pictureEngine('text-to-image').engine; } catch { /* no keys / no menu state → the floor */ }
    return filmPictureSize(engine, target, aspectRatio).text;
}

/** KR3-9 (Klotho 2026-11-17: the card said 3168×1344 while 1A's picture is 1584×672): the size a Storyboard card / scene
 *  header shows. Made pictures → their REAL pixels (the media's measured size, project.mediaShapes); a picture whose
 *  size isn't read yet → "size not read yet"; the planned size only for what isn't made ("will make 3168×1344 — …"). Pure. */
export function madeSizeLabel(made: ReadonlyArray<readonly [number, number] | null | undefined>, planned: string, unmade: boolean): string {
    const real = [...new Set(made.filter((p): p is readonly [number, number] => !!p).map((p) => `${p[0]}×${p[1]}`))];
    const unread = made.length > real.length && made.some((p) => !p);
    const have = real.length ? real.join(', ') : unread ? 'size not read yet' : '';
    if (!have) return `will make ${planned}`;
    return unmade ? `${have} · will make ${planned}` : have;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
// Joining words never name an engine: "Nano Banana 2 through OpenRouter" = "Nano Banana 2 · via OpenRouter".
const bare = (s: string) => norm(s.replace(/\b(via|through|thru|on|with|using|from|direct)\b/gi, ' '));
const cellIdOf = (o: EditorProviderOption) => `${o.providerId}|${o.modelId}`;
/** "Nano Banana 2 (via OpenRouter)" → "Nano Banana 2" — the route is said once, after the dot (H-RUN-78). */
const plainName = (o: Pick<EditorProviderOption, 'modelName'>) => o.modelName.replace(/\s*\([^)]*\)\s*$/, '').trim() || o.modelName;
export const engineWords = (o: EditorProviderOption) => { const how = o.local ? 'your computer' : o.route; return how ? `${plainName(o)} · ${how}` : plainName(o); };
// Director-facing: plain names only, never cell ids (H-RUN-76). The words round-trip through `matches`.
const listOf = (opts: EditorProviderOption[]) => opts.map(engineWords).join(', ');
const hasLine = (toolName: string, opts: EditorProviderOption[]) => (opts.length ? `The ${toolName} tool has ${listOf(opts)}.` : '');

/** Options matching what the director/AD named: the cell id, a provider id, a model id or name, or "name · route". */
function matches(opts: EditorProviderOption[], want: string): EditorProviderOption[] {
    const exact = opts.filter((o) => cellIdOf(o) === want);
    if (exact.length) return exact;
    const n = norm(want);
    const door = (o: EditorProviderOption) => o.route.replace(/^(via|direct)\s*·?\s*/i, '');
    // Name + route in either order, with the raw or the plain name ("OpenRouter / Nano Banana 2", "Nano Banana 2 · via OpenRouter").
    const keys = (o: EditorProviderOption) => [o.providerId, o.modelId, o.modelName, engineWords(o),
        ...[o.modelName, plainName(o)].flatMap((nm) => [`${nm} ${o.route}`, `${o.route} ${nm}`, `${nm} ${door(o)}`, `${door(o)} ${nm}`])];
    const named = opts.filter((o) => keys(o).some((k) => norm(k) === n || bare(k) === bare(want)));
    if (named.length) return named;
    // A provider alone ("OpenRouter", "via fal", "OpenAI") → every engine on that route; one = that engine,
    // more → the caller's "is N engines, say which".
    return opts.filter((o) => !o.local && [door(o), door(o).replace(/\.\w+$/, ''), o.providerId].some((k) => bare(k) === bare(want) || norm(k) === n));
}

/** A wanted engine the keys can't reach: name the key it needs, when the registry knows it. */
function needsKeyWords(capability: Capability, want: string): string | null {
    const n = norm(want);
    const m = getProvidersForCapability(capability).find((x) =>
        norm(x.id) === n || norm(x.name) === n || x.models.some((mo) => norm(mo.id) === n || norm(mo.name) === n || norm(`${x.id}|${mo.id}`) === n));
    return m ? `${m.name} needs its ${m.organization} key (Settings → Keys).` : null;
}

/** Price ONE send on this engine: its manifest's own costEstimator with the model + the price fields as sent;
 *  no answer → the model's LISTED price; nothing → null. A paid door never prices $0. */
export function priceOfSend(capability: Capability, engine: EditorProviderOption, send: PricedSend = {}): { usd: number | null; listed: boolean } {
    const m = getProviderById(engine.providerId);
    if (!m) return { usd: null, listed: false };
    const model = engine.modelId !== engine.providerId ? { model: engine.modelId } : {};
    try {
        const est = m.costEstimator?.({
            type: 'image', capability, prompt: '',
            ...(send.aspectRatio ? { aspectRatio: send.aspectRatio } : {}),
            ...(send.resolution ? { resolution: send.resolution } : {}),
            providerOptions: { ...(send.providerOptions ?? {}), ...model },
        } as never);
        const v = Number(est?.min ?? est?.max);
        if (Number.isFinite(v) && (v > 0 || m.local)) return { usd: v, listed: false };
    } catch (err) {
        console.warn(`[picture-cell] ${engine.modelName}: its estimator failed — using the listed price`, err);
    }
    if (m.local) return { usd: 0, listed: false };
    const listed = m.models.find((x) => x.id === engine.modelId)?.costPerUnit;
    return typeof listed === 'number' && listed > 0 ? { usd: listed, listed: true } : { usd: null, listed: false };
}

/**
 * THE decider. `want` = the engine the director/AD named (cell id "manifest|model", or a model name);
 * empty = the button's own pick. Returns the cell + its price for `send`, or the plain refusal.
 */
export function pictureCell(capability: Capability, want: string | undefined, send: PricedSend = {}, toolName = 'This tool'): PictureCellAnswer {
    // The editor's OWN list + pick for this job (pictureEngine) — one source with the picture editor's Model menu.
    const { engine: picked, options: opts } = pictureEngine(capability);
    if (!opts.length) return { error: missingKeyLine(capability, toolName), options: opts };
    const w = String(want ?? '').trim();
    let engine: EditorProviderOption | undefined;
    if (w) {
        const hits = matches(opts, w);
        if (hits.length > 1) return { error: `"${w}" is ${hits.length} engines: ${listOf(hits)}. Say which one. Nothing was spent.`, options: opts };
        engine = hits[0];
        if (!engine) {
            return { error: `${needsKeyWords(capability, w) ?? `"${w}" is not a ${toolName} engine your keys can run.`} ${hasLine(toolName, opts)} Use one of those (or ask the director). Nothing was spent.`, options: opts };
        }
    } else {
        engine = picked;
        if (!engine) return { error: `${toolName} has no engine picked. ${hasLine(toolName, opts)} Name one. Nothing was spent.`, options: opts };
    }
    if (!engine.local) {
        const gate = runGate(engine.providerId, engine.modelId, browserTruthContext());
        if (!gate.allowed) return { error: `${engineWords(engine)} can't run: ${gate.reason} ${hasLine(toolName, opts.filter((o) => o !== engine))}`.trim(), options: opts };
    }
    const p = priceOfSend(capability, engine, send);
    return { engine, cellId: cellIdOf(engine), words: engineWords(engine), usd: p.usd, listed: p.listed, options: opts };
}

/** After a run: the Bridge's answer must come from the cell's provider. Anything else is a swap → loud. */
export function assertRanCell(cell: { engine: EditorProviderOption; words: string; options?: EditorProviderOption[] }, data: Record<string, unknown> | undefined): void {
    const ran = typeof data?.provider === 'string' ? data.provider : '';
    if (ran && ran !== cell.engine.providerId) {
        const ranWords = cell.options?.find((o) => o.providerId === ran)?.modelName ?? `"${ran}"`;
        throw new Error(`The picture came back from ${ranWords}, not ${cell.words} as shown on the pay card, so it was not saved. That provider may still have charged for it — check Settings → Usage.`);
    }
}
