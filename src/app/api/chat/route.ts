/* ─── /api/chat — Brainstorming AI endpoint ─── */
/* bridge-cleanup-1 (owner 2026-11-05, re-said 2026-11-24): every brain call goes THROUGH the Studio Bridge —
   bridgeText() → routeWithCreditSwitch() → route(). Keys from the request's bag only (guest pass included), the
   Usage row + guest meter from the maker's real token counts, the out-of-credits switch and the Google free-tier
   fallback are the Bridge's own (one place each). route() answers whole, so the reply is sent as ONE plain-text body;
   the client reads it as a stream and accumulates, exactly like /api/chat/open-thought.
   ponytail: no word-by-word streaming — add it INSIDE the Bridge door (manifests' stream code) if a live surface needs it. */

import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { OutOfCreditsError } from '@/lib/studio-bridge/credit-switch';
import { bridgeText, type BridgeTextResult } from '@/lib/llm/bridge-text';
import { classifyChatError } from './open-thought/chat-error-kind';
import type { AITask } from '@/lib/llm/llmTypes';

/** The notice a reply cut off by the length limit ends with (unchanged words — the chat shows them). */
const CUT_OFF_NOTICE = '\n\n⚠️ The AI ran out of room before finishing — try again, or ask for a smaller piece.';

// ── Transient-retry (busy 503 / rate-limited 429) ──
// Google free-tier models get 503 "model is overloaded" during spikes. Re-ask up to 3 times (1s, 2s, 4s)
// before surfacing anything — the client's "AI is busy" text assumes the server already retried.
// An empty account is never "busy" (classifyChatError → insufficient_credits) and is never re-asked.
const TRANSIENT_BACKOFF_MS = [1000, 2000, 4000];

