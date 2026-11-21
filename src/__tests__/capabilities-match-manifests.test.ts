import { describe, it, expect } from 'vitest';
import { VIDEO_PROVIDER_CATALOG } from '../app/api/capabilities/video-catalog';
import { PROVIDERS, PROVIDER_ALIASES, getProviderById, getVerifiedProvidersForCapability } from '../lib/studio-bridge/registry';
import type { Capability, ProviderManifest } from '../lib/studio-bridge/types';
import type { KeyBag } from '../lib/ai/key-bag';

// ═══════════════════════════════════════════════════════════════
//  t_4b0747da (AD-11) — Capabilities route ⇄ Bridge manifest drift guard.
//
//  THE BUG THIS PREVENTS (live, reported by Axon):
//    /api/capabilities carries a HAND-WRITTEN `VIDEO_PROVIDER_CATALOG`.
//    Muybridge's "Make it" resolves a shot's engine by reading THAT list
//    (segment-provider-pick.ts → resolveVideoProvider), matching on BOTH
//    provider id AND capability. The provider MANIFESTS
//    (studio-bridge/manifests/*.ts) are the real source of truth for what an
//    engine can do. When the catalog omits a capability the manifest supports,
//    an explicit pick for that engine + capability stops LOUDLY with
//    "… isn't available for <capability> — nothing was made" even though the
//    engine can actually render it (seen with FLUX 3 keyframes:
//    `fal-flux3` / `fal-flux-3-max` declared keyframed-multi in the manifest
//    and capability-map.data.ts, but NOT in the catalog row).
//
//  THE INVARIANT (this file):
//    For every provider in VIDEO_PROVIDER_CATALOG that has a bridge manifest
//    (same id, or via PROVIDER_ALIASES, or via the legacy-id map below), the
//    catalog's capabilities MUST equal the manifest's VIDEO capabilities —
//    EXCEPT for the ids listed in KNOWN_GAPS, each of which carries a reason.
//    The test asserts the diverging set EQUALS the KNOWN_GAPS key set, so:
//      - new drift (a fresh id disagreeing) FAILS,
//      - and fixing a known-gap FAILS until you delete its map entry
//        (no silently-stale exemptions).
//  ═══════════════════════════════════════════════════════════════

/** Capabilities the catalog (a VIDEO provider list) and the manifests share. */
const VIDEO_CAPS = new Set<Capability>([
    'text-to-video', 'image-to-video', 'video-to-video', 'video-conditioning',
    'extend-video', 'motion-control', 'keyframed-start-end', 'keyframed-multi',
    'audio-to-video',
]);

/** Catalog ids whose manifest has a DIFFERENT id and is not in PROVIDER_ALIASES.
 *  These are the historical catalog/bridge id splits (see video-router.ts
 *  LEGACY_TO_BRIDGE_ID + the "comfyui-ltx vs comfyui" note). */
const CATALOG_TO_MANIFEST_ID: Record<string, string> = {
    // capabilities route / Muybridge id → bridge manifest id
    'ltx-video': 'fal-ltx',      // catalog mirrors the legacy VIDEO_PROVIDERS entry
    'comfyui-ltx': 'comfyui',    // rented-GPU id everywhere vs bridge manifest 'comfyui'
};

/**
 * Catalog rows that legitimately have NO bridge manifest of their own — they are
 * catalog-only / legacy-router ids, served by their own engine rather than a
 * studio-bridge manifest. Each must carry a reason so a NEW manifest-less row
 * (the AD-11 shape: an id nothing validates) can't slip in unnoticed.
 */
const CATALOG_ONLY: Record<string, string> = {
    // LTX 2.5 audio-to-video is served by the 'ltx-direct' manifest family on a
    // dedicated a2v endpoint; this catalog id names the "from sound" tool row.
    // The a2v work is NOT a separate Studio Bridge manifest today.
    'ltx-direct-a2v': 'catalog-only "from sound" row; a2v runs via the ltx-direct manifest family',
    // Legacy video-router extend engine id; the bridge manifest for this endpoint is
    // 'fal-minimax-h3-max-extend' (its own catalog row, which matches OK).
    'minimax-h3-max-extend': 'legacy video-router extend id; the bridge manifest is fal-minimax-h3-max-extend',
};

