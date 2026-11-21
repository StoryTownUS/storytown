/**
 * useToolAvailability.ts
 *
 * React hook for BYOK key-awareness in the tool roster.
 * Reads the user's provider keys, subscribes to live changes,
 * and returns a function that resolves each tool's availability state.
 *
 * Three states:
 *   - 'available'  — key present (or tool doesn't need one)
 *   - 'needs-key'  — byok tool with missing key(s)
 *   - 'soon'       — engine not wired yet
 *
 * Also exposes:
 *   - `hasEngineKey(engineId)` — for the engine pill (gray missing-key engines)
 *   - `keys` — raw config for custom checks
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { getProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { getProviderById } from '@/lib/studio-bridge/registry';
import {
    type ToolDef,
    type ToolAvailability,
    getToolAvailability,
} from './tool-manifest';

/**
 * BRIDGE-S5b: PerfReimagineBody's engine-pill ids don't match Bridge manifest ids
 * 1:1 (legacy naming predates the Bridge) — this is a thin id-alias table pointing
 * INTO the real manifests (same pattern as registry.ts's own PROVIDER_ALIASES),
 * not a hand key list. 'ltx-control' has no dedicated manifest yet (fal-hosted
 * control net) — its key is plain falKey, checked directly below.
 */
/** TOOLS-G2b (owner, 2026-11-07): also the ONE place Recast's old hand-kept engine ids
 *  ('higgsfield-genjutsu' etc., saved on pre-grid shots) map onto the manifest their GRID
 *  cell now carries — PerfReimagineBody.tsx's `recastPills` imports THIS (never a second
 *  literal copy) so a saved pick still selects the SAME model's pill by manifestId, and the
 *  model id itself is read off the live `toolEngines` cell, never hand-typed a second time. */
export const ENGINE_TO_MANIFEST_ID: Record<string, string> = {
    'higgsfield-genjutsu': 'higgsfield',
    'luma-ray-edit': 'luma-ray',
    'runway-act-two': 'runway',
    'kling-motion': 'kling',
    'ltx-control': 'fal-ltx',
};

export interface ToolAvailabilityResult {
    /** Resolve a single tool's availability state. */
    getAvailability: (tool: ToolDef) => ToolAvailability;
    /** Check if a specific engine (by preferredProvider value) has its key. */
    hasEngineKey: (engineId: string) => boolean;
    /** The set of engine IDs whose key IS present. */
    availableEngines: Set<string>;
    /** Raw keys for custom checks. */
    keys: UserProviderConfig;
}

export function useToolAvailability(): ToolAvailabilityResult {
    const [keys, setKeys] = useState<UserProviderConfig>(() => getProviderConfig());

    // Re-read keys on provider changes (same-tab) and storage changes (cross-tab)
    useEffect(() => {
        const refresh = () => setKeys(getProviderConfig());

        // Same-tab: fired by saveProviderConfig()
        window.addEventListener('provider-keys-changed', refresh);
        // Cross-tab: native storage event
        window.addEventListener('storage', refresh);

        return () => {
            window.removeEventListener('provider-keys-changed', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, []);

    const getAvailability = useCallback(
        (tool: ToolDef): ToolAvailability => getToolAvailability(tool, keys),
        [keys],
    );

    const hasEngineKey = useCallback(
        (engineId: string): boolean => {
            if (engineId === 'auto') return true; // always available
            if (engineId === 'ltx-control') {
                const val = keys.falKey;
                return typeof val === 'string' && val.trim().length > 0;
            }
            const manifestId = ENGINE_TO_MANIFEST_ID[engineId];
            const manifest = manifestId ? getProviderById(manifestId) : undefined;
            if (!manifest) return true; // unknown engine id → don't block
            const field = manifest.auth.clientField as keyof UserProviderConfig;
            const val = keys[field];
            return typeof val === 'string' && val.trim().length > 0;
        },
        [keys],
    );

    const availableEngines = useMemo(() => {
        const set = new Set<string>(['auto']);
        for (const engineId of Object.keys(ENGINE_TO_MANIFEST_ID)) {
            if (hasEngineKey(engineId)) set.add(engineId);
        }
        if (hasEngineKey('ltx-control')) set.add('ltx-control');
        return set;
    }, [hasEngineKey]);

    return { getAvailability, hasEngineKey, availableEngines, keys };
}
