# Reference — Provider prompt grammar (for the AD's prompt-organization)

> **What this is.** Source material for the **Assistant Director** — Story Town's own AI that helps the user shape
> a prompt. In our pipeline the **screenplay shot list + shot description is the SEED**; the AD's job is to grow
> that seed into a *model-ready* prompt using the grammar the generation models actually reward. This doc captures
> Google's Veo (Gemini API) prompting guidance so we have it handy when building the AD's prompt-shaping logic.
>
> **Source:** Google Gemini API — Video generation (Veo 3.1) docs, https://ai.google.dev/gemini-api/docs/video
> (captured 2026-06-22). Paraphrased; short quotes only. Re-verify against the live page before relying on exact
> parameter values — provider docs change. Related: `AI_ASSISTANT_ARCHITECTURE.md`, `AI_ASSISTANT_BEHAVIOR.md`,
> `NOTE_AD_SHOT_VS_PROMPT.md` (the shot is not the prompt), `DIRECTIVE_PROMPT_RECIPE.md`, `CINEMATOGRAPHY.md`.

---

## The AD's move: seed → model-ready prompt

The screenplay gives us a **shot description** (the seed: subject + action + intent). Models reward a *descriptive,
clause-tagged* prompt where each phrase maps to a named element. So the AD should expand the seed into one rich
sentence (or a few), layering the elements below, rather than passing the bare screenplay line through. Google's
own guidance: be descriptive not terse, use adjectives/adverbs, then **iterate** with "increasingly specific
details." Worked pattern from the docs: *"Close up shot (composition) of melting icicles (subject) on a frozen rock
wall (context) with cool blue tones (ambiance), zoomed in (camera motion)…"* — every clause is a labeled element.

## 1. Prompt anatomy (the elements the AD layers in)

