# Reference — Studio Bridge provider roster (the bridge keeps growing)

> **What this is.** The running registry of providers the **Studio Bridge** routes to, plus the expansion
> candidates we want to add. The bridge is designed to grow one manifest at a time — this doc is where we keep the
> "who's in / who's next" list so it stops living scattered in the work order. Each provider is a row.
>
> **Captured 2026-06-22 by Iris.** Related: `MGP_BUILD_STEPS.md` (the additive-gated build law),
> `CAPABILITY_MAP.md` (capability → bridge status), `MODIFIER_ENGINE_MAP.md` (tool → model), `DIRECTIVE_BYOK_INVARIANT.md`
> (keys per request, no env fallback). The original wiring handoff is in `_archive/HANDOFF_STUDIO_BRIDGE_WIRING.md`.

## ROUTING LAW — direct vendor first, aggregator only as fallback (owner, 2026-06-22)
**When the user has a vendor's DIRECT API key, route to that vendor directly — never through an aggregator
(fal / WaveSpeed / Replicate / OpenRouter) for the same model.** Aggregators add a markup on top of the vendor's
price; the user pays it. So the user saving money depends on us preferring their direct key. Concretely:
- **Priority = direct-vendor adapter ABOVE the aggregator-routed adapter** for the same model (e.g. `nano-banana`
  [Google direct] before `fal-nano-banana`; Luma direct before any fal-Luma; LTX direct before `fal-ltx`).
- Use an aggregator ONLY when (a) the user lacks the direct key, OR (b) the direct API doesn't expose the needed
  capability. **Documented exception:** LTX-2.3 **v2v control** (pose/depth/edge) isn't in LTX's direct API, so that
  ONE capability falls to fal/WaveSpeed — but LTX *generation* (t2v/i2v) should still prefer the direct LTX key.
- This is the cost half of BYOK "invisible to the money" (`DIRECTIVE_BYOK_INVARIANT.md`): same key, least cost.
Every new provider/manifest must set its priority so the direct route wins when its key is present.

## How the bridge takes a new provider (the pattern)

Studio Bridge lives in `src/lib/studio-bridge/`. `route(req, keyBag)` is **server-only** (provider APIs CORS-fail
in-browser; routers import `sharp`). To add a provider:

1. **Manifest** in `src/lib/studio-bridge/manifests/<provider>.ts` — declares the provider's `capabilities`
   (e.g. `inpaint`, `character-composite`, `upscale`, `llm`, `tts`…), a `generate()` that calls the provider API,
   a `costEstimator`, and `wireVerified`. It **self-registers** in `registry.ts`.
2. **Key field** — add the provider's key to the client key bag (`getProviderConfig()`), map it in
   `CLIENT_KEY_TO_ENV` (client field → server env var), and surface an **OrgCard** in Settings so the user can enter it.
3. **Selection** — `getVerifiedProvidersForCapability` filters to `wireVerified` + keyed providers, so the user's
   key picks the provider; never hardcode one. Metering is automatic via `respondWithUsage` on the route.

One key → many models is the high-leverage shape (aggregators below): a single manifest can expose a whole model
catalog under one key.

## Wired today (verified)
- **Google** (`googleKey` → `GOOGLE_AI_API_KEY`) — Gemini / nano-banana image (inpaint, character-composite), LLM.
- **fal** (`falKey` → `FAL_KEY`) — image gen + **Real-ESRGAN upscale** (`fal-esrgan` manifest), LTX video.
- **OpenAI** (`openaiKey` → `OPENAI_API_KEY`) — LLM, image.
- **Anthropic** (`anthropicKey`) — LLM (writing brains).
- **Replicate** (`replicateKey` → `REPLICATE_API_TOKEN`) — manifest exists; **OrgCard input still owed** (recommended provider, nowhere to enter the key yet).

## Expansion candidates (add as manifest rows)

| Provider | API base | Auth | Capabilities for us | Why / notes |
|---|---|---|---|---|
| **Together AI** ⭐ | `https://api.together.ai/v1` | `Authorization: Bearer $TOGETHER_API_KEY` | **LLM** (Qwen, DeepSeek, Kimi, GLM, GPT-OSS, MiniMax), **Image** (FLUX.1 schnell, FLUX.2 pro, **Nano Banana Pro — 2K/4K**), **TTS** (MiniMax Speech, Cartesia Sonic, Orpheus, Kokoro), **STT** (Whisper v3, Parakeet), vision, embeddings | **OpenAI-compatible** → near-drop-in. One key → LLM + image + audio in a single manifest family. Nano-Banana-Pro at 2K/4K is notable given our resolution-floor work (a path to higher-res stills). Also fine-tuning + dedicated GPU. |
| **OpenRouter** | `https://openrouter.ai/api/v1` | Bearer key | LLM only (every writing brain) | Highest leverage for the **brain picker** — one key → every chat model. OpenAI-compatible. |
| **Runware** | — | key | Image (cheapest media) | Cost play for image gen. |
| **WaveSpeed / Fireworks / Groq / Atlas Cloud / Novita** | — | key | LLM / media | Each is one manifest row once MGP-6 (LLM bridge twin) + manifest-cost land. |

⭐ = owner-flagged this cycle (2026-06-22).

## Together AI — add-it checklist (when we build the manifest)
- Base `https://api.together.ai/v1`, OpenAI-compatible (`/chat/completions`, `/images/generations`, audio endpoints).
- Key field `togetherKey` → env `TOGETHER_API_KEY`; OrgCard in Settings; map in `CLIENT_KEY_TO_ENV`.
- Likely **three manifests** under one key: `together-llm` (chat, OpenAI-shaped, streamable), `together-image`
  (FLUX / Nano-Banana-Pro — wire as `inpaint`/`character-composite`/`gen`; expose 2K/4K), `together-audio` (TTS/STT).
- Cost: read Together's per-model token/image rates into the manifest `costEstimator` (don't hardcode — see the
  split-brain cost note in `WORK_ORDER.md`).
- Gate: BYOK matrix — with only a Together key, a chat + an image + (optionally) a TTS call each succeed and show
  the correct provider/model/cost in Usage.
