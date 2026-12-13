# src/lib/picture-settings — per-model picture settings (shared shape)

ONE spec per picture model. Every setting that changes what a model is fed, or how
strongly it follows the prompt, is VISIBLE in the image tool AND settable by the AD,
and always SENT explicitly — no hidden maker default.

## Files
- `types.ts` — the shape: `PictureField` (slider / onoff / choice / text / info; optional
  `hint` + `onlyModels`), `showWhen(field, modelId)` (panel visibility; info → never),
  `PictureSpec` (providerId + fields + source URL), `PictureValues` (Record<string, number|boolean|string>).
- `fal-flux-kontext.ts` — FLUX.1 Kontext [pro]: Prompt strength (slider → guidance_scale, 1–20 step 0.5 def 3.5),
  Prompt rewrite (onoff → enhance_prompt, def false).
- `fal-clarity-upscale.ts` — Clarity Upscaler (also the Face Enhancement finisher): Prompt
  (text → prompt, def "masterpiece, best quality, highres"), Avoid (text → negative_prompt,
  def "(worst quality, low quality, normal quality:2)"), Prompt strength (slider → guidance_scale,
  0–20 step 0.5 def 4), Creativity (slider → creativity, 0–1 step 0.05 def 0.35), Resemblance
  (slider → resemblance, 0–1 step 0.05 def 0.6), Steps (slider → num_inference_steps, 4–50 step 1 def 18).
- `openai.ts` — OpenAI GPT Image 2: Quality (choice → quality, low/medium/high def high),
  Moderation (choice → moderation, auto/low def auto), Background (choice → background,
  auto/opaque/transparent def auto), Output format (choice → output_format, png/jpeg/webp def png),
  + info line "Prompt handling" (never sent). Docs verified: NOTHING rewrites the prompt on the
  Image API (`revised_prompt` is "Not returned by GPT image models"); input_fidelity must be OMITTED
  for gpt-image-2. Quality's def is 'high' (pre-manifest behavior) not the docs' 'auto' — deliberate,
  documented in the spec header: pricing needs an explicit tier.
- `fal-nano-banana.ts` — Nano Banana Pro (Gemini 3 Pro Image, via fal.ai; BOTH its endpoints):
  System prompt (text → system_prompt, def ''), Web search (onoff → enable_web_search, def false),
  Safety tolerance (choice → safety_tolerance, '1'–'6' def '4'),
  Seed (text → seed, def '' = random). Seed is the one field with NO maker default:
  blank = omitted from the body (the manifest coerces a filled seed to a whole number, loud otherwise).
- `nano-banana.ts` — Nano Banana 2 / Pro (Google direct, provider `nano-banana`): ONE field,
  Thinking level (choice → `thinking_level`, options minimal/high, def `minimal` =
  Gemini 3.1 Flash Image's maker default; maker's "Controlling thinking levels" table).
  Pro is NOT in the maker's thinking table — the manifest must not send thinking_level to
  `gemini-3-pro-image` or to the Gemini 2.5 `freeTierFallback`. (Job 22, t_8ddb57e4: removed
  Search grounding — never wired, no search_suggestions display exists — and the two
  developer-only `info` notes that used to explain all this to the AD by mistake; the facts
  now live in code comments here and in the manifest.)
  (slider → resemblance, 0–1 step 0.05 def 0.6), Steps (slider → num_inference_steps, 4–50 step 1 def 18),
  Upscale factor (slider → upscale_factor, maker range 1–4 def 2).
- `fal-face-enhance.ts` — the pure face-retouch ENDPOINT (fal-ai/image-editing/face-enhancement):
  Prompt strength (slider → guidance_scale, maker range 0–20 step 0.5 def 3.5), Steps (slider →
  num_inference_steps, maker range 1–50 step 1 def 30). safety_tolerance ("1"–"6", def "2") and
  seed are handled by the manifest (see studio-bridge/manifests/fal-skin.ts), not the spec.
- `fal-seedream-edit.ts` — Seedream 4.0 Edit: Prompt rewrite (choice → enhance_prompt_mode,
  'fast'|'standard', def 'fast' = least rewriting — the maker enum has NO off value),
  Safety checker (onoff → enable_safety_checker, def true), Seed (text → seed, blank =
  random = OMITTED, whole number when filled).
