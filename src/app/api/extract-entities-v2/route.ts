/* ═══════════════════════════════════════════════════════════════
   Pass 2 — Semantic entity extraction (Bible deep-extraction)
   POST /api/extract-entities-v2

   The "intelligence" pass. Per-entity retrieval + two registers
   (faithful / generative) + global story-context header.

   Design: .hermes/plans/bible-extraction-spec.md §3, §5.
   - Pass 1 (deterministic, client-side entity-extractor) provides the
     scene↔entity INDEX + creativeBeats. This route consumes a per-entity
     SLICE (only that entity's scenes) — NEVER the whole 90-page script.
   - StoryContext (logline/synopsis/themes) rides EVERY call so creative
     output serves the whole story.
   - register='faithful' → extract only what's on the page.
     register='generative' → for creative beats, PROPOSE looks with a
     rationale; each flagged source:'ai-creative'.

   HOUSE LAWS:
   - BYOK: keys come from the request body (user's key bag) ONLY — never
     process.env, never logged. Mirrors /api/extract-bibles.
   - Loud errors: failures return a real error status, never a silent
     empty-success.
   ═══════════════════════════════════════════════════════════════ */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { canRun } from '@/lib/studio-bridge/key-access';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit, requestUserKey } from '@/lib/rate-limit';
import { generateText } from '@/lib/llm/llmClient';
import type { StoryContext, CreativeBeat } from '@/lib/schema';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';

export const runtime = 'nodejs';

/* ─── Request shape ─── */

type EntityKind = 'character' | 'location' | 'prop';
type Register = 'faithful' | 'generative';

interface ExtractEntityV2Request {
    /** The entity to extract, by name (id-stable upstream). */
    entityName: string;
    entityKind: EntityKind;
    /** ONLY this entity's beats — the retrieved slice (never the whole script). */
    entityBeats: string;          // scene text where this entity appears
    /** Global intent — rides every call (spec §5.1). */
    storyContext: StoryContext;
    /** Which register to use for this entity (Pass 1 flags creative beats). */
    register: Register;
    /** Creative beats overlapping this entity (only when register='generative'). */
    creativeBeats?: CreativeBeat[];
    /** BYOK — user's key bag (never env). */
    openaiKey?: string;
    googleKey?: string;
    anthropicKey?: string;
    openrouterKey?: string;
    falKey?: string;
    llmKeys?: { openaiKey?: string; googleKey?: string; anthropicKey?: string; openrouterKey?: string; falKey?: string };
    brain?: string;
}

/* ─── Prompt builders ─── */

function contextHeader(ctx: StoryContext): string {
    const parts: string[] = [];
    if (ctx.logline)  parts.push(`LOGLINE: ${ctx.logline}`);
    if (ctx.synopsis) parts.push(`SYNOPSIS: ${ctx.synopsis}`);
    if (ctx.tone)     parts.push(`TONE: ${ctx.tone}`);
    if (ctx.themes?.length) parts.push(`THEMES: ${ctx.themes.join(', ')}`);
    return parts.length
        ? `[STORY CONTEXT — the whole film; make every extraction serve it]\n${parts.join('\n')}\n`
        : '[STORY CONTEXT] (none provided — extract conservatively)\n';
}

const FAITHFUL_RULES = `
You are a film production breakdown assistant. Extract ONLY what the pages state or
directly imply. Do NOT invent. Discipline over creativity.
For a CHARACTER, first build a BASE PROFILE (the canonical card): gender, age, hair,
distinguishing features, base wardrobe/clothing, a 1-line personality summary, and a
short psychological profile (motivation/inner conflict) — all grounded in the pages.
THEN return distinct appearance STATES ("looks") across the beats: for each, the scene
it starts (sceneHint = the [Sc N] label of that scene, e.g. "Sc 4"), a short keyword (e.g. "Mud", "Dirty", "Newborn"), wardrobe items, makeup/FX,
props held, and emotional state. Pay attention to lines that change wardrobe/makeup
(e.g. a character becomes tired and dirty) — each is its own look. Mark isGroup=true if
this is a plural background crowd (e.g. "Readers") rather than a principal.
For a LOCATION, build a base description, then return zones (spatial sub-places the
camera points at) and states (temporal changes, e.g. Pristine -> Shattered).
For a PROP, return its description and arc across the beats.
SHOOTABILITY (hard rule): every value must be something a camera can photograph.
- "age" MUST be a number, a range (e.g. "mid-30s"), or a physical descriptor
  (infant → ancient). NEVER an abstraction ("timeless", "eternal", "ageless"). If a
  character is an eternal/digital/mythic being, give the AGE THEY APPEAR (e.g. "ancient",
  "appears 30s") — never the concept.
- Do NOT put unshootable abstractions (timeless, eternal, infinite, omnipresent,
  formless, metaphysical…) in any physical field; describe the visible form instead.
Return ONLY valid JSON.`;

