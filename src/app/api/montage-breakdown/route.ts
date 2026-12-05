/* ═══════════════════════════════════════════════════════════════
   POST /api/montage-breakdown — v1.20 Film Spell-Check: "Break into scenes"

   A montage written as a scene heading ("MONTAGE – THE EARTH CHANGES HANDS") isn't a place.
   This proposes the standard screenplay form: one heading per moment (real place + time),
   with the WRITER'S OWN SENTENCES under each. It only PROPOSES — the writer reviews/edits in
   the dialog and nothing changes in the script without their click.

   HOUSE LAWS: BYOK from the request body only (never process.env, never logged); loud errors;
   capability, not provider/model: task 'film-spell-check' (standard tier) — Studio Bridge picks both.
   ═══════════════════════════════════════════════════════════════ */

import { aiSwitchFailure } from '@/lib/llm/bridge-text';
import { NextRequest, NextResponse } from 'next/server';
import { generateText } from '@/lib/llm/llmClient';
import { cleanProposal, momentsNeedingSuggestions, type MontageProposal } from '@/lib/montage';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export const runtime = 'nodejs';

interface Body {
    title: string;
    paragraph: string;
    /** the headings before and after, so places stay inside this story */
    before?: string;
    after?: string;
    /** a short script excerpt around the montage (context only) */
    context?: string;
    llmKeys?: { openaiKey?: string; googleKey?: string; anthropicKey?: string; openrouterKey?: string; falKey?: string };
    /** only when the user picked a brain in the app */
    brain?: string;
}

const SYSTEM = `You are a script supervisor helping a writer format a MONTAGE the way real screenplays do.
A scene heading tells the crew WHERE to put the camera: INT. or EXT. + a real PLACE + a TIME (DAY, NIGHT, DAWN, DUSK…).
"MONTAGE" is not a place. Break the paragraph into its moments — one moment per change of place/time.
RULES:
- Use the writer's OWN SENTENCES for each moment, verbatim and in order. Do not rewrite, add or drop words.
  Every sentence of the paragraph must appear in exactly one moment.
- Each moment gets a heading "INT. PLACE - TIME" or "EXT. PLACE - TIME" that a location scout could find,
  taken from what the sentences say (e.g. "in a Renaissance street" → "EXT. RENAISSANCE STREET - DAY").
- A VAGUE place is NOT a place: "a different century", "another era", "the past", "somewhere", "another world".
  A crew can't scout, dress or light "a different century" — which century, and where in it? Never accept it.
  For a vague place: keep your best guess as the heading, ask a short "question" (e.g. "Which century — and where?"),
  AND give 2-3 concrete "suggestions" that fit THIS film (its characters, the other moments, the story around it),
  each a full heading, e.g. ["EXT. ANCIENT GREEK AGORA - DAY", "EXT. VIKING LONGSHIP AT SEA - DAY"].
- If a moment is not really a place but a change of LOOK or MEDIUM of the same image (e.g. "becomes halftone",
  "inside a black-and-white engraving"), still propose the closest shootable heading, ask a short "question"
  (e.g. "Is this a place (a print shop?) or the same shot changing style?") and give 2-3 "suggestions".
- EVERY question comes with suggestions. A question with no options leaves the writer stuck.
- Don't invent story. Stay inside this film's world.
Return ONLY JSON: { "title": string, "moments": [ { "heading": string, "action": string, "question"?: string, "suggestions"?: string[] } ] }`;

const SUGGEST_SYSTEM = `You are a location scout on this film. Each moment below has a VAGUE place a crew can't find
(e.g. "a different century" — which one? where?). For each, propose 3 concrete, shootable scene headings that fit
THIS film's world and the moments around it ("INT. PLACE - TIME" or "EXT. PLACE - TIME"). Don't invent story.
Return ONLY JSON: { "moments": [ { "index": number, "suggestions": string[] } ] }`;

const norm = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();

