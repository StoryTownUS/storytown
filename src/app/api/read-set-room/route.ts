/* ─── API Route: /api/read-set-room ───
   "Read the room" (t_6e5c9cf8): LOOK at a location's 3D set — its 360° panorama (yellow direction lines) and a
   top-down height map of its collider (metres) — and list the room's doors, windows, counter, booths, stools…
   Proven by Axon on Rosie's (render-tests/previz-proof/landmarks/ask2.py; Gemini 3.1 Pro, ~12k tokens, 52 s).

   Pictures go through the Studio Bridge's 'llm-vision' (generateTextSync sends text only to Gemini/Anthropic —
   the pictures would arrive as a JSON string). Task 'room-reader' = flagship tier; Google first when the user
   holds a Google key (the proven reader), else the bridge's own order. No model ids here.

   BYOK: keys come from the request body only — never env, never logged (nor the pictures).
   The reply is checked by the app's own parseRoomAnswer: not JSON / no walls / no lists → 500 with plain words (never 502). */

import { aiErrorKind, aiSwitchFailure } from '@/lib/llm/bridge-text';
import { routeWithCreditSwitch } from '@/lib/studio-bridge/credit-switch';
import { NextRequest, NextResponse } from 'next/server';
import { recordTextUsage } from '@/lib/usage-recorder';
import type { LLMGenerationRequest } from '@/lib/studio-bridge';
import { getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { resolveModelForTask } from '@/lib/llm/model-tiers';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import type { KeyBag } from '@/lib/ai/key-bag';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { parseRoomAnswer, roomReadPrompt, type ReadRoomBox } from '@/lib/set3d/room-landmarks';

export const maxDuration = 300;

interface Body {
    panorama?: unknown;
    heightMap?: unknown;
    room?: Partial<ReadRoomBox>;
    llmKeys?: { openaiKey?: string; anthropicKey?: string; googleKey?: string; openrouterKey?: string; falKey?: string };
}

const isJpeg = (v: unknown): v is string => typeof v === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,/.test(v);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export async function POST(req: NextRequest) {
    let body: Body;
    try { body = (await req.json()) as Body; } catch {
        return NextResponse.json({ error: 'The room reader got a request it could not read.' }, { status: 400 });
    }
    if (!isJpeg(body.panorama)) return NextResponse.json({ error: 'The room reader needs the set\'s 360° panorama.' }, { status: 400 });
    if (!isJpeg(body.heightMap)) return NextResponse.json({ error: 'The room reader needs the set\'s height map.' }, { status: 400 });
    const r = body.room ?? {};
    if (!fin(r.w) || !fin(r.d) || !fin(r.camX) || !fin(r.camY) || !(r.w > 0 && r.d > 0)) {
        return NextResponse.json({ error: 'The room reader needs the measured room (width, depth and the set camera\'s spot).' }, { status: 400 });
    }
    const room: ReadRoomBox = { w: r.w, d: r.d, camX: r.camX, camY: r.camY };

    const k = body.llmKeys ?? {};
    // buildKeyBag (src/lib/ai/key-bag.ts) is the ONE canonical client-field → env-var
    // mapping — never hand-roll a second if/else ladder here. Pass the WHOLE key
    // bag through — don't relist fields.
    const rawKeyBag: KeyBag = buildKeyBag(k as Record<string, string | undefined>);
    const keyBag = await resolveKeyBag(req, rawKeyBag);
    const seers = getVerifiedProvidersForCapability('llm-vision', keyBag);
    if (seers.length === 0) {
        return NextResponse.json({ error: 'Reading the room needs a key for a model that can see pictures (Google, OpenAI, Anthropic, or fal.ai) — add one in Settings.' }, { status: 400 });
    }
    const seer = seers.find((s) => s.id === 'google-llm') ?? seers[0];
    const model = resolveModelForTask(seer.id.replace(/-llm$/, '') as LLMProvider, 'room-reader');

    const prompt = roomReadPrompt(room);
    const llmReq: LLMGenerationRequest = {
        type: 'llm',
        capability: 'llm-vision',
        prompt,
        messages: [{ role: 'user', content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: body.panorama, detail: 'high' } },
            { type: 'image_url', image_url: { url: body.heightMap, detail: 'high' } },
        ] }],
        maxTokens: 16000,
        jsonMode: true,
        model,
    };
    let raw: string;
    let provider: string;
    let cost: number;
    let ran = model;
    let switched: string | undefined;
    try {
        const started = Date.now();
        // ai-switch-offer (owner GO 2026-11-29): the ONE out-of-credits switch. Nothing named here (always Auto):
        // an empty / bad-key reader moves to the next key that can see pictures, and the answer says which ran.
        const sw = await routeWithCreditSwitch({
            req: llmReq, keyBag, firstDoor: seer.id, named: false, doing: 'read the room',
            modelFor: (p) => resolveModelForTask(p, 'room-reader'),
        });
        const result = sw.result;
        if (sw.switched) { ran = sw.switched.model; switched = sw.switched.line; }
        raw = String((result.metadata?.text as string) ?? '');
        provider = result.provider ?? seer.id;
        cost = result.cost ?? 0;
        recordTextUsage(req, { task: 'room-reader', provider, model: ran, cost, latencyMs: Date.now() - started, success: !!raw.trim() });
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const ai = aiSwitchFailure(err, 'read-set-room');
        if (ai) return ai;
        console.error('[read-set-room] the reader failed:', msg.slice(0, 300));
        return NextResponse.json({ error: `The room reader didn't answer: ${msg.slice(0, 200)}`, ...aiErrorKind(err) }, { status: 500 });
    }
    try {
        const answer = parseRoomAnswer(raw);
        console.log(`[read-set-room] via studio-bridge → ${provider} · ${model} · ${answer.pieces.length} pieces, ${answer.openings.length} openings (cost $${cost})`);
        return NextResponse.json({ answer, model: ran, provider, cost, ...(switched ? { switched } : {}) });
    } catch (err) {
        return NextResponse.json({ error: `${err instanceof Error ? err.message : String(err)} Try again.`, model, provider }, { status: 500 });
    }
}
