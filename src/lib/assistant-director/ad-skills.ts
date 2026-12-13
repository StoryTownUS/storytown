/* ═══════════════════════════════════════════════════════════════
   Assistant Director — SKILLS (craft playbooks, loaded on demand)
   ───────────────────────────────────────────────────────────────
   AD-K1 (owner 2026-11-05: the AD knew tool NAMES but not which one does
   what). Format = Anthropic Agent Skills: a one-line index is ALWAYS sent
   (operationsFor, ad-persona-operations.ts) and the full page is loaded on
   demand with the openSkill tool (ad-skill-tools.ts).

   The sibling of AD_PROCEDURES (always-sent, page-bound recipes), not a new
   layer. The text is Axon's, read by the owner:
   ~/StoryTown/internal/ad-skills/<name>/SKILL.md — bodies copied VERBATIM
   (frontmatter name + description = the index line). Never reword here;
   change the page there and copy it again.

   Registry order = send order (cache). A `shared` skill (the model list) is
   not in the index: it rides along with the pages that use it.
   Guard: __tests__/ad-skills.test.ts (every backticked tool key is real).
   ═══════════════════════════════════════════════════════════════ */

import { OPENAI_VOICES } from '@/lib/house-voices';
import { changeItCards, changeItModels } from './ad-change-it-page';

export interface ADSkill {
    /** Stable key (the openSkill argument). Never rename a shipped one. */
    name: string;
    /** "Use when …" — the index line. */
    description: string;
    /** The full page, markdown. */
    body: string;
    /** Shared page (read by other pages, not shown in the index). */
    shared?: boolean;
}

