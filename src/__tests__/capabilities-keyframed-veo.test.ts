import { describe, it, expect } from 'vitest';
import { KEYFRAMED_BRIDGE_PROVIDERS } from '../lib/ai/video-router';
import { VIDEO_PROVIDER_CATALOG } from '../app/api/capabilities/video-catalog';
import { PROVIDER_ALIASES, PROVIDERS, RETIRED_NO_DOOR } from '../lib/studio-bridge/registry';

// t_1c449d9b — Since PR #170 (v1.66), an explicit engine pick in Muybridge
// must match the bridge's provider id AND capability exactly, or "Make it"
// stops loudly on purpose (never a silent fallback to a paid engine).
//
// Gap found: video-router.ts's KEYFRAMED_BRIDGE_PROVIDERS said the bridge can
// do first+last frame for google-veo (and veo-fast/lite, ltx-direct,
// ltx-video, ...), but /api/capabilities' VIDEO_PROVIDER_CATALOG — what the
// UI/Muybridge actually reads to validate an explicit pick — didn't advertise
// 'keyframed-start-end' for those ids. Result: an explicit pick for one of
// them would stop loudly even though the router supports it.
//
// t_22926c81 — Google shut down the three Veo preview ids (2026-10-22). They are
// now RETIRED: alias-only in the bridge (PROVIDER_ALIASES → google-omni) and NOT
// menu entries in the catalog. So the invariant split in two:
//   (a) every LIVE keyframed router id is a menu entry advertising keyframed-start-end;
//   (b) every RETIRED id still listed for backward-compat resolves via alias to a
//       live provider and is NOT itself a menu entry (no dead id in the picker).
describe('capabilities route agrees with video-router keyframed-start-end support', () => {
    // BRIDGE-S5: retired = aliased to the same model elsewhere, or no door (loud error).
    const RETIRED = new Set([...Object.keys(PROVIDER_ALIASES), ...Object.keys(RETIRED_NO_DOOR)]);
    // Veo 3.1 Fast / Lite are reached only through the OpenRouter door (VIDEO_SAME_MODEL_DOORS);
    // their own menu rows arrive with the must-have-models step.
    const DOOR_ONLY = new Set(['google-veo-fast', 'google-veo-lite']);
    const liveIds = KEYFRAMED_BRIDGE_PROVIDERS.filter(id => !RETIRED.has(id) && !DOOR_ONLY.has(id));

    it('every LIVE KEYFRAMED_BRIDGE_PROVIDERS id exists in the capabilities catalog', () => {
        const catalogIds = new Set(VIDEO_PROVIDER_CATALOG.map(p => p.id));
        for (const id of liveIds) {
            expect(catalogIds.has(id), `expected /api/capabilities to list provider '${id}'`).toBe(true);
        }
    });

    it("every LIVE KEYFRAMED_BRIDGE_PROVIDERS id advertises 'keyframed-start-end' in /api/capabilities", () => {
        const byId = new Map(VIDEO_PROVIDER_CATALOG.map(p => [p.id, p]));
        for (const id of liveIds) {
            const entry = byId.get(id);
            expect(entry, `expected /api/capabilities to list provider '${id}'`).toBeTruthy();
            expect(
                entry!.capabilities,
                `router can do keyframed-start-end for '${id}' but /api/capabilities doesn't advertise it — an explicit pick would stop loudly`,
            ).toContain('keyframed-start-end');
        }
    });

    it('every RETIRED keyframed id resolves via alias, is not a menu entry, and its alias is keyframed', () => {
        const catalogIds = new Set(VIDEO_PROVIDER_CATALOG.map(p => p.id));
        const liveManifestIds = new Set(PROVIDERS.map(m => m.id));
        const byId = new Map(VIDEO_PROVIDER_CATALOG.map(p => [p.id, p]));
        for (const id of KEYFRAMED_BRIDGE_PROVIDERS.filter(x => x in PROVIDER_ALIASES)) {
            const target = PROVIDER_ALIASES[id];
            // (t_22926c81) retired ids must not be dead ends: they point at a live manifest…
            expect(liveManifestIds.has(target), `alias '${id}' → '${target}' must be a live manifest`).toBe(true);
            // …they must NOT be UI menu entries (house rule: no dead id in the picker)…
            expect(catalogIds.has(id), `retired id '${id}' must not appear in the capabilities catalog`).toBe(false);
            // …and the alias target (the SAME model on another door, BRIDGE-S5) must do keyframes.
            // It need not be a menu entry itself (fal-veo31 is reached only via the old pick).
            void byId;
            const targetManifest = PROVIDERS.find(m => m.id === target);
            expect(targetManifest!.capabilities, `alias target '${target}' must do keyframed-start-end`).toContain('keyframed-start-end');
        }
    });

    it('google-omni (the live Google engine) advertises keyframed-start-end', () => {
        const omni = VIDEO_PROVIDER_CATALOG.find(p => p.id === 'google-omni');
        expect(omni?.capabilities).toContain('keyframed-start-end');
    });
});
