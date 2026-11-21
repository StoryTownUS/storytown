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
- **Length:** a shot only takes the lengths its engine makes (LTX 2.5 Fast: 6 s is its shortest). Any other length is set to the nearest one and said ONCE — pass that line on, don't add your own.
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
| **FX** / **Transition** / **Reframe** | A look with its knobs / a transition and its seconds / a frame shape. Not cabled to shots |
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
| "Add a prompt / emotion / FX / transition / reframe card" | \`addCanvasCard\` (prompt and emotion can be cabled into a shot at once) | free |
| "Change that card / make it stronger" | \`setCanvasCard\` | free |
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
| "Start from the picture / the ingredients" | \`setStartFrom\` — ONLY the director's pick (ask "First frame or Ingredients?"); the app refuses one they didn't say | free |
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
| "Import my clips / files" | \`importMediaFromDisk\` → a Pick files button appears; the director presses it | free |
| "Swap this clip for a file" | \`replaceClipFromDisk\` → a Pick the file button; the director presses it | free |
| "Put that clip from Assets on the timeline" | \`readMediaAssets\` → \`placeMediaOnTimeline\` (insert pushes along · overwrite covers, asks first) | free |
| "Load my Premiere / Resolve / Final Cut edit" | \`importTimeline\` (the director clicks Import) | free |
| "Export the movie" | \`exportTimeline\` video (MP4 = h264; ProRes and VP9 too) → \`readExport\` for progress | free |
| "Export for Premiere / DaVinci" | \`exportTimeline\` package — one zip: Premiere XML + FCPXML + every clip in media/ (real names); say the zip name + where it went | free |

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
| **Upscale** | Makes the clip bigger and sharper: this IS "make it 4K" (3840 × 2160). Engines: SeedVR2, FlashVSR, Topaz Video Upscale, Bria Video Upscaling (fal key); LTX upscalers on the director's own GPU | paid, by the second |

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

## Make it 4K
"Make it 4K", "make it bigger", "upscale it" on ANY clip = an **Upscale card set to 3840 × 2160**:
\`addToolCard\` upscale → \`setToolCard\` (width 3840, height 2160) → the card → \`makeToolCard\` after the OK.
On a finished timeline shot, \`makeIt4k\` does the same set-up for you: it ADDS that Upscale card (nothing runs, nothing
is billed) and gives its card id; run it with \`makeToolCard\` only after the OK. Only a shot made with LTX on the
director's own GPU is re-rendered in place by \`makeIt4k\` (a new take, several minutes). Never say 4K needs a GPU.

## Rules
- Set ≠ make. "Set up the Grade card" = \`setToolCard\`. "Grade it" = \`makeToolCard\`, after the director's OK.
- A job still being made is kept on the card. Leaving the page doesn't lose it; check it with \`readToolCards\` (or
  \`makeToolCard\` with its check-only switch), never send a second paid job for the same thing.
- A Matte result goes into a Merge card. Matte has no Send to timeline of its own.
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
| New picture | Nano Banana Pro | GPT Image 2 · Nano Banana 2 · Recraft V4 [pro] | Text on a poster or cover: GPT Image 2 first |
| Edit inside a picture | Nano Banana Pro (edit) | GPT Image 2 · Seedream 4.0 Edit · FLUX.1 Kontext [pro] | |
| Extend a picture | FLUX.1 Fill | Bria Expand · Nano Banana Pro (reframe) | Bria Expand needs no mask: give it the shape (16:9 etc.) |
| Bigger / sharper picture | Topaz Generative Upscale | Real-ESRGAN | |
| Fix a face | Face Enhancement | CodeFormer | Both run through \`enhanceFace\` (its engine = the model's name). Only models the Face tool lists can run. Some change the size: say the size it came back at |
| Cut out / remove the background | Bria RMBG 2.0 | BiRefNet v2 | Plain cut-outs are pixel work. The AD has no cut-out tool yet: send the director to the picture editor |
| Relight | IC-Light V2 | Nano Banana 2 | |
| New angle of a character | Qwen Multi-Angle | Nano Banana 2 | |
| Animate a still | Seedance 2.0 | Kling 3.0 Pro · MiniMax H3 Max · LTX 2.5 · Wan 3.0 | Cheap draft: Grok Imagine 1.5 |
| Clip from words | Kling 3.0 Pro | MiniMax H3 Max · Happy Horse 1.1 · LTX 2.5 | |
| Clip with its own sound / from audio | Seedance 2.5 | Veo 3.1 · LTX 2.5 Pro · LTX 2.3 Quality | Veo 3.1 also takes a first and last picture |
| Change a clip | Kling O3 Edit | Luma Modify · MiniMax H3 Max Turbo | |
| Extend a clip | MiniMax H3 Max Turbo | LTX 2.3 (extend) | |
| Sharper / 4K clip | SeedVR2 | LTX (Make it 4K) | |
| Lip-sync | Sync Lipsync 2.0 | MiniMax H3 Max Lip Sync · LivePortrait | |
| Voice | Eleven v3 | ElevenLabs Multilingual v2 (very long reads) · MiniMax Speech-02 HD · OpenAI TTS | |
| Sound effect | ElevenLabs Sound Effects v2 | CassetteAI | |
| Music | ElevenLabs Music | Stable Audio 2.5 (instrumental) | |

## Limits the app keeps (it refuses or snaps; say it plainly)
- LTX-2 19B makes tall (9:16) shots at their real size. LTX 2.5 Fast / Pro from sound and fal Kling 2.6 make ONE size (no size choice).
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
        description: 'Shared page (not in the index): the your-GPU change-it tools — Clean Plate, Day to Night, Water, Relight, Remove or Replace, Layout to Render, Union Control, Reimagine. Opened from runGpuTool / listGpuTools.',
        shared: true,
        body: `# Your GPU: change the shot (Clean Plate, Day to Night, Water, Relight, Remove or Replace, Layout)

