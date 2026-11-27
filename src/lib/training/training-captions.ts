/**
 * "Caption all (AI)" = Lightricks' OWN captioner, run on the director's own Google key (owner 2026-11-19).
 * Their trainer ships it: packages/ltx-trainer/src/ltx_trainer/captioning.py (+ scripts/caption_videos.py), docs
 * https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/docs/utility-scripts.md#automatic-video-captioning
 * Of its two backends we run the cloud one (`gemini_flash`): their instruction VERBATIM + the clip WITH its sound,
 * inline, temperature 0, to their MODEL_ID, and their reply parse (`_parse_caption_response`). The GPU backend
 * (Qwen3-Omni on the pod) is a later option, not built.
 * Their training agent's rules (.claude/skills/train/SKILL.md, https://docs.ltx.io/open-source-model/ltx-trainer/ltx-training):
 *  - "Reuse supplied captions when complete" → a clip with words (a person's, or a draft) is never captioned again;
 *  - "show captions for up to three samples in full and wait for approval before captioning the rest" → captionAll;
 *  - "Set a concept trigger through training_strategy.data.lora_trigger; do not also insert it into raw captions"
 *    → captions never carry the trigger (the pod's make_config.py sets lora_trigger; `captionForTrainer`).
 * The page's button and the AD's tool both run the store's `captionAll` → `captionWithPreview` here (one action, two doors).
 * Lock: src/__tests__/training-captions.test.ts.
 */
import type { StudioClip } from '@/stores/training-store';
import { currentModelId } from '@/lib/studio-bridge/retired-models';

/** Lightricks' DEFAULT_VIDEO_CAPTION_INSTRUCTION, copied VERBATIM (a test pins it to their file,
 *  src/__tests__/fixtures/lightricks-captioning.py). Source:
 *  https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/src/ltx_trainer/captioning.py */
export const DEFAULT_VIDEO_CAPTION_INSTRUCTION = `\
Analyze this video and produce a single detailed caption covering both its visual content and its audio. Be \
detailed enough that someone reading the caption could form an accurate mental picture of what happens on screen \
and what can be heard. Be exhaustive: include every meaningful detail you can see and hear, including small \
objects, textures, secondary movements, and minor background sounds.

Begin the caption directly with the action or visual detail; do not preface it with phrases like \
"The video opens with...", "The scene shows...", "We see...", or "There is...".

For every shot, include:
- The shot type and framing (extreme wide / wide / medium / medium close-up / close-up / extreme close-up) and any \
camera motion.
- Characters' clothing, appearance, posture, and movement (direction, speed, quality).
- The environment's materials, textures, lighting, and colors.
- All audio: spoken dialogue (quoted exactly in the original language), tone of voice, music (style, mood, \
volume changes), and environmental sounds. If a category is absent -- for example no music is playing, or no one is \
speaking -- state that explicitly. Do not invent specific instruments, music genres, moods, or ambient sounds \
that are not actually present.
- Any on-screen text (signs, titles, labels).

Describe only what is visible or audible. Do not infer emotions, intentions, or anything outside the segment. \
Refer to people descriptively (e.g., "the man in the blue jacket"). Narrate strictly in chronological order; if \
the video contains multiple shots, describe each one in turn.

Write everything as a single continuous paragraph of prose. Do not use section headers, bullet points, or labels \
like "Audio:" / "Visual:" / "Shot:". Integrate visual and audio details naturally within the same sentences.

Return a JSON object with exactly one key:

{"combined_caption_english": "<your caption here>"}`;

/** GeminiFlashCaptioner.MODEL_ID in their file (verbatim). RETIRED-MODELS-SWAP (2026-11-24): Google deprecated it
 *  and routes every 3.5 Flash request to gemini-3.6-flash (aistudio.google.com/docs/deprecations), so the model that answers
 *  their id IS 3.6 Flash — CAPTION_MODEL names it (retired-models.ts) so the card and the price say what runs. ponytail: the OWNER picked this exact model
 *  (Lightricks' own choice), so it rides as the brain pick, not a tier — the Google manifest's own cell, priced there. */
