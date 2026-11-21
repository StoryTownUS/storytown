# 🎬 Story Town — AI Operations Layer

> **Last updated: March 10, 2026**

> **START HERE** if you're trying to understand how Story Town's AI works.
> This is the centralized intelligence layer — every AI call in the app goes through here.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    STORY TOWN UI                            │
│  (WizardShell, ScreenplayEditor, ReviewPage, Storyboard)   │
└──────────────┬──────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────┐
│                   API ROUTES (Next.js)                       │
│                                                             │
│  /api/generate-story   → Story concepts + shots             │
│  /api/generate-image   → Storyboard/hero images             │
│  /api/generate-video   → Motion from storyboard frames      │
│  /api/import-screenplay→ Parse + enrich imported scripts    │
│  /api/chat             → Writers Room brainstorming chat    │
│  /api/llm-logs         → AI activity monitoring             │
└──────────────┬──────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────┐
│              THIS LAYER — src/lib/llm/                       │
│                                                             │
│  llmClient.ts    → Single gateway for ALL text generation   │
│  llmModels.ts    → 🎛️ MODEL SWITCHBOARD (change models here)│
│  llmTypes.ts     → Shared types (AITask, AIChannel, etc.)   │
│  llmPricing.ts   → Cost estimation per model                │
│  llmLogger.ts    → Activity logging for Settings panel      │
│  llmNormalize.ts → Normalize responses across model APIs    │
│  index.ts        → Public exports                           │
└──────────────┬──────────────────────────────────────────────┘
               │
               ▼
┌─────────────────────────────────────────────────────────────┐
│                  EXTERNAL PROVIDERS                          │
│                                                             │
│  OpenAI API        → GPT-4o, GPT-4o-mini, GPT-5 (text)    │
│                    → DALL-E 3, GPT Image (images)           │
│  Google AI         → Imagen 3 (images), Veo (video)         │
│  SiliconFlow       → FLUX.1 (images)                        │
│  Fal.ai / LTX      → LTX Video 2.1 (video)                │
│  ComfyUI (local)   → Local RTX GPU generation               │
└─────────────────────────────────────────────────────────────┘
```

---

## 🎛️ Model Switchboard — `llmModels.ts`

**This is the ONE file to change when swapping models.**

Every AI text task in the app has a named task ID. Each task maps to a model.
To change what model a task uses, edit `TASK_MODELS`:

```typescript
// Current assignments — two-tier GPT-5.6 routing (see llmModels.ts TASK_MODELS)
// TIER 1 — GPT-5.6 Sol (creative / complex structured output):
'story-writer':       → gpt-5.6-sol   // Story generation pipeline
'screenplay':         → gpt-5.6-sol   // Screenplay formatting/suggestions (top FILMABILITY adherence)
'enricher':           → gpt-5.6-sol   // Shot enrichment with visual prompts
'narrator':           → gpt-5.6-sol   // Voiceover narration
'shot-breakdown':     → gpt-5.6-sol   // Sentence-level visual decomposition
'cinematographer':    → gpt-5.6-sol   // Shot planning
'open-thought':       → gpt-5.6-sol   // Creative collaborator
'develop-chat':       → gpt-5.6-sol   // AD creative producer
'document-extractor': → gpt-5.6-sol   // Structured extraction from real-world doc images

// TIER 2 — GPT-5.6 Luna (cheap extraction / classification):
'bible-extractor':    → gpt-5.6-luna  // Visual Bible character/location extraction
'vision-analyzer':    → gpt-5.6-luna  // Image analysis (reference photos)
'photo-analyzer':     → gpt-5.6-luna  // Analyze uploaded reference photos
'continuity':         → gpt-5.6-luna  // Continuity checking across shots
'continuity-fixer':   → gpt-5.6-luna  // Auto-fix continuity issues
'import-enrich':      → gpt-5.6-luna  // Enrich imported screenplay shots
'import-summary':     → gpt-5.6-luna  // Generate story summary on import
'general':            → gpt-5.6-luna  // Brainstorming chat & catch-all

// DEFAULT_LLM_MODEL (untyped tasks) → gpt-5.6-terra (balanced workhorse)
```

### To change a model:
```typescript
// Example: switch brainstorm chat to the balanced tier
'general': 'gpt-5.6-terra',

// Example: upgrade a task to the flagship
'story-writer': 'gpt-5.6-sol',
```

---

## Pipeline Flow — How a Story Gets Made

```
1. USER INPUT (WizardShell)
   ├── Story type, constraints, creative controls
   └── OR: imported screenplay / direct writing

2. STORY GENERATION (/api/generate-story)
   ├── Task: 'story-writer' → generates narrative + beats
   ├── Task: 'enricher' → enriches each beat with visual prompts
   └── Output: GeneratedConcept with scenes, shots, visual prompts

3. CONCEPT SELECTION (ConceptSelection.tsx)
   └── User picks best concept → stored in wizardStore

4. STORY DEVELOPMENT (StoryDevelopment.tsx)
   └── User edits beats, script text, visual prompts

5. IMAGE GENERATION (/api/generate-image)
   ├── Provider: ComfyUI (local) → FLUX via RTX GPU
   ├── Fallback: SiliconFlow → FLUX.1 cloud
   ├── Fallback: Google → Imagen 3
   └── Fallback: OpenAI → GPT Image / DALL-E 3

6. VIDEO GENERATION (/api/generate-video)
   ├── Provider: LTX Video 2.1 (via Fal.ai)
   └── Fallback: Google Veo

7. REVIEW & EXPORT (ReviewPage)
   ├── Storyboard → grid view with zoom
   ├── Muybridge → motion sequence cards
   └── Visual Bible → character/location references
```

---

## Key Files Outside This Directory

| File | Purpose |
|------|---------|
| `src/stores/wizard-store.ts` | Central state: concepts, shots, selections |
| `src/stores/screenplay-store.ts` | Screenplay editor state (Slate lines) |
| `src/lib/screenplay-model.ts` | Screenplay parsing, formatting, validation |
| `src/lib/shot-grammar-engine.ts` | Deterministic shot decomposition from scenes |
| `src/lib/providerStore.ts` | User API keys + provider preferences |
| `src/components/SettingsPanel.tsx` | Settings UI (keys, AI ops monitor) |

---

## Cost Monitoring

Every AI call is logged via `llmLogger.ts` → visible in **Settings → AI Operations**.
Cost estimates are computed by `llmPricing.ts` based on token counts per model.

---

## Adding a New AI Task

1. Add the task name to `AITask` type in `llmTypes.ts`
2. Add model assignment in `llmModels.ts` → `TASK_MODELS`
3. Use `generateText({ task: 'your-task', prompt: '...' })` in your API route
4. Done — logging, cost tracking, and model routing are automatic