- **Subject** — the person/object/scenery (the screenplay's WHO/WHAT). In our app this is where the Bible
  `@entity` resolves (identity + reference image).
- **Context** — background/environment (the screenplay's WHERE / scene heading).
- **Action** — what the subject does (the screenplay's verb): *walking, turning their head*.
- **Style** — film/creative direction: *sci-fi, horror, film noir, cartoon, cinematic, photorealistic*.
- **Camera position & motion** *(opt)* — *aerial view, eye-level, top-down, dolly shot, worm's eye*.
- **Composition** *(opt)* — framing: *wide shot, close-up, extreme close-up, single-shot, two-shot, POV*.
- **Focus & lens** *(opt)* — *shallow/deep/soft focus, macro lens, wide-angle lens, shallow depth of field*.
- **Ambiance** *(opt)* — how light/color set mood: *blue tones, warm tones, night*.

The AD should pull these from where they already live in Story Town: **subject/action** from the shot description,
**context** from the scene heading, **style/ambiance** from the project's look (Story Bible look-dev / visual
style), **composition/camera** from the shot's framing intent (and `CINEMATOGRAPHY.md` vocabulary).

## 2. Camera & cinematography vocabulary (drop-in words)

- Composition: *wide shot · close-up · extreme close-up · single-shot · two-shot · POV shot · low angle*.
- Angle/position: *aerial view · eye-level · top-down · worm's eye · low angle*.
- Movement: *dolly shot ("dollies in") · tracking drone view · pan ("slowly pans") · zoom in · smooth/cinematic moves*.
- Lens/optical: *shallow / deep / soft focus · macro lens · wide-angle lens · shallow depth of field*.
- Style: *cinematic · film noir · black and white · 3D cartoon render · hyperrealistic · photorealistic · surreal · whimsical*.
- Face detail tip: include the word **"portrait"** to enhance facial detail.
- Example phrasings to emulate: *"The camera dollies in, revealing the tension in his jaw"*; *"shallow depth of
  field… blurring the background"*; *"A POV shot from a vintage car driving in the rain."*

## 3. Audio & dialogue (Veo 3 native audio — always on)

Veo 3 / 3.1 generate a synchronized soundtrack from cues in the prompt (Veo 2 is silent). Three cue types:

- **Dialogue** — use quotes for speech. Speaker syntax from the docs: **`Speaker: (parenthetical action/tone) "quoted line."`**
  e.g. `Man: (Hand on his hunting knife) "That's no ordinary bear."`
- **Sound effects** — describe them: *tires screeching, engine roaring, snapping twigs, footsteps on damp earth*.
- **Ambient** — describe the soundscape: *"A faint, eerie hum resonates in the background."* (Music has no special
  syntax — write it as an ambient/SFX description.)
- Caveat: a voice can't be extended into a continued clip unless it's present in the **last 1 second** of the source.

For the AD: screenplay **dialogue lines** map straight to the `Speaker: "…"` form; action/parenthetical lines feed
SFX/ambient cues. This is a natural bridge from the script to a Veo-ready prompt.

## 4. Negative prompts

**Not documented on the Veo page** — there is no `negativePrompt` parameter for Veo here. (The "avoid 'no'/'don't'"
convention lives in Google's separate Imagen prompt-design guide.) **Do not assume a Veo negative-prompt field
exists.** In Story Town today our editor appends an "Avoid: …" clause to the prompt text as a portable approximation
(works on any engine); keep doing that rather than relying on a provider negative field.

## 5. Parameters (what the AD/UI sets, not the prompt text)

- **`aspectRatio`** — `"16:9"` (default) or `"9:16"`. (We drive this from the project aspect selector.)
- **`resolution`** — `"720p"` (default), `"1080p"`, `"4k"`. 1080p/4k require an **8-second** duration; **extension is
  720p-only**; 4k = higher latency + cost. (We drive this from the shared output-target store / resolution floor.)
- **`durationSeconds`** — Veo 3.x: `"4"|"6"|"8"`; Veo 2: `"5"|"6"|"8"`. Must be `"8"` for 1080p/4k, reference images, or extension.
- **`personGeneration`** — `"allow_all" | "allow_adult" | "dont_allow"`, constrained by mode/region (text-to-video is
  more permissive than image-to-video/reference modes; EU/UK/CH/MENA are restricted).
- **`image`** (image-to-video first frame), **`lastFrame`** (interpolation; needs `image`), **`referenceImages`**
  (up to 3 asset images of one character/product — *"Veo preserves the subject's appearance"*; Veo 3.1/3.1-Fast
  only), **`video`** (extend a prior clip; Veo 3.1 non-Lite), **`seed`** (Veo 3; "slightly improves" determinism, no guarantee).
- **Model codes:** `veo-3.1-generate-preview`, `veo-3.1-fast-generate-preview`, `veo-3.1-lite-generate-preview`,
  `veo-3.0-generate-001`, `veo-3.0-fast-generate-001`, `veo-2.0-generate-001`.
- Output: 24fps, 1 video/request (Veo 2: 1–2), ~1,024-token prompt limit, SynthID watermark, server-retained 2 days.

## 6. Do's & don'ts (for the AD's prompt shaping)

- **Do** be descriptive and specific; layer adjectives/adverbs; use the camera/lens/composition vocabulary above.
- **Do** start from the core idea (the screenplay seed) and refine in passes.
- **Do** add `portrait` when faces matter; tag clauses to elements (Subject/Action/Composition/Ambiance).
- **Don't** ship the bare screenplay line as the prompt — expand it.
- **Don't** assume a Veo negative-prompt field; use an "Avoid:" clause instead.

## 7. Image / reference prompting (incidental on this page)

The Veo page doesn't document Imagen rules, but its input images (made by Gemini's image model, "Nano Banana") show
good still-prompt patterns worth borrowing: lead with quality/medium (*"hyperrealistic macro photo…"*,
*"high quality photorealistic front image…"*), state subject + scene + lighting + style, and for a clean reference
use a *"plain product background."* For first/last-frame control, the supplied image becomes the literal first/last
frame — precise composition control over how a shot begins and ends (maps to our Muybridge keyframe ports).