## What it does
- **Clean Plate** (runGpuTool tool=clean-plate) — removes the people and moving things, keeps the empty set: same place,
  same light, same camera move.
- **Day to Night** (runGpuTool tool=day-to-night) — turns a day shot into night; only the light changes.
- **Water** (runGpuTool tool=water) — adds water: waves, splashes, spray, wet surfaces.
- **Relight** (runGpuTool tool=relight) — relights an OUTDOOR shot to a hard, low sun from the right (the one light
  direction it has; LTX-2.3 Relight). words = the look.
- **Union Control** (runGpuTool tool=union-control, words REQUIRED = the new look) — keeps the clip's shapes and
  movement (its depth) and makes a new look from the words. Made at the clip's shape, shorter side 544 (the recipe's
  size — say it). The SAME person stays (depth keeps the face/build); for a different person use Reimagine with a
  reference later.
- **Reimagine** (runGpuTool tool=gpu-reimagine, words REQUIRED = who/what the performer becomes) — keeps the
  performance and movement, changes the world/person. Shorter side 544. Motion paths are off (no path drawing yet).
  These two are the GPU's video-to-video: a shot set to "LTX-2.5 22B Distilled · IC-LoRA Union Control · your GPU" is made from its source CLIP
  with this tool, never from the shot card.
- **Instant Shave** (tool=instant-shave) — removes a beard / mustache / stubble, same person and movement (≤121 frames,
  made at 25 fps, 544 short side — its card). **Cross-Eyed** (tool=cross-eyed) — a close-up portrait with crossed eyes
  (LTX-2.3 only). words = who is in the shot.
- **Remove or Replace** (tool=remove-replace), **Layout to Render** (tool=layout-to-render) — not available yet;
  \`listGpuTools\` says why today.

## When a director wants it
- "I need the empty set / a background plate / take the people out" → Clean Plate.
- "Make it night", "day for night" → Day to Night.
- "More water", "a bow wave", "make the street wet" → Water.
- "Golden hour", "low sun from the side", "relight this exterior" → Relight (one direction only: from the right).

## Inputs
- A finished video clip on the timeline (clipId from \`readTimeline\`).
- words (optional): a short description of the shot ("a fishing boat on a calm sea"). Without words the shot's own prompt
  is used. The tool's own trained words are added by the app — never write trigger words yourself.

## What it makes (a NEW take on the same clip, nothing overwritten, a new seed)
- The clip's own shape at its short side (to 32 px, up to 1088): a 768×384 clip comes back 768×384, 1920×1080 about
  1920×1088. Same length as the clip, sound kept.
- Relight: the clip's shape at a short side up to 704 (768×384 → 768×384, 1920×1056 → 1280×704), up to 5 s.

## Limits
- About a minute for a 2-second clip on an A100; your GPU time (it asks first).
- Water's change is modest; Day to Night keeps the framing, not the exposure of practical lights.

## How to check the result
- \`listGpuTools\` with the clipId says the W×H and length before the run.
- After the run the app reads the saved file: W×H within one 32-px step of the promise and the clip's length — or the run
  FAILED. Say the W×H and length the result names; after a reload, \`checkClipTakes\`.

---
Our own text, from workflows/LTX-TOOLS-STATUS.md and the smoke records (2026-11-12).`,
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

---
From LTX's own prompting guide: https://docs.ltx.io/open-source-model/usage-guides/prompting-guide (read 2026-11-15).`,
    },
];

export const MODEL_LIST_SKILL = 'model-list';
/** The pages that send the shared model list along with their own body. */
const USES_MODEL_LIST: ReadonlySet<string> = new Set(['pictures', 'video', 'sound']);

export function getADSkill(name: string): ADSkill | undefined {
    return AD_SKILLS.find((s) => s.name === name);
}

export const AD_SKILLS_HEADER =
    'Skills (craft playbooks; call openSkill when a request matches, before choosing a tool or wording a request):';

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
    return { ok: true, name: skill.name, text: shared ? `${skill.body}\n\n${shared.body}` : skill.body };
}
