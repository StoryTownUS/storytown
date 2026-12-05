/* Extract characters (leftovers-bridge, 2026-11-26): ONE door — the look (who is in the photo) is a writing call
   through bridgeText (task vision-analyzer, tier picks the model, a Usage row), each portrait is a text-to-image
   call through route() (Nano Banana, the group photo as reference, 1:1 at the engine's TOP size) and the portraits'
   summed cost is ONE Usage row (respondWithUsage). Was: two direct Google fetches, a flat $0.02 guess, no row.
   BYOK: keys from the body only (llmKeysFromBody → resolveLLMKeyBag, guest pass included); route() meters guests. */
import { NextRequest, NextResponse } from 'next/server';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { bridgeText, aiErrorKind, aiSwitchFailure } from '@/lib/llm/bridge-text';
import { buildKeyBag } from '@/lib/ai/key-bag';
import { withGuestTag } from '@/lib/technical-script/server';
import { route, type GenerationRequest } from '@/lib/studio-bridge';
import { getVerifiedProvidersForCapability } from '@/lib/studio-bridge/registry';
import { topPictureTier, NO_SIZE_SETTING_WIRE } from '@/lib/resolution-floor';
import { respondWithUsage } from '@/lib/respondWithUsage';
import { guardedFetch } from '@/lib/net-guard';

// ─── Normalise any image URL to a base64 data URL ────────────────────────────
async function toBase64(url: string, baseUrl?: string): Promise<{ mimeType: string; base64: string }> {
    // Data URL — accept any MIME type (image may be stored as text/plain)
    const dataMatch = url.match(/^data:([^;]+);base64,(.+)$/);
    if (dataMatch) {
        const storedMime = dataMatch[1];
        const base64 = dataMatch[2];
        // Coerce non-image MIME to image/jpeg (JPEG base64 starts with /9j/)
        const mimeType = storedMime.startsWith('image/') ? storedMime : 'image/jpeg';
        return { mimeType, base64 };
    }

    // Blob URLs can't be fetched server-side — ask user to re-upload
    if (url.startsWith('blob:')) {
        throw new Error('The character photo is a temporary browser URL that expired. Please re-upload the group photo to the character card, then try again.');
    }

    // Relative URL — resolve against base
    if (url.startsWith('/') && baseUrl) {
        url = new URL(url, baseUrl).href;
    }

    // HTTP/HTTPS — fetch and convert
    if (url.startsWith('http://') || url.startsWith('https://')) {
        const res = await guardedFetch(url); // SSRF: live site never fetches a private address (net-guard.ts)
        if (!res.ok) throw new Error(`Could not retrieve image (HTTP ${res.status}). Please re-upload the photo.`);
        const contentType = res.headers.get('content-type') || 'image/jpeg';
        const mimeType = contentType.split(';')[0].trim();
        const buffer = await res.arrayBuffer();
        const base64 = Buffer.from(buffer).toString('base64');
        return { mimeType, base64 };
    }

    throw new Error(`Unsupported image URL format (${url.slice(0, 30)}…). Please re-upload the group photo.`);
}