export async function POST(req: NextRequest) {
    try {
        // ── Rate limit (IP-keyed — unauthenticated route) ──
        const rl = await rateLimit(req, 'chat');
        if (rl.limited) {
            return NextResponse.json({ error: 'Slow down.' }, { status: 429 });
        }

        const body = await req.json();
        const { messages, scriptContext, fileContext, imageUrls, systemPromptOverride, task } = body;

        // Build the system prompt — use override if provided (e.g. Muybridge shot chat)
        const systemPrompt = systemPromptOverride || [
            'You are a creative writing collaborator inside Story Town, a screenplay editor.',
            'Help the user develop their screenplay, narrative, pacing, and visuals.',
            'Be concise and practical. Use screenplay and filmmaking terminology naturally.',
            '',
            'The screenplay is provided as typed lines in this format:',
            '  [lineIndex][ELEMENT-TYPE] text',
            'Element types: SCENE-HEADING, ACTION, CHARACTER, DIALOGUE, PARENTHETICAL, TRANSITION, NARRATION, VISUAL-DESCRIPTION',
            '',
            'When the user asks you to make changes to the screenplay, respond with structured edit blocks:',
            '<!-- EDIT:INSERT_AFTER:line:INDEX -->',
            '[element-type] New line text',
            '<!-- /EDIT -->',
            '',
            'Supported operations:',
            '- INSERT_AFTER:line:INDEX — insert new line(s) after the given line index',
            '- INSERT_BEFORE:line:INDEX — insert new line(s) before the given line index',
            '- REPLACE:line:INDEX — replace the line at the given index',
            '- DELETE:line:INDEX — delete the line at the given index (no content needed)',
            '',
            'Each line inside an edit block should start with [element-type], e.g.:',
            '[action] The door swings open.',
            '[dialogue] I never said that.',
            '[scene-heading] INT. HOSPITAL - NIGHT',
            '',
            'Only use edit blocks when the user explicitly asks for changes. For discussion, just respond normally.',
            scriptContext ? `\nFull screenplay:\n${scriptContext}` : '',
            fileContext ? `\nAttached file content:${fileContext}` : '',
        ].filter(Boolean).join('\n');

        // ── The conversation the Bridge sends ──
        const chatMessages: Array<{ role: string; content: string | unknown[] }> = [
            ...messages,
        ];

        // If images are attached, convert the last user message to multimodal content
        if (imageUrls && imageUrls.length > 0) {
            const lastIdx = chatMessages.length - 1;
            if (chatMessages[lastIdx]?.role === 'user') {
                const textContent = chatMessages[lastIdx].content as string;
                const contentBlocks: unknown[] = [
                    { type: 'text', text: textContent || 'What do you see in this image? How could it inspire a scene?' },
                ];
                for (const url of imageUrls) {
                    contentBlocks.push({
                        type: 'image_url',
                        image_url: { url, detail: 'low' },
                    });
                }
                chatMessages[lastIdx] = { role: 'user', content: contentBlocks };
            }
        }

        // ── One brain call THROUGH the Bridge (keys: the request's bag via bridgeText → resolveLLMKeyBag) ──
        const last = chatMessages[chatMessages.length - 1];
        const ask = () => bridgeText(req, body, {
            task: ((typeof task === 'string' && task) || 'general') as AITask,
            usageTask: (typeof task === 'string' && task) || 'chat',
            system: systemPrompt,
            prompt: typeof last?.content === 'string' ? last.content : '',
            messages: chatMessages,
            // 2048 was the brainstorm-chat case from the audit (#2): a scene-by-scene pass stopped mid-sentence.
            // Matches the AD's open-thought cap (16k leaves headroom for reasoning models' hidden thinking).
            maxTokens: 16_000,
            temperature: 0.7,
            brain: body.brain,
            keepCutOff: true,
        });
        let res: BridgeTextResult | undefined;
        for (let attempt = 0; !res; attempt++) {
            try {
                res = await ask();
            } catch (e) {
                const { category } = classifyChatError(e);
                if ((category !== 'rate_limited' && category !== 'model_unavailable') || attempt >= TRANSIENT_BACKOFF_MS.length) throw e;
                console.warn(`[Chat] Transient ${category} — retry ${attempt + 1}/${TRANSIENT_BACKOFF_MS.length} in ${TRANSIENT_BACKOFF_MS[attempt]}ms`);
                await new Promise((r) => setTimeout(r, TRANSIENT_BACKOFF_MS[attempt]));
            }
        }
        console.log(`[Chat] via studio-bridge → ${res.provider} · ${res.model} (cost $${res.cost ?? 0})`);

        // Loud: a Brain: Auto switch (out of credits) is said at the top of the reply; a cut-off ends with the notice.
        const reply = (res.switched ? `${res.switched}\n\n` : '') + res.text + (res.cutOff ? CUT_OFF_NOTICE : '');
        return new Response(reply, {
            headers: {
                'Content-Type': 'text/plain; charset=utf-8',
                // The client caches the Google key tier from this (its next send says cachedTier).
                ...(res.freeTierModel ? { 'X-Provider-Tier': 'free', 'X-Fallback-Model': res.freeTierModel } : {}),
                // Header values are Latin-1 only — the line rides URI-encoded (same as open-thought's).
                ...(res.switched ? { 'X-AD-Switched': encodeURIComponent(res.switched) } : {}),
            },
        });
    } catch (err: unknown) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Unknown error';
        console.error('[Chat]', message);
        // Out of credits (named brain, or nothing left to switch to): 402 + the plain sentence; the maker's words in `detail`.
        if (err instanceof OutOfCreditsError) {
            return NextResponse.json({ error: err.said, details: err.said, said: err.said, detail: message, category: err.category, reason: err.reason, offers: err.offers, fix: err.fix, retryable: false }, { status: 402 });
        }
        // The Bridge's own kind → 429 / 503 / 504 / 500 (never 502). `details` = the reason (the client shows it).
        const { status, category, retryable, retryAfterMs } = classifyChatError(err);
        return NextResponse.json({ error: message, details: message, category, retryable, ...(retryAfterMs != null ? { retryAfterMs } : {}) }, { status });
    }
}