export const LIGHTRICKS_CAPTION_MODEL_ID = 'gemini-3.5-flash';
export const CAPTION_MODEL = currentModelId('google-llm', LIGHTRICKS_CAPTION_MODEL_ID); // → 'gemini-3.6-flash'
const CAPTION_JSON_KEY = 'combined_caption_english'; // _CAPTION_JSON_KEY in their file

/** Their GeminiFlashCaptioner._MIME_TYPES (the video rows). Anything else: "Unsupported media type for Gemini". */
export const CAPTION_MIME: Record<string, string> = {
  mp4: 'video/mp4', mov: 'video/quicktime', avi: 'video/x-msvideo', mkv: 'video/x-matroska', webm: 'video/webm',
};

/** Their `_parse_caption_response`, line for line: plain text, the JSON key, <think> traces, truncated JSON. */
export function parseCaptionResponse(raw: string): string {
  let text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (text.includes('</think>')) text = text.slice(text.lastIndexOf('</think>') + '</think>'.length).trim();
  if (!text) return raw.trim();
  const fromJson = (s: string): string | undefined => {
    try {
      const p = JSON.parse(s);
      if (p && typeof p === 'object' && !Array.isArray(p) && CAPTION_JSON_KEY in p) return String(p[CAPTION_JSON_KEY]);
    } catch { /* not JSON — next form, as theirs */ }
    return undefined;
  };
  const whole = fromJson(text);
  if (whole !== undefined) return whole.trim();
  const obj = text.match(/\{[^{}]*"combined_caption_english"[^{}]*\}/);
  const inner = obj ? fromJson(obj[0]) : undefined;
  if (inner !== undefined) return inner.trim();
  const cut = text.match(/"combined_caption_english"\s*:\s*"((?:[^"\\]|\\.)*)/);
  if (cut) {
    try { return String(JSON.parse(`"${cut[1]}"`)).trim(); } catch { return cut[1].trim(); }
  }
  return text;
}

/** What the trainer gets: the caption WITHOUT the trigger — Lightricks' preprocessing prepends lora_trigger itself
 *  ("don't add it manually to metadata captions", docs/dataset-preparation.md § LoRA Trigger Words), so the word is
 *  there exactly once. Strips a trigger a person typed (the old placeholder showed it). */
export function captionForTrainer(caption: string, trigger: string): string {
  return caption.replace(new RegExp(`\\b${trigger}\\b[,;:]?\\s*`, 'g'), '').replace(/\s+/g, ' ').trim();
}

/** Clips "Caption all" works on: in the training set, uploaded, and with NO words yet (never a person's caption). */
export const needsCaption = (c: StudioClip) => !c.leftOut && c.uploaded && !!c.storagePath && !c.reviewed && !c.caption.trim();

export type CaptionPost = (body: { url: string; name: string }, signal?: AbortSignal) => Promise<string>;

/** The real POST (browser): the user's own keys ride in the body, never logged. Throws with the server's own words. */
export const postCaption: CaptionPost = async (body, signal) => {
  const [{ getAuthHeaders }, { getLLMKeyBag }] = await Promise.all([import('@/lib/getAuthHeaders'), import('@/lib/llm/llm-keys-client')]);
  const res = await fetch('/api/training/caption', { method: 'POST', headers: await getAuthHeaders(), signal,
    body: JSON.stringify({ ...body, llmKeys: getLLMKeyBag() }) });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* reported below */ }
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `the captioning service answered ${res.status}`);
  if (typeof data.caption !== 'string' || !data.caption.trim()) throw new Error('the captioning model came back empty');
  return data.caption;
};

export interface CaptionProgress { at: number; total: number; captioned: number; failed: number }
export interface CaptionSummary {
  captioned: number; failed: number; total: number; stopped: boolean;
  left: number; // still without words at the end (not reached, stopped, or the director said "not yet")
  errors: { id: string; name: string; error: string }[];
  done: string[]; // ids captioned this run
}

export interface CaptionDeps {
  clips: () => StudioClip[];
  update: (id: string, patch: Partial<StudioClip>) => void;
  urls: (paths: string[]) => Promise<Record<string, string>>;
  post?: CaptionPost;
  signal?: AbortSignal;
  onProgress?: (p: CaptionProgress) => void;
}