export async function POST(req: NextRequest) {
    try {
        const body = await req.json() as {
            imageUrl: string;
            groupName: string;
            worldContext?: string;
        } & Record<string, unknown>;
        const { imageUrl, groupName, worldContext } = body;

        if (!imageUrl) return NextResponse.json({ error: 'imageUrl required' }, { status: 400 });

        // KEY-G1d Part B: guest-pass gate before any provider call.
        // BRIDGE-S5d: the whole LLM key bag (body.llmKeys → providerKeys → legacy top-level googleKey).
        const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body));
        const keyBag = withGuestTag(buildKeyBag(llmKeys as Record<string, string | undefined>), llmKeys);
        // The same engine as before (Nano Banana): Google direct first, else fal — the bible-auto-roll pick order.
        // Checked BEFORE the look so a missing picture key spends nothing.
        const ready = getVerifiedProvidersForCapability('text-to-image', keyBag);
        const engine = ready.find((m) => m.id === 'nano-banana') ?? ready.find((m) => m.id === 'fal-nano-banana');
        if (!engine) {
            return NextResponse.json({ error: 'Extract characters makes each portrait with Nano Banana — add a Google or fal.ai key in Settings → Access.' }, { status: 400 });
        }
        // Shape-not-resolution (owner 2026-11-25): the engine's TOP size from its own size list, never a guess.
        const size = topPictureTier(engine.id, undefined) ?? NO_SIZE_SETTING_WIRE;

        // ─── Normalise the image ONCE — both steps reuse this ───
        let imgMime: string;
        let imgBase64: string;
        try {
            const converted = await toBase64(imageUrl, req.url);
            imgMime = converted.mimeType;
            imgBase64 = converted.base64;
        } catch (err) {
            return NextResponse.json({ error: `Vision analysis failed: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
        }

        // ─── Step 1: Vision — describe each person in the group ───
        let visionText = '';
        let switched: string | undefined;
        try {
            const ask = `Look at this group photo labeled "${groupName}". Count the people and briefly describe each one. Return ONLY a JSON array:\n[{"index":1,"description":"Teen boy, gray hoodie, dark jeans, black sneakers"},...]\nNo markdown, no explanation, just the JSON array.`;
            const seen = await bridgeText(req, body, {
                task: 'vision-analyzer', brain: body.brain, system: 'You describe the people in a photo, as asked.', prompt: ask, maxTokens: 2000,
                content: [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: `data:${imgMime};base64,${imgBase64}` } }],
            });
            visionText = seen.text;
            switched = seen.switched;
            console.log('[extract-individuals] Vision response:', visionText.slice(0, 300));
        } catch (err) {
            const g = guestErrorResponse(err);
            if (g) return g;
            const ai = aiSwitchFailure(err, 'extract-individuals');
            if (ai) return ai;
            console.error('[extract-individuals] Vision failed:', err);
            return NextResponse.json({ error: `Vision analysis failed: ${err instanceof Error ? err.message : String(err)}`, ...aiErrorKind(err) }, { status: 500 });
        }

        // Parse the JSON array
        let people: { index: number; description: string }[] = [];
        try {
            const jsonMatch = visionText.match(/\[[\s\S]*\]/);
            if (jsonMatch) people = JSON.parse(jsonMatch[0]);
        } catch {
            return NextResponse.json({ error: 'Could not parse vision response. Try again.' }, { status: 422 });
        }

        if (!people.length) {
            return NextResponse.json({ error: 'No people identified in the image.' }, { status: 422 });
        }

        // ─── Step 2: a portrait for each person, through route() ───
        const generatePortrait = async (person: typeof people[0]) => {
            const prompt = `Generate a clean isolated portrait of exactly one person matching this description: ${person.description}.
White or neutral studio background. Head-to-waist framing. Soft natural studio lighting.
Show only the person with no text, labels, callouts, or annotations of any kind.
${worldContext ? `Visual style context: ${worldContext}` : ''}`;

            const out = await route({
                capability: 'text-to-image', prompt, aspectRatio: '1:1', resolution: size,
                allReferenceImages: [{ type: 'source', label: 'Group photo', dataUrl: `data:${imgMime};base64,${imgBase64}` }],
            } as GenerationRequest, keyBag, { preferredProvider: engine.id });
            if (!out.outputUrl) throw new Error(`${engine.name} returned no picture`);
            return { url: out.outputUrl, cost: out.cost ?? 0 };
        };

        const t0 = Date.now();
        const settled = await Promise.allSettled(people.slice(0, 5).map(generatePortrait));
        const successful: { name: string; description: string; imageUrl: string }[] = [];
        const missed: { name: string; error: string }[] = [];
        let cost = 0;
        settled.forEach((r, i) => {
            const name = `${groupName} ${people[i].index}`;
            if (r.status === 'fulfilled') { successful.push({ name, description: people[i].description, imageUrl: r.value.url }); cost += r.value.cost; }
            else { missed.push({ name, error: r.reason instanceof Error ? r.reason.message : String(r.reason) }); console.error(`[extract-individuals] portrait "${name}" failed:`, r.reason); }
        });
        const usage = { channel: 'image' as const, task: 'extract-characters', provider: engine.id, latencyMs: Date.now() - t0, estimatedCost: cost, success: successful.length > 0 };
        if (!successful.length) {
            return respondWithUsage({ error: `No portrait could be made: ${missed[0]?.error ?? 'no answer'}`, missed }, usage, req, 500);
        }
        // `missed` = the people whose portrait failed, with the reason (never dropped quietly).
        return respondWithUsage({ individuals: successful, ...(missed.length ? { missed } : {}), ...(switched ? { switched } : {}) }, usage, req);
    } catch (err) {
        const g = guestErrorResponse(err);
        if (g) return g;
        console.error('[extract-individuals]', err);
        return NextResponse.json({ error: String(err) }, { status: 500 });
    }
}