/**
 * Deliberate, documented divergences between a catalog row and its manifest.
 * Key = catalog id. Every entry here is one this test will NOT fail on; the
 * assertion below additionally proves the ACTUAL diverging set equals this key
 * set, so a new divergence (or a fixed one) fails until the map is updated.
 *
 * Rules for this list:
 *   - the manifest is the source of truth for what the model CAN do on the wire;
 *   - a row belongs here only when the divergence is INTENTIONAL and named —
 *     never as a quiet way to accept a bug the way AD-11 was.
 */
const KNOWN_GAPS: Record<string, string> = {
    // ── video-conditioning (WO-004: gray-box 3D blocking → styled video) ──
    // The manifest supports a video-conditioning endpoint, but the VIDEO catalog
    // exposes no 'video-conditioning' surface for ANY provider (it is a distinct
    // tool, not a Muybridge "Make it" capability). Catalog rows therefore omit it.
    'fal-seedance': 'video-conditioning is a separate tool, not in the video catalog',
    'fal-seedance-2.5': 'video-conditioning is a separate tool, not in the video catalog',
    'fal-minimax-h3-max-ref': 'video-conditioning is a separate tool, not in the video catalog',

    // ── Runway / Replicate video-to-video ──
    // Catalog deliberately withholds V2V for these: "its V2V is not live-tested:
    // off the V2V list, 2026-10-18" (route.ts runway comment). The manifests
    // (Runway Aleph 2, Wan) do declare v2v — kept off the menu until live-tested.
    'runway': 'catalog holds Runway v2v off the menu until it is live-tested (2026-10-18)',
    'wan-replicate': 'catalog holds Replicate Wan v2v off the menu (not the wired tool surface)',

    // ── ltx-video: the catalog row is the LEGACY router id ──
    // resolveVideoProvider's alias maps catalog 'ltx-video' → bridge 'fal-ltx'; the
    // catalog row mirrors the legacy VIDEO_PROVIDERS['ltx-video'] entry (extend-video
    // via fal-ai/ltx-2.3/extend-video) whereas the 2.5 manifest explicitly does NOT
    // claim extend-video ("fal has not shipped a 2.5 equivalent"). The extend path is
    // served by the legacy engine, not the bridge manifest — a known split.
    'ltx-video': 'catalog mirrors the legacy LTX router entry (extend/a2v), manifest is LTX-2.5 (no extend)',

    // ── comfyui-ltx: capabilities are discovered async ──
    // The ComfyUI manifest states its capabilities are discovered server-side from
    // the user's /workflows; the synchronous `capabilities` array is only the safe
    // fallback (['text-to-image']). It can't be compared to a static catalog row.
    'comfyui-ltx': 'ComfyUI capabilities are discovered async from /workflows; sync array is only a fallback',
};

/** Resolve the bridge manifest for a catalog row, or undefined. */
function manifestForCatalogId(id: string): ProviderManifest | undefined {
    return (
        PROVIDERS.find(m => m.id === id) ||
        getProviderById(id) ||
        (CATALOG_TO_MANIFEST_ID[id] ? getProviderById(CATALOG_TO_MANIFEST_ID[id]!) : undefined)
    );
}

