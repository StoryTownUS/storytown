/* ─── API Route: /api/continuity-check ───
   The AD's script-supervisor eye (the owner, 2026-10-15): look at the Story Bible
   pictures (and a shot frame) TOGETHER and flag what doesn't match — "the café has
   marble tables but the croissant sits on wood". Runs when asked, or automatically only when the director turned
   "Automatic continuity checks" on (Settings → Assistant Director, H-RT-16); cost goes to
   Settings → Usage like every call.

   THROUGH THE STUDIO BRIDGE (the owner: "it needs to go to the studio bridge — if not,
   every change becomes a complication"). This route declares the job (capability
   'llm-vision', task 'continuity-eye' = flagship tier) and hands the pictures over in
   one shape; the bridge picks the provider from the user's keys and each manifest
   translates the pictures for its own API. No model ids, no provider URLs here.

   BYOK: keys come from the request body only — never env, never logged. */

import { aiErrorKind } from '@/lib/llm/bridge-text';
import { parseBox } from '@/lib/coverage/mask-box';
import { NextRequest, NextResponse } from 'next/server';
import { recordTextUsage } from '@/lib/usage-recorder';
import { route } from '@/lib/studio-bridge';
import type { LLMGenerationRequest } from '@/lib/studio-bridge';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { getVerifiedProvidersForCapability, getProviderById } from '@/lib/studio-bridge/registry';
import { resolveModelForTask, MODEL_LABELS } from '@/lib/llm/model-tiers';
import { isOutOfCredits } from '@/lib/assistant-director/ad-brain-down';
import type { LLMProvider } from '@/lib/llm/llmTypes';
import type { KeyBag } from '@/lib/ai/key-bag';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { MAX_CONTINUITY_PICTURES } from '@/lib/continuity-check-limits';

interface Pic { label: string; dataUrl: string }
interface Body {
    pictures: Pic[];
    /** What to check: 'bible' (the set against itself), 'shot' (a frame against the set), or 'card' (ONE new
     *  picture against its own card's words — Maya test hole #10/#11: Sal came out a badger and was reported "Made"). */
    mode: 'bible' | 'shot' | 'card' | 'look';
    /** Optional plain notes (which prop lives where, what the shot is). */
    context?: string;
    /** H-RT-16: the provider of the brain the director named in Settings ("openai", "google"…) — asked first. */
    pickedProvider?: string;
    llmKeys?: { openaiKey?: string; anthropicKey?: string; googleKey?: string; openrouterKey?: string; falKey?: string };
}

const SYSTEM = `You are an experienced film script supervisor checking CONTINUITY between reference pictures.
Look closely at materials, surfaces, colours, wardrobe, props, light direction and time of day, the subject's
build and markings. Report ONLY real mismatches that would make shots not cut together (e.g. "the café has white
marble tables; the croissant reference sits on a dark wood table — shots will mix both"). Ignore differences that
are just framing or angle. Be concrete and short. Speak like crew, never like software.

Return ONLY JSON: {"issues":[{"cards":["<label>","<label>"],"what":"<one plain sentence>","fix":"<one plain sentence: which card to change and how>","box":[left,top,right,bottom]}]}
"box" is optional: when asked for it, a tight box around the piece to change in the LAST picture, as fractions 0–1 of its width and height.
Return {"issues":[]} when everything matches.`;

/** GPU TEST H4 (2026-11-14: "the AD can't look at its own takes"): ONE picture, the director's question — the SAME eye. */
const LOOK_SYSTEM = `You are an experienced film director's assistant LOOKING at one picture: a still, or one frame of a video take.
Say only what is really visible — subject, action, framing, light, colour, sharpness, anything broken (warped hands or faces,
smeared detail, text garble, a black or frozen frame). Never guess what is outside the frame or what happens before or after it.
Then answer the question asked, plainly and short, like crew.

Return ONLY JSON: {"seen":"<what is in the picture, 1-4 plain sentences>","answer":"<the answer to the question>"}`;

