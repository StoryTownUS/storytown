/* ─── API Route: /api/training/caption ───
   Training Studio "Caption all (AI)" (owner 2026-11-19): ONE clip → ONE draft caption, the way Lightricks' own captioner
   does it (GeminiFlashCaptioner.caption in packages/ltx-trainer/src/ltx_trainer/captioning.py,
   https://github.com/Lightricks/LTX-2/blob/main/packages/ltx-trainer/src/ltx_trainer/captioning.py): the clip bytes
   inline (video WITH its sound) + their DEFAULT_VIDEO_CAPTION_INSTRUCTION, temperature 0, model gemini-3.5-flash, reply
   parsed by their `_parse_caption_response` (key "combined_caption_english"). No system prompt, no trigger word (the
   trainer prepends lora_trigger). The clip is read from the user's private training storage (a signed link from our own
   Supabase only) and goes THROUGH the Studio Bridge route() (bridgeText) on the user's own Google key, one Usage row per
   clip. BYOK: keys from the request body only — never env, never logged. Errors: the real reason, plain words. */

import { NextRequest, NextResponse } from 'next/server';
import { bridgeText } from '@/lib/llm/bridge-text';
import { llmKeysFromBody } from '@/lib/llm/llm-keys-server';
import { resolveLLMKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';
import { ourSupabaseHosts } from '@/lib/supabase-ref';
import { CAPTION_MIME, CAPTION_MODEL, DEFAULT_VIDEO_CAPTION_INSTRUCTION, parseCaptionResponse } from '@/lib/training/training-captions';

export const maxDuration = 120;

// ponytail: inline clip, 20 MB cap (Gemini's documented inline request size); the Files API upload if clips grow past it
const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(req: NextRequest) {
    try {
        const body = (await req.json()) as Record<string, unknown>;
        const name = String(body.name ?? '');
        let url: URL;
        try { url = new URL(String(body.url ?? '')); } catch { return NextResponse.json({ error: 'no clip link was sent' }, { status: 400 }); }
        if (url.protocol !== 'https:' || !ourSupabaseHosts().includes(url.hostname) || !url.pathname.startsWith('/storage/v1/object/sign/training/'))
            return NextResponse.json({ error: 'the clip link is not a StoryTown training-storage link' }, { status: 400 });
        const mime = CAPTION_MIME[name.slice(name.lastIndexOf('.') + 1).toLowerCase()];
        if (!mime) return NextResponse.json({ error: `${name}: Gemini can't watch this file type — export the clip as MP4 or MOV to caption it` }, { status: 400 });

        const llmKeys = await resolveLLMKeyBag(req, llmKeysFromBody(body));
        if (!llmKeys.googleKey) return NextResponse.json({ error: 'Caption all needs a Google AI key — Gemini is the engine that watches a clip with its sound. Add one in Settings → Keys.' }, { status: 400 });

        const clip = await fetch(url);
        if (!clip.ok) return NextResponse.json({ error: `${name}: could not read the clip from your storage (${clip.status})` }, { status: 502 });
        const bytes = Buffer.from(await clip.arrayBuffer());
        if (bytes.length > MAX_BYTES) return NextResponse.json({ error: `${name} is ${(bytes.length / 2 ** 20).toFixed(0)} MB — captioning reads clips up to 20 MB. Export a smaller copy (H.264 MP4) to caption it.` }, { status: 413 });

        // Their call: contents=[media, instruction], temperature 0. ponytail: maxTokens 8192 — their instruction asks
        // for an exhaustive paragraph; a cut-off answer throws loud in bridgeText rather than saving half a caption.
        const out = await bridgeText(req, body, {
            task: 'training-caption', brain: `google:${CAPTION_MODEL}`, system: '', maxTokens: 8192, temperature: 0,
            prompt: DEFAULT_VIDEO_CAPTION_INSTRUCTION,
            // The Google manifest turns any data:<mime>;base64 part into Gemini inline_data (video + its sound).
            content: [
                { type: 'image_url', image_url: { url: `data:${mime};base64,${bytes.toString('base64')}` } },
                { type: 'text', text: DEFAULT_VIDEO_CAPTION_INSTRUCTION },
            ],
        });
        const caption = parseCaptionResponse(out.text);
        if (!caption) return NextResponse.json({ error: `${name}: the captioning model came back empty` }, { status: 502 });
        return NextResponse.json({ caption, provider: out.provider, model: out.model, _usage: out._usage });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        const message = err instanceof Error ? err.message : String(err);
        console.error('[training/caption]', message);
        return NextResponse.json({ error: message || 'the captioning model gave no reason' }, { status: 502 });
    }
}
