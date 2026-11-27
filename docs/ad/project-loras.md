# Project LoRAs — every door and reader of "a shot's LoRA" (owner 2026-11-19)

A trained LoRA is a PROJECT asset: a Story Bible entry of type `'lora'` (`src/lib/schema.ts` `BibleEntity.lora`).
Training lives in Settings → Training (Pro); `/training?entity=<id>&kind=<preset>` stays the studio page.

## Before (2026-11-19, what was found)
| Door / reader | Where | What it read | Problem |
|---|---|---|---|
| Shot card (Properties → Advanced → Style LoRA) | `vpb/SegmentSettings.tsx` | `seg.styleLora` = a GPU file name, strength number box (default 0.8) | file names only; "None" = cleared (no way to beat a default); 0.8 is not Lightricks' default |
| Old Output node (Advanced → Style LoRA) | `vpb/MuybridgeOutputNode.tsx` | node `data.styleLora` | legacy: migrated to a shot (`seg.styleLora = d.styleLora`) on restore; stale hover ("local", "models/loras/LTX/", "24 GB card"); lists IC-LoRAs as a "Control" group |
| AD `setShotSettings` / `makeSegment` / `generateVideo` | `ad-muybridge-tools.ts applyStyleLora` | a file name on the GPU | no Bible names |
| Run | `ltx/use-segment-runner.ts shotSettings` → `clip-ai` → `/api/generate-video` → `video-provider-options` → `comfyui buildRecipeInputs` | `seg.styleLora` as is | default 0.8 in four places; sent to recipes WITHOUT a LoRA slot (silently ignored — parked item) |
| Job line (the take's settings) | `use-segment-runner.ts takeSettings` | `shot.styleLora` | file name |
| Kept versions | `stores/training-store.ts kept[entityId]` | browser storage only | not in the project, not cloud-saved |
| Film look "lora" looks | `stores/look-store.ts`, `lib/look-apply.ts` | the Storyboard's FLUX picture graph | NOT a video shot reader (pictures only) — left alone |

## After — ONE resolver
`shotLora(shot, project, pick, onGpu?)` in `src/lib/project-lora.ts` (pure). Every reader calls it:
the card (SegmentSettings), the run (`shotSettings` + the pre-run gate `readyShotLora`), the job line (`takeSettings`),
the AD (`setShotSettings` result + `bibleStatus` LoRA lines). Lock: `src/__tests__/project-loras-lock.test.ts`.

`seg.styleLora` (migration-free — old shots keep working):
- unset → the project default applies (a LoRA entry's "Use on new shots": all GPU shots / these scenes);
- `'none'` → the director picked None: no LoRA, beats the default;
- `'bible:<entry id>'` → a project LoRA, by id (identity by id; the entry's version in use gives the GPU file);
- `'<folder>/<name>.safetensors'` → a GPU file (old shots + the GPU's other style files).
Strength: `seg.styleLoraStrength` else Lightricks' default **1.0** (docs.ltx.io/open-source-model/usage-guides/lo-ra:
"If a card does not give a starting value, test at `1.0` first"; no universal cap — the slider is 0–2, centred on 1.0).

## Doors (one action, two doors)
| Action | Button | AD | Function |
|---|---|---|---|
| Read the project's LoRAs | Story Bible → LoRAs panel | `bibleStatus` (LoRA lines) | `loraLines(project)` |
| New LoRA entry ("What do you want to train?") | LoRAs panel / Settings → Training "+ New LoRA" → `TrainKindMenu` | `newProjectLora` (kind + options) | `createProjectLora(name, kind, answers)` |
| Version in use / Use on new shots | LoRA entry: version menu, "Use on new shots" | `setProjectLora` | `setLoraVersion`, `setLoraUse` |
| Train / Train more | LoRA entry button; Settings → Training | `openTraining` | `trainingHref(entry)` / `openTrainingDoor` |
| A shot's Style LoRA + strength | shot card Advanced → Style LoRA + Strength slider | `setShotSettings` / `makeSegment` `styleLora` (Bible NAME first, then file; ambiguous refused) | `setShotStyleLora` |
| Put the version on the GPU | card line "install it"; the run (auto, before sending) | the run | `installLoraVersion(entryId)` |
| Keep a trained version | Training Studio → Result → Use this one | (studio) | `training-store keepVersion` → also writes the entry |

## Rules
- A `'lora'` entry is user-made: never pruned by the script merge, never re-extracted, never a cast/place/prop, never
  sent to a picture/script prompt (`isStoryEntity`).
- A picked LoRA on an engine that can't take one (not your GPU, Fidelity, or a GPU recipe with no LoRA slot —
  `LORA_SLOT_RECIPES`, pinned to `workflows/*/manifest.json`) → the card says "This engine can't use a LoRA — it will run
  without it"; nothing is sent. A project default only applies to shots whose engine can take it.
- A project LoRA whose version is not on the connected GPU: the run installs it first (`installLoraVersion`), or stops
  with "The Orchestra LoRA isn't on your GPU yet — install it" (+ the card's one-click Install). Never runs without it.

## "What do you want to train?" — the first screen of training (owner 2026-11-19)
Lightricks' own LoRA kinds (ltx.io/blog/when-to-train-a-lora, ltx.io/model/ltx-trainer), in `src/lib/training/lora-kinds.ts`;
the menu is `src/components/bible/TrainKindMenu.tsx` (Story Bible "+ New LoRA" and Settings → Training: the same list, one flow).
A card → a form with ONLY that kind's fields → the entry is made → straight on to the studio's shared steps (upload → captions → train).

| Kind | Asks | Trains with (existing preset, `presetFor`) |
|---|---|---|
| Subject / Character (a person, a dog, a product) | name · trigger · "Include their voice?" · "This is a real person" | `actor` (voice off = its "Learn the voice" off) |
| Style (grade, grain, light) | name · trigger | `look` |
| Motion (orchestra playing, ants digging, cars moving) | name · trigger · "Does the sound drive it?" | yes = `music` (A2V, Lightricks `a2v_lora.yaml`) · no = `look` (standard video LoRA) |
| Voice / Sound (one singer, one engine) | — "Coming next — needs the GPU side built (Lightricks trainer supports it)." | nothing made |
| Control (IC-LoRA: follow pose/depth from a video) | — same "Coming next" line | nothing made |

- The kind + answers are saved on the entry (`lora.kind`, `realPerson`, `voice`; `learns` = the preset), so Train / Train more skip the
  menu (`trainTargetOf`). Entries made before the menu: kind from the preset (`kindOfPreset`). Old **Performance** entries
  (your take → this character, paired clips) are a Control LoRA (IC-LoRA) and keep training as they are; new ones wait for Control.
- Person checks (people count, one person, consent) = Subject + "This is a real person"; the voice line = "Include their voice?"
  (`checksOf` in training-readiness.ts). A character's "Train this actor" = a real person with their voice.
- No clip lengths on this flow: the music default 97 frames stays; "Clip lengths: Auto" stays a quiet Advanced option in the studio.

### Next build (not built)
- **Voice / Sound** LoRA — the pod side (Lightricks' trainer supports audio-only LoRAs); then the card opens a form.
- **Control** LoRA (IC-LoRA from pose / depth / edges) — the pod side for the reference-video preprocessing; then the card opens a form.
