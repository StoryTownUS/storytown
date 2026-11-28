'use client';

/* ═══════════════════════════════════════════════════════════════
   Assistant Director (AD) — Media generation (the first CAPABILITY)
   ───────────────────────────────────────────────────────────────
   This is the "make me an image" hand. The director types a plain
   sentence in the AD chat; the model emits a generateImage ad-action;
   the executor gates it (costly → ask first); on approval THIS runs.

   The whole point of the HUD phase: the AD drives StoryTown's OWN
   engines. So this reuses the app's real generation path, not a new
   one — it POSTs to /api/generate-image exactly like the Visualize
   room does, so whatever provider the user has configured (Gemini /
   fal / Replicate / OpenAI, or the LOCAL ComfyUI) is what runs. No
   provider is hard-coded; if the user has nothing set up, it fails
   LOUDLY telling them to add a key or turn on local ComfyUI.

   House laws honored here:
     • BYOK  — keys come from the user's provider config, never env.
     • Durable media — the result is saved through putMediaToBin +
       MediaKey; we hand the transcript an object URL for DISPLAY only,
       never as the durable value.
     • Loud errors — every failure throws with the real reason.
   ═══════════════════════════════════════════════════════════════ */

import { getProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import { putMediaToBin } from '@/lib/bin-media';
import { MediaKey } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';

/* ═══════════════════════════════════════════════════════════════
   WHERE IT LANDED (AD honesty, t_d3672269)
   ───────────────────────────────────────────────────────────────
   Every AD generate tool files its result in the Bin, but the ok()
   line used to name no place — so when the director asked "where did
   it land?", the model had nothing to cite and denied making the clip
   at all. Each output now carries the durable Bin facts (label, media
   key, binAssetId, seconds, W×H, cost) so the AD can always say where
   it went. A short source hint keeps two same-engine clips apart and,
   with the engine name in the label, makes the Bin searchable by the
   engine the director actually asked for ("Genjutsu").
   ═══════════════════════════════════════════════════════════════ */

/** A human hint for a source ref: the media key's own tail, never a full URL. */
function sourceHint(ref: string | undefined): string {
    if (!ref) return '';
    const s = ref.trim();
    if (!s) return '';
    const tail = s.includes(':') ? s.slice(s.lastIndexOf(':') + 1) : s;
    return (tail || s).slice(0, 24);
}

/** "Engine — source → target" — the Bin label for a generated clip/picture.
 *  Engine first so the director can find it by the engine they named; the
 *  source/target tail tells two same-engine results apart. Falls back to the
 *  engine alone when there is no source, and to a plain noun when there is none
 *  of either. `tags` are unaffected — the engine word lives in the LABEL. */
export function binLabel(engine: string, parts: Array<string | undefined>, fallbackNoun: string): string {
    const eng = (engine || '').trim();
    const bits = parts.map(sourceHint).filter(Boolean);
    if (!eng && !bits.length) return fallbackNoun;
    if (!bits.length) return eng || fallbackNoun;
    const arrow = bits.join(' → ');
    return eng ? `${eng} — ${arrow}` : `${fallbackNoun} — ${arrow}`;
}

/** A made picture's Bin name from its description (H-RUN-78): the first clause, the framing words
 *  ("A plain photoreal still of …") and leading articles dropped, at most 5 words, first letter capital.
 *  "A plain photoreal still of a rainy diner window at night, neon" → "Rainy diner window at night".
 *  ponytail: word rules, no model call (free, instant); an AI title would cost a call per picture. */
export function pictureTitle(description: string): string {
    const first = (description.split(/[.,;:!?\n—–]|\s-\s/).map((x) => x.trim()).find(Boolean) ?? '');
    let t = first.replace(/^.*?\b(still|photo(graph)?|shot|image|picture|frame|render|illustration|painting|close-?up|portrait|view)\s+of\s+/i, '');
    t = t.replace(/^(a|an|the)\s+/i, '');
    const words = t.split(/\s+/).filter(Boolean).slice(0, 5);
    while (words.length > 1 && /^(a|an|the|of|in|at|on|with|and|by|to|for)$/i.test(words[words.length - 1])) words.pop();
    const out = words.join(' ');
    return out ? out[0].toUpperCase() + out.slice(1) : 'New picture';
}

/* ═══════════════════════════════════════════════════════════════
   PROMPT BUILDER — turn the conversation into a CLEAN image prompt.
   The chat reply is prose/meta ("Creating a visually striking rural
   scene…") which image models handle badly. Before the Generate sheet
   spends anything, we distill the discussion into a concrete visual
   prompt (subject, setting, lighting, mood) via the app's OWN AD
   endpoint — no adDirective, so it won't try to emit a tool block.
   Editable in the sheet; falls back to the raw text if this fails.
   ═══════════════════════════════════════════════════════════════ */

/* ═══════════════════════════════════════════════════════════════
   PROMPT EXTRACTOR — use the prompt the AD ALREADY wrote.
   The AD's reply already contains an excellent, detailed image prompt
   (usually a quoted paragraph after a "Prompt for Image Generation:"
   heading). DO NOT re-summarize it through a model — that flattens the
   prose into comma fragments and (on some local models) injects stray
   other-language tokens. Instead we EXTRACT the AD's own prompt text
   deterministically. Editable in the sheet; falls back to the cleaned
   full reply if no clear block is found.
   ═══════════════════════════════════════════════════════════════ */

/** Strip markdown/labels/quotes/tool-fences a reply may wrap around the prompt. */
function cleanImagePrompt(raw: string): string {
    let t = (raw || '').trim();
    t = t.replace(/```[\s\S]*?```/g, '').trim();          // drop any code/ad-action fence
    t = t.replace(/\*\*/g, '').replace(/[_`#>]/g, '');     // strip markdown bold/emphasis/heading marks
    t = t.replace(/^\s*(image\s+)?prompt\s*(for\s+image\s+generation)?\s*[:\-]\s*/i, '');
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith('\u201c') && t.endsWith('\u201d'))) {
        t = t.slice(1, -1).trim();
    }
    return t.trim();
}

/**
 * H-RUN-73: only the picture's DESCRIPTION goes to the model — never the AD's engine/price title line
 * ("Nano Banana 2 through OpenRouter — $0. 067."). Drops every line with a dollar price, and short lines
 * (≤ 12 words) that name one of `engineNames` (model names, e.g. "Nano Banana 2").
 * ponytail: line-level rule — a description line that itself says "$5 bill" is dropped too; split sentences if that bites.
 */
export function pictureWordsOnly(text: string, engineNames: readonly string[] = []): string {
    const names = engineNames.map((n) => n.trim().toLowerCase()).filter(Boolean);
    return (text || '').split('\n').filter((line) => {
        const l = line.trim().toLowerCase();
        if (!l) return true;
        if (/\$\s*\d/.test(l)) return false;
        return !(l.split(/\s+/).length <= 12 && names.some((n) => l.includes(n)));
    }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Extract the image prompt the AD already wrote from the conversation.
 * Priority:
 *   1) The longest DOUBLE-QUOTED span in the last assistant message
 *      (the AD quotes its final prompt) — this is the ideal case.
 *   2) The paragraph following a "Prompt ...:" heading.
 *   3) The cleaned full assistant reply as a last resort.
 * SYNCHRONOUS + deterministic — no model call, so nothing gets flattened
 * or mistranslated. Returns '' only if there's no assistant text at all.
 */
export function extractImagePrompt(
    conversation: { role: 'user' | 'assistant'; content: string }[],
): string {
    const lastAI = [...conversation].reverse().find((m) => m.role === 'assistant');
    const text = (lastAI?.content ?? '').trim();
    if (!text) return '';

    // 1) Longest quoted span (straight or curly quotes).
    const quotes = [...text.matchAll(/["\u201c]([^"\u201d]{40,})["\u201d]/g)].map((m) => m[1].trim());
    if (quotes.length) {
        const best = quotes.sort((a, b) => b.length - a.length)[0];
        return cleanImagePrompt(best);
    }

    // 2) Paragraph after a "Prompt ...:" heading (markdown or plain).
    const headingMatch = text.match(/(?:\*\*)?\s*(?:image\s+)?prompt[^:\n]*:?\s*(?:\*\*)?\s*\n+([\s\S]*?)(?:\n\s*\n|\n\s*(?:\*\*|##|- ))/i);
    if (headingMatch && headingMatch[1].trim().length > 20) {
        return cleanImagePrompt(headingMatch[1]);
    }

    // 3) Fallback: cleaned full reply.
    return cleanImagePrompt(text);
}

/**
 * @deprecated Kept for the async call-site signature. Now a thin wrapper over
 * the deterministic extractor (no model round-trip). Async only so existing
 * `await buildImagePrompt(...)` callers keep working.
 */
export async function buildImagePrompt(
    conversation: { role: 'user' | 'assistant'; content: string }[],
): Promise<string> {
    const extracted = extractImagePrompt(conversation);
    if (extracted.length < 3) throw new Error('No prompt to build from yet.');
    return extracted;
}


/** One image provider the AD can drive, with a sane default model. */

/** What the AD image lever returns for the transcript to render. */
export interface ADImageOutput {
    /** Object URL for INLINE DISPLAY ONLY — never persisted as durable. */
    displayUrl: string;
    /** The durable media-store key (house law: this is the value that lasts). */
    mediaKey: string;
    /** Bin asset id, when the index write succeeded. */
    binAssetId?: string;
    /** The human Bin label the asset was filed under (engine + source). */
    binLabel?: string;
    /** Which engine actually ran (for the "used X" line). */
    providerLabel: string;
    /** The prompt that was sent. */
    prompt: string;
    /** The take's record: "Words sent to the model" + the settings used (maker-readback madeWithRows rows). */
    made?: Record<string, string>;
    /** The picture card put on the Muybridge canvas (landNewPicture), null when none. */
    cardId?: string | null;
    /** True when the Muybridge canvas was open at landing time. */
    canvasOpen?: boolean;
    /** Why the card couldn't go on an open canvas (the Bin item still exists). */
    canvasError?: string;
}


/**
 * Generate an image from a plain-language prompt through the app's real
 * /api/generate-image path, then persist it durably. THROWS loudly on any
 * failure (no provider, API error, empty result) — the executor turns the
 * throw into a loud transcript message.
 */
export async function adGenerateImage(
    prompt: string,
    opts: { aspectRatio?: string; providerId?: string; quality?: 'hd' | '4k'; /** A your-GPU picture recipe's maker settings, by key. */ settings?: Record<string, unknown> } = {},
): Promise<ADImageOutput> {
    // ONE picture tool (the owner 2026-10-18: "the AD picture tool should be the same image tool that we used to
    // create all the other pictures"). The AD calls the Image editor's own makePicture: same Model pick (the
    // image tool's / storyboard's menu), same Studio Bridge route, same resolution, same usage meter.
    // MONEY-GRID: ONE decider (picture-cell) — the engine named runs, or a loud refusal listing what the keys CAN
    // run. Never "not found → the picked one" (live 2026-11-11: asked OpenRouter Nano Banana 2, ran OpenAI GPT Image 2).
    const { makePicture } = await import('@/lib/image-make');
    const { makeImageCell, assertRanCell } = await import('@/lib/image-tools/picture-cell');
    // H-RUN-77: ONE send object — priced here, on the pay card and on the sheet, and spread into makePicture.
    // Step 4d: the engine's OWN shape (closest to the asked one) — the pay card said it before spending.
    const { cell, send } = makeImageCell(opts.providerId, opts.aspectRatio, opts.quality, 'Image');
    if ('error' in cell) throw new Error(cell.error);
    const engine = cell.engine;
    // MAKER SETTINGS (owner rule 2026-11-14): only a picture recipe on your GPU has them — checked BEFORE anything runs.
    let makerSettings: import('@/lib/maker-settings').MakerChoices | undefined;
    if (opts.settings && Object.keys(opts.settings).length) {
        if (engine.providerId !== 'comfyui') throw new Error(`${cell.words} has no maker settings (only a picture recipe on your GPU does) — leave settings out.`);
        const [{ recipeManifest }, { checkChoices, makerChoicesOf }] = await Promise.all([import('@/lib/maker-choices'), import('@/lib/maker-readback')]);
        const manifest = await recipeManifest(engine.modelId);
        const { parseSettingValue } = await import('./ad-maker-tools');
        makerSettings = makerChoicesOf(Object.fromEntries(Object.entries(opts.settings).map(([k, v]) => {
            const s = manifest.settings?.find((x) => x.key === k);
            return [k, s ? parseSettingValue(s, v) : v];
        })));
        checkChoices(manifest, makerSettings ?? {});
    }
    // H-RUN-73: engine/price words never reach the model — the description only.
    const clean = pictureWordsOnly(prompt, (cell.options ?? [engine]).map((o) => o.modelName));
    if (clean.length < 3) throw new Error('Give me a description of the image you want.');
    // "@Sal" in the AD's words → the SAME resolver the Muybridge prompt boxes use (lib/bible-mentions):
    // Sal's saved picture rides as a reference, the words get Sal's current name + look. Names that
    // name nothing are said out loud (toast + the thrown-away name is never silently dropped).
    const { mentionReferenceImages } = await import('@/lib/bible-mentions');
    const mentioned = await mentionReferenceImages(clean);
    if (mentioned.warnings.length) {
        const { appToast } = await import('@/hooks/use-app-toast');
        for (const w of mentioned.warnings) appToast.warning(w, 'assistant-director');
    }
    const made = await makePicture({
        capability: 'text-to-image',
        prompt: mentioned.words,
        ...(mentioned.refs.length ? { references: mentioned.refs.map(({ label, dataUrl }) => ({ type: 'reference' as const, label, dataUrl })) } : {}),
        ...send,
        engine,
        ...(makerSettings ? { makerSettings } : {}),
    });
    assertRanCell(cell, made.data);
    // The take's record — "Words sent to the model" + "Settings used" (the SAME rows every result card shows).
    const { madeWithRows } = await import('@/lib/maker-readback');
    const madeWith = (made.data?.metadata as { madeWith?: import('@/lib/maker-readback').MadeWith } | undefined)?.madeWith;
    const record: Record<string, string> = {
        ...madeWithRows(madeWith, { typed: clean, sent: mentioned.words, rewrites: mentioned.words.trim() !== clean.trim() ? ['@names filled in'] : [] }),
        Engine: cell.words, ...(send.aspectRatio ? { Shape: made.shapeNote ? `${send.trimTo ?? send.aspectRatio} — ${made.shapeNote}` : send.aspectRatio } : {}), ...(send.resolution ? { Resolution: String(send.resolution) } : {}),
    };
    const url = made.url;
    const provider = { id: engine.providerId, label: cell.words };

    // ── Durable persistence (house law) ──
    // Fetch the produced image into a blob and save it through putMediaToBin +
    // MediaKey. The object URL we return is for DISPLAY ONLY.
    const projectId = useProjectStore.getState().project?.id;
    if (!projectId) {
        // Still show it, but be honest we couldn't file it durably yet.
        return {
            displayUrl: url,
            mediaKey: '',
            providerLabel: provider.label,
            prompt: clean,
            made: record,
        };
    }

    const blob = await (await fetch(url)).blob();
    const takeId = `${Date.now()}-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const mediaKey = MediaKey.adGenerated(projectId, takeId);
    // H-RUN-78: a made picture is named from its CONTENT ("Rainy diner window"), never the engine label.
    // The engine stays in the lineage recipe line below.
    const label = pictureTitle(clean);
    // ONE landing with the canvas/Bin "New picture" (new-picture.ts): Bin item + a card on the canvas
    // when Muybridge is open. Lazy import keeps this module headless-importable.
    const { landNewPicture } = await import('@/components/vpb/new-picture');
    const landed = await landNewPicture(blob, {
        mediaKey,
        type: 'gen',
        label,
        tags: ['assistant-director'],
        lineage: {
            recipeLine: `Assistant Director → ${provider.label}`,
            recipe: {
                tool: 'generateImage',
                params: { prompt: clean, aspectRatio: send.aspectRatio, resolution: send.resolution },
                engine: provider.id,
                timestamp: Date.now(),
            },
        },
    });

    const displayUrl = URL.createObjectURL(blob);
    return {
        displayUrl, mediaKey, binAssetId: landed.binAssetId, binLabel: label, providerLabel: provider.label, prompt: clean, made: record,
        cardId: landed.cardId, canvasOpen: landed.canvasOpen, canvasError: landed.canvasError,
    };
}

/* VIDEO — retired 2026-10-18 (AD/MCP step 5). The AD's own video path (adGenerateVideo + a hard-coded
   pickVideoProvider whose ids had rotted: comfyui-ltx, ltx-video, runway-gen4 don't exist in the bridge) is
   replaced by makeSegment / makeShotAtEnd — the bar's own "new shot" + the shot card's own Make it. */

/* ═══════════════════════════════════════════════════════════════
   AUDIO — voice (TTS + clone) and SFX. Unlike image/video, the audio
   routers auto-SELECT the provider from whatever keys are present, so
   we don't pick one client-side — we pass the whole key set and let
   routeVoice / routeSfx choose (local ComfyUI → ElevenLabs → OpenAI →
   MiniMax, per the router's own priority). Same durable-save + inline.
   ═══════════════════════════════════════════════════════════════ */

/** Build the providerKeys overlay from the user's config (BYOK; the route's
 *  buildKeyBag reads UserProviderConfig field names directly). */
function providerKeysFromConfig(cfg: UserProviderConfig): Record<string, string> {
    const keys: Record<string, string> = {};
    for (const [k, v] of Object.entries(cfg)) {
        if (typeof v === 'string' && v) keys[k] = v;
    }
    if (cfg.comfyEnabled) keys.comfyEnabled = 'true';
    return keys;
}

/** What the AD audio levers return for the transcript. */
export interface ADAudioOutput {
    /** Object URL for INLINE DISPLAY ONLY — never persisted as durable. */
    displayUrl: string;
    /** The durable media-store key. */
    mediaKey: string;
    binAssetId?: string;
    /** The human Bin label the asset was filed under (engine + source). */
    binLabel?: string;
    providerLabel: string;
    /** The text spoken (voice) or the sound described (sfx). */
    prompt: string;
}

/**
 * Speak text in a voice through the app's real /api/route-voice. When a
 * reference-audio URL is given, uses the voice-clone capability (say it in
 * THIS voice). THROWS loudly on any failure.
 */
export async function adGenerateVoice(
    text: string,
    opts: { referenceAudio?: string; voiceId?: string; language?: string; cellId?: string } = {},
): Promise<ADAudioOutput> {
    const clean = (text || '').trim();
    if (clean.length < 1) throw new Error('Give me the words you want spoken.');

    const cfg = getProviderConfig();
    const capability = opts.referenceAudio ? 'voice-clone' : 'text-to-speech';
    // SOUND-GRID: the cell the pay card priced (the tool passes it), decided again here with the same inputs —
    // a refusal stops before any fetch. The server re-decides and runs exactly this cell.
    const { soundCell, assertRanSoundCell } = await import('@/lib/studio-bridge/sound-cell');
    const { browserTruthContextNow } = await import('@/lib/studio-bridge/browser-truth');
    const cell = soundCell('voice', opts.cellId, { characters: clean.length, clone: !!opts.referenceAudio }, await browserTruthContextNow());
    if ('error' in cell) throw new Error(cell.error);
    const body = {
        capability,
        text: clean,
        voiceId: opts.voiceId,
        referenceAudio: opts.referenceAudio,
        language: opts.language,
        cellId: cell.cellId,
        providerKeys: providerKeysFromConfig(cfg),
        task: 'assistant-director',
    };

    const res = await fetch('/api/route-voice', {
        method: 'POST',
        headers: await getAuthHeaders(),
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    // The clone path used to write NO client ledger row (the AD budget never saw it): one row, from the server's _usage.
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* ledger is best-effort */ }
    if (!res.ok) throw new Error(data?.error || `${cell.words} failed (HTTP ${res.status}).`);
    assertRanSoundCell(cell, data);
    const url: string | undefined = data?.audioUrl;
    if (!url) throw new Error('The voice engine returned no audio.');
    const providerLabel = cell.words;

    const projectId = useProjectStore.getState().project?.id;
    if (!projectId) return { displayUrl: url, mediaKey: '', providerLabel, prompt: clean };

    const blob = await (await fetch(url)).blob();
    const takeId = `${Date.now()}-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const mediaKey = MediaKey.adGeneratedVoice(projectId, takeId);
    // Engine first so the director can find the voice by the engine they named.
    const label = binLabel(providerLabel, [clean.slice(0, 40)], 'AD voice');
    const binAssetId = await putMediaToBin(blob, {
        mediaKey,
        type: 'audio',
        label,
        tags: ['assistant-director', 'voice'],
        lineage: {
            recipeLine: `Assistant Director → ${providerLabel}`,
            recipe: { tool: 'generateVoice', params: { text: clean, capability }, engine: providerLabel, timestamp: Date.now() },
        },
    });

    const displayUrl = URL.createObjectURL(blob);
    return { displayUrl, mediaKey, binAssetId, binLabel: label, providerLabel, prompt: clean };
}

/* adGenerateSfx — retired 2026-10-18: the AD's sound tools make a sound shot via makeShotAtEnd (the bar's own Make it). */

/* adGenerateMusic — retired 2026-10-18: the AD's sound tools make a sound shot via makeShotAtEnd (the bar's own Make it). */

/* ═══════════════════════════════════════════════════════════════
   CHAINED CAPABILITIES — lipsync + performance transfer. These CONSUME
   prior AD outputs (a video + an audio clip, or a driving video + a
   character image) by their durable mediaKey, resolved to a URL. Same
   BYOK / durable-save / inline pattern; both return video.
   ═══════════════════════════════════════════════════════════════ */

/**
 * H-RUN-94 (live 2026-11-11: MiniMax lip-sync couldn't use the 5.8 s voice the AD had just made): any media in the
 * project BY ID → its durable MediaKey — a timeline clip id (its CURRENT take, the clip-key door), a Bin asset id, a
 * canvas sound card id, a canvas card id / shot id (`segment-<id>` → the shot's clip). Anything else comes back as given
 * (a MediaKey or a URL). Read-only: never places a card or a clip to get at the media.
 */
export async function mediaKeyOfId(ref: string): Promise<string> {
    const id = ref.trim();
    if (!id || /^(https?:|data:|blob:)/.test(id)) return id;
    const h = await import('@/components/vpb/ltx/muybridge-handle');
    const clip = h.getClipKeyReader()?.(id);
    if (clip?.mediaKey) return clip.mediaKey;
    const { readBinAssets } = await import('@/lib/bin-store');
    const bin = readBinAssets().find((a) => a.id === id);
    if (bin?.mediaKey) return bin.mediaKey;
    const card = h.readSoundCard(id);
    if (card?.mediaKey) return card.mediaKey;
    const deps = h.getToolCardRunDeps();
    const node = deps?.getNodes().find((n) => n.id === id || n.id === `segment-${id}`);
    if (node) {
        const own = node.data?.mediaKey;
        if (typeof own === 'string' && own) return own;
        const viaShot = deps!.clipKeyOfNode(node.id);
        if (viaShot) return viaShot;
    }
    // H-RT-12 (2026-11-13): not an id → the NAME as the director / timeline shows it ("Booth's closed."), looked up
    // over EVERY clip on EVERY track, the canvas cards and the Bin. Exactly one hit resolves; two or more never guess.
    const hits = await mediaByName(id);
    if (hits.length === 1 && hits[0].id !== id) return mediaKeyOfId(hits[0].id);
    return id;
}

/** Normalised name: case, curly quotes, outer punctuation and spaces don't matter ("booth's closed" = "Booth’s closed."). */
const nameKey = (t: string) => t.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').replace(/^[\s"'.,!?]+|[\s"'.,!?]+$/g, '');

/** H-RT-12: every timeline clip (all tracks), canvas card and Bin item whose shown name is `name`, by id. Pure match
 *  rule `nameKey`; reads the live doors (timeline reader, canvas nodes, Bin). One item seen through two doors
 *  (a clip and its sound card) counts once per id. */
export async function mediaByName(name: string): Promise<Array<{ id: string; where: string }>> {
    const want = nameKey(name);
    if (!want) return [];
    const h = await import('@/components/vpb/ltx/muybridge-handle');
    const out: Array<{ id: string; where: string }> = [];
    try {
        for (const c of h.getMuybridgeReader()?.().clips ?? []) {
            if (nameKey(c.name) === want) out.push({ id: c.id, where: `${c.trackName ?? 'timeline'} at ${c.start} s` });
        }
    } catch { /* timeline unreadable: the other doors still answer; the caller's not-found line says what it searched */ }
    for (const n of h.getToolCardRunDeps()?.getNodes() ?? []) {
        const label = (n.data as Record<string, unknown> | undefined)?.label;
        if (typeof label === 'string' && nameKey(label) === want) out.push({ id: n.id, where: 'canvas card' });
    }
    const { readBinAssets } = await import('@/lib/bin-store');
    for (const a of readBinAssets()) if (a.label && nameKey(a.label) === want) out.push({ id: a.id, where: 'Bin' });
    return out;
}

/** H-RT-12: every sound clip on every track, one short item each (id · track · start · name), or ''. */
async function soundClipLines(): Promise<string> {
    const h = await import('@/components/vpb/ltx/muybridge-handle');
    try {
        return (h.getMuybridgeReader()?.().clips ?? []).filter((c) => c.kind === 'audio')
            .map((c) => `${c.id} · ${c.trackName ?? 'no track'} · ${c.start} s · "${c.name}"`).join('; ');
    } catch { return ''; }
}

/** Resolve a durable mediaKey, a project id (mediaKeyOfId), or a pass-through URL to a usable URL. */
async function resolveRef(ref: string): Promise<string | null> {
    if (!ref) return null;
    if (ref.startsWith('http') || ref.startsWith('data:') || ref.startsWith('blob:')) return ref;
    const { resolveMediaUrl } = await import('@/lib/media-url-cache');
    return resolveMediaUrl(await mediaKeyOfId(ref));
}

/** What the AD video-chaining levers return. */
export interface ADVideoChainOutput {
    displayUrl: string;
    mediaKey: string;
    binAssetId?: string;
    /** The human Bin label the asset was filed under (engine + source). */
    binLabel?: string;
    providerLabel: string;
    prompt: string;
    /** Seconds of the finished clip, when the router reported one. */
    seconds?: number;
    /** Output frame size, when the router reported one (for the "W×H" line). */
    width?: number;
    height?: number;
    /** What the engine billed, when it reported a cost (never an estimate). */
    costUsd?: number;
    /** GPU runs: the one-line read-back of what really ran (maker-readback madeWithLine) — the AD says THAT. */
    ranLine?: string;
}

/**
 * Lip-sync: drive a portrait image OR an existing video with a speech audio clip.
 * audioRef + (imageRef | videoRef) are durable mediaKeys or URLs. THROWS loudly.
 */
export async function lipsyncInputs(args: Record<string, unknown>): Promise<{ audioUrl: string; imageUrl?: string; videoUrl?: string; seconds: number | undefined } | { error: string }> {
    const audioRef = String(args.audioRef ?? '').trim();
    const audioUrl = audioRef ? await resolveRef(audioRef) : null;
    if (!audioUrl) {
        // H-RT-12: never "it doesn't exist" while it is on a track — name what the app holds under that name, and every
        // sound clip on every track, so the next try uses a real id.
        const named = await mediaByName(audioRef);
        const sounds = await soundClipLines();
        return { error: named.length > 1
            ? `"${audioRef}" fits ${named.length} items: ${named.map((n) => `${n.id} (${n.where})`).join('; ')} — give one id.`
            : `I could not find the voice "${audioRef}" to lip-sync — give a timeline clip id, a Bin item id, a canvas sound card id or its MediaKey.` +
                (sounds ? ` Sound clips on the timeline now (every track): ${sounds}.` : '') };
    }
    const imageUrl = args.imageRef ? await resolveRef(String(args.imageRef)) : undefined;
    const videoUrl = args.videoRef ? await resolveRef(String(args.videoRef)) : undefined;
    if (!imageUrl && !videoUrl) return { error: 'Give me a portrait image or a video to lip-sync to the audio.' };
    const { measureAudioSeconds } = await import('@/lib/performance-actions');
    return { audioUrl, imageUrl: imageUrl ?? undefined, videoUrl: videoUrl ?? undefined, seconds: (await measureAudioSeconds(audioUrl)) ?? undefined };
}

export async function adLipsync(
    opts: { audioRef: string; imageRef?: string; videoRef?: string; resolution?: string; engine?: string },
): Promise<ADVideoChainOutput> {
    const i = await lipsyncInputs(opts as unknown as Record<string, unknown>);
    if ('error' in i) throw new Error(i.error);
    const capability = i.videoUrl ? 'video-lipsync' : 'audio-to-lipsync';
    // The app's ONE lip-sync action (lib/performance-actions) — same request as the shot panel's button; it asks the
    // sound decider with the SAME inputs the pay card did (ad-sound-cell), so the cell + price are the card's.
    const { lipSync } = await import('@/lib/performance-actions');
    const made = await lipSync({ audioUrl: i.audioUrl, imageUrl: i.imageUrl, videoUrl: i.videoUrl, resolution: opts.resolution, engine: opts.engine, seconds: i.seconds, task: 'assistant-director' });
    const url = made.videoUrl;
    const providerLabel = made.provider;
    const ranLine = made.madeWith ? (await import('@/lib/maker-readback')).madeWithLine(made.madeWith) : undefined;

    const projectId = useProjectStore.getState().project?.id;
    if (!projectId) return { displayUrl: url, mediaKey: '', providerLabel, prompt: 'lip-sync', ...(ranLine ? { ranLine } : {}) };

    const blob = await (await fetch(url)).blob();
    const takeId = `${Date.now()}-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const mediaKey = MediaKey.adGeneratedVideo(projectId, takeId);
    // Engine first, then what was synced onto what — searchable + unambiguous.
    const label = binLabel(providerLabel, [opts.videoRef ? 'video' : 'portrait', opts.audioRef], 'Lip-synced clip');
    const binAssetId = await putMediaToBin(blob, {
        mediaKey, type: 'gen', label, tags: ['assistant-director', 'lipsync'],
        lineage: { recipeLine: `Assistant Director → ${providerLabel}`, recipe: { tool: 'lipsync', params: { capability }, engine: providerLabel, timestamp: Date.now() } },
    });
    const displayUrl = URL.createObjectURL(blob);
    return { displayUrl, mediaKey, binAssetId, binLabel: label, providerLabel, prompt: 'lip-sync', ...(ranLine ? { ranLine } : {}) };
}

/**
 * Performance transfer: re-render a driving video's performance onto a character
 * image (or reimagine it). drivingVideoRef + characterImageRef are mediaKeys/URLs.
 */
/** VIDEO-GRID: a clip's real length (seconds) from its ref (mediaKey or URL) — the length a clip job is priced and
 *  sent at. null when it can't be read (the card then says the 5 s it priced). */
export async function probeVideoSeconds(ref: string): Promise<number | null> {
    return (await probeVideoFacts(ref))?.seconds ?? null;
}

/** A clip's real length AND pixels from its ref — the source a restyle is priced and made at (LTX-2 19B is made at
 *  the source's own size). null when it can't be read; a field is absent when that part can't be read. */
export async function probeVideoFacts(ref: string): Promise<{ seconds: number | null; w?: number; h?: number } | null> {
    const url = await resolveRef(ref);
    if (!url) return null;
    const { probeMedia } = await import('@/components/vpb/ltx/clip-ai');
    const p = await probeMedia(url, 'video');
    const d = p.duration;
    return { seconds: typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : null, ...(p.width && p.height ? { w: p.width, h: p.height } : {}) };
}

export async function adPerfTransfer(
    opts: { drivingVideoRef: string; characterImageRef?: string; prompt?: string; resolution?: '480p' | '720p' | '1080p'; engine?: string; cell?: string },
): Promise<ADVideoChainOutput> {
    const cfg = getProviderConfig();
    if (!(cfg.higgsfieldKey || cfg.lumaKey || cfg.runwayKey || cfg.klingKey || cfg.replicateKey || cfg.falKey || cfg.akoolKey || (cfg.comfyEnabled && cfg.comfyUrl))) {
        throw new Error('No performance-transfer engine is set up. Add a Higgsfield, Luma, Runway, Kling, fal, or Replicate key — or turn on local ComfyUI.');
    }
    const drivingVideoUrl = await resolveRef(opts.drivingVideoRef);
    if (!drivingVideoUrl) throw new Error('I could not find that driving video.');
    const characterImageUrl = opts.characterImageRef ? await resolveRef(opts.characterImageRef) : '';

    const capability = characterImageUrl ? 'full-body-transfer' : 'expression-transfer';
    // VIDEO-GRID: THE video decider — the engine named on the pay card (`cell`), else the one the director named, else
    // the named best available; the clip's REAL length (Genjutsu bills the source's seconds — it was always "5 s").
    // runGate passes inside the decider; the router then runs ONLY that engine (no try-next).
    const clipSeconds = await probeVideoSeconds(opts.drivingVideoRef);
    const { videoCell } = await import('@/components/vpb/ltx/video-cell');
    const cell = await videoCell({ job: 'video-to-video', ability: 'performance-transfer', want: opts.cell ?? opts.engine, seconds: clipSeconds ?? 5, ...(opts.resolution ? { resolution: opts.resolution } : {}) });
    if ('error' in cell) throw new Error(cell.error);
    if (opts.cell && opts.cell !== cell.pick) throw new Error(`The card you approved showed ${opts.cell}, but this would now run ${cell.words}. Nothing was spent — ask again.`);
    // The app's ONE performance-transfer action (lib/performance-actions) — same as the shot panel and the canvas node.
    const { transferPerformance } = await import('@/lib/performance-actions');
    const made = await transferPerformance({ cell, drivingVideoUrl, characterImageUrl: characterImageUrl || undefined, prompt: opts.prompt, task: 'assistant-director' });
    const url = made.videoUrl;
    // same-model-doors-tools: the SAME model on its other door → name the door that really ran + say why (ranLine).
    const providerLabel = made.doorLine ? made.provider : cell.words;
    const ranLine = made.doorLine;

    const projectId = useProjectStore.getState().project?.id;
    if (!projectId) return { displayUrl: url, mediaKey: '', providerLabel, prompt: opts.prompt || 'performance transfer', ...(ranLine ? { ranLine } : {}) };

    const blob = await (await fetch(url)).blob();
    const takeId = `${Date.now()}-${(crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)).slice(0, 8)}`;
    const mediaKey = MediaKey.adGeneratedVideo(projectId, takeId);
    // The label was the generic "Performance-transfer clip", so a search for the
    // engine the director named ("Genjutsu") found nothing. Lead with the ENGINE,
    // then the source → target: "Genjutsu — <driving source> → <character>".
    const label = binLabel(providerLabel, [opts.drivingVideoRef, opts.characterImageRef], 'Performance-transfer clip');
    const binAssetId = await putMediaToBin(blob, {
        mediaKey, type: 'gen', label, tags: ['assistant-director', 'perf-transfer'],
        lineage: { recipeLine: `Assistant Director → ${providerLabel}`, recipe: { tool: 'perfTransfer', params: { capability, prompt: opts.prompt, sourceRef: opts.drivingVideoRef, sourceKey: await mediaKeyOfId(opts.drivingVideoRef).catch(() => undefined) }, engine: providerLabel, timestamp: Date.now() } },
    });
    const displayUrl = URL.createObjectURL(blob);
    // Carry the durable landing facts (seconds, W×H, cost) back to the AD so its
    // ok() line can say exactly where the clip went — never "no clip was made".
    // PerfResult exposes only videoUrl/provider/raw, so read the numbers off `raw`.
    const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    const raw = made.raw ?? {};
    const seconds = num(raw.seconds) ?? num(raw.durationSec) ?? num(raw.duration);
    const width = num(raw.width);
    const height = num(raw.height);
    const costUsd = num(raw.cost) ?? num(raw.costUsd) ?? num(raw.usd);
    return { displayUrl, mediaKey, binAssetId, binLabel: label, providerLabel, prompt: opts.prompt || 'performance transfer', seconds, width, height, costUsd, ...(ranLine ? { ranLine } : {}) };
}