const NO_SEER = 'The continuity check needs a key with credit for a model that can see pictures (OpenAI, Anthropic or Google) — add one in Settings → Keys.';
/** The maker of a door, as the director knows it ("OpenAI"). */
const makerOf = (id: string) => getProviderById(id)?.organization || id;

export async function POST(req: NextRequest) {
    try {
        const body = (await req.json()) as Body;
        const pics = (body.pictures ?? []).filter((p) => p?.dataUrl?.startsWith('data:image/')).slice(0, MAX_CONTINUITY_PICTURES); // the client caps first (continuity-check-limits)
        const one = body.mode === 'card' || body.mode === 'look';
        if (pics.length < (one ? 1 : 2)) return NextResponse.json({ error: one ? 'There is no picture to check.' : 'Continuity needs at least two pictures to compare.' }, { status: 400 });
        if (body.mode === 'card' && !body.context?.trim()) return NextResponse.json({ error: 'The card has no description to check the picture against.' }, { status: 400 });

        const k = await resolveLLMKeyBag(req, body.llmKeys ?? {});
        // buildKeyBag (src/lib/ai/key-bag.ts) is the ONE canonical client-field → env-var
        // mapping — never hand-roll a second if/else ladder here. Pass the WHOLE key
        // bag through — don't relist fields.
        const keyBag: KeyBag = buildKeyBag(k as Record<string, string | undefined>);

        // The bridge decides WHO looks (same ordering rule route() uses); we only resolve the tier's model
        // for that provider — the 'continuity-eye' task is in TASK_TIERS. H-RUN-107: the SAME Auto fallback as the
        // AD brain — an empty account (out of credits) moves to the next key that can see pictures, and says so.
        // H-RT-16: the brain the director picked is asked FIRST (picked = run); the rest only as the announced fallback.
        const pick = String(body.pickedProvider ?? '');
        const seers = [...getVerifiedProvidersForCapability('llm-vision', keyBag)]
            .sort((a, b) => Number(b.id.replace(/-llm$/, '') === pick) - Number(a.id.replace(/-llm$/, '') === pick));
        if (seers.length === 0) {
            return NextResponse.json({ error: NO_SEER, noKey: true }, { status: 400 });
        }
        const ask = body.mode === 'look'
            ? `Look at this picture (${pics[0].label}). Question: ${body.context?.trim() || 'What do you see — would it work in the film?'}`
            : (body.mode === 'card'
            ? 'This picture was just made for ONE Story Bible card. Check it against the card\'s own words below — and nothing else. '
              + 'Flag anything that contradicts them: a person drawn as an animal or creature, wrong sex or age, wrong build, hair, facial hair, '
              + 'wardrobe colours or items, missing props the words name, a wrong place. Do NOT flag things the words leave open, framing, or a plain background. '
              + 'If a picture labelled MAIN comes first, it is the truth for this place: the LAST picture must ALSO match it — same furniture shapes and styles '
              + '(e.g. straight booths vs curved ones, the same tables and table tops), same materials, colours, fixtures, lamps, floor, windows and light. '
              + 'Flag any piece that looks different from the same piece in MAIN. Only check the LAST picture. '
              + 'Use "cards":["<the LAST picture label>"]. For each issue also give "box": a tight box [left,top,right,bottom] '
              + 'around the wrong piece in the LAST picture, fractions 0–1 of its width and height — the app edits only inside that box. '
              + 'Leave "box" out when the whole picture is wrong (wrong room, wrong light everywhere).'
            : body.mode === 'shot'
            ? 'The LAST picture is a storyboard frame. Compare it against the Story Bible pictures before it: same subject, same markings/wardrobe, same location surfaces, same props, same light. '
            : 'These are the Story Bible pictures for one piece. Compare them against EACH OTHER: do props match the surfaces of the location they live in, do light and time of day agree? ')
            + (body.context ? `\nContext: ${body.context}` : '');
        // One shape for every provider (OpenAI-style parts); each manifest translates it.
        const content: unknown[] = [{ type: 'text', text: ask }];
        for (const p of pics) {
            content.push({ type: 'text', text: `Picture: ${p.label}` });
            content.push({ type: 'image_url', image_url: { url: p.dataUrl, detail: 'high' } });
        }
        const llmReq: LLMGenerationRequest = {
            type: 'llm',
            capability: 'llm-vision',
            prompt: ask,
            messages: [{ role: 'user', content }],
            system: body.mode === 'look' ? LOOK_SYSTEM : SYSTEM,
            maxTokens: 4000,
            jsonMode: true,
        };
        let result: Awaited<ReturnType<typeof route>> | undefined;
        let model = '';
        let switched = '';
        const empty: string[] = [];
        for (const seer of seers) {
            const m = resolveModelForTask(seer.id.replace(/-llm$/, '') as LLMProvider, 'continuity-eye');
            const started = Date.now();
            try {
                result = await route({ ...llmReq, model: m }, keyBag, { preferredProvider: seer.id });
            } catch (e) {
                const msg = e instanceof Error ? e.message : String(e);
                // Every attempt is a Settings → Usage row ($0 when nothing was billed), never invisible.
                recordTextUsage(req, { task: 'continuity-eye', provider: seer.id, model: m, cost: 0, latencyMs: Date.now() - started, success: false, error: msg });
                if (!isOutOfCredits((e as { category?: string })?.category, msg)) throw e;
                empty.push(makerOf(seer.id));
                continue;
            }
            model = m;
            if (empty.length) switched = `${empty.join(' and ')} ${empty.length > 1 ? 'are' : 'is'} out of credits — the continuity check ran on ${MODEL_LABELS[m] ?? m} via ${makerOf(seer.id)}.`;
            recordTextUsage(req, { task: 'continuity-eye', provider: result.provider, model, cost: result.cost, latencyMs: Date.now() - started, success: !!String(result.metadata?.text ?? '').trim() });
            break;
        }
        if (!result) {
            return NextResponse.json({ error: `${empty.join(' and ')} ${empty.length > 1 ? 'are' : 'is'} out of credits, and no other key can look at pictures. ${NO_SEER}`, noKey: true }, { status: 402 });
        }
        const raw = String((result.metadata?.text as string) ?? '');
        const cleaned = raw.replace(/^```json?\s*/i, '').replace(/\s*```$/i, '').trim();
        let parsed: { issues?: Array<{ cards?: string[]; what?: string; fix?: string; box?: unknown }>; seen?: string; answer?: string };
        try { parsed = JSON.parse(cleaned); } catch {
            return NextResponse.json({ error: 'The continuity check came back unreadable — try again.', model, provider: result.provider }, { status: 500 });
        }
        if (body.mode === 'look') {
            if (!String(parsed.seen ?? '').trim()) return NextResponse.json({ error: 'The look came back empty — try again.', model, provider: result.provider }, { status: 500 });
            return NextResponse.json({ seen: String(parsed.seen), answer: String(parsed.answer ?? ''), model, provider: result.provider, cost: result.cost ?? 0, ...(switched ? { switched } : {}) });
        }
        // The box is read by the APP's maths (padded, clamped, never a speck; whole-picture → none).
        const issues = (parsed.issues ?? []).filter((i) => i?.what).map((i) => {
            const box = body.mode === 'card' ? parseBox(i.box) : null;
            return { cards: i.cards ?? [], what: String(i.what), fix: String(i.fix ?? ''), ...(box ? { box } : {}) };
        });
        console.log(`[continuity-check] via studio-bridge → ${result.provider} · ${model} · ${pics.length} pictures · ${issues.length} issue(s) (cost $${result.cost ?? 0})`);
        return NextResponse.json({ issues, model, provider: result.provider, cost: result.cost ?? 0, ...(switched ? { switched } : {}) });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : 'Continuity check failed';
        console.error('[continuity-check]', message);
        return NextResponse.json({ error: message, ...aiErrorKind(err) }, { status: 500 });
    }
}
