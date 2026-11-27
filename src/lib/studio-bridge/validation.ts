/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Key Validation
   
   Generic key validation orchestrator.
   Delegates to each manifest's auth.validate() function.
   ═══════════════════════════════════════════════════════════════ */

import type { ProviderManifest, ValidationResult } from './types';
import { getProviderById } from './registry';

/**
 * Validate an API key against a specific provider's validation endpoint.
 *
 * @param manifestOrId — A ProviderManifest or its string ID
 * @param key — The API key to validate
 * @returns ValidationResult with ok/reason
 */
export async function validateKey(
    manifestOrId: ProviderManifest | string,
    key: string,
): Promise<ValidationResult> {
    const manifest = typeof manifestOrId === 'string'
        ? getProviderById(manifestOrId)
        : manifestOrId;

    if (!manifest) {
        return { ok: false, reason: `Unknown provider: "${manifestOrId}"` };
    }

    if (!key || key.trim().length === 0) {
        return { ok: false, reason: 'No API key provided' };
    }

    try {
        return await manifest.auth.validate(key);
    } catch (err) {
        return {
            ok: false,
            reason: `Validation error: ${err instanceof Error ? err.message : String(err)}`,
        };
    }
}

/**
 * Validate all keys in a provider config object.
 * Returns a map of provider ID → validation result.
 *
 * Useful for a "validate all" button in Settings.
 */
export async function validateAllKeys(
    keys: Record<string, string>,
): Promise<Record<string, ValidationResult>> {
    // Import dynamically to avoid circular deps
    const { PROVIDERS } = await import('./registry');

    const results: Record<string, ValidationResult> = {};
    const promises: Promise<void>[] = [];

    for (const manifest of PROVIDERS) {
        const key = keys[manifest.auth.clientField] || keys[manifest.auth.envVar];
        if (!key) continue;

        promises.push(
            validateKey(manifest, key).then(result => {
                results[manifest.id] = result;
            })
        );
    }

    await Promise.all(promises);
    return results;
}
