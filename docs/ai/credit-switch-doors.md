# Every door that runs a text / picture-reading AI — and how it switches when that AI runs out of credit

Job **ai-switch-offer** (owner GO 2026-11-29). ONE switch for all of them: `routeWithCreditSwitch`
(`src/lib/studio-bridge/credit-switch.ts`). `generateText` (`src/lib/llm/llmClient.ts`) and `bridgeText`
(`src/lib/llm/bridge-text.ts`) both go through it, so a route that calls either one is on the switch.

**The rule:** a brain the user **picked by name** (Settings → Brain, sent as `brain`) never switches on its own: the
route answers **402** with the plain line ("OpenAI says your credits ran out. Use Claude Sonnet 5.5 (Anthropic)
instead?"), `offers` (only the brains the user's keys reach) and `fix` (why + the maker's add-credits page).
**Brain: Auto** moves to the next brain the keys reach and the answer carries `switched` ("OpenAI is out of credits —
using … via Anthropic now"). No other key → the line says "Add a key in Settings → AI keys." with no offer.

**Server side:** every route's catch asks `aiSwitchFailure(err, tag)` (bridge-text.ts) first, or answers with
`bridgeTextFailure`. **Client side:** `offerFromBody(body, what, retry)` / `offerFromError(err, what, retry)` show the
SAME pop-up as the AD and the script read (`offerBrains`, brain-offer.ts): [Use X] = `setSelectedBrain` + the same
request again. `saySwitched(body)` says the Auto line. Lock: `src/__tests__/ai-switch-offer-lock.test.ts`.

"Before" = what the user saw when the AI was out of credit, before this job.

| Route | Client caller(s) | Brain | Before (out of credit) |
|---|---|---|---|
| `/api/analyze-location-image` | BibleStudio "Add zone" | picked by name (now sent) / Auto | nothing: the zone kept the file name, silently |
| `/api/analyze-photos` | PhotoUpload (no live screen mounts it) | picked by name / Auto | "Photo analysis failed: …" + the maker's words |
| `/api/analyze-vision` | ProjectAnchor (no live screen mounts it) | picked by name / Auto | "Failed to analyze vision. Please try again." |
| `/api/classify-content` | _legacy OpenThoughtPanel | picked by name / Auto | the maker's raw words |
| `/api/extract-bibles` | VisualBiblePanel (no live screen mounts it) | picked by name | the maker's raw words |
| `/api/extract-document` | ai-chat/ingest (StoryChat + the AD's import), DocumentUpload (unmounted) | picked by name (now sent) / Auto | the maker's raw words |
| `/api/extract-entities-v2` | bible-extraction-v2 (Story Bible read) | picked by name / Auto | "LLM request failed: …" |
| `/api/generate` | services/api generateConcepts* → use-generation-actions | picked by name | "LLM request failed: …" (503) |
| `/api/generate-screenplay` | services/api generateScreenplay → use-concept-pipeline, use-campaign-actions | picked by name | the maker's raw words |
| `/api/generate-vo` | use-concept-pipeline | picked by name | the maker's raw words |
| `/api/generate-logline` | LoglineBar | picked by name | the maker's raw words |
| `/api/generate-identity` | use-story-identity | Auto only (bridgeText) | 402 plain line, no pop-up |
| `/api/condense-screenplay` | use-condense, services/api | picked by name (bridgeText) | 402 plain line, no pop-up |
| `/api/redigest-scenes` | use-condense | picked by name | the maker's raw words |
| `/api/import-screenplay` | no client caller found (grep) | Auto only | every scene quietly became a skeleton |
| `/api/montage-breakdown` | MontageBreakdownDialog | picked by name | the maker's raw words |
| `/api/read-set-room` | coverage/location-set-actions "Read the room" | Auto only | "The room reader didn't answer: …", no switch |
| `/api/continuity-check` | ad-continuity (askContinuityEye, lookWithEye) | picked provider / Auto | its OWN loop: switched even a picked brain; replaced by the shared switch |
| `/api/bible/extract-individuals` | storyboard-doors extractCharactersFromPicture | picked by name (now sent) / Auto | already bridgeText (not Gemini direct any more); Auto only, "Vision analysis failed: …" |
| `/api/enrich-story` | ScreenplayEditor (vision-check answers) | picked by name (bridgeText) | nothing: console only |
| `/api/enhance-shot-prompt` | Prompt Composer / Enhance | picked by name (bridgeText) | already on the switch (2026-11-23) |
| `/api/film-spell-check` | Film Check | picked by name (bridgeText) | already on the switch |
| `/api/training/caption` | training captioner | fixed brain (bridgeText) | already on the switch |
| `/api/technical-script` | technical-script/run.ts | picked by name | already: the pop-up with [Use X] |
| `/api/chat` | screenplay chat | picked by name (bridgeText) | already on the switch |
| `/api/chat/open-thought` | the AD chat | AD brain table / picked | already: [Use X] in the chat |
| `/api/ad-chat-summary` | AD chat summary | Auto (cheapest) | already on the switch |

## Engine lists ("available")
`getAvailableProviders(keyBag)` / `getCapabilityStatus(keyBag)` (`src/lib/providers/index.ts`) read the USER's key
bag, never `process.env`. `/api/capabilities` passes its request's key bag. `/api/providers` is a GET with no keys, so
it lists nothing as available; its live reader (`use-vpb-generation`) reads only its `comfyui` status, and its other
reader (VisualBiblePanel) is not mounted. bible-auto-roll already picks from the user's keys (Bridge S3).
