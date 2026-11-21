/* ═══════════════════════════════════════════════════════════════
   Film Spell-Check — AI shootability pass
   POST /api/film-spell-check

   The DEEP layer of Film Spell-Check. The deterministic wordlist
   (src/lib/film-spell-check.ts) catches unshootable WORDS instantly and
   free. This route catches unshootable IDEAS phrased in ordinary words —
   things a camera can't photograph even though no single word is flagged:
     - internal/unfilmable states ("she realizes the truth", "he feels
       an overwhelming dread", "the mood is tense")
     - abstractions/metaphors presented as literal action
       ("time itself bends", "the past washes over her")
     - non-visual exposition dressed as a scene
   It is a LINTER: it only reports findings + suggests a shootable rewrite.
   It NEVER edits the screenplay.

   HOUSE LAWS:
   - BYOK: keys come from the request body (user's key bag) ONLY — never
     process.env, never logged. Mirrors /api/extract-entities-v2.
   - Loud errors: failures return a real error status, never a silent
     empty-success.
   ═══════════════════════════════════════════════════════════════ */

import { NextRequest, NextResponse } from 'next/server';
import { bridgeText } from '@/lib/llm/bridge-text';
import { extractJSON } from '@/lib/llm/llmNormalize';
import { CANT_BE_SHOT_WORDS } from '@/lib/film-spell-check';
import { guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export const runtime = 'nodejs';

/* ─── Request / response shapes ─── */

interface FilmSpellCheckRequest {
    /** The full screenplay text (or the selected slice) to check. */
    screenplay: string;
    /** BYOK — the user's key bag (body.llmKeys, never env) is read by bridgeText → resolveLLMKeyBag (guest pass). */
    brain?: string;
}

/** A single AI-found shootability problem. */
export interface FilmCheckFinding {
    /** The exact text from the script that isn't shootable (verbatim, for locating it). */
    quote: string;
    /** Why a camera can't shoot it — one line. */
    reason: string;
    /** A concrete, shootable rewrite the writer could use. */
    suggestion: string;
    /** 'idea' = unshootable concept; 'word' = a flagged abstraction. */
    kind: 'idea' | 'word';
    severity: 'warning' | 'info';
}

/* ─── Prompt ─── */

const SYSTEM = `You are a film script "shootability" checker — a linter, not an editor.
A screenplay must describe what a CAMERA CAN PHOTOGRAPH and a MICROPHONE CAN RECORD.
Flag any line that describes something UN-shootable: internal thoughts or feelings not
externalized ("she realizes", "he feels dread", "she understands the truth"), abstractions
or metaphors written as literal action ("time bends", "the past washes over her"),
mood/theme statements ("the atmosphere is tense", "it feels timeless"), or non-visual
exposition. Do NOT flag legitimate, filmable action or dialogue. Do NOT rewrite the script.
For each problem, return the VERBATIM offending quote, a one-line reason, and a concrete
SHOOTABLE rewrite (what the camera would actually see/hear that conveys the same beat).
Be conservative: only flag genuine problems. If the pages are fully shootable, return an
empty list.

WATCH WORDS — words that are OFTEN unshootable. They are NOT automatically wrong: read each one IN ITS
SENTENCE and in this film's world, and flag it only when a camera really couldn't show it.
  ${CANT_BE_SHOT_WORDS.join(', ')}
  - Flag:  "her love is eternal", "a timeless feeling fills the room", "the infinite possibilities of youth".
  - Don't: "they drift through the void" inside a digital world the film builds (a designer can build it,
    a camera can shoot it), "an endless corridor" (a long corridor on screen), a character NAMED Infinity.
  - Animation / VFX / designed worlds are shootable: judge what the AUDIENCE would SEE on screen.

SCENE HEADINGS (INT./EXT. lines): skip their time of day and MONTAGE headings — StoryTown already checks those.

THE QUOTE: the SHORTEST exact phrase from the script that holds the problem (a few words up to one
sentence), copied character for character, so the writer sees exactly which words you mean.
THE REASON: one line, in film-crew words (what the camera or the crew can't do), never jargon.
THE SUGGESTION: the same beat rewritten as something the audience would see or hear — it replaces the quote,
so keep it the same length and voice as the writer's sentence.
Return ONLY valid JSON of shape:
{ "findings": [ { "quote": string, "reason": string, "suggestion": string,
  "kind": "idea" | "word", "severity": "warning" | "info" } ] }`;

/* ─── Route ─── */

export async function POST(request: NextRequest) {
    try {
        const body = (await request.json()) as FilmSpellCheckRequest;

        if (!body?.screenplay || !body.screenplay.trim()) {
            return NextResponse.json({ error: 'screenplay text is required' }, { status: 400 });
        }

        // Guardrail: cap input so a huge script can't blow the token budget.
        // (~48k chars ≈ 25 script pages — a comfortable single pass.)
        // NOTE: pages past this are NOT checked yet — surfaced LOUDLY below via
        // `truncated` so it's never a silent gap. FUTURE: section-based chunking
        // (see skill) removes the cap for feature-length scripts.
        const CAP = 48000;
        const truncated = body.screenplay.length > CAP;
        const script = body.screenplay.slice(0, CAP);

        // ── STUDIO BRIDGE route() owns provider + model (Step 4, S2/S21) ──
        // This feature only says WHAT it needs: task 'film-spell-check' (standard tier). The request's keys (guest pass
        // included; fal-only works) pick the writer; the call goes through route(). No provider or model named here.
        const { text: raw, _usage } = await bridgeText(request, body as unknown as Record<string, unknown>, {
            task: 'film-spell-check',
            // only when the USER picked a brain in the app; otherwise the tier's Auto pick
            brain: body.brain,
            system: SYSTEM,
            prompt: `Check this screenplay for un-shootable lines. Return ONLY JSON.\n\n${script}`,
            maxTokens: 6000,  // bumped from 4000 (audit #11): a findings-heavy pass over ~25 pages can need it.
            temperature: 0.2,
            jsonMode: true,
        });
        let text: string | null = raw;
        try { text = JSON.stringify(extractJSON(raw)); } catch { /* not JSON — the loud 502 below says so */ }

        let parsed: unknown;
        try {
            parsed = JSON.parse(text!);
        } catch {
            // Loud error — never a silent empty success.
            return NextResponse.json(
                { error: 'Film Spell-Check returned invalid JSON', raw: (text || '').slice(0, 500) },
                { status: 502 },
            );
        }

        const rawFindings = (parsed as { findings?: unknown })?.findings;
        const findings: FilmCheckFinding[] = Array.isArray(rawFindings)
            ? rawFindings
                .map((f) => f as Record<string, unknown>)
                .filter((f) => typeof f.quote === 'string' && (f.quote as string).trim())
                .map((f) => ({
                    quote: String(f.quote),
                    reason: f.reason ? String(f.reason) : '',
                    suggestion: f.suggestion ? String(f.suggestion) : '',
                    kind: f.kind === 'word' ? 'word' : 'idea',
                    severity: f.severity === 'info' ? 'info' : 'warning',
                }))
            : [];

        return NextResponse.json({ findings, truncated, _usage });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        // Loud error.
        const message = err instanceof Error ? err.message : String(err);
        console.error('[film-spell-check]', message);
        return NextResponse.json({ error: message || 'the writing model gave no reason' }, { status: 502 });
    }
}