export async function POST(request: NextRequest) {
    try {
        const body = (await request.json()) as Body;
        if (!body?.paragraph?.trim()) return NextResponse.json({ error: 'The montage has no text under it to break down.' }, { status: 400 });
        const rawKeys = body.llmKeys ?? {};
        if (!rawKeys.openaiKey && !rawKeys.googleKey && !rawKeys.anthropicKey && !rawKeys.openrouterKey && !rawKeys.falKey)
            return NextResponse.json({ error: 'No writing key configured. Add an API key in Settings.' }, { status: 400 });
        const keys = await resolveLLMKeyBag(request, rawKeys);
        // Studio Bridge picks provider + model from the task's tier and the user's keys (or the brain they picked).

        const prompt = [
            `Montage title: ${body.title || '(none)'}`,
            body.before ? `Scene before: ${body.before}` : '',
            body.after ? `Scene after: ${body.after}` : '',
            body.context ? `Script around it (context only):\n${body.context.slice(0, 6000)}` : '',
            `THE MONTAGE PARAGRAPH (split this, verbatim):\n${body.paragraph}`,
            'Return ONLY JSON.',
        ].filter(Boolean).join('\n\n');

        const { text, _usage, switched } = await generateText({
            task: 'film-spell-check', llmKeys: keys, brain: body.brain, system: SYSTEM, prompt,
            maxTokens: 5000, jsonMode: true, request,  // bumped from 3000 (audit #12)
        });
        let parsed: unknown;
        try { parsed = JSON.parse(text!); } catch {
            return NextResponse.json({ error: 'The AI answered in a form we could not read. Try again.', raw: (text || '').slice(0, 300) }, { status: 500 });
        }
        let proposal = cleanProposal(parsed, body.title);
        if (!proposal) return NextResponse.json({ error: 'The AI did not propose any moments. Try again.' }, { status: 500 });

        // The AI doesn't always notice a vague place ("a different century"). Our free check does —
        // and a question with no options leaves the writer stuck, so ask once more for picks.
        const usages = [_usage];
        let suggestError: string | undefined;
        const need = momentsNeedingSuggestions(proposal);
        if (need.length) {
            try {
                const r = await generateText({
                    task: 'film-spell-check', llmKeys: keys, brain: body.brain, system: SUGGEST_SYSTEM, maxTokens: 800, jsonMode: true, request,
                    prompt: [
                        `Montage title: ${proposal.title}`,
                        body.context ? `Script around it (context only):\n${body.context.slice(0, 4000)}` : '',
                        `All moments:\n${proposal.moments.map((m, i) => `${i}. ${m.heading} — ${m.action}`).join('\n')}`,
                        `Give suggestions for moment index(es): ${need.join(', ')}`,
                        'Return ONLY JSON.',
                    ].filter(Boolean).join('\n\n'),
                });
                usages.push(r._usage);
                const got = (JSON.parse(r.text || '{}')?.moments ?? []) as { index?: number; suggestions?: unknown }[];
                const merged: MontageProposal = {
                    ...proposal,
                    moments: proposal.moments.map((m, i) => {
                        const hit = got.find((g) => Number(g?.index) === i);
                        return hit && need.includes(i) ? { ...m, suggestions: hit.suggestions as string[] } : m;
                    }),
                };
                proposal = cleanProposal(merged, proposal.title) ?? proposal;
            } catch (e) {
                // not fatal: the question still shows and Accept stays blocked until the writer names the place
                suggestError = e instanceof Error ? e.message : String(e);
            }
        }

        // Honesty check: did it keep the writer's words? (shown in the dialog, never hidden)
        const wordsChanged = norm(proposal.moments.map((m) => m.action).join(' ')) !== norm(body.paragraph);
        // each AI call is its own cost line on the usage meter (the client records _usage + _usageExtra)
        return NextResponse.json({ proposal, wordsChanged, suggestError, _usage, _usageExtra: usages.slice(1), ...(switched ? { switched } : {}) });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const ai = aiSwitchFailure(err, 'montage-breakdown');
        if (ai) return ai;
        return NextResponse.json({ error: err instanceof Error ? err.message : 'Montage breakdown failed' }, { status: 500 });
    }
}