const GENERATIVE_RULES = `
You are a film production breakdown assistant AND a creative collaborator. First build a
BASE PROFILE grounded in the pages (see below). THEN, for beats the writer left
DELIBERATELY OPEN (montage / timeless / dream / style-morph), you may INVENT — propose
specific, production-ready looks the writer did not spell out, but every invention MUST
serve the STORY CONTEXT above (echo its themes/tone).
For each proposed look: a keyword, the scene anchor (sceneHint = its [Sc N] label), concrete wardrobe/makeup/palette, and
a one-line RATIONALE explaining how it serves the story. Propose as many distinct looks as
the beat's richness warrants (a "through the centuries" montage warrants several; a simple
dream beat, one or two). Mark every proposed look source:"ai-creative".
Base profile fields must stay faithful; only the open-beat LOOKS may be invented.
SHOOTABILITY (hard rule): every value must be photographable. "age" MUST be a number,
a range, or a physical descriptor (infant → ancient) — NEVER "timeless"/"eternal"/
"ageless"; for an eternal/digital/mythic being give the age they APPEAR. Keep unshootable
abstractions (timeless, infinite, omnipresent, formless, metaphysical…) out of physical
fields — describe the visible form.
Return ONLY valid JSON.`;

function buildPrompt(req: ExtractEntityV2Request): { system: string; prompt: string } {
    const rules = req.register === 'generative' ? GENERATIVE_RULES : FAITHFUL_RULES;
    const system = `${rules}\nJSON shape: { "isGroup"?: boolean, "profile"?: { "gender"?: string, "age"?: string, "hair"?: string, "distinguishing"?: string, "wardrobe"?: string, "personality"?: string, "psychologicalProfile"?: string, "description"?: string }, "looks": [ { "keyword": string, "sceneHint"?: string, "description": string, "wardrobe": string[], "makeup": string[], "props": string[], "emotional"?: string, "rationale"?: string } ], "zones"?: [ { "name": string, "description": string, "interactive"?: boolean } ], "states"?: [ { "keyword": string, "description": string } ] }`;

    const creative = req.register === 'generative' && req.creativeBeats?.length
        ? `\n[CREATIVE BEATS in play: ${req.creativeBeats.map(b => b.kind).join(', ')} — invent here]\n`
        : '';

    const prompt = `${contextHeader(req.storyContext)}
[ENTITY] ${req.entityKind.toUpperCase()}: ${req.entityName}
[REGISTER] ${req.register}
${creative}
[BEATS — only the scenes where ${req.entityName} appears]
${req.entityBeats}

Extract ${req.entityName} per the rules. Return ONLY JSON.`;

    return { system, prompt };
}

/* ─── Route ─── */

export async function POST(request: NextRequest) {
    // Per-user speed limit (security hardening 2026-11-27; generous — rate-limit.ts ROUTE_LIMITS)
    if ((await rateLimit(request, 'extract', requestUserKey(request))).limited) {
        return NextResponse.json({ error: 'Too many requests at once — wait a minute and try again.' }, { status: 429 });
    }
    try {
        const body = (await request.json()) as ExtractEntityV2Request;

        if (!body?.entityName || !body?.entityBeats) {
            return NextResponse.json({ error: 'entityName and entityBeats are required' }, { status: 400 });
        }

        const llmKeys = await resolveLLMKeyBag(request, llmKeysFromBody(body as unknown as Record<string, unknown>)); // KEY-G1 guest pass
        if (!canRun('llm-chat', buildKeyBag(llmKeys as Record<string, string | undefined>))) { // Bridge S2: key-access decides (OpenRouter-only users were refused here)
            return NextResponse.json(
                { error: 'No writing key configured. Add an API key in Settings.' },
                { status: 400 },
            );
        }

        const { system, prompt } = buildPrompt(body);

        const call = (temperature: number | undefined) => generateText({
            task: 'entity-extractor-v2',
            llmKeys,
            brain: body.brain,
            system,
            prompt,
            // Creative register wants room + a little warmth; faithful stays tight.
            maxTokens: body.register === 'generative' ? 2500 : 1800,
            temperature,
            jsonMode: true,
            request, // Supabase usage recording
        });
        let out: Awaited<ReturnType<typeof generateText>>;
        try {
            out = await call(body.register === 'generative' ? 0.7 : 0.25);
        } catch (err) {
            // Some newer models only accept their default temperature and answer HTTP 400.
            // Retry ONCE without it; anything else is reported with the provider's own reason.
            const e = err as { status?: number; details?: unknown };
            if (e?.status === 400) out = await call(undefined);
            else throw err;
        }
        const { text, _usage, switched } = out;

        let parsed: unknown;
        try {
            parsed = JSON.parse(text!);
        } catch {
            // Loud error — never a silent empty success.
            return NextResponse.json(
                { error: 'Extraction returned invalid JSON', raw: (text || '').slice(0, 500) },
                { status: 500 },
            );
        }

        return NextResponse.json({
            entityName: body.entityName,
            entityKind: body.entityKind,
            register: body.register,
            result: parsed,
            _usage,
            ...(switched ? { switched } : {}),
        });
    } catch (err) {
        const ai = aiSwitchFailure(err, 'extract-entities-v2');
        if (ai) return ai;
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        // Loud error — with the provider's own reason (e.g. "Unsupported parameter…"), never just "HTTP 400".
        const message = err instanceof Error ? err.message : 'Unknown extraction error';
        const d = (err as { details?: unknown })?.details;
        let reason = '';
        if (d) {
            const raw = typeof d === 'string' ? d : JSON.stringify(d);
            try { reason = (JSON.parse(raw) as { error?: { message?: string } })?.error?.message ?? raw; } catch { reason = raw; }
            reason = reason.replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-…').slice(0, 300);
        }
        return NextResponse.json({ error: reason ? `${message} — ${reason}` : message }, { status: 500 });
    }
}