- `fal-recraft-v4.ts` — Recraft V4 [pro] (via fal): Preferred colors (text, comma-separated
  hex list → `colors`), Background color (text hex → `background_color`), Safety checker
  (onoff → `enable_safety_checker`, def true). Blank colors/background_color are OMITTED
  from the wire (optional in the maker's schema); hex→{r,g,b} parsing lives in the manifest.
  No `style` field exists on V4.
- `fal-topaz-upscale.ts` — Topaz Generative Upscale: Model (choice of 9, def "Wonder 3");
  Face enhancement (onoff, def true), Face creativity (slider 0–1 step 0.05 def 0 —
  ON the min), Face strength (slider 0–1 def 0.8), Enhancement strength
  (choice low/medium/high def medium = auto per maker), Subject detection
  (choice All/Foreground/Background def All), Creativity (slider 1–6 def 3 = middle),
  Texture/Sharpen/Denoise (Redefine only), Detail (Recovery V2 only), Crop to fill
  (onoff def false). Defaults lacking on the maker page = documented midpoints,
  always sent; model-scoped fields separated by info rows.
- `fal-gpt-image.ts` — GPT-Image-2.6 Sunburst/Flare via fal: Quality (auto/low/medium/high/xhigh/max def high),
  Reasoning effort (low/medium/high def high), Background, Output format (png/jpeg/webp; gif/svg left off — not a still),
  Compression (text, blank = omitted), Safety checker (def true). From fal's openapi for all 4 endpoints. num_images
  not offered (one picture per run); size = the Picture size row, not a field.
- `index.ts` — `PICTURE_SPECS` + the functions everyone calls: `pictureSpec`,
  `pictureValuesToSend` (keyed by field key), `pictureApiFields` (keyed by `sendAs` — what a
  manifest puts in the request body), `pictureRefusal` (loud plain-words reason or null),
  `strengthToPos`/`posToStrength` (slider centered on the maker's default).

## To add a model
New spec file in this folder (fields from the MAKER's API page), then ONE import line +
ONE array entry in `index.ts`. Image tool rows, the AD list and the manifest pick it up
by themselves. `lib/picture-prompt-settings.ts` is a thin adapter over this folder —
update it only if a field doesn't fit the old Prompt-strength/rewrite view.

## Traps
- "Face Enhancement" = TWO different fal endpoints. The fal-face-enhance ENDPOINT
  (fal-ai/image-editing/face-enhancement) accepts NO prompt / creativity / resemblance — only
  guidance_scale (def 3.5, 0–20), num_inference_steps (def 30, 1–50), safety_tolerance, seed.
  The Face Enhancement finisher that DOES take them is Clarity Upscaler (fal-clarity-upscale).
  Take numbers from each endpoint's OWN maker page — never reuse one endpoint's defaults for
  the other's spec.
- Info fields are NEVER sent — they're read-only facts (`kind: 'info'`, no `sendAs`).
  They must be AD-facing facts (which model a setting applies to, prompt-rewrite behavior,
  etc) — NOT developer/implementation notes ("wiring must...", "do not wire X without...").
  A dev note in an `info` field shows up as a confusing row in the image editor panel
  (Job 22, t_8ddb57e4 — owner saw two of these on Nano Banana and asked "what is all this?").
  If a setting isn't safely wired yet (no UI for a maker requirement), don't show it at all —
  drop the field from the spec and explain why in a code comment, don't half-ship it as info.
- `PictureField` model-conditional visibility (Job 25): a field may carry `onlyModels: [modelId…]`
  and `showWhen(field, modelId)` (types.ts) decides if the image tool draws it. Thinking level =
  `onlyModels: ['gemini-3.1-flash-image']`, so Pro never shows it. PANEL-ONLY: what is SENT is still
  gated in the manifest by model id (nano-banana.ts thinking_level) — never rely on onlyModels for the wire.
- The image tool NEVER draws `kind: 'info'` (Job 25). Info = maker facts for developers only. A real
  user warning goes on the setting it explains as `hint: '…'` (≤ 8 words, plain), drawn under the row.
- Defaults come from the maker's API page ONLY — never invent a number; put the page in `source`.
- `pictureValuesToSend`/`pictureApiFields` return EVERY non-info field (choice or maker
  default) — never leave a value to the maker's hidden default on the wire.
- `pictureRefusal` returns null for empty/no values — it only judges values you pass it.
- Clarity's maker key is `upscale_factor` (range 1–4, def 2). Old saved options carry `scale`;
  the manifest reads `scale` only as a legacy alias — the wire NEVER carries `scale` (fal
  ignores unknown keys, so the factor silently stayed 2×).
- A slider whose maker default sits ON its min (Topaz Face creativity, def 0 on a 0–1
  range) has no left half: `strengthToPos` maps the collapsed side flat to 0 — never
  divide by `(def - min)` there. Double-click reset to `def` still works.