/** Caption clips that have no words yet, one at a time (at most `limit`). `before` = clips already done this run,
 *  so the progress reads "Captioning 4 of 120" across the preview and the rest. */
export async function captionClips(d: CaptionDeps & { limit?: number; before?: number; skip?: string[] }): Promise<CaptionSummary> {
  const post = d.post ?? postCaption;
  const skip = new Set(d.skip);
  const all = d.clips().filter((c) => needsCaption(c) && !skip.has(c.id)).map((c) => c.id);
  const todo = all.slice(0, d.limit ?? all.length);
  const before = d.before ?? 0;
  const sum: CaptionSummary = { captioned: 0, failed: 0, total: all.length, stopped: false, left: 0, errors: [], done: [] };
  const byId = (id: string) => d.clips().find((c) => c.id === id);
  const finish = () => {
    const failed = new Set([...skip, ...sum.errors.map((e) => e.id)]);
    return { ...sum, left: d.clips().filter((c) => needsCaption(c) && !failed.has(c.id)).length };
  };
  if (!todo.length) return finish();
  const urls = await d.urls(todo.map((id) => byId(id)!.storagePath!));
  for (const [i, id] of todo.entries()) {
    if (d.signal?.aborted) { sum.stopped = true; break; }
    d.onProgress?.({ at: before + i + 1, total: before + all.length, captioned: sum.captioned, failed: sum.failed });
    const c = byId(id);
    if (!c || !needsCaption(c)) continue; // gone, left out, or a person wrote words meanwhile — theirs stay
    try {
      const text = (await post({ url: urls[c.storagePath!], name: c.name }, d.signal)).trim();
      const now = byId(id);
      if (!now || now.caption.trim() || now.reviewed) continue; // a person typed while the model watched — never overwrite
      d.update(id, { caption: text, captionBy: 'ai', reviewed: false, captionError: undefined });
      sum.captioned++;
      sum.done.push(id);
    } catch (e) {
      if (d.signal?.aborted) { sum.stopped = true; break; }
      const error = (e as Error).message || String(e);
      d.update(id, { captionError: error }); // loud on the clip; the next one still runs
      sum.failed++;
      sum.errors.push({ id, name: c.name, error });
    }
  }
  return finish();
}

/** Lightricks' SKILL.md: "show captions for up to three samples in full and wait for approval before captioning the rest". */
export const PREVIEW_COUNT = 3;

/** The question after the first three: each caption in full, then "Caption the other N the same way?". */
export function previewQuestion(shown: { name: string; caption: string }[], rest: number): string {
  return [...shown.map((s, i) => `${i + 1}. ${s.name}\n${s.caption}`), `Caption the other ${rest} the same way?`].join('\n\n');
}

/** THE "Caption all" run (button and AD): the first three, shown in full; the rest only on the director's yes. */
export async function captionWithPreview(d: CaptionDeps & { ask: (question: string, ids: string[]) => Promise<boolean> }): Promise<CaptionSummary> {
  const first = await captionClips({ ...d, limit: PREVIEW_COUNT });
  const rest = first.left;
  if (first.stopped || !first.captioned || rest <= 0) return first;
  const shown = first.done.map((id) => d.clips().find((c) => c.id === id)).filter((c): c is StudioClip => !!c)
    .map((c) => ({ name: c.name, caption: c.caption }));
  if (!(await d.ask(previewQuestion(shown, rest), first.done))) return first;
  const more = await captionClips({ ...d, before: first.captioned + first.failed, skip: first.errors.map((e) => e.id) });
  return { ...more, captioned: first.captioned + more.captioned, failed: first.failed + more.failed,
    total: first.total, errors: [...first.errors, ...more.errors], done: [...first.done, ...more.done] };
}

/** "117 captioned, 3 failed — retry" (plain words for the page and the AD). */
export function captionSummaryLine(s: CaptionSummary): string {
  if (!s.total) return 'Nothing to caption — every clip in training already has words.';
  const parts = [`${s.captioned} captioned`];
  if (s.failed) parts.push(`${s.failed} failed — Caption all again to retry them`);
  if (s.left > 0) parts.push(`${s.left} not captioned yet${s.stopped ? ' (stopped)' : ''}`);
  return `${parts.join(', ')}. AI captions are drafts: a person approves each one.`;
}