describe('capabilities route capabilities match the bridge manifests (t_4b0747da)', () => {
    it('every diverging provider is in KNOWN_GAPS, and every KNOWN_GAP still diverges', () => {
        const diverging: string[] = [];
        const missingManifest: string[] = [];

        for (const p of VIDEO_PROVIDER_CATALOG) {
            if (CATALOG_ONLY[p.id]) continue; // named, intentional: no manifest of its own
            const m = manifestForCatalogId(p.id);
            if (!m) { missingManifest.push(p.id); continue; }

            const catalogCaps = [...new Set(p.capabilities)].sort();
            const manifestVideoCaps = [...new Set(m.capabilities.filter(c => VIDEO_CAPS.has(c)))].sort();

            if (JSON.stringify(catalogCaps) !== JSON.stringify(manifestVideoCaps)) {
                diverging.push(p.id);
            }
        }

        // A catalog row with no bridge manifest at all is its own kind of gap:
        // it means the id can never be validated against a manifest. Keep this
        // loud — add a manifest or a CATALOG_TO_MANIFEST_ID mapping.
        expect(
            missingManifest,
            `catalog ids with no bridge manifest (add a manifest or a CATALOG_TO_MANIFEST_ID row): ${missingManifest.join(', ')}`,
        ).toEqual([]);

        // Symmetric check: the observed drift set must match KNOWN_GAPS exactly.
        expect(
            diverging.sort(),
            `catalog⇄manifest capability drift changed — update KNOWN_GAPS.\n` +
            `Diverging now: [${diverging.sort().join(', ')}]\n` +
            `KNOWN_GAPS: [${Object.keys(KNOWN_GAPS).sort().join(', ')}]\n` +
            `If you FIXED one, delete its KNOWN_GAPS entry. If you CAUSED one, fix the catalog row.`,
        ).toEqual(Object.keys(KNOWN_GAPS).sort());
    });

    // ── The specific AD-11 bug, pinned so it can never regress ──
    it('FLUX 3 (fal-flux3) advertises keyframed-multi — the AD-11 fix', () => {
        const row = VIDEO_PROVIDER_CATALOG.find(p => p.id === 'fal-flux3');
        expect(row, 'fal-flux3 must be a menu entry').toBeTruthy();
        expect(
            row!.capabilities,
            'fal-flux3 manifest owns blackforestlabs/flux-3/keyframes-to-video; the catalog ' +
            'must advertise keyframed-multi or a Keyframes shot stops loudly (AD-11)',
        ).toContain('keyframed-multi');
    });

    it('FLUX 3 Max (fal-flux-3-max) advertises both keyframed-multi and keyframed-start-end', () => {
        const row = VIDEO_PROVIDER_CATALOG.find(p => p.id === 'fal-flux-3-max');
        expect(row, 'fal-flux-3-max must be a menu entry').toBeTruthy();
        expect(row!.capabilities).toContain('keyframed-multi');
        expect(row!.capabilities).toContain('keyframed-start-end');
    });

    // ── The FLUX 3 manifests really do declare the capability (source of truth) ──
    it('both FLUX 3 manifests declare keyframed-multi', () => {
        for (const id of ['fal-flux3', 'fal-flux-3-max']) {
            const m = getProviderById(id);
            expect(m, `manifest '${id}' must exist`).toBeTruthy();
            expect(m!.capabilities, `manifest '${id}' must declare keyframed-multi`).toContain('keyframed-multi');
        }
    });

    // ── fal-kling: the second real drift this card fixed (catalog omitted t2v) ──
    it('Kling v2.6 (fal-kling) advertises text-to-video, matching its manifest', () => {
        const row = VIDEO_PROVIDER_CATALOG.find(p => p.id === 'fal-kling');
        expect(row, 'fal-kling must be a menu entry').toBeTruthy();
        expect(
            row!.capabilities,
            'fal-kling manifest builds fal-ai/kling-video/v2.6/pro/text-to-video; catalog must advertise t2v',
        ).toContain('text-to-video');
    });

    // ── Step 3 (AD-11): the SEND PATH really resolves keyframed-multi for the FLUX 3 ids ──
    // Muybridge's "Make it" reads the catalog to pick an engine, then /api/generate-video →
    // routeVideo() → the bridge dispatches by capability (BRIDGE_CAPABILITIES includes
    // 'keyframed-multi'). This proves BOTH FLUX 3 engines actually resolve for
    // keyframed-multi with the user's FAL_KEY — i.e. a picking fix alone would not be
    // enough if the engine were unverified and filtered out of the bridge's dispatch.
    it('both FLUX 3 engines resolve keyframed-multi through the bridge with a FAL_KEY', () => {
        const fakeBag = { FAL_KEY: 'fal-test-key-1234567890' } as unknown as KeyBag;
        const resolved = getVerifiedProvidersForCapability('keyframed-multi', fakeBag).map(m => m.id);
        expect(resolved, 'fal-flux-3-max must resolve keyframed-multi (wireVerified)').toContain('fal-flux-3-max');
        expect(resolved, 'fal-flux3 must resolve keyframed-multi (wireVerified)').toContain('fal-flux3');
    });

    // ── Keep the exemptions honest: each named id must still be a real catalog row ──
    it('every KNOWN_GAPS / CATALOG_ONLY id is still a catalog menu entry (no dead exemption)', () => {
        const catalogIds = new Set(VIDEO_PROVIDER_CATALOG.map(p => p.id));
        for (const id of [...Object.keys(KNOWN_GAPS), ...Object.keys(CATALOG_ONLY)]) {
            expect(catalogIds.has(id), `exemption names '${id}' but it is no longer a catalog row — delete the entry`).toBe(true);
        }
    });
});
