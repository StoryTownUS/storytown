/** grid-locks (owner GO 2026-12-08) — every fal endpoint id the app can SEND, derived from the registered manifests
 *  (`ProviderManifest.falEndpoints`, else the model ids that look like endpoint ids). Never a hand list.
 *  Read by the weekly fal check (`manifests/fal-catalog-door.ts` → `lib/observability/fal-drift-check.ts`).
 *  Lock: `src/__tests__/fal-endpoints-lock.test.ts`. */
import type { ProviderManifest } from './types';
import { PROVIDERS } from './registry';

export const isFalDoor = (m: ProviderManifest): boolean => m.organization === 'fal.ai';

/** One manifest's fal endpoint ids (its own list, else its model ids that contain '/'). */
export function falEndpointsOf(m: ProviderManifest): string[] {
    if (m.falEndpoints) return [...new Set(m.falEndpoints)];
    return [...new Set(m.models.map((x) => x.id).filter((id) => id.includes('/')))];
}

/** endpoint id → the manifest ids that send it. Identity = endpoint id. */
export function falSentEndpoints(providers: readonly ProviderManifest[] = PROVIDERS): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const m of providers) {
        if (!isFalDoor(m)) continue;
        for (const e of falEndpointsOf(m)) out.set(e, [...(out.get(e) ?? []), m.id]);
    }
    return out;
}

/** endpoint → field → every plain value (string/number/boolean, as text) the manifest's requestTransformer puts on the
 *  wire. Read, never guessed: it RUNS the requestTransformer over every model × job × size × length × shape ×
 *  (no picture | first frame | first + last | references), using the sizes / lengths / shapes the model OFFERS
 *  (ModelSpec / videoControls — what the menus show). A combination the manifest refuses is skipped.
 *  ponytail: drives the standard request fields only — a value reachable ONLY through a providerOptions knob is not seen. */
export type FalWire = Map<string, Map<string, Set<string>>>;
const IMG = 'https://example.com/a.png', VID = 'https://example.com/a.mp4', AUD = 'https://example.com/a.mp3';
const SIZES = [undefined, '480p', '720p', '1080p', '1440p', '4k'];
const SECONDS = [4, 5, 6, 8, 10, 12, 15, 20];
const SHAPES = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];

function endpointOfWire(r: { url: string; body: Record<string, unknown> }): string | null {
    if (typeof r.body?._endpoint === 'string') return r.body._endpoint;
    const m = r.url.match(/^https:\/\/(?:queue\.)?fal\.run\/(.+?)(?:\?|$)/);
    return m ? m[1] : null;
}

/** What the app OFFERS for one model (the same lists the menus read), else wide defaults so nothing is missed. */
function offered(p: ProviderManifest, m: ProviderManifest['models'][number], video: boolean) {
    const vc = p.videoControls;
    const tiers = vc?.tiers ?? [];
    const secs = [...(vc?.durationsSec ?? []), ...tiers.flatMap((t) => t.durationsSec ?? [])].filter((d): d is number => typeof d === 'number');
    const res = m.resolutions ?? (vc ? [...vc.resolutions, ...tiers.flatMap((t) => t.resolutions ?? [])] : null);
    return {
        sizes: video ? [undefined, ...new Set(res ?? SIZES.slice(1))] : [undefined, ...(m.supportedSizes ?? [])],
        seconds: secs.length ? [...new Set(secs)] : SECONDS,
        shapes: m.supportedAspectRatios ?? vc?.aspectRatios ?? SHAPES,
    };
}

export function falWireValues(p: ProviderManifest): FalWire {
    const out: FalWire = new Map();
    for (const m of p.models) for (const cap of m.capabilities ?? p.capabilities) {
        const type = /video|keyframed|extend|performance|angle/.test(cap) ? 'video' : /audio|speech|voice|sound|music|lip/.test(cap) ? 'audio' : 'image';
        const o = offered(p, m, type === 'video');
        const tries: Array<{ resolution?: string; pics: number; duration: number; aspectRatio: string }> = [];
        const sec = o.seconds.includes(5) ? 5 : o.seconds[0], shape = o.shapes.includes('16:9') ? '16:9' : o.shapes[0];
        for (const resolution of o.sizes) for (const pics of [0, 1, 2, 3]) tries.push({ resolution, pics, duration: sec, aspectRatio: shape });
        for (const duration of o.seconds) for (const pics of [0, 1]) tries.push({ pics, duration, aspectRatio: shape });
        for (const aspectRatio of o.shapes) for (const pics of [0, 1]) tries.push({ pics, duration: sec, aspectRatio });
        for (const t of tries) {
            const req = {
                type, capability: cap, prompt: 'p', text: 't', resolution: t.resolution, duration: t.duration, aspectRatio: t.aspectRatio,
                image: t.pics ? IMG : undefined, imageUrl: t.pics ? IMG : undefined,
                firstFrame: t.pics === 1 || t.pics === 2 ? IMG : undefined, lastFrame: t.pics === 2 ? IMG : undefined,
                referenceImages: t.pics === 3 ? [{ url: IMG }, { url: IMG }] : undefined,
                sourceVideo: VID, audio: AUD, audioUrl: AUD, mask: IMG, maskUrl: IMG, providerOptions: { model: m.id },
            };
            let wire: { url: string; body: Record<string, unknown> };
            try { wire = p.requestTransformer(req as never); } catch { continue; } // the manifest refuses this combination — not sent
            const e = endpointOfWire(wire);
            if (!e) continue;
            const fields = out.get(e) ?? new Map<string, Set<string>>();
            out.set(e, fields);
            for (const [k, v] of Object.entries(wire.body ?? {})) {
                if (k.startsWith('_') || !['string', 'number', 'boolean'].includes(typeof v)) continue;
                if (!fields.has(k)) fields.set(k, new Set());
                fields.get(k)!.add(String(v));
            }
        }
    }
    return out;
}