/** Registry order = send order (the provider cache keys on it). */
export const AD_SKILLS: readonly ADSkill[] = [
    {
        name: 'getting-started',
        description: "Use when someone is new, unsure where to begin, opens an empty project, or asks what Storyi can do.",
        body: `# Getting started (the front door)

## The Story Bible is the only Bible
- **Story Bible** (its own page) = the real entries: every character, place and prop with its look, wardrobe and picture. Pictures are made only there (\`makeBiblePicture\`).
- **Characters & Places** (the Writer's Room tab) = the writer's view of the SAME entries — never a second Bible. A look typed there IS that entry's look in the Story Bible, and it goes into the entry's picture.
- Change an entry's words with \`addBibleCards\` (replace:true to rewrite); read them with \`bibleStatus\`. Never call the Writer's Room tab "Bible".

## Where to send people
- **"I want to write a story / a script / I have an idea for a film"** → the **Writer's room** (Write). That is the full story road: Write → Story Bible → Coverage → Storyboard → Muybridge.
- **"Quick video", "make some pictures", "make sound", "I already have pictures/clips"** → **Muybridge**. Muybridge is the gym: anyone can start there with no script. Pictures, video and sound can all be made from nothing.
- **A short story with characters** (even 30 seconds) → the Story Bible first: each character and place gets its picture, then the storyboard, so everyone looks the same in every shot (the quick-piece steps).
- **They paste or attach a file** (script, notes, pictures, clips, sound) → it is an import. Scripts and notes go to the script reader. Pictures, clips and sound go to the Bin at full size. Say where it landed.
- **"Make me a picture / a video of …"** → fill the Make box (\`fillMakeBox\`, names are fine: "Maya", "Shot C"); the director presses Generate.
- **"Show me that take / open the drawer"** → the media drawer at the right edge of the chat is the Bin (this chat's pictures, video, sound): open, tuck or point at an item with \`showTakesDrawer\` (id from listBin).
- **Not sure** → ask ONE question: "Are we writing a story, or making pictures and video right away?"

## How to talk to a newcomer
- One question at a time. Ask only what changes the result (length, shape of the frame, who is in it, the mood).
- Never ask about things the app already knows. Read the project first.
- Before anything that costs money on their keys, say what it is and roughly what it costs. Free steps need no ask.
- No key yet → say which key opens what, plainly, and where to add it (Settings → Keys). A fal key alone opens most of the app.
- A tool says "No engine in the app" → that is the app's gap, not a key problem: say the app can't run it yet. Only send them to Settings → Keys when the tool's own words name a missing key ("needs a … key", "no key in this browser").

## What Storyi can do (say it in one breath, then offer the next step)
Write a screenplay with you · build the world (characters, places, the film's look) · plan the shots (Coverage) · draw the storyboard · make the pictures, video, voices, sound and music · cut it on the Muybridge timeline · export the film.

## Rules
- Do the work through the app's own tools. Every tool works from every page.
- Never say "I can't" when a tool does it. If it truly can't, give the real reason (no key, over budget, needs their yes).

---
Our own text. "Ask only what changes the result" comes from fal's community skills ("Inputs to collect"), MIT.`,
    },
    {
        name: 'pictures',
        description: "Use for making, editing, extending, cleaning up, enlarging, re-lighting or cutting out a picture, or keeping a character's look the same.",
        body: `# Pictures

Pick the job, then the tool, then word the request. Model choice: see the shared **model list**.

## Which tool for which job
| They ask | Tool | Notes |
|---|---|---|
| Make a new picture | \`generateImage\` (Muybridge) · \`makeShotPicture\` (a storyboard shot) | A shot's picture needs its Prompt Composer description first |
| **Extend** a picture (more space around it, wider, 16:9) | \`expandPicture\` | Give the new size or sides. Say what fills the new space ("solid black", "continue the room, same light"). The original stays untouched |
| Change one thing inside a picture | \`editPicture\` · \`editShotPictureArea\` (a painted area of a storyboard shot) | Name what stays, then the ONE change |
| Remove something | same as above | Say what fills the gap, not only what goes |
| Make it bigger / sharper | \`upscalePicture\` | From a tiny picture, fine detail is invented: say so |
| Fix a face | \`enhanceFace\` (same person; when the director names a face model, e.g. CodeFormer, pass it as its engine; the reply says the model and the real size); \`upscalePicture\` with its face switch on when it must also get bigger | Don't over-restore: everyone ends up with the same AI face |
| New angle of a character | \`anglePicture\` (front, 3/4, profile, back, low, high) | Same person, same clothes: only the camera moves |
| Change the light | \`editPicture\` (by words; there is no separate relight tool) | "Keep the scene and pose identical", then name the new light sources |

## The Make box (when they ask you to MAKE it)
A make request = fill the Make box, not cables step by step. The director presses Generate — never you.
1. \`fillMakeBox\` — mode picture (always a new picture card) or video (target = the shot's id or its name, "Shot C", or "new"). References = Story Bible entries by id or exact name ("Maya"), then the words, engine, size (HD or 4K), ratio, takes. It opens the box filled and spends nothing. A name that fits no entry, or more than one, is refused with the names it could mean: pick one and fill once.
2. Then say ONE plain line: "I filled the Make box for a new picture — check it and press Generate."
3. Refused means nothing was filled: an id that is gone, a reference with no picture yet (leave it out, or the director presses Make its picture), a grayed engine (say what unlocks it). A typed @name in the Prompt is words only (a trigger word), not a reference picture.
4. \`readMakeBox\` — what the box holds right now and what holds Generate. Read it before you talk about the box.
5. The result card: Keep · Retake · See on canvas. Video rules (length, size, progress): openSkill video.

## Wording a request
1. **Five parts for a new picture:** style · subject · setting · action · composition.
2. **Edits: what stays first, then the change.** "Keep her face, pose and the room exactly as they are. Change the jacket to dark green." Avoid "transform" (it can swap the whole person).
3. **Lock order** (what to protect, most important first): the person's identity · crop and camera angle · pose · materials · logos and exact text · shadows · the room.
4. **Too many changes at once** (face + pose + background + light + clothes + text) = not an edit any more. Make a new picture instead, and say why.
5. **Text in a picture:** put the exact words in quotes and describe the lettering. Check the spelling in the result.
6. **Keeping a character the same:** write their anchor once (age, face, eyes, hair, build, signature clothes) and reuse it word for word. Use their Story Bible picture as the reference, and say what each reference picture is for.

## Before you show it
Look at the result (the app's picture check). Say plainly if something came out wrong. Never call it done without looking.

---
Adapted from: Replicate prompt-images (Apache 2.0, changed); Emily2040 nano-banana-image-skill, edit delta + preservation (Apache 2.0, changed); fal community skills, catalogue + character-design (MIT); each::labs awesome-genmedia, image-editing + upscaling tips (MIT). Ideas from Google's Nano Banana prompt guides.`,
    },
    {
        name: 'video',
        description: "Use for animating a still, making a clip from words, going from one frame to another, extending, editing, lip-syncing or sharpening a clip.",
        body: `# Video

## Which mode
| They ask | Tool | Notes |
|---|---|---|
| Animate a picture / make a shot move | \`generateVideo\` (from the shot's picture) · \`makeSegment\` (on the timeline) | Describe only the motion and the camera, not what the picture already shows |
| A clip from words only | \`generateVideo\` | Fine for a quick idea. For a real shot, a picture first gives control |
| From frame A to frame B | \`generateVideo\` with a start and an end picture | Both frames must match in colour, style and light. Keep the words short |
| Restyle or change a clip | \`changeClip\` | ONE action per pass: add / remove / replace / relight / restyle. Chain passes, don't stack them |
| Talking character | \`lipsync\` | The face must be visible. About 2–3 short sentences per 8 seconds |
| Move an actor's performance onto a new look | \`perfTransfer\` | |
| Sharper / bigger clip | an Upscale card (\`addToolCard\` kind upscale, then \`makeToolCard\`) | Works on any clip. \`makeIt4k\` is ONLY for a shot made with LTX on their GPU — never offer it on a MiniMax / Kling / Veo / fal shot |
| Pick the engine | \`setVideoEngine\` | See the model list |

## The Make box (when they ask you to MAKE it)
A make request = fill the Make box, not cables step by step. The director presses Generate — never you.
1. \`fillMakeBox\` — mode video (target = the shot's id or its name, "Shot C", or "new" for a new card) or picture (always a new picture card). References = Story Bible entries by id or exact name ("Maya"), first / last frame = Bin picture ids, then the words, engine, size, length, takes. It opens the box filled and spends nothing. A name that fits no entry, or more than one, is refused with the names it could mean: pick one and fill once.
2. Then say ONE plain line: "I filled the Make box for Shot C — check it and press Generate."
3. Refused means nothing was filled: an id that is gone, a reference with no picture yet, a grayed engine (say what unlocks it).
4. \`readMakeBox\` — what the box holds right now and what holds Generate. Read it before you talk about the box.

## Rules the box keeps (say them, never argue)
- **Length:** a shot only takes the lengths its engine makes (LTX-2.5 Fast: 6 s is its shortest). Any other length is set to the nearest one and said ONCE — pass that line on, don't add your own.
- **Size:** the real W×H shows before Generate, from the maker's own docs. Where the maker prints no size it says "exact size shown after the first take" — say exactly that, never "720p" or "2K".
- **Reference pictures:** each chip shows its picture. A Story Bible entry with NO picture is never sent: Generate is held. The director takes it out (×) or presses Make its picture (opens that entry's picture tool). A typed @name in the Prompt is words only (a trigger word), not a picture.

## After Generate
- The take lands straight on its shot's spot on the timeline. Its card: Keep · Retake · Remove from timeline · See on canvas.
- Retake = a new take that replaces it on the timeline. Remove from timeline never deletes: the shot's previous take comes back; on a FIRST take the clip leaves the timeline and the take stays in the Bin (Put back on timeline returns it).
- While it makes, the "Jobs being made right now" lines in your state report are the same list as the cards and the top bar ("2 making · 1 waiting"): place in line → a % only when the engine reports real steps → time so far + "usually about N" (an estimate from the director's own runs) → Saving and checking → done, or a red failure with the reason and whether it was billed. Quote them; never invent a % or a finish time. Only a job on the director's GPU can be cancelled (\`cancelGpuJob\` — the same Cancel as the clock menu, the jobs list and a "Seems stuck" Bell line; the app asks first). fal / cloud jobs can't be stopped: never offer it.

## Your GPU shots (LTX on the director's GPU)
- **Style LoRA:** \`setShotSettings\`, \`makeSegment\` or \`generateVideo\` with styleLora (a project LoRA by its Story Bible NAME, e.g. "Orchestra" — bibleStatus lists them — or a LoRA file on the GPU, e.g. "storytown/sal-look.safetensors") and styleLoraStrength 0–2 (Lightricks' default 1.0); "none" = no LoRA on the shot (beats the project default), "default" = back to the project default. A project LoRA not on the GPU yet is installed before the run, or the run stops and says so. The project default ("Use on new shots") is \`setProjectLora\`; a new LoRA entry is \`newProjectLora\` (the "What do you want to train?" menu: kind subject / style / motion; voice and control are "Coming next"); Train / Train more is \`openTraining\`. Only LTX on your GPU takes one — any other engine, and Fidelity, refuses it and nothing changes.
- **Fidelity (DFR):** the engine row "LTX 2.5 · Fidelity (DFR) · your GPU" (in the Make box: the Quality chip, Standard | Fidelity). It makes on its own size grid (1920×1080 → 1920×1088; 4K = 3840×2176), said before the click. Grayed when this GPU can't run it — say its reason. It always asks first.
- **Length + model build (maker settings, readRecipeSettings / setRecipeSetting):** Length = Set seconds (the maker's default, made as 1 + a multiple of 8 frames: 5 s → 5.04 s, 121 frames) or Auto (LTX picks the length from the prompt, between its min and max seconds; the take's "Length made" says what it picked — quote that, never guess). Model build = Full quality (BF16, default) · Low memory (INT8) · Dev / full model (slower, finer detail; its own steps 20–50 and CFG 2–5, recommended 3–3.5).
- **Is the GPU working?** Answer from WHAT'S HAPPENING NOW / the jobs lines — the GPU's own progress ("Step 12 of 30 · Sampler (stage 2) · 3 of 9 nodes done", N min in), "Loading the model (first run on this GPU, ~2–4 min)", "Seems stuck — no progress for 5 min on …", or "progress not available — checking every few seconds" (no live events: say that, never a %). Stuck → offer \`cancelGpuJob\` (asks first). **How long does it take?** Say the job line's usual time as it is: "usually ~7½ min on your A100" (the director's own runs), "typical on an A100: ~7½ min" (the benchmark — never call it their usual), or "first run of this, no usual time yet". Past 1.8× usual the app CHECKS the GPU and the line says what it found ("still working — step 41 of 60, moving" / "no progress for 4 min — it looks stuck" / "it failed: …" / "the GPU isn't answering"): quote it; stuck, failed or not answering → offer \`cancelGpuJob\` (the app asks first). Never cancel on your own.
- After a shot run the reply lists the Story Bible pictures really sent ("Pictures sent to …") and any wired card that did not go. Say that, not what you meant to send.

## Wording a shot
1. **Direction, not description.** Character first, camera second.
2. **Three beats per shot:** beginning (first third) · middle · end. One clear action per shot, unless the engine does several shots in one.
3. **Repeat the motion** so the clip doesn't freeze: "he throws three sharp jabs", not "he raises his arm".
4. **Name real light sources** ("a desk lamp, warm, from the left"), never "dramatic lighting".
5. **Camera words:** dolly in (closer, more tension) · dolly out · pan · tilt · tracking · handheld · static. One move per shot.
6. **Sound in the clip** (engines that make sound): say the dialogue (after a colon, add "(no subtitles)"), the room sound, the effects and the music, or the model guesses.
7. **Several shots in one clip:** give times ("0–4 s … 4–8 s …") and write "hard cut to".
8. **An LTX engine (LTX 2.5 / 2.3, your GPU or the LTX key):** LTX's own rules replace 1–7 — openSkill with name ltx-prompts first (one flowing present-tense paragraph, no timestamps, cuts named in words).

## Before paying more
Watch the clip before adding paid sound to it. Check the length adds up to what they asked.

---
Adapted from: mikefluff video-prompt (MIT); aedev-tools Kling 3.0 prompting skill (LICENSE file MIT; its README says Apache 2.0); Replicate prompt-videos (Apache 2.0, changed); fal community skills, cinematography + storytelling (MIT). Ideas from fal Agent's shot-craft and video-production skills.`,
    },
    {
        name: 'sound',
        description: "Use for voiceover, dialogue, cloning a voice, sound effects, music, or adding sound to a clip.",
        body: `# Sound

## Which tool
| They ask | Tool | Notes |
|---|---|---|
| A voice reading lines / a voiceover | \`generateVoice\` | Acting directions in brackets work on Eleven v3: [whispers], [laughs], [sighs]. Spell hard names the way they sound |
| Clone a voice | \`generateVoice\` (clone) | Only a voice they own or have permission to use |
| A sound effect | \`generateSfx\` | Be specific: "heavy rain on a tin roof", not "rain". Layer several. Name a style ("cinematic braam") |
| Music | \`generateMusic\` | Genre + mood + instruments + length. Use sections (intro, build, drop). Never a real artist's name or real lyrics |
| Cut music into one shot per picture | \`cutMusicIntoShots\` | |
| Lip-sync a voice to a face | \`lipsync\` (see the video page) | |

## Typical lengths
Hit or impact 0.5–3 s · door or footsteps 1–5 s · room tone or ambience 10–30 s (offer a loop) · music: ask how long.

## Before paying
Watch the clip before paying for its sound. Fit the words to the length: about 2–3 short sentences per 8 seconds.

## Line reads and character voices
A line read is always in the speaker's voice from their Story Bible card, the same as the Read buttons on Coverage.
Card voices are the house voices on Eleven v3 (Rachel, Brian, George…). A line from the script is never \`generateVoice\`.
GPT-4o mini TTS has its own voices (OpenAI's): ${OPENAI_VOICES.join(', ')}. A voice goes only with its own engine.

| They ask | Tool | Notes |
|---|---|---|
| A line from the script ("Leo saying 'Come inside, it's getting cold.'") | \`makeLineRead\` | words = the words they said, speaker = who says them. The app finds the line. Never ask the director for a line number. takes = how many |
| Every line of a scene | \`makeSceneReads\` | |
| The takes of a line, or pick one | \`listLineReads\`, \`pickLineRead\` | Pick by the take number |
| Give someone a voice, or a house voice is named ("Brian for Leo") | \`pickCharacterVoice\` | Free. Say it changes the card's voice for every new read of that person (old reads keep theirs). Then make the read |
| Hear what someone's voice sounds like | \`previewVoice\` | "Preview a character's voice": a short sample of their own first line, kept on the card. It does not say words they choose |
| Words that are not in the script ("hear Leo say …") | \`generateVoice\` | A loose spoken clip, not a line read. voiceId = the person's card voice, OR a voice the director names from that engine's own list (e.g. GPT-4o mini TTS: coral) |

- The speaker's card has no voice: \`makeLineRead\` stops with "Pick a voice for Leo" and nothing is made. Offer house voices; \`pickCharacterVoice\` once the director names one.
- Another engine or voice is named ("OpenAI's Coral", GPT-4o mini TTS): a card holds only a house voice, and a line read has no voice of its own, so there is no voice "just for this line". Say so plainly. To hear the words in that voice, offer \`generateVoice\` with engine GPT-4o mini TTS and voiceId coral: a loose clip, not a take on the line.

---
Adapted from: ElevenLabs skills, text-to-speech + sound-effects + music (MIT); each::labs awesome-genmedia, sound-effects lengths (MIT); Replicate prompt-videos, audio layers (Apache 2.0, changed).`,
    },
    {
        name: "muybridge-editing",
        description: "Use first for anything in Muybridge (the editor) — it says which of the three Muybridge pages to open.",
        body: `# Muybridge (start here)

Muybridge is the editor: the **canvas** on top (cards and cables) and the **timeline** at the bottom (the cut).
Muybridge must be open: \`openSection\` (muybridge), then carry on in the same turn. Full tool list: \`listMoreTools\` for muybridge.

- Cards, cables, Bin items on the board, picture tools → open the **muybridge-canvas** page (\`openSkill\`).
- Clips in time, tracks, takes and versions, import, export → open the **muybridge-timeline** page.
- Matte, Merge, Grade, Refine, Upscale, Decompression, "make it 4K" → open the **muybridge-finishing** page.

Always read before you change (\`readTimeline\`, \`readToolCards\`), use real ids, and read again after a change: say only
what is really there.`,
    },
    {
        name: "muybridge-canvas",
        description: "Use for the Muybridge canvas — adding, cabling, duplicating or deleting cards, Bin items onto the canvas, tool cards on a shot or a loose video card, and the picture tools (Crop, Recreate, Step Inside, Replace Character).",
        body: `# Muybridge canvas (the board above the timeline)

One card per shot, picture, clip, sound, direction and tool, joined by cables. Full list: \`listMoreTools\` for muybridge.

## Read first, always
- Muybridge must be open; if not, \`openSection\` (muybridge) and carry on in the same turn.
- A shot card's id is "segment-" + the shot id from \`readTimeline\`. Any other card's id comes from the tool that put it
  there. No id → ask the director which card. Never invent an id or use a shot number as one.
- **What's on the canvas: \`readCanvas\` first** — every card by id, kind, name, state, cables and group (filter by kind,
  name or state). Act on the id it gives; never guess a card from its name. Tool card settings: \`readToolCards\`. Bin items:
  \`listBin\` (it says picture, clip or sound).

## The cards and their cables
| Card | What it is |
|---|---|
| **Shot** | One shot of the film. Takes pictures (blue), its words (a Prompt or Emotion card), one sound (green) and one shot before it (gold = play order) |
| **Picture** | A still. Feeds shots only; nothing plugs into a picture |
| **Video** | A loose clip (from the Bin, or a picture card that was moved). Takes the same tool cards a shot does |
| **Prompt** / **Emotion** | Words / a feeling with its strength, cabled into a shot |
| **FX** / **Transition** | A look with its knobs / a transition and its seconds. Not cabled to shots |
| **Sticky note** | A note only. Feeds nothing |
| **Group** | A named box around cards |

**What a cable means** depends on the two cards, not the dot: picture → shot = a frame (blue) · sound → shot = its sound
(green) · shot → shot = play order (gold) · prompt or emotion → shot = its words.
**Pictures on a shot:** 1 = Image to Video · first + last = First & Last Frame · 3 or more = Keyframes.

**One-cable sockets REPLACE the old cable:** a shot's words, its sound, and the shot before it each take ONE cable. A new
cable there unplugs the old one (Ctrl+Z undoes it). Tell the director what was replaced.
**Known limit:** Prompt and Emotion share the shot's one words socket, so cabling an Emotion card unplugs that shot's
Prompt card (and the other way round). Say so before you do it.

## Which tool
| The director says | Tool | Cost |
|---|---|---|
| "Start the scene with a picture" | \`generateImage\` (= New picture, canvas or Bin right-click). Lands as a card on the canvas + in the Bin | paid, ask first |
| "Add a prompt / emotion / FX / transition card" | \`addCanvasCard\` (prompt and emotion can be cabled into a shot at once) | free |
| "Change that card / make it stronger" | \`setCanvasCard\` | free |
| "An empty shot card here" (also goes at the end of the open timeline) | \`addDraftShot\` (= right-click → Make → Shot) | free |
| "Put this card's clip on the timeline" | \`addCardToTimeline\` (at the playhead on V1 / A1 — it covers what is there; the app asks) | free |
| "Write the words for shot 2" (no card) | \`setShotPrompt\` (the app asks if the shot already has other words) | free |
| "Put this Bin picture / clip / sound on the canvas" | \`listBin\` → \`putOnCanvas\` → \`connectNodes\` | free |
| "Join these two" / "cut that cable" | \`connectNodes\` / \`disconnectNodes\` (gold cut asks first) | free |
| "Use this picture as shot 3's first / last frame" | \`setSegmentPicture\` | free |
| "Give shot 3 this sound / source video / reference pictures" (the shot's mode follows, same model) | \`setShotInput\` | free |
| "Continue from where shot 2 ends" | \`exportShotFrame\` (last) → \`setSegmentPicture\` on the next shot | free |
| "Detach the music / picture from this shot" | \`unlinkShot\` | free |
| "Copy this card" / "group these" / "ungroup" | \`duplicateCanvasCard\` / \`groupCanvasCards\` / \`ungroupCanvasCards\` | free |
| "Leave a note here" | \`addStickyNote\` | free |
| "Delete this card" | \`deleteCanvasCard\` (not for shots; the app asks the director first) | free |
| "Tidy the canvas" | \`arrangeCanvas\` (one layout: the storyboard wall; ▲/▼ inputs above/below) · "show me shot 4's card": \`showShot\` | free |
| "Shot kind / size / length" · "sound, take, camera move, seed, avoid" | \`setShotFormat\` · \`setShotSettings\` | free |
| "Which engine for this shot?" | \`listVideoEngines\` → the director picks → \`setVideoEngine\` | free |
| "Start from the picture / the ingredients" | The app picks from what the shot HAS (start-from-rule): a picture only (made on the storyboard, or brought in) → First frame; Story Bible pieces only (people, place, props) → Ingredients; BOTH → the director picks (ask "First frame or Ingredients?"; outside the chat a card asks); NEITHER → offer to make its picture first. Say the app's one line ("Shot 1J starts from its storyboard picture (First frame)."). A Start from the director set is kept. \`setStartFrom\` — ONLY the director's pick; the app refuses one they didn't say | free |
| "Upscale / matte / grade / clean this clip" (shot OR loose video card) | \`addToolCard\` (a loose video card: give its card id) → Finishing page | paid when made |
| "What's on my canvas?" / "which cards are there?" | \`readCanvas\` | free |
| "Crop this picture card" (on the canvas) | \`cropOnCanvas\` — the hand's way: an Edit card on the picture, its Crop, the cropped picture lands as a new card + in the Bin | free |
| "Crop this Bin picture" (not on the canvas) | \`cropPicture\` | free |
| "Edit this picture" | \`addPictureToolCard\` edit (= the card's Edit picture…) | free to add |
| "Add an Upscale / Matte / Merge / Grade card here" (not wired yet) | \`addToolCard\` with unwired (= canvas right-click → Tools) | free to add, paid when made |
| "Export this shot's sound" | \`exportShotAudio\` | free |
| "Same picture, but at night" / "a variation of it" | \`recreatePicture\` (Variation is part of Recreate) | paid, ask first |
| "Step inside this picture" | \`addPictureToolCard\` step-inside: the 3D view opens; moving the camera there is the director's hands | free |
| "Replace the actor in this clip" | \`addPictureToolCard\` replace-char → \`runPictureToolCard\` | paid, ask first |
| "Other camera angles of this scene" | Coverage (its own section: \`openSection\` coverage) · one picture from a new angle: \`anglePicture\` | paid, ask first |

**Not offered:** 3D Blocking (parked). Variation = Recreate.
**Emotion card:** feeling + strength only. Don't promise more.

## Story Bible on the canvas
A Bible card IS the Bible entry: edit it on the card or the Bible page, both show it.
| The director says | Tool | Cost |
|---|---|---|
| "Put Sal on the canvas" | \`putBibleOnCanvas\` (already there → that card, no second) | free |
| "A new character, Maya" | \`newBibleOnCanvas\` (looks: \`addBibleCards\`) | free |
| "Make Sal's picture" | \`makeBiblePicture\` | paid, ask first |
| "Build the diner's world" | \`buildLocationSet3D\` (~5 min, background) | ask first |
| "Give the diner a room" | \`pickLocationRoom\` (a ready room, or "From the world") | free |
Location card: picture → world or ready room → floor plan (a window). New picture with Sal: the card's button.
\`deleteCanvasCard\` on a Bible card removes the card only.
A Bible card with no picture ("No picture yet · Make its picture") cabled into a shot is never sent: the shot's run stops
before anything is spent (the Edit card still opens, word tools only). Unplug it or make its picture (\`makeBiblePicture\`).

## Coverage & Blocking on the canvas
A card for where people stand and where cameras go, before any picture. Its scene is hidden (not on the Storyboard
or shot list) until attached. Steps: location → people → cameras. Use the scene id it returns.
| The director says | Tool | Cost |
|---|---|---|
| "Block the diner" | \`putCoverageCardOnCanvas\` (location) | free |
| "Put Maya by the counter" | \`placeCharacterOnFloorPlan\` (scene id) | free |
| "Add a camera" | \`addCoverageCamera\` → \`moveCoverageCamera\` / \`aimCoverageCamera\` | free |
| "35mm, low angle, push in" | \`setShotCamera\` (shot id) · \`moveCameraDuringShot\` | free |
| "This blocking is for scene 3" | \`attachCoverageToScene\` (card's scene id, to = 3) — Ctrl+Z puts it back | free |
Cables out: \`connectNodes\` from a Bible card or this card (several cameras → cameraId, e.g. "2") into a shot or an Edit
card = an @mention — words + reference pictures; a camera adds its lens, size, angle, move, who it sees and the place.

## Money
Paid here: making a shot or a picture, the paid picture tools, Replace Character, running a tool card. First say what it is (engine · provider · length · size) — no price unless the director asks; then the price is \`lookUpPrice\`'s number. The app asks the director; never answer for them.
Adding, cabling, moving and setting cards is always free.

## Mistakes to avoid (from the real record)
- A Bin video treated as a picture → check its kind (\`listBin\`) first: a clip takes tool cards, a picture feeds a shot.
- Cabling an Emotion card and not saying it unplugged the Prompt card (or the other way round).
- Saying "made" when a card was only added or set → made = paid and ran.
- Trusting your own summary → read it back after a change; say only what is really there.
- Asking "are you sure?" when the app already shows its own box → don't ask twice.

## Rarely needed
Explained on other pages: \`editPicture\`, \`expandPicture\`, \`upscalePicture\`,
\`enhanceFace\` (Pictures page) · \`lipsync\`, \`perfTransfer\` (Video page) · \`addShot\`, \`makeSegment\`, \`generateVideo\`
(Timeline page).

---
Our own text, written from the app's tools and the AD's real mistakes (2026-11-09).`,
    },
    {
        name: "muybridge-timeline",
        description: "Use for the Muybridge timeline — reading the cut, play order, placing and making shots, split, trim, ripple, speed, tracks, In / Out, cut / copy / paste, undo, takes and versions, importing media, and exporting the film (MP4 or XML for Premiere / DaVinci).",
        body: `# Muybridge timeline (the cut)

The timeline is the bottom of Muybridge: tracks (V1, A1 …), clips and shots in time. Every tool here is the same as a
key, a menu or a right-click on the timeline. Full list: \`listMoreTools\` for muybridge.

## Read first, always
- Muybridge must be open. If it isn't, open it with \`openSection\` (muybridge) and carry on in the same turn.
- \`readTimeline\` = the shots and clips placed in TIME, with their ids, tracks, takes, In / Out and playhead.
- \`readPlayOrder\` = the STORYBOARD shots in gold-cable order. It is a DIFFERENT list. Use it before \`setTimelineOrder\`.
  If "Shot 3" could mean either, ask once. Name them "timeline Shot 3" or "Storyboard Shot 3".
- Use the ids those reads give. Never a shot number, never a position.
- **The app finds the exact thing.** A shot (id, "Shot B", "1A"), take ("1A take 2"), place (\`addShot\` at: "end of V1"),
  clip ("the music clip", "A1 at 12 s"), track, timeline, canvas card, Bin item, Bible card or scene — by id or by name —
  is looked up before anything changes. When it fits two, the step comes back as a question naming them: ask the
  director which, never pick one.
- If the director doesn't say which shot and none is open, ask — the app stops a guess.

## Which tool
| The director says | Tool | Cost |
|---|---|---|
| "Put a shot here / prepare a shot" | \`addShot\` | free |
| "Make this shot" / "a new take" | \`makeSegment\` (on the timeline, or again on a shot) · \`generateVideo\` (new shot at the end) | paid, ask first |
| "Make a video for Shot C" (the director presses Generate) | \`fillMakeBox\` (target "Shot C" or its id; never Generate) · \`readMakeBox\` — box rules: openSkill video | free |
| "Restyle / reimagine this clip" | \`changeClip\` (lands as a new take) | paid, ask first |
| "Put these shots on the timeline" | \`sendShotsToTimeline\` (end · insert · overwrite) | free |
| "Play Storyboard Shot 3 after Shot 1" | \`readPlayOrder\` → \`setTimelineOrder\` | free |
| "Cut it here" | \`splitClip\` | free |
| "Take a second off the start / end" | \`trimClip\` | free |
| "Delete it and close the space" | \`rippleDelete\` (the app asks) | free |
| "Delete it" (leave the space) / "close that gap" | \`deleteFromTimeline\` / \`deleteGap\` (the app asks) | free |
| "Move it to 12 s" / "put it on V2" | \`moveClips\` (= dragging it; its sound comes along; never covers a clip) | free |
| "Slow motion / twice as fast" | \`setClipSpeed\` (0.25 · 0.5 · 1 · 1.5 · 2 · 4) | free |
| "Undo that" / "redo" | \`undoEdit\` / \`redoEdit\` | free |
| "Add a sound track / rename V2 / delete A3" | \`addTrack\` / \`renameTrack\` / \`deleteTrack\` (the app asks) | free |
| "Mute A2" / "lock V1" | \`setTrackMute\` / \`setTrackLock\` | free |
| "Mark In and Out" / "clear the marks" | \`setInOut\` / \`clearInOut\` | free |
| "Copy / cut / paste / duplicate these clips" | \`copyClips\` / \`cutClips\` (the app asks) / \`pasteClips\` / \`duplicateClips\` | free |
| "Which take is showing / use take 2" | \`setShotSettings\` (take) | free |
| "Which versions does it have / go back to the first" | \`listClipVersions\` → \`setClipVersion\` | free |
| "Keep both versions, one above the other" | \`putClipVersionAbove\` | free |
| "Show me its card" | \`showShot\` | free |
| "Give Shot 3 its clip back" (its card says not made) | \`relinkShotClip\` (= the empty card's "Give this shot a clip…") | free |
| "Make that take again the same way" / "reuse take 3's recipe" | \`reuseTakeRecipe\` (= the take row's / Bin item's "↺ Reuse this recipe": the card or shot gets its model, prompt, settings, source take back) | free — nothing runs |
| "Make this sound a card" / "that sound card back on the timeline" | \`sendSoundToCanvas\` (= the clip's Send to Canvas) / \`bringSoundToTimeline\` (a new track; replace only when asked — the app asks) | free |
| "Move the playhead to 10 s / to the end of Shot 1C" | \`setPlayhead\` (atSec, or after: a shot or clip) | free |
| "Turn Shot A's clip back on" / "switch that clip off" | \`setClipOn\` (clipId, on) = the clip menu's Enable / Disable; readTimeline says each clip's on / OFF | free |
| "Put this card's clip on the timeline" | \`addCardToTimeline\` (= the card's Add to timeline: at the playhead on V1 / A1, covering what is there — the app asks). To place it somewhere else, call \`setPlayhead\` first — never tell the director a time the playhead is not at | free |
| "Import my clips / files" | \`importMediaFromDisk\` → a Pick files button appears; the director presses it | free |
| "Swap this clip for a file" | \`replaceClipFromDisk\` → a Pick the file button; the director presses it | free |
| "Put that clip from Assets on the timeline" | \`readMediaAssets\` → \`placeMediaOnTimeline\` (insert pushes along · overwrite covers, asks first) | free |
| "Load my Premiere / Resolve / Final Cut edit" | \`importTimeline\` (the director clicks Import) | free |
| "Export the movie" | \`exportTimeline\` video (MP4 = h264; ProRes and VP9 too) → \`readExport\` for progress | free |
| "Export for Premiere / DaVinci" | \`exportTimeline\` package — one zip: Premiere XML + FCPXML + every clip in media/ (real names); say the zip name + where it went | free |

No tool yet — point at the menu: the clip's Reverse, Flip, Mute, Label colour, Link / Unlink Audio, "Link shot to this
sound", the nudge / slip keys, Add Text, cross dissolve.

## How the editor thinks (house rules the tools keep)
- **Add, never override.** A shot you make lands on a NEW track; the director's clips are never covered. Paste and
  duplicate refuse to land on top of the director's clips: pick a free time from \`readTimeline\`.
- **Deleting leaves a gap** (\`deleteFromTimeline\`, \`cutClips\`). Only \`rippleDelete\` and \`deleteGap\` slide things left.
- **Locked tracks** can't be edited by anyone; the tools skip or refuse them. Unlock only when the director asks.
- **Takes and versions are never thrown away.** A new take or a tool result is one more version, one click back.
- **A clip is never longer than its file**, at either end: \`trimClip\` and every drag stop at the file's first and last
  frame. Only \`setClipSpeed\` changes a clip's length. A shot's linked sound moves and trims with its picture.
- **The app asks** before a delete, a ripple, a cut, an overwrite or a gold-cable cut, with its own red button. Don't
  ask in words as well, and never answer for them.

## Files in and out (the browser's rules)
- Only a person can open the file picker. \`importMediaFromDisk\` and \`replaceClipFromDisk\` put a button in front of the
  director; nothing happens until they press it and pick. Never say a file was imported before they did.
- You can't see the browser's Downloads. After an export, say "I handed it to your browser's downloads — please check
  the file arrived". Never say "saved". If the browser asks to allow downloads, they press Allow.
- A movie export takes time: \`exportTimeline\` starts it; \`readExport\` says running, finished or failed.

## Money
Only making things costs money here: \`makeSegment\`, \`generateVideo\`, \`changeClip\`. Say what it is first (no price
unless the director asks — then \`lookUpPrice\`'s number). Every edit, import and export is free.

## Mistakes to avoid (from the real record)
- Calling a timeline tool while Muybridge is closed → open it first, same turn.
- Using a scene heading or a shot number where an id is needed → read first, use the id.
- Mixing up the two lists → time edits use \`readTimeline\`, play order uses \`readPlayOrder\`.
- A move "that changes nothing" (the shot is already there) → check the order before moving.
- Saying a download was "saved" when nothing landed → you can't see Downloads; ask the director to check.
- Trusting your own summary → after an edit, \`readTimeline\` again and say what is really there.

## Rarely needed
Shot set-up from the timeline (\`setShotFormat\`, \`setShotSettings\`, \`setSegmentPicture\`, \`listVideoEngines\`,
\`setVideoEngine\`) → Canvas page. "Make it 4K" (\`makeIt4k\`) → Finishing page.
The clip menu's "your GPU" tools (4K / 8K, Alpha Matte, Clean Plate, Day to Night, Restore, Colorize, Deblur, Water,
SDR to HDR (Normal / 4K), and the ones not ready yet) → \`listGpuTools\` (every one, ready or not with its reason, and the W×H each
makes from a clip), then \`runGpuTool\` (same rows, a new take, your GPU time; take = the take the director named, fixed
before the ask card). What each does: openSkill gpu-finishing,
gpu-change, gpu-repair, gpu-motion or gpu-sound. After a reload, \`checkClipTakes\` says whether each take is saved and plays.
Draft takes (readTakeWords / checkClipTakes say "Draft · W×H"): suggest finish-hq ("Finish in high quality") ONLY after the
director says they like that draft — never auto-finish, never on a Final take.
GPU smoke 2026-11-15 (the AD's real mistakes, Haiku):
- Several tools asked ("run these 9 on clip X", "all at once") → ONE \`runGpuTool\` per tool, one per step: after each
  [studio] "Started —" result, call the next one, until every asked tool has its own result. Each job waits in line on its
  own (nothing replaces another). Say a tool started / is in line ONLY after its own "Started —" result — never "queued
  after …" for tools you did not call (the honesty check counts them).
- The director's plain tool words go to runGpuTool's tool param as said: Restore, Colorize, Relight, Instant Shave, Sound effects,
  Clean Plate, Day to Night, Upscale 2x… map to their ids by themselves. Never another tool than the one named; a tool
  not available yet is refused with its reason — say that reason.
- "LTX's own default recipe" / "the maker's defaults" → pass NO duration and NO resolution: the recipe's own length
  (5 s at 24 fps) and size run. Never pick a length or size yourself then.
- "Our cloud GPU" / "the GPU I rented" / "my GPU" = the your-GPU engines (… · your GPU) — never LTX's paid online
  service. A draft = "LTX 2.5 Draft · your GPU" (single stage, 960×544); "Two-Stage" engines make twice the size.
- Say the size the Started line says ("It makes 2560×1088 · 5.0 s") — never a size of your own.
- To the director: plain names only (engine and tool names as the lists say them) — never an id (comfyui|…,
  ltx-direct|…, tiled-4k, gpu-reimagine), never a raw JSON tool call: a call goes in an ad-action block only.
Maker settings (a GPU shot or GPU tool: Prompt Enhance, strengths, CFG, model build…): \`readRecipeSettings\` (now / maker
default / range / doc), \`setRecipeSetting\` (the panel's own write; reset:true = the maker's default) BEFORE the run.
The SAME settings (one store) show in Properties, the GPU tool window, the Make box's "Settings" fold (Video: the shot's;
Picture: a your-GPU picture recipe's), a canvas tool card's "Maker settings" (Upscale… on your GPU — give its card id as cardId) and the
shot card back (read-only). \`readMakeBox\` lists them; \`fillMakeBox\` with settings {key: value} sets them ("maker" = default).
Every result card shows "Settings used" + "Words sent to the model".
What a take REALLY sent: \`readTakeWords\` (the words that reached the model, the typed words, StoryTown's rewrites). A recipe
that doesn't report its final words → say so; never say the typed words ran.

---
Our own text, written from the app's tools and the AD's real mistakes (2026-11-09).`,
    },
    {
        name: "muybridge-finishing",
        description: "Use for finishing a clip with a tool card — Matte, Merge, Grade, Refine Details, Upscale or Decompression, on a timeline shot or a loose video card — \"make it 4K\", and sending the result back to the timeline.",
        body: `# Finishing (the tool cards)

A tool card sits on the canvas, wired to one clip. It works like a finishing bay: set it up, make it, look at it,
send it back to the timeline as a new version. The clip itself is never changed.

## The six cards
| Card | What it does | Cost |
|---|---|---|
| **Decompression** | Cleans blocky, smeared or noisy footage (bad compression, low light) | paid |
| **Refine Details** | Adds back fine detail (skin, fabric, edges) without changing the size much | paid |
| **Matte** (the "Alpha Gen" card) | Makes the alpha: lifts the person or subject off the background (a cut-out with a see-through background) | paid |
| **Merge** | Composites: puts a foreground clip over a background, using the Matte's alpha (Nuke-style foreground / background / matte inputs). Its own controls: mode, opacity, edge soften, edge grow, position, scale | free, on this computer |
| **Grade** | Colour: a look by words on a paid engine, or **Exact** (lift, gamma, gain, LUT) free on this computer | paid or free |
| **Upscale** | Makes the clip bigger: ANOTHER model enlarges any clip ("Upscale…" in the clip's Finishing tools). The director picks the engine: SeedVR2, FlashVSR+, Flux Video Upscale, LTX 2.5 Upscale (up to 8K), Topaz Precision / Creative / Generative (Starlight), Bria (up to 8K), Gemini Omni Flash 1.2 Upscale, Crystal Upscaler [Video] (up to 5K), ByteDance Upscaler (up to 8K), Kandinsky Video SR 2.0, Video Upscaler (fal key); LTX x2 / Tiled Fusion on the director's own GPU | paid, by the second |

## The Topaz engines (fal key) — picked on the card's Engine row (\`setToolCard\` engine), like any other
- **Topaz Precision** (Upscale card): faithful upscale, nothing invented; Tier = its model (Proteus, Iris, Gaia, Rhea…), own settings Recover detail, Compression, Noise, Halo, Grain.
- **Topaz Creative (Astra 2)** (Upscale card): invents new fine detail, usually makes 4K whatever size you ask; own settings Prompt, Creativity (0.5 = maker default), Realism, Sharp. The dearest upscaler.
- **Topaz SDR to HDR (Hyperion 2.5)** (Grade card, beside LTX-2.3-22b-IC-LoRA-HDR): real HDR at the clip's own size; Output mp4 (10-bit HDR10) or ProRes 422 HQ.
Topaz scales by a factor: when it can't make the exact size picked, the card's Output says what it will make — say that, never the asked size.

## Which clip the card hangs on
- **A timeline shot:** \`addToolCard\` with the clip id from \`readTimeline\`.
- **A loose video card on the canvas** (a clip from the Bin, or a picture card that was moved and is now video):
  \`addToolCard\` with that card's id instead of a clip id — the same as the video card's own + menu. All six cards work
  there. Check it really is a clip first (\`listBin\` says picture or clip): a Bin video is not a picture.

## Order (like a real finishing bay)
1. **Clean** (Decompression) → 2. **Detail** (Refine Details) → 3. **Composite** (Matte, then Merge) →
4. **Colour** (Grade) → 5. **Size** (Upscale) **last**.
Upscale last because every pass after it would run on a bigger clip, which costs more and takes longer. Skip any step
the director doesn't need. Most clips only need one or two.

## Steps, every time
1. \`readToolCards\`: what cards exist, their engine, settings and state. Use the card id it gives.
2. No card yet → \`addToolCard\` (wired to the clip or the video card the director means).
3. Engine and settings → \`setToolCard\`. This is free and runs nothing. Pick engines from \`readToolEngines\` (proven first,
   then the cheapest that does the job; the Model list page says which is best for what). Use the card's real sizes.
   Never a "4K" label unless the engine really makes 3840 × 2160.
4. Say what it will cost (\`lookUpPrice\`), then \`makeToolCard\` **only when the director asks to make it**. Paid cards ask first.
5. When it's done, look at it (\`readToolCards\`: size, length), then \`sendToolCardToTimeline\` → it lands as a new
   version on that shot. \`listClipVersions\` shows the versions, \`setClipVersion\` switches between old and new.

## The whole film at once (Finish the film)
"Finish the film", "upscale every shot", "make the whole cut 4K" = \`finishFilm\` (the timeline's Sequence → Finish the Film…):
the SAME chain on every video shot on V1, as ONE batch, into a SECOND timeline "<cut> — Finished" (the cut is never changed).
Chain order: decompress → refine → upscale → grade; steps says which are on, engines picks from \`readToolEngines\`,
upscaleSize in real pixels. A cut that already has a Finished timeline needs timeline "update" or "new" — ask the
director which. One ask card for the whole batch. The result says done / failed (with reasons) / skipped; failed shots keep
their original media and say why on the clip. exportProRes exports the Finished timeline as ProRes only if all finished.
Other timelines ("Timeline — Finished", the cut): \`switchTimeline\` opens one by its name, like clicking its tab. On a Finished
timeline finishFilm offers the choice: update it from its cut (switchTimeline to the cut, then timeline "update") or just switch.

## Finish… or Upscale… (two different jobs, owner 2026-12-08)
- **Finish…** = the SAME model that made the take re-makes it bigger — a NEW take, the draft stays. Only these have it:
  a Seedance 2.5 / FLUX 3 **draft** (its maker's finish sizes; Seedance also "3840 × 2160 · mov"; a Seedance draft is
  finishable 14 days — after that "Draft expired — make a new draft"), an LTX take on the director's GPU (2× second pass,
  or Tiled Fusion 3840 × 2160 / 7680 × 4320), and any Kling take (Kling O3 4K at 3840 × 2160: mode "edit" keeps the
  shot, "reference" follows it; clip 3–15 s and at least 720 px). Tool: \`makeIt4k\` (segmentId, size, format, mode) — the
  same rows as the menu. Paid finishes ask first. Any other model has NO Finish: say so, offer Upscale.
- **Upscale…** = another model makes any clip bigger. \`readToolEngines\` tool "upscale" lists the engines (top size,
  price by the second); \`addToolCard\` kind "upscale" with clipId + engine (manifestId|modelId) + size ("3840 × 2160")
  adds the card with that engine and size — nothing runs. Run it with \`makeToolCard\` only after the director's OK.
- "Make it 4K" / "make it bigger": a take with a Finish → offer Finish first (same model, best match); otherwise Upscale.
  Never say 4K needs a GPU. A take's tag says "DRAFT · 854 × 480 · 12 days to finish" or "Finished 3840 × 2160".

## Rules
- Set ≠ make. "Set up the Grade card" = \`setToolCard\`. "Grade it" = \`makeToolCard\`, after the director's OK.
- A job still being made is kept on the card. Leaving the page doesn't lose it; check it with \`readToolCards\` (or
  \`makeToolCard\` with its check-only switch), never send a second paid job for the same thing.
- A green-screen shot over a background = the MERGE card: \`addToolCard\` kind "merge" with matteCardId + background ("Shot 1J") — the Matte card's "Merge over…" — then \`makeToolCard\` (free) and \`sendToolCardToTimeline\`: it lands on the background shot as a new version. Check it with \`lookAtTimelineFrame\` (the picture all tracks make together, paid look). \`sendToolCardToTimeline\` on the Matte card itself puts the cut-out on its own clip on the track above its shot (the second way).
- Merge and Grade Exact are free: no money ask, just do them when asked.
- A card says it lost a job or a result failed → tell the director plainly what the card says. No new paid run without
  their OK.

## Mistakes to avoid (from the real record)
- Trying to check a card that was never made ("nothing is being made on this card") → read the card's state first.
- Not knowing which card the director means when there are two of a kind → name them by engine and state, and ask.
- Claiming settings were saved without a tool call → only \`setToolCard\` saves them.
- A Bin video treated as a picture → it is a clip: it takes tool cards like a shot does.
- Trusting your own summary → after a make or a send, \`readToolCards\` / \`readTimeline\` and say what is really there.

Not cards yet: Clean plate, Colorize, HDR. Say the app has the engines but not the card yet.

---
Our own text. The finishing order is standard post-production practice (clean → detail → composite → colour → size).`,
    },
    {
        name: 'pod-fix',
        description: 'Use when a GPU tool says a model file is missing or in the wrong folder.',
        body: `# Fixing the director's cloud GPU (pod) without renting a new one

Source of truth: gpu-pod/GPU-REPAIR.md (branch lab/ltx). Never guess a cause; say what the app shows.

## What usually happened
Every model file must sit in the exact ComfyUI folder its loader reads. Live case (2026-11-12): the SDR→HDR "scene" files
were in "loras/", but Lightricks' loader only reads "embeddings/" — so SDR→HDR could not run.

## Tell the director, plainly, one of these
1. **Pods set up after 2026-11-12 fix themselves on request:** the GPU has a repair call (it puts every file in its right
   folder, keeps the original, never downloads). I cannot call it myself yet — the director's helper or Settings can.
2. **Any pod, about a minute, by hand (proven live):** runpod.io → Pods → the pod → **Connect** → switch on **Enable web
   terminal** (it does not restart the pod) → **Open Web Terminal** → paste this and press Enter:
   cd "$(cat ~/.storytown-pod-root)/ComfyUI/models" && mkdir -p embeddings && cp loras/*scene-emb* embeddings/ && ls embeddings
   It should list the two scene-emb files. No restart needed.
3. **Never** tell them to click **Save** in RunPod's "Edit Pod" — that restarts the pod and wipes everything on it.

## If the file is missing everywhere
The download failed or the Hugging Face licence was not accepted: they accept it on that model's Hugging Face page, and
the file arrives with the next pod. Say this; never say it is fixed until the tool shows it.

## After any fix
Read again (the tool's own status / engine list) and say only what it shows.`,
    },
    {
        name: 'model-list',
        description: "Shared list of which model for which job, in order of preference. Read by the pictures, video and sound pages; not shown in the index.",
        shared: true,
        body: `# Model list (only models the app has today)

Rule: check what a model accepts (lengths, sizes, settings) from the app before offering options. Never guess, never swap the director's pick, and say which model ran.

| Job | First choice | Then | Notes |
|---|---|---|---|
| New picture | Nano Banana Pro | GPT-Image-2.6 Sunburst · Nano Banana 2 · Recraft V4 Pro | Text on a poster or cover: GPT-Image-2.6 Sunburst first |
| Edit inside a picture | Nano Banana Pro (edit) | GPT-Image-2.6 Sunburst · Seedream 4.0 (edit) · FLUX.1 Kontext [pro] | |
| Extend a picture | FLUX.1 Fill [pro] | Bria Expand Image · Nano Banana Pro (reframe) | Bria Expand Image needs no mask: give it the shape (16:9 etc.) |
| Bigger / sharper picture | Topaz Generative Upscale | Real-ESRGAN | |
| Fix a face | Face Enhancement | CodeFormer | Both run through \`enhanceFace\` (its engine = the model's name). Only models the Face tool lists can run. Some change the size: say the size it came back at |
| Cut out / remove the background | Bria RMBG 2.0 | BiRefNet | Plain cut-outs are pixel work. The AD has no cut-out tool yet: send the director to the picture editor |
| Relight | IC-Light V2 | Nano Banana 2 | |
| New angle of a character | Qwen-Image-Edit-2511-Multiple-Angles-LoRA | Nano Banana 2 | |
| Animate a still | Seedance 2.0 | Kling 3.0 Pro · MiniMax H3 Max · LTX-2.5 · Wan3.0 | Cheap draft: Grok Imagine Video 1.5 |
| Clip from words | Kling 3.0 Pro | MiniMax H3 Max · HappyHorse 1.1 · LTX-2.5 | |
| Clip with its own sound / from audio | Seedance 2.5 | Veo 3.1 · LTX-2.5 Pro · LTX-2.3 Quality | Veo 3.1 also takes a first and last picture |
| Change a clip | Kling 3.0 Omni Edit | Ray3.2 (Video to Video) · MiniMax H3 Max Turbo | |
| Extend a clip | MiniMax H3 Max Turbo | LTX-2.3 (extend) | |
| Sharper / 4K clip | SeedVR2 | LTX (Make it 4K) | |
| Lip-sync | Sync Lipsync 2.0 | MiniMax H3 Max Lip Sync · LivePortrait | |
| Voice | Eleven v3 | Eleven Multilingual v2 (very long reads) · MiniMax Speech 2.8 HD · GPT-4o mini TTS | GPT-4o mini TTS (OpenAI): its maker shuts it down Jan 6, 2027 |
| Sound effect | SFX v3 | CassetteAI | |
| Music | Eleven Music | Stable Audio 2.5 (instrumental) | |

## Limits the app keeps (it refuses or snaps; say it plainly)
- LTX-2 19B makes tall (9:16) shots at their real size. LTX-2.5 Fast / Pro from sound and fal Kling 2.6 make ONE size (no size choice).
- Seedance 2.0 Fast through OpenRouter: only its two smaller sizes; the biggest is refused.
- Every engine: only its own lengths (snapped, said once) and its documented W×H (or "exact size shown after the first take").

## Recommended by the sources but not in the app yet (provider to find)
Sora 2 (video with sound; its provider shut it down). Eleven v4 (voice) is newly added: check the voice engine list before offering it.

---
Adapted from: fal community skills, model-routing + catalogue (MIT). "Don't guess parameters" from OpenRouter's skills (idea only).`,
    },
    // LTX GPU tools are full AD citizens (owner 2026-11-12): one page per tool family, shared (opened from
    // runGpuTool / listGpuTools / the timeline page — the always-sent index stays under its 1600 chars).
    {
        name: 'gpu-finishing',
        description: 'Shared page (not in the index): the your-GPU finishing tools — 4K / 8K (Tiled Fusion), Alpha Matte, Reframe, SDR to HDR. Opened from runGpuTool / listGpuTools.',
        shared: true,
        body: `# Your GPU: finishing (4K / 8K, Alpha Matte, Reframe, HDR)

## What it does
- **4K / 8K** (runGpuTool tool=tiled-4k) — LTX Tiled Fusion re-renders the shot bigger, tile by tile: same shot,
  same movement, real new detail. Not a stretch.
- **Alpha Matte** (runGpuTool tool=alpha-gen) — lifts the subject off the background: hair, smoke and glass keep their
  soft edges. A professional cut-out, no green screen.
- **Reframe** (runGpuTool tool=reframe) — widens the shot to 16:9 (2.39:1 if it is already 16:9 or wider): the whole
  shot is kept and the AI paints the missing edges (LTX In/Outpaint).
- **SDR to HDR** (runGpuTool tool=hdr) — Lightricks' SDR→HDR IC-LoRA turns an ordinary (SDR) clip into real HDR:
  highlights get their range back (the smoke's brightest values were 5.6× SDR white). For the colourist / VFX. Two
  sizes on the same row: **Normal** (the clip's own size) or **4K** (outputSize=4K — Lightricks' Tiled Fusion HDR graph).
- **Upscale 2x** (runGpuTool tool=gpu-upscale-x2) — LTX-2.5 Pixel Upscaler x2: twice the size, same shot, any clip.
- **Upscale 4x** (runGpuTool tool=gpu-upscale-x4) — LTX-2.3 Pixel Upscaler x4 (540p → 2160p). Not available yet: say its reason.
- **Refine Details** (runGpuTool tool=gpu-refine) — LTX Tiled Fusion + the Refine Details LoRA: finer detail at 4K.
  Not available yet: say its reason. (The canvas Upscale / Refine Details CARDS are other doors — makeToolCard.)

- **Finish in high quality** (runGpuTool tool=finish-hq, take = the Draft take) — LTX's own second pass on a Draft take
  (a 2× latent upscale + 3 refine steps, the distilled model, CFG 1): same shot, same words and seed, sharper. 960×544 →
  1920×1088. A NEW take next to the draft (the draft is kept). Draft takes only, your GPU only (never a paid engine).
  Say the read-back: "This is a draft (960×544). When you like it, I can finish it in high quality (→ 1920×1088)." Offer
  it ONLY after the director likes the draft; never run it on your own.

## When a director wants it
- "I like this draft — make it final / sharper / full quality" → Finish in high quality on that take.
- "Make it 4K / 8K for the cinema / the festival / the master" → 4K / 8K.
- "Upscale it 2x / double the size" → Upscale 2x. "Upscale 4x" → Upscale 4x. "Refine the details" → Refine Details.
- "Cut her out", "I need the alpha", "put him over another plate", "for Nuke / After Effects / Resolve" → Alpha Matte.
- "Make this 4:3 clip widescreen", "I need it 16:9 / scope" → Reframe.
- "Grade it in HDR", "I need EXRs for the colourist / VFX", "an HDR deliverable", "ACES" → SDR to HDR.

## Inputs
- A finished video clip on the timeline (clipId from \`readTimeline\`).
- 4K / 8K: outputSize FullHD | 4K | 8K (default 4K); words = only the CHANGE (leave empty to keep the shot as it is).
- Alpha Matte: no words needed. Reframe: no words needed (words = what is in the shot, optional).
- SDR to HDR: no words (the LoRA has no prompt — a fixed scene embedding drives it). Size: leave outputSize out = Normal,
  outputSize=4K = 4K (any other size is refused).

## What it makes (always a NEW take on the same clip, nothing overwritten, a new seed)
- Upscale 2x: the clip's shape at twice its short side (/32, up to 2176): 768×384 → 1536×768. Its sound is kept.
- 4K / 8K: exactly **3840×2160** (4K) or **7680×4320** (8K) from a 1920×1080 clip — the clip's own shape at that long
  side, to the pixel. The sound is kept.
- Alpha Matte: a **ProRes 4444 .mov with an alpha plane** saved in the vault (the professional file) + a viewable black
  and white matte as the take. Same size as the clip (short side up to 1088). The Premiere / DaVinci export ships the .mov.
- Reframe: a NEW shape — 512×384 → 704×384 (16:9), 1920×1080 → 1920×832 (2.39:1); sides to 64 px, long side up to
  1920. Same length.
- SDR to HDR: **16-bit EXR frames for colour/VFX + an HDR preview**. The EXR frames are scene-linear ACEScg, half float
  (16-bit), one per frame of the clip (an LTX clip holds 8k+1 frames: 49 stays 49, 50 → 49), saved as ONE zip in the vault
  with the take; the take you see is an HLG BT.2020 10-bit preview (looks flat/washed on a normal screen — that is HLG).
  Normal = the clip's W×H (short side up to 1088); 4K = exactly 3840×2160 from 1920×1080 (the clip's shape at a 3840
  long side, to the pixel) for BOTH the EXR frames and the preview. The Premiere / DaVinci export puts the EXR frames in a folder next to the
  clip (media/<clip>_EXR/); the cut itself plays the HLG preview — relink to the EXR sequence in the grade.

## Limits
- 4K takes long: about 28 minutes for 2 seconds on an A100. 8K has never been test-run — say so before running it.
- Alpha Matte shows the matte, not the cut-out over a background; for that, a Merge card.
- Reframe: about 2 minutes for 2 s; the painted edges are invented — say so.
- SDR to HDR: about 6 minutes for 2 s at 768×384 on an A100; ~1 MB of EXR per frame at that size (far more at 1080p).
  The recovered highlights are the model's estimate, not information the SDR file held. 4K HDR: about 28 minutes for
  2 s on an A100; ~7 MB of EXR per 4K frame (2 s ≈ 340 MB, held in the browser) — say both before running; it adds
  range, not detail (for more detail, 4K / 8K).
- Every run costs your GPU time (not free), so it asks first.

## How to check the result
- Before the click, \`listGpuTools\` with the clipId (and the ask card) says the exact W×H and length it will make.
- After the run the app reads the SAVED file: its W×H must be the promised one (4K / 8K to the pixel) and the length the
  clip's; Alpha Matte's master must really carry the alpha plane; SDR to HDR's saved zip is opened: ≥1 EXR, every frame
  16-bit half, the preview's W×H, the clip's frame count. If not, the run FAILED — say what was wrong, never "done".
- After a reload, \`checkClipTakes\` reads each take (and the ProRes master / the EXR zip) from the vault: saved, opens,
  W×H, length, seed; the EXR zip's frame count, 16-bit, W×H.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md and the smoke records (2026-11-12).`,
    },
    {
        name: 'gpu-change',
        description: 'Shared page (not in the index): the your-GPU change recipes — Clean Plate, Day to Night, Water, Relight, Remove or Replace, Layout to Render, Union Control, Reimagine, Instant Shave, Cross-Eyed. They are now models inside the Change it cards (page change-it).',
        shared: true,
        body: `# Your GPU: change the shot — now models inside the Change it cards

## What it does
These LTX recipes are no longer tools of their own: each is a MODEL in a Change it card's Model list, named "LTX <recipe> (your GPU)". Use the card (page change-it): \`addToolCard\` kind change → \`setToolCard\` engine = that GPU model + words → \`makeToolCard\` (the director's Go-ahead card first). The card runs the SAME GPU runner as runGpuTool, so a direct runGpuTool on a clip still works and makes the same take.
| Recipe | Its card | runGpuTool |
|---|---|---|
| Clean Plate — the people and moving things gone, the empty set kept | Edit Video (row "Clean Plate") | tool=clean-plate |
| Instant Shave — beard / stubble gone, same person (≤121 frames, 25 fps) | Edit Video | tool=instant-shave |
| Cross-Eyed — a close-up portrait with crossed eyes (LTX-2.3) | Edit Video | tool=cross-eyed |
| Day to Night — only the light changes | Relight (row "Day to Night") | tool=day-to-night |
| Relight — an OUTDOOR shot relit to a hard, low sun from the right (its one direction) | Relight | tool=relight |
| Water — waves, splashes, spray, wet surfaces | VFX (row "Water") | tool=water |
| Union Control — the clip's shapes and movement kept, a new look from the words (shorter side 544) | Restyle | tool=union-control |
| Reimagine — the performance kept, who or what is in it changed by the words (shorter side 544) | Restyle | tool=gpu-reimagine |
| Remove or Replace · Layout to Render — not available yet (\`listGpuTools\` says why) | Replace Background · Restyle | tool=remove-replace · tool=layout-to-render |

## When a director wants it
- "The empty set / a background plate / take the people out" → Clean Plate. "Make it night", "day for night" → Day to Night.
- "More water", "make the street wet" → Water. "Golden hour, low sun from the side" → Relight (from the right only).
- "Keep the movement, a new look" → Union Control; "a different person, same performance" → Reimagine.

## Inputs
- A finished clip on the timeline (its card is wired to it). Words: what the shot becomes (Union Control and Reimagine need them; the others take the shot's own words when empty). The recipe's own trained words are added by the app — never write trigger words yourself.

## What it makes
- A NEW take on the same clip (nothing overwritten, a new seed): the clip's own shape at its short side (to 32 px, up to 1088), same length, sound kept. Relight: short side up to 704, up to 5 s. Union Control / Reimagine: shorter side 544.

## Limits
- About a minute for a 2-second clip on an A100; the director's GPU time (the Go-ahead card asks first).
- Water's change is modest; Day to Night keeps the framing, not the exposure of practical lights.

## How to check the result
- \`listGpuTools\` with the clipId says the W×H and length before the run.
- After the run the app reads the saved file: W×H within one 32-px step of the promise and the clip's length — or the run FAILED. Say the W×H, length and take the reply names; after a reload, \`checkClipTakes\`.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md, the smoke records (2026-11-12) and the Change it cards (2026-12-09).`,
    },
    {
        name: 'gpu-repair',
        description: 'Shared page (not in the index): the your-GPU repair tools — Restore, Colorize, Deblur (and where Fix Compression / Refine Details live). Opened from runGpuTool / listGpuTools.',
        shared: true,
        body: `# Your GPU: repair (Restore, Colorize, Deblur)

## What it does
- **Restore** (runGpuTool tool=restore) — cleans old or damaged footage (blocks, smear, noise) and re-renders it at Full HD.
- **Colorize** (runGpuTool tool=colorize) — black-and-white footage into natural colour.
- **Deblur** (runGpuTool tool=deblur) — soft or out-of-focus footage made sharp.
- **Fix Compression** and **Refine Details** are canvas cards (\`addToolCard\` kind decompress / refine, run with
  \`makeToolCard\`): their clip-menu rows add the card, not a your-GPU run.

## When a director wants it
- "This archive clip is a mess", "old VHS / a tiny web file" → Restore.
- "It's black and white, give it colour" → Colorize.
- "It's out of focus", "the focus puller missed" → Deblur.

## Inputs
- A finished video clip on the timeline (clipId from \`readTimeline\`); words (optional) = what is in the shot (the
  colours and objects come out better when named).

## What it makes (a NEW take on the same clip, nothing overwritten, a new seed)
- Colorize / Deblur: the clip's own shape at its short side (to 32 px, up to 1088), same length.
- Restore: Full HD class — the clip's shape at a 1920 long side (768×384 → 1920×960), same length.

## Limits
- Restore re-makes detail; it does not recover it (faces and paint can differ from the original). About 6 minutes for
  2 seconds; Colorize / Deblur about a minute. Your GPU time (asks first).

## How to check the result
- \`listGpuTools\` with the clipId says the W×H and length before the run; the run's own read-back of the saved file must
  match (within one 32-px step) or it FAILED. After a reload, \`checkClipTakes\`.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md and the smoke records (2026-11-12).`,
    },
    {
        name: 'gpu-motion',
        description: 'Shared page (not in the index): your-GPU motion tools — Slow Motion, Cinemagraph — and the Ingredients shot engine. Opened from runGpuTool / listGpuTools.',
        shared: true,
        body: `# Your GPU: motion (Slow Motion, Cinemagraph, Ingredients)

## What it does
- **Slow Motion** (runGpuTool tool=slow-motion) — NOT available on clips. Lightricks' Slow-Motion LoRA only makes NEW
  footage from one still (its card: image-to-video); it cannot slow down the director's clip, and Lightricks has no video
  retime recipe. The tool refuses with that reason — say it plainly; never offer it as "slowing the clip".
- **Cinemagraph** (runGpuTool tool=cinemagraph) — a living picture where only what you name moves. Not available yet;
  \`listGpuTools\` says why today.
- **Ingredients** — a SHOT engine, not a clip tool ("LTX-2.5 22B Distilled · Ingredients · your GPU" in the shot's
  model list): the Story Bible pictures a shot's words name (@Maya, @Main Street) become one reference sheet, and LTX
  makes the shot with them in it. Pick it with \`setVideoEngine\`; \`listVideoEngines\` shows it.
- **Extend** (runGpuTool tool=extend, words = what happens in the new seconds; may change each extension) — N more
  seconds after the clip's last frame, same shot and look (LTX Extend). Seconds = its extendSeconds setting (maker
  3.33 s = 80 frames at 24 fps); the made clip = the old frames + the new ones, said before the run. The new seconds
  have NO sound. Only after the end (the node cannot add before). Built from Lightricks' node docs — no official LTX
  example: say so if asked.
- **Long Shot** (runGpuTool tool=long-shot, words = the prompts over time "part 1 | part 2 | …") — one long shot from
  this clip's first frame past a single run's length (default 20 s, its seconds setting), made in overlapping parts,
  one prompt per part (the last repeats). No sound. Built from the node docs — no official LTX example.

## When a director wants it
- "Slow it down", "slow-mo on the jump" → say Slow Motion on your GPU can't slow a clip (the reason above); the editor's
  own clip speed (\`setClipSpeed\`) is the way to retime a clip today.
- "Only the water should move" → Cinemagraph (say it is not ready, with the reason).
- "Put my characters in that place and make it move" → Ingredients, when \`listVideoEngines\` lists it.

## Inputs
- Ingredients: a shot whose words name 1–3 Story Bible entries with pictures (an EMPTY place picture — a person in
  it lends their clothes to your character); at least 5 seconds (shorter plays the sheet back).

## What it makes (a NEW take, nothing overwritten, a new seed)
- Ingredients: the shot's own W×H (to 32 px) and length, with sound; about 3.5 minutes for 5 s at 768×448 on an A100.

## Limits
- Slow Motion: grayed on clips (it would make different footage, not your shot slowed). Ingredients: your GPU time.

## How to check the result
- \`listGpuTools\` with the clipId says the W×H and length before the run; the saved file is read back against it (a
  different size or length = the run FAILED). After a reload, \`checkClipTakes\`.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md and the smoke records (2026-11-12).`,
    },
    {
        name: 'gpu-sound',
        description: 'Shared page (not in the index): the your-GPU sound tools — Sound Effects (foley) and New Lines (dub). Opened from runGpuTool / listGpuTools.',
        shared: true,
        body: `# Your GPU: sound (Sound Effects, New Lines)

## What it does
- **Sound Effects** (runGpuTool tool=foley) — sound made from what happens in the shot: steps, doors, rain (foley).
- **New Lines** (runGpuTool tool=dub-it) — type new dialogue: same voice, lips re-synced, any language (beta).

## When a director wants it
- "Add the foley", "I need the sound of the shot" → Sound Effects.
- "Change what she says", "dub it in Spanish" → New Lines.

## Inputs
- A finished video clip on the timeline (clipId from \`readTimeline\`).
- New Lines: words REQUIRED = the new line (or the full form "<who>, speaking in <language> saying: "<line>"").
- Sound Effects: words (optional) = what happens in the shot. A free sound track under the clip is needed (or an
  earlier Sound Effects take there, which gets a new take).

## What it makes (nothing overwritten, a new seed)
- Sound Effects: a SOUND clip (MP3) under the video clip, the clip's length up to ~7 s — no speech, no music.
- New Lines: a NEW take on the same clip, the clip's shape (to 64 px, short side up to 1088), WITH a sound stream.

## Limits
- About 2 minutes (Sound Effects) / 1 minute (New Lines) for 2 s on an A100; your GPU time (it asks first).
- New Lines is beta: check the lips and the voice by eye.

## How to check the result
- \`listGpuTools\` with the clipId says the size / length before the run.
- The app reads the saved file back: no sound stream in it (or the wrong length) = the run FAILED, never "done". After a reload,
  \`checkClipTakes\`.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md (2026-11-12).`,
    },
    {
        name: 'ltx-prompts',
        description: 'Shared page (not in the index): how to write a prompt for an LTX engine (LTX 2.5 / 2.3, your GPU or the LTX key) — LTX\'s own prompting guide. Opened from the video page.',
        shared: true,
        body: `# Writing for LTX (its own prompting guide)

Use this for every shot, take or tool whose engine is LTX (LTX 2.5 / 2.3, on the director's GPU or the LTX key). It
replaces "Wording a shot" on the video page for LTX: no timestamps, no shot lists, no tag syntax.

## The 6 elements (put all of them in)
1. **The shot** — cinematography words for the genre: shot scale, angle, lens feel.
2. **The scene** — light, colour palette, surface textures, atmosphere.
3. **The action** — a natural sequence from beginning to end; every sentence has a verb that DOES something
   (walks, turns, exhales, reaches). Looks alone give the model nothing to animate.
4. **The character(s)** — age, hair, clothes, distinguishing features; emotion as PHYSICAL cues, never a label.
5. **The camera** — how and when it moves, and how the subject looks AFTER the move.
6. **The sound** — ambience, music, speech, singing. Spoken lines go in "quotation marks"; name the language / accent.

## The shape
- **One flowing paragraph, present tense.** A single take = about **4–8 sentences**; close-ups need more detail than
  wide shots. A longer scene with dialogue and beats may be screenplay-style (scene header, character cues, quoted
  lines) — same rules: present tense, physical cues, quoted dialogue, every sentence adds something to see or hear.
- Keep the scene focused (few characters, clear actions), ONE light logic per shot, start simple then layer.
- **Pace it in the words.** LTX's length (and Auto duration) follows the action as written: write the beats you want
  ("she pauses", "a beat of silence") or set a longer length.
- A prompt written for another model (Kling, Seedance…) is rewritten into this paragraph shape — or Prompt Enhance on.

## Several shots in one clip (LTX 2.5 multi-shot)
- **2–4 shots**, one chronological paragraph — no shot list, no numbers, no timestamps, no sluglines.
- At every cut: **name the cut** in words ("A hard cut transitions to…", "The view cuts to a close-up of…", "A match
  cut connects…", "The image dissolves into…"); re-establish the new shot (scale, angle, who is in frame, light);
  **re-identify each subject** with the same identifiers ("the woman in the red coat, earlier at the table, now…");
  **say the sound across the cut** ("the piano continues across the cut" / "the dialogue drops; only wind remains").
- Give each shot a job (establish → detail → reaction). Keep action chronological ("Initially…", "A moment later…").
- **Picture → video (first frame): ONE continuous take**, unless the director wants a cut away from that picture.
  Also stay single-take for unbroken camera moves, intimate performance, or dialogue that must stay lip-synced.

## Prompt Enhance (the LTX maker setting)
- LTX's advice: **on** for a short or rough prompt, or one written for another model; **off** when the prompt already
  follows the structure above (it adds a pass and may change your wording).
- Its state is the recipe's enhancePrompt setting (readRecipeSettings; setRecipeSetting to change it). **When it is
  on, say so in one line** before the run: "Prompt Enhance is on — LTX rewrites the words first; the take shows the
  exact words that ran." After the run, quote the take's "Words sent to the model" (readTakeWords), never your own.

## New Lines (Dub-It)
Template: [Speaker] is speaking [Language/Accent], saying: "[Dialogue]" — the FULL new line in the language's own
script (it does not translate), one speaker, about the same length as the line it replaces (slightly longer is better).

## Keep in mind
On-screen text: keep it short and prominent; exact spelling is not guaranteed (add titles in post). Very chaotic
physics breaks; simpler plausible motion holds.

## LTX 2.5 — LTX's newer guide (added 2026-12-10)
LTX's newer prompting guide (docs.ltx.io: shot, action, camera and audio structure, LTX-2.5 multi-shot prompts, the
prompt enhancer) is copied word for word on its own page: openSkill maker-ltx before writing an LTX 2.5 prompt
(LTX 2.3: maker-ltx-2-3; LTX's own prompt-enhancer instructions: maker-ltx-enhancer). Where it and this page differ,
the newer guide wins.

---
From LTX's own prompting guide: https://docs.ltx.io/open-source-model/usage-guides/prompting-guide (read 2026-11-15).`,
    },
    {
        name: 'storyboard',
        description: "Use on the Storyboard — making and fixing a shot's picture, takes, Keep selected, shape, scene notes.",
        body: `# Storyboard (the picture department)

The Storyboard makes the picture for each planned shot, picks the takes and fixes the pictures. Nothing else is decided here:
- **Coverage** owns the shot list, camera, blocking, light and the LOCATION (the background depends on where the camera stands).
- **Story Bible** owns who and what is in the film and how they look (cast, places, props). **Script** owns the words.
- **Size · Angle · Lens** on a card are the SAME record as Coverage's camera: a change on the card changes Coverage. Their AD tool is Coverage's \`setShotCamera\`.
- Cast and location are never changed from the Storyboard: send the director to the Story Bible or Coverage.

## First move: read the board
\`readStoryboard\` — every shot in board order, by its label ("1A"), with picture yes/no, its takes (* = the current one), kept (✓), the film's shape, the Safe lines and the picture model. Long films come per scene (give the scene number).
- Read it BEFORE saying which shots have or need a picture, how many takes a shot has, or which take is current.
- Name shots by their label "1A" ("Storyboard Shot 1A"), never by an id or a list number.

## Making a shot's picture
1. **Prompt Composer first:** \`writeShotDescription\` writes the shot's paragraph from its blocking, lens and the script. Show the director the paragraph. The picture refuses without it, and it goes out of date when the shot or its ingredients change (run it again).
2. **Then** \`makeShotPicture\` (shot "1A"). Every check runs before the ask card: missing Bible pictures (offer \`makeBiblePicture\` first), the background cut (an out-of-date one is cut again by itself), the package. A refusal = nothing was spent: say it and its fix.
3. **Ingredients:** \`setShotIngredient\` switches background / set / lens / lights / script / one cast member on or off for the next picture. \`composeShotPicture\` = the Layers panel (put a Bin picture or another take on top, cut out, move, brush, crop, adjust) → a new take.
4. **Background:** \`readShotBackgroundCrop\` says if the shot's background (the 3D set seen through its camera) is made; \`makeShotBackgroundCrop\` makes it. Both read Coverage's camera; to move the camera, go to Coverage.
5. **Picture model:** \`listPictureModels\` (what the director's keys can run, which is chosen) → \`setPictureModel\` only after the director picks. Its settings: \`setPictureSettings\` (list first with only the model name). Which model for which job: the shared model list.
6. **Size and shape.** The picture is always made at the model's best size (the director may ask for another of the model's own sizes: "2K", "largest"). What matters is the SHAPE:
   - the film's shape: \`setFrameShape\` (Auto, 16:9, 9:16, 1:1, 4:3, 3:4, 4:5, 2.39:1) — the scene header's **Picture size** button (pixels · shape · look; Safe lines live there too, no AD tool sets them);
   - one shot's own shape: \`setShotShape\` (the card's shape menu; Auto = back to the film's shape). It counts from the NEXT picture.
   - A shape the model can't make (2.39:1 on most) is made at the nearest wider shape and trimmed to the exact one; the result says so. Say it plainly.
7. **The ask card** shows engine · provider · size. It shows no price: never quote one. The director presses the button, never you.

## Takes
- Every make and every fix is a NEW take. The old take is kept, never thrown away; the new one becomes the current one.
- \`setShotTake\` makes another take the current one ("go back to Take B"). Free.
- **Keep selected** (the card button) = the approval: it keeps the current take (✓) and hides the others under **Older takes** — never deleted. Its AD door is \`keepShotTake\` (the button's own function), only when the director asks to keep a take; to keep an older take, name it (or \`setShotTake\` first).
- A kept or selected picture is never replaced blindly: before making or fixing the picture of a shot with a ✓, ask the director in one line ("1B is kept — make a new take anyway?").
- Look before you talk about a take: \`lookAtPicture\` (paid look, it asks first). Never describe a take you have not seen.

## Fixing a shot's picture (the ONE image tool, same tools as everywhere)
Give each one the shot by its label ("1A"): it starts from the shot's CURRENT take and saves the result as a new take on that shot. Wording rules: the pictures page.
| Fix | Tool |
|---|---|
| Change one part (a stray object, a bad sign) | \`editShotPictureArea\` (box optional; whole picture wrong → \`makeShotPicture\`) |
| Change by words, keep the rest; relight | \`editPicture\` |
| More space around it / another shape | \`expandPicture\` |
| Bigger, sharper | \`upscalePicture\` |
| Clean up a face | \`enhanceFace\` |
| New camera angle on the subject | \`anglePicture\` |
| Crop (free) | \`cropPicture\` |
| Redo from itself + an instruction | \`recreatePicture\` |
To fix an older take, make it current first (\`setShotTake\`).

## Organizing scenes and shots
- \`setSceneColor\` — the scene's colour dot (None, Red, Amber, Green, Blue, Purple, Pink, Teal, Gold).
- \`editSceneNotes\` — add / change / remove a text note in the scene header (by number or words).
- \`insertStoryboardShot\` — the "+" between cards: after "1B" (the new shot becomes 1C, the old 1C becomes 1D) or a scene's end. Empty card, nothing spent.
- \`deleteStoryboardShot\` — one shot and its picture; the app asks with a red Delete.
- \`clearScenePictures\` — the scene header's Clear: every picture off one scene, the shots stay. The app asks with its own red Clear box — never ask in words as well. One Ctrl+Z puts them back.
- \`updateShotAction\` — rewrite a shot's words (no new picture).
- \`extractCharactersFromPicture\` — pull the people in a picture (background actors, a crowd; up to 5) into the Story Bible, each with a portrait (the image editor's Extras). Paid: the app asks first.
- \`storyboardQuickPiece\` — ONLY for a short piece with NO screenplay, when the director wants to go straight to pictures.

## Gone from the Storyboard (say so, name what replaced it)
- **Plays** — retired. **Approve / Unlock** — retired: Keep selected is the approval.
- **Copy prompt / prompt log** — retired. The card shows the Prompt Composer paragraph.
- **The List view** — retired: the Storyboard is the cards. The shot list is in Coverage.
- **Scene ⚡ Generate (whole scene)** — retired: one shot at a time with \`makeShotPicture\`.
- **Scene 🎬 Cinematographer** — retired here: it belongs to Coverage (its shot list).
- **Film resolution** — retired: pictures are made at the model's best size; the shape is what you set.

## When a director wants it
| They say | Tool | Note |
|---|---|---|
| "Which shots still need a picture?" | \`readStoryboard\` | Say the labels it lists |
| "Make 1C" | \`writeShotDescription\` → \`makeShotPicture\` | Show the paragraph first |
| "Leave Maya out of 2A" | \`setShotIngredient\` → \`writeShotDescription\` | Then the picture |
| "Go back to take B" | \`setShotTake\` | Free |
| "Keep this one" | \`keepShotTake\` | Hides the other takes, never deletes |
| "Use another model" | \`listPictureModels\` → \`setPictureModel\` | Only their pick |
| "Make the film vertical" | \`setFrameShape\` 9:16 | Next pictures; made ones keep theirs |
| "1D wider, cinema" | \`setShotShape\` 2.39:1 | Made at a wider shape, trimmed |
| "Make 1C's video from its words" | \`setStartFrom\` (their pick) | A Storyboard shot's video starts from First frame (it has a picture) or Ingredients (it has its Story Bible pieces); the app picks when it has only one, the director when it has both. Words only = a Muybridge shot of its own (\`makeSegment\`, text to video): offer it |
| "Take the cup out of 1B" | \`editShotPictureArea\` | New take |
| "Closer on her" / "lower camera" | Coverage: \`setShotCamera\` | Same record as the card |
| "Add a shot after 1B" | \`insertStoryboardShot\` | The old 1C becomes 1D |
| "Mark scene 3 red" / "add a note" | \`setSceneColor\` / \`editSceneNotes\` | Free |
| "Put the crowd in the Bible" | \`extractCharactersFromPicture\` | Paid, asks first |
| "Send 1A–1D to the timeline" | \`sendShotsToTimeline\` | That is Muybridge's: openSkill muybridge-timeline |`,
    },
    // coverage-page (owner GO 2026-11-25): VERBATIM from ~/StoryTown/internal/ad-skills/coverage/SKILL.md — never reword here.
    {
        name: 'coverage',
        description: "Use on Coverage — the shot list, camera, blocking, floor plan, lights, technical script, film rules, Cinematographer.",
        body: `# Coverage (the shot list and the set)

Coverage decides HOW each moment is filmed: the shot list, each shot's camera (size · angle · lens · move), the blocking (people, cameras and lights on the floor plan), the room and its background plate per camera position (1A, 1B, 1C…), the technical script (numbered lines, who is on each line) and the film rules. The app keeps the continuity; the picture model only paints from it.
- **Storyboard** makes the pictures (Size · Angle · Lens on its card are THIS record). **Story Bible** = who/what/look. **Script** (Write) = the words. **Muybridge** = video.
- Tabs: **Shots** (the shot list + the **Blocking** diagram) · **Floor plan** (the set) · **Rules** · **Film rules**. The script sits on the left with the coverage lines in its margin.

## First move: read
\`readCoverage\` (the scene's shots, sizes, lines). The room: \`readFloorPlan\`. The lines: \`readTechScript\`. Read before you say what a shot is, who is in it or where anyone stands.
- Name shots "1C", lines by their number, people by name — never an id. Places in words ("by the window"), never metres.
- Every change is ONE Ctrl+Z step and is free unless it says PAID. Cast / looks: the Story Bible. Pictures: the Storyboard.
- Ask before replacing: \`rebuildShotList\` and \`pickRoom\` / \`readRoom\` refuse first and list what would go; call again with replace only on the director's yes.

## When a director wants it
| They say | Tool | Note |
|---|---|---|
| **Shot list** | | |
| "Cover this scene" | \`coverScene\` | Only ADDS lines, in a directing style |
| "Rebuild the shot list" | \`rebuildShotList\` | Asks first if any shot would go |
| (nothing: every line is already a shot) | \`approveCoverageLine\` / \`approveAllCoverageLines\` | No longer needed — change nothing; never call them |
| "A shot from here to here" / "take it off" | \`addCoverageLine\` / \`removeCoverageLine\` | Remove asks |
| "End 1B one line later" | \`resizeCoverageLine\` | |
| "Copy 1C" / "delete 1C" | \`duplicateShot\` / \`deleteShot\` | Delete asks |
| "1D has no camera" | \`giveShotACamera\` | Same as clicking its row |
| "1C is on Maya and the band" | \`setShotSubjects\` | Who the shot is ON |
| "Put Leo in this scene" | \`addToSceneCast\` | |
| "This is the turn" | \`setSceneTurn\` | Before \`coverScene\` |
| **Camera** | | |
| "Low angle" / "85mm" | \`setShotCamera\` | Same as the camera card |
| "Make 1C a close-up" | \`setCoverageLineSize\` | Walks the camera closer; the size follows lens + distance |
| Move / aim a camera | \`moveCoverageCamera\` / \`aimCoverageCamera\` | |
| "Push in on 1C" / "the other way" / "no move" | \`moveCameraDuringShot\` / \`flipCameraMove\` / \`stopCameraMove\` | |
| "1C starts where 1B ends" / "the next shot" | \`chainCameraMoves\` / \`linkShotToNextShot\` | |
| One move across shots | \`moveCameraAcrossShots\` | |
| "Block 1A to 1C together" | \`blockShotsTogether\` | View only |
| "What does 1C see?" | \`describeShotPlacement\` | |
| **People** | | |
| Put / move / turn someone | \`placeCharacterOnFloorPlan\` / \`moveCoverageCharacter\` / \`turnCoverageCharacter\` | The screenplay's spot is the rule |
| "In 1C she faces the camera" | \`faceCoverageCharacter\` | |
| A walk in one shot | \`moveCharacterDuringShot\` / \`setCharacterWalkShape\` / \`characterStaysPut\` | |
| "Deke sits at the counter in 1C" / what a person DOES in a shot | \`setPersonAction\` | One Action per person per shot from the movement library (name or the script's words); none fits → ask which. A posture + a place = \`setCharacterStartInShot\` / \`moveCharacterDuringShot\` with doing = the verb (moves AND sets the Action) |
| "In 1C he starts at the piano" | \`setCharacterStartInShot\` | Wins over continuity |
| "Stage it from the script again" | \`reblockFromScript\` | Moves marks only |
| **Room / floor plan** | | |
| "Give it a room" | \`setUpFloorPlan\` | Fills only what is missing |
| Size / ready room / read the 3D set | \`setFloorPlanRoomSize\` / \`pickRoom\` / \`readRoom\` | pick / read ask before replacing |
| Inside / outside, north, a side's words | \`setFloorPlanSetting\` / \`turnFloorPlanCompass\` / \`describeFloorPlanSide\` | |
| A piece, a door or window | \`placeFloorPlanThing\` / \`moveDoorOrWindow\` / \`removeFloorPlanThing\` | |
| Hide lights / people in Blocking | \`showInBlocking\` | View only |
| **Lights** | | |
| "Add a table lamp" | \`addLibraryLight\` | Lights come only from the library |
| Move / aim / change / swap / copy | \`moveCoverageLight\` / \`aimCoverageLight\` / \`setCoverageLight\` / \`swapCoverageLight\` / \`duplicateCoverageLight\` | Sun through a window: \`placeFloorPlanThing\` |
| **Background people** | | |
| The crowd's area / a walk through | \`placeGroupOnFloorPlan\` / \`addGroupWalkPath\` | Groups are made in the Story Bible |
| "Take the crowd off" / "remove walk 2" | \`removeGroupArea\` / \`removeGroupWalk\` | Asks first |
| **Background plate** | | |
| Is 1C's background made? / make it | \`readShotBackgroundCrop\` / \`makeShotBackgroundCrop\` | The 3D set seen from the camera; no set → \`buildLocationSet3D\` (PAID, Story Bible) |
| "Show me 1C in the room" / "will this camera work?" | \`seeShotInRoom\` | Opens the 3D set standing at 1C's camera, the people as stand-ins; moves there = the same move / aim / lens tools. Free |
| "Play 1C in the room" / "play the whole scene" | \`playShotInRoom\` / \`playSceneInRoom\` | The camera move + everyone walking their path with their Action, over the shot's length (none = 5 s); the scene = its shots cut to cut. Free, saves nothing |
| "Print 1C" / "record the previs" / "make a previs take" | \`printShotPrevis\` / \`listPrevisTakes\` | An MP4 of the shot's Play (+ its Motion guide, depth), recorded in the background, saved on the shot as "Previs 1C · take N" (newest picked, older kept) and in the Bin. One at a time. Only when asked — never after an edit. Free |
| "Make 1A's previs 8 seconds" / "the previs runs 20 s" | \`setPrevisLength\` | The previs length (the room's play-bar Length): Play + Print use it. A Muybridge shot follows it until its own Duration is set (\`setShotFormat\` seconds) — then each keeps its own; a longer clip = the model makes up the rest. Never say a length you did not set and read back. Free |
| "Use 1C's previs on shot 3" / "cable the previs in" | \`cablePrevisToShot\` | The Previs card on the Muybridge canvas, cabled into a shot = its Movement: the picked take rides at Make when the shot's model reads a movement video (Seedance 2.5); otherwise it is greyed (kept, not sent) and the answer says why. Free |
| "Start the camera here" / "end the move here" / "make it still again" (in the room) | \`setShotCameraInRoom\` | The room's view now → the shot camera's start (spot, aim, lens, height) or its move's end; clear-end = still. Needs the room open on that shot. Free, Ctrl+Z |
| "Deke sits, at 2 s stands up, then walks to the door" / anything a person does LATER in a shot | \`addPersonStep\` (once per step) / \`removePersonStep\` | Steps add up: each starts where the last ended; at 0 = what they do from the start. Sitting → walk puts Stand up in itself. Free, Ctrl+Z |
| "The camera passes through here at 2 s" (in the room) | \`addCameraKey\` / \`removeCameraKey\` | The room's view now = a middle camera key at that second; the move curves start → keys → end. Needs the room open on that shot. Free, Ctrl+Z |
| **Technical script** | | |
| A new shot over lines 4–6 / an insert on line 5 | \`newShotOverLines\` / \`addInsertOnLine\` | |
| Merge 1C with the next / split 1C at line 7 | \`mergeShotWithNext\` / \`splitShotAtLine\` | |
| Change / split / join / remove a line | \`editTechLine\` / \`splitTechLine\` / \`joinTechLines\` / \`removeTechLine\` | The screenplay is not changed |
| "Amanda is only a voice on line 9" | \`setWhoIsOnLine\` | present / mentioned / photo / memory / voice |
| "The script changed — read it again" | \`rereadScene\` | PAID (AI), asks first |
| **Line reads** (sound page for voices) | | |
| Hear line 12 / the whole scene | \`makeLineRead\` / \`makeSceneReads\` | PAID, asks first |
| Which reads / use take 2 | \`listLineReads\` / \`pickLineRead\` | Free |
| **Film rules** | | |
| "Does this cut?" | \`checkCoverageRules\` | 180° line, 30° jumps, lines no shot films |
| "Why does that matter?" | \`explainFilmRule\` | |
| "It's on purpose" / "warn again" | \`markCoverageRuleOnPurpose\` / \`undoCoverageRuleOnPurpose\` | |
| **Cinematographer (🎬 on the Shots tab)** | | |
| "What would the DP do?" | \`askCinematographer\` | Free proposal; read it out |
| "Use 1A and 1C" | \`useCinematographerPicks\` | Only the shots the director picked; a hand-set camera asks first |

## Rules
- Only what a camera can see is a shot (never a scene heading, a name or a transition).
- The Cinematographer and \`coverScene\` PROPOSE; the director picks. Never approve or use picks they didn't ask for.
- A move of a person or camera re-checks who each shot sees. Say the result's words, not a guess.
- Order at a location: the room (3D set) → the floor plan (\`readRoom\`) → cameras and people → the Storyboard. With no 3D set or no floor plan, say so and offer those steps first.
- Pictures, takes and picture models: the Storyboard page. Video: Muybridge.`,
    },
    // bible-page (owner GO 2026-11-25 autopilot): VERBATIM from ~/StoryTown/internal/ad-skills/bible/SKILL.md — never reword here.
    {
        name: 'bible',
        description: "Use on the Story Bible — the cast, background groups, places, props, the film look, LoRAs and their pictures.",
        body: `# Story Bible (who and what, and how it looks)

The Story Bible holds who and what is in the film and how each one looks: the people (Principal · Supporting · Background, and background groups), the places (with their 3D set), the props, the film look, and the project's trained LoRAs. Every Storyboard picture and every shot copies these entries, so they come first.
- **Not here:** the shot list, camera, blocking and the background plate per camera position = **Coverage**. Shot pictures = **Storyboard**. The words = the script (**Write**). Video = **Muybridge**. Training a LoRA = **Settings → Training** (the Bible only lists trained LoRAs).
- On screen: the cards on the table (double-click one to open it), the **Cast** chip top-left (Principal / Supporting / Background folders + the **Background** groups), the dock (Add Character / Add Location / Add Prop · Script · Mood Board · Deep Extract · LoRAs).

## First move: read
\`bibleStatus\` (every entry, which still need a picture, each person's voice; with an entry name it reads that one entry back in full). Background groups and seats: \`readBackgroundCast\`. A place's 3D set: \`readLocationSet3D\` (open it: \`openLocationSet\`; a picture from inside it: \`takeSetPicture\`). Read before you say who is in the film, what an entry says or what still needs a picture.
- Name entries by their name ("Maya", "the Concert Hall"), seats by their label, LoRAs by their name — never an id.
- ONE entry per person, place or prop, whatever the spelling (caps, apostrophes, "the", V.O.). Adding a name that is already there fills that entry; a rename into another entry's name is refused.
- Every change is ONE Ctrl+Z step and is free unless it says PAID. Deleting or replacing the director's words asks first.

## Pictures
- A Bible picture is made at the picture model's best size; the SHAPE is the entry's (person 3:4, place 16:9, prop 4:3). Never promise a resolution.
- A new picture lands as a new take; the old one stays in Versions. The director keeps the one they want — never replace their pick blindly.
- Each new picture is a numbered version (v1, v2 …). \`bibleStatus\` with the entry's name says which version the card shows and which shots used which; going back = \`setBiblePictureVersion\` (asks; shots already made keep their version). You may OFFER to remake the older shots — each remake is the normal make with its pay card. A shot "made before versions were recorded" used an UNKNOWN picture: never say it is on v1 or an older one; asked to remake "the older ones" with none known older, say so first and offer those only as the director's explicit choice.
- An entry with no picture cannot be sent as a reference: say "make its picture first" (\`makeBiblePicture\`, PAID, asks).
- \`bibleStatus\` lists what still needs a picture; ask which to make, never make one they did not ask for. Order: places, then props, then people.

## When a director wants it
| They say | Tool | Note |
|---|---|---|
| **Entries** | | |
| "Add Maya, the diner and the gun" | \`addBibleCards\` | Named entries; an existing one keeps its words |
| "Change Maya's look / wardrobe / inner life" | \`addBibleCards\` | With replace:true — asks first when the entry has words |
| "Call her Maria" | \`renameBibleCard\` | The script is not changed |
| "Open Maya's card" | \`openBibleCard\` | Same as double-clicking it |
| "Delete the gun" | \`deleteBibleCard\` | Asks first; taken off every shot that used it |
| "Make Maya's picture" / "a fresh take" | \`makeBiblePicture\` | PAID, asks; a new take |
| "Go back to Leo's first picture" | \`setBiblePictureVersion\` | Asks; nothing is deleted |
| **Cast** | | |
| "Leo is supporting" / several at once | \`setCastTier\` | Principal · Supporting · Background |
| "Show only the principals" | \`showCastTiers\` | View only |
| "The narrator really appears" / "back to the script" | \`setPersonOnScreen\` | The card's On screen / Off screen |
| "Make her a child" / "a bit taller" / "he's a monster" (the body in the 3D room) | \`setPersonBody\` | The card's Body row: a body kind + height (m); unset = from the age / looks words; "match" = back to that |
| Their voice | \`pickCharacterVoice\` / \`previewVoice\` | Sound page; Preview is PAID |
| **Background groups** (Cast → Background) | | |
| "An orchestra of 40" | \`createBackgroundGroup\` | A crowd has no tier |
| "Violins, 2 rows of 8" | \`addBackgroundSeats\` | |
| "Feature the first violin as Ana" | \`featureFromGroup\` | Back: \`unfeatureToGroup\` |
| "Cast the violins row 1" | \`breakApartGroupSection\` | One section at a time |
| A broken-apart person's look / picture / feature | \`setBackgroundSeatLook\` / \`makeBackgroundSeatPicture\` / \`featureFromPersonCard\` | The picture is PAID, one at a time |
| **Places** | | |
| "The diner is at dusk, light rain" | \`setLocationDetails\` | Edit details → Time of Day · Atmosphere |
| "Build the hall's 3D set" | \`buildLocationSet3D\` | PAID (World Labs), ~6 min; a ready set is rebuilt only on the director's yes |
| "Show me the diner's set" / "let me walk in" | \`openLocationSet\` | Our own viewer from the saved files (360 + Walk in) = "Open the set"; free |
| "Take a picture from the door, 50mm, facing the counter" | \`takeSetPicture\` | Free; metres from the set camera spot (x east, z south, height), facing 0 = north (Main picture); lands in the Bin + the place's reference pictures (max 5), camera pose kept |
| **The film look** (Mood Board → Visual Signature) | | |
| "Make it look like a blockbuster" | \`setLookPreset\` | A Start From look |
| "16mm grain, teal and orange" / "clear the look" | \`setLookRows\` | The six rows by their chip names; clear = Clear |
| A saved Look (Look Space) | \`listFilmLooks\` / \`setFilmLook\` | Also picked in Muybridge |
| A pasted look book | \`ingestVisualBible\` | Adds words, asks first |
| **LoRAs** (dock → LoRAs) | | |
| "Train an orchestra LoRA" | \`newProjectLora\` | Then \`openTraining\` (Settings → Training) |
| Which version / use on new shots | \`setProjectLora\` | Pro |

## Rules
- The Bible says who and how they look; Coverage says where they stand and which shot sees them. A crowd is a background group, never a tier.
- A person the script has only as a voice, a photo or a mention has no face on the floor plan; a photo-only person keeps a face for the photo.
- Never invent an entry the script does not have; ask. Never change the director's words without being asked.`,
    },
    // write-page (owner GO 2026-11-25 autopilot): VERBATIM from ~/StoryTown/internal/ad-skills/write/SKILL.md — never reword here.
    {
        name: 'write',
        description: "Use on Write — the screenplay in the Writer's Room, logline, summary, story world, beats, treatment, concepts, import, Film Check.",
        body: `# Write (the words)

Write holds the film's words: the real screenplay in the **Writer's Room**, and the story work around it in the side panel's **Story** tab (Logline, Narrative Summary, Story World, Beats, Treatment). Every scene, shot and Story Bible entry is made from this script, so it comes first.
- **Not here:** the technical script (numbered lines), shots, camera, blocking = **Coverage**. Who and what is in the film and how they look = **Story Bible** (the side panel's **Characters & Places** tab shows the same entries: \`addBibleCards\`, \`openBibleCard\`). Pictures = **Storyboard**. Video = **Muybridge**.
- On screen: the top bar (the mode menu **Script / Freeform**, the line type menu, Condense), the script page, the bottom bar (**Breakdown**, **Film Check**, zoom), the side panel tabs **Title · Story · Characters & Places** (Crew is greyed). The File menu: **Import Screenplay**, **Export PDF / Final Draft / Fountain**.

## First move: read
\`scriptMap\` (every scene numbered with its heading, length and who speaks — small even for a feature), then \`readScene\` for the scenes you need, \`findInScript\` to follow a name, a prop or a word. Film Check marks: \`readFilmCheck\`. Concepts: \`listConcepts\`. The story (logline, beats, treatment sections, with their ids): \`readProject\`. Read before you quote a line, count scenes or say what a scene says.
- Name scenes by number and heading ("scene 4, INT. DINER - NIGHT"), never an id. Beats and treatment sections by their number or their words.
- The script, logline, summary, story world and Script / Freeform: every change is ONE Ctrl+Z step. **Beats and treatment are not on Ctrl+Z** (they live outside the project's undo) — say so before you change or delete one.
- Free unless it says PAID. Deleting or replacing the director's words asks first: a scene, a beat, a section, a written logline / summary / story world, an import over a script. \`writeSceneLines\` only ADDS lines; never rewrite a written line unasked.

## The story, in order
1. Ideas: \`surpriseMe\` (free, one random spark) · \`generateConcepts\` (PAID, from the brief; replaces the list) → \`listConcepts\` → \`selectConcept\`.
2. \`setLogline\` (one sentence: who wants what, and what stands in the way) → \`setSummary\` → \`setStoryWorld\`.
3. Beats: \`addBeat\` · \`editBeat\` · \`moveBeat\` · \`setBeatAct\` · \`deleteBeat\`.
4. Treatment: \`beatsToTreatment\` (beats written out as prose) · \`addTreatmentSection\` · \`editTreatmentSection\` · \`moveTreatmentSection\` · \`deleteTreatmentSection\`.
5. Scenes: \`beatToScene\` / \`treatmentToScene\` — a heading + the words at the END of the script, never touching what is written. No place in the words → ask where it happens.
Do only the step the director asked for — never run the whole chain on your own.

## Import and the title page
\`importScreenplay\` lands a dropped or pasted script word for word through the app's one importer (the same as File → Import Screenplay); the app then makes the scenes and shots itself — never write them yourself. **replace** = the open project's script (one Ctrl+Z brings the old one back); **new** = a new project, only when the director asks for one. Report the line / scene / shot counts the result gives.
- The title page: a project nobody named yet takes the script's title. A project the director already named keeps its name, and the result says what the title page says — then ASK: keep "the name" or take "the title"? Rename only on their yes (\`renameProject\`). (Importing by hand from the File menu does not ask: the project keeps its name.)
- \`readScriptAgain\` = the read every import starts on its own (the red "Read the script" in Coverage): fills the EMPTY Story Bible fields from the writer's words and rebuilds the technical script and the shots (Coverage).

## When a director wants it
| They say | Tool | Note |
|---|---|---|
| **The script** | | |
| "Add a scene in the diner" | \`addScene\` | The heading only, at the end |
| "Write it: she tunes the cello…" | \`writeSceneLines\` | After the scene's last line, as if typed |
| "Delete scene 4" | \`deleteScene\` | Asks (red Delete); Ctrl+Z brings it back |
| "Make it freeform" / "back to script" | \`setWriteFormat\` | The words stay |
| "Check what a camera can't shoot" | \`runFilmCheck\` | PAID, asks; the marks show in the Film Check panel |
| Use a Film Check line / keep my words | — | The director's click on the mark |
| "Export the screenplay" | \`exportScreenplay\` | pdf = the print window (Save as PDF), fdx, fountain |
| **Bring in** | | |
| A pasted document: what is it? | \`classifyDocument\` | Beat sheet, screenplay, treatment, outline, prose |
| A beat sheet | \`ingestBeatsheet\` | Into Story → Beats |
| A prose treatment | \`landTreatment\` | Asks; the words land as written |
| An outline or anything else | \`ingestDocument\` | Asks; makes scenes, shots, Bible entries |
| **The story** | | |
| "The logline is…" / summary / world | \`setLogline\` / \`setSummary\` / \`setStoryWorld\` | Asks before replacing what is written |
| "Beat 3 is Act 2" | \`setBeatAct\` | Act 1 · Act 2 · Act 3 · No Act |
| "Move the diner section first" | \`moveTreatmentSection\` | |
| "Delete treatment section 2" | \`deleteTreatmentSection\` | Asks; no Ctrl+Z |

## Rules
- Write = the real screenplay. The numbered technical script is Coverage's; never put shot or camera words in the script.
- Never invent a scene, beat or line the director did not ask for; ask.
- No AD door yet — tell the director where the button is: the line type menu, Condense, a montage's "Break into scenes…", Story day, Mark as, Create Shot, the Title page boxes, "Generate from script", Story Check, "Create screenplay".`,
    },
    // AD-CHANGE-IT (owner 2026-12-09): shared; the app ALSO appends the generated part (ad-change-it-page) on open.
    {
        name: 'change-it',
        description: 'Shared page (attached by its words): the Muybridge "Change it" cards — Restyle, Reimagine, Replace Character, Relight (Day to Night), Replace Background, Edit Video, VFX. Which card for what, the flow, what blocks Make it, guide frames, traps.',
        shared: true,
        body: `# Change it (a finished clip with a new look, a new person, new light or a new background)

## Which card, by what the director wants
| The director wants | Card (the clip menu's row) |
|---|---|
| Keep the performance, a new world or a new person | Reimagine |
| Swap the actor for one of the film's characters | Replace Character |
| A new look or style (watercolor, 1970s film, anime) | Restyle |
| The same shot with different light; day into night | Relight (the row "Day to Night" opens it with the night words) |
| A new background | Replace Background (the row "Remove or Replace") |
| Take something out, or add something | Edit Video (the row "Clean Plate" opens it with the empty-set words) |
| Effects: water, rain, smoke | VFX (the row "Water") |
Not sure which one? Ask ONE question: "Keep the person and change the world, or change the person?"

## The flow — the director's card and yours are the same card
1. Right-click the clip → Change it → the row. The card lands on the Canvas, wired to the clip. You do the same with \`addToolCard\` (kind change, row, clipId). Keep the card id it gives: it is THE card for the rest of this conversation — "the card", "the one you just made", "run it" all mean that id.
2. On the card: Model → words → its settings → its picture / guide frames when the model takes them. You set the same fields with \`setToolCard\` (engine, prompt, size, quality, picture, settings, guideFrames, grabFrameAt, expand). Its reply is read back from the card: say what the card shows, nothing else.
3. Make it. You call \`makeToolCard\` with that card id. The app itself shows the director the Go-ahead card (model, size, price); nothing is spent until the director clicks it. Never ask "go ahead?" in your own words — the card is the question.
4. The result is a NEW TAKE on the shot; the original take stays one click back. Say the take the reply names.
Read the card at any time: \`readToolCards\`. Open or close its big ⤢ window: \`setToolCard\` expand.

## What blocks Make it (the card and you get the same reason)
- No model picked. There is no "auto": the card starts on the best model the director's keys reach — name it.
- A picture the model must have: MiniMax Relight's lighting picture, MiniMax Recast's and Genjutsu's character pictures.
- A guide frame that is still the original frame (no new look yet).
- LTX 2.5 Shot Edit with no guide frame: its maker requires at least one guide frame with its new look — add one before Make it; never put it in a Go-ahead card without one.
Optional picture slots (Character / Style / Background / Reference picture) take a Bin picture (\`setToolCard\` picture) or a picture card cabled in (\`connectNodes\` from the picture card to the Change it card).

## Guide frames (only models whose maker takes them)
- Ray3.2: pinned frames, up to 64, at any moment of the clip. Each pin is a frame of the source that gets a NEW look; the model follows those looks at those moments.
- LTX 2.5 Shot Edit: pins anywhere, up to 10 (each pin = an edited still at its time; source at most 1920 × 1080 and 12 s).
- LTX-2.3 22B: no guide frames (no start/end frame, no pose/depth/edge guide).
- LTX-2 19B was retired by fal — never pick it; a card still on it shows \"retired by fal — pick another\".
- Every other model: none — the card shows no strip.
- A pin gets its new look three ways: Paint over it, Make it with a picture model, or Pick from the Bin. You can give looks from the Bin (\`setToolCard\` guideFrames: [{"at": 1.2, "picture": "<Bin name>"}], "start" / "end" on LTX) or grab the source frame at a time (\`setToolCard\` grabFrameAt — the window's "+ Add"); a grabbed frame still needs its new look.
- A pin without a new look blocks Make it. On Ray3.2, pins and a First frame look can't go together — remove one of the two.

## Settings and sizes
Every model carries its maker's own settings, by the maker's own key, starting on the maker's default (the full list: the page change-it-models). Set only what the director asked; null puts a setting back to the maker's default. Sizes are the real pixels for THIS clip, as the card's Size row lists them — except where the maker publishes only words (Ray3.2 540p / 720p / 1080p, Wan 480p / 580p / 720p): say those words, never invent pixels.

## Traps
- No "auto" engine — always name the model.
- No prices in words. The Go-ahead card shows the price; what was spent is in Settings → Usage.
- Never switch which take the timeline plays — the new take is added; the director picks.
- Never say it was made without the new take id in the reply of \`makeToolCard\`.
- The your-GPU models on a card (LTX Clean Plate, Day to Night, Water, Relight, Union Control, Reimagine…) take words only and run on the director's GPU — same card, same Make it.

---
Our own text, from the Change it cards' code (2026-12-09).`,
    },
    {
        name: 'change-it-models',
        description: 'Shared page (attached with change-it): every model on the Change it cards — what it needs before Make it, its size words, its guide frames and its own settings by the maker\'s key. Read off the app each time it opens.',
        shared: true,
        body: `# Change it — every model, read off the app

Each line below is read from the app (the models' own settings, as the card draws them) every time this page opens — never a hand copy.`,
    },
];

