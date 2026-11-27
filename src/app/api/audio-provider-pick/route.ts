/* Which sound engine would the audio router pick for this job, given the user's keys?
   Server-only door to bestAudioProviderFor (audio-router pulls fs/child_process, so the
   browser must never import it). Keys come from the request's providerKeys (BYOK), never logged. */
import { NextResponse } from 'next/server';
import { keyBagFromRequest } from '@/lib/ai/key-bag';
import { bestAudioProviderFor, audioProvidersFor } from '@/lib/ai/audio-router';
import { resolveKeyBag, guestErrorResponse } from '@/lib/studio-bridge/guest-pass';

export async function POST(req: Request) {
    try {
        const body = (await req.json()) as Record<string, unknown>;
        const job = String(body.job ?? '');
        if (!['text-to-speech', 'text-to-music', 'text-to-sfx'].includes(job)) {
            return NextResponse.json({ error: `Unknown sound job "${job}"` }, { status: 400 });
        }
        const keyBag = await resolveKeyBag(req, keyBagFromRequest(body));
        if (body.all === true) {
            return NextResponse.json({ providers: audioProvidersFor(job as never, keyBag) });
        }
        const provider = bestAudioProviderFor(job as never, keyBag);
        return NextResponse.json({ provider });
    } catch (err) {
        const guestResp = guestErrorResponse(err);
        if (guestResp) return guestResp;
        console.error('[audio-provider-pick] failed', err instanceof Error ? err.message : err);
        return NextResponse.json({ error: 'Could not resolve the sound engine' }, { status: 500 });
    }
}