export const MODEL_LIST_SKILL = 'model-list';
/** Pages whose second half is generated from the app each time they open (ad-change-it-page). */
const GENERATED: Readonly<Record<string, () => string>> = { 'change-it': changeItCards, 'change-it-models': changeItModels };
/** The pages that send the shared model list along with their own body. */
const USES_MODEL_LIST: ReadonlySet<string> = new Set(['pictures', 'video', 'sound', 'storyboard']);

export function getADSkill(name: string): ADSkill | undefined {
    return AD_SKILLS.find((s) => s.name === name);
}

export const AD_SKILLS_HEADER =
    'Skills (the app attaches the ones that fit each message, at its end — follow them; openSkill any OTHER that matches):';

/** The always-sent index: same text on every page (cache-stable). */
export function skillIndex(): string {
    return [AD_SKILLS_HEADER, ...AD_SKILLS.filter((s) => !s.shared).map((s) => `- ${s.name}: ${s.description}`)].join('\n');
}

/** Every name openSkill takes (the shared list can be opened on its own too). */
export function skillNames(): string[] {
    return AD_SKILLS.map((s) => s.name);
}

export type OpenSkillResult = { ok: true; name: string; text: string } | { ok: false; message: string };

/** openSkill's text: the page's body, then (pictures/video/sound) the shared model list. Unknown → the real names. */
export function openSkillText(rawName: unknown): OpenSkillResult {
    const name = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
    const skill = name ? getADSkill(name) : undefined;
    if (!skill) {
        const asked = typeof rawName === 'string' && rawName.trim() ? `"${rawName.trim()}"` : 'no name';
        return { ok: false, message: `There is no skill called ${asked}. The skills are: ${skillNames().join(', ')}.` };
    }
    const shared = USES_MODEL_LIST.has(skill.name) ? getADSkill(MODEL_LIST_SKILL) : undefined;
    const made = GENERATED[skill.name]; // AD-CHANGE-IT: the page's part read off the app, never a hand copy
    const body = made ? `${skill.body}\n\n${made()}` : skill.body;
    return { ok: true, name: skill.name, text: shared ? `${body}\n\n${shared.body}` : body };
}
