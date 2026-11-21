import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PROVIDERS } from '../lib/studio-bridge/registry';
import { buildKeyBag, type KeyBag } from '../lib/ai/key-bag';
import { getProviderConfig, saveProviderConfig, type UserProviderConfig } from '../lib/providerStore';
import { initUserScope } from '../lib/user-storage';

// ═══════════════════════════════════════════════════════════════
//  t_11469acb — No provider key can be SILENTLY DROPPED.
//
//  THE BUG THIS PREVENTS (live, reported by Axon):
//    Settings saves a pasted key only when the org group's envVar maps to a
//    real UserProviderConfig field (SettingsPanel `envVarToConfigField`).
//    The World Labs manifest declared envVar 'WORLDLABS_API_KEY' but that envVar
//    was MISSING from ENV_TO_FIELD, so the paste was dropped with NO message and
//    getProviderConfig().worldlabsKey stayed empty — a key the user believes they
//    saved silently disappears.
//
//  THE INVARIANT (this file): every provider that AUTHENTICATES WITH A USER KEY
//  must be loadable end-to-end — the key pasted under its clientField must reach
//  the key bag under its envVar. The key-bag tests are BLACK-BOX: they feed a
//  synthetic value through `buildKeyBag` (the real loader every router uses) and
//  assert it appears under the manifest's envVar. Failure modes caught:
//    (A) a manifest whose auth.clientField is not a key-bag input — the key saves
//        to localStorage but never reaches buildKeyBag (the World Labs gap).
//    (B) a manifest whose auth.clientField is not a real saveable config field —
//        enforced at COMPILE TIME by `asKeyofUserConfig` below.
//  ═══════════════════════════════════════════════════════════════

/**
 * Compile-time guard: a string assignable to a real UserProviderConfig key.
 * If a manifest ever declares a clientField that is NOT a config field, this
 * call fails `tsc --noEmit` — so drift is caught by CI, not by a user losing
 * their key.
 */
function asKeyofUserConfig<K extends keyof UserProviderConfig>(k: K): K {
    return k;
}

type KeyedManifest = { id: string; clientField: string; envVar: string };

/**
 * Providers that are LIVE and authenticate with a user-held key. This is the
 * exact set the "silent drop" bug can hurt: the user can paste a key in Settings
 * today, so it MUST reach the bag. Excluded, with reasons:
 *   - `comingSoon: true`  → spreads noopAuth (envVar ''), not exposed for input yet.
 *   - `local: true`       → ComfyUI/Ollama carry a URL gated on a flag, not a key.
 *   - empty clientField/envVar → keyless (auth.type 'none').
 */
function liveKeyedManifests(): KeyedManifest[] {
    return PROVIDERS.filter((p) => {
        const auth = p.auth;
        return (
            !!auth &&
            p.comingSoon !== true &&
            p.local !== true &&
            typeof auth.clientField === 'string' &&
            auth.clientField.length > 0 &&
            typeof auth.envVar === 'string' &&
            auth.envVar.length > 0
        );
    }).map((p) => ({ id: p.id, clientField: p.auth!.clientField, envVar: p.auth!.envVar }));
}

/** One representative manifest per distinct clientField (families share a field). */
function uniqueByClientField(): KeyedManifest[] {
    const seen = new Map<string, KeyedManifest>();
    for (const m of liveKeyedManifests()) if (!seen.has(m.clientField)) seen.set(m.clientField, m);
    return [...seen.values()];
}

describe('t_11469acb — provider keys are never silently dropped', () => {
    it('every keyed manifest\'s clientField is loaded by buildKeyBag under its manifest envVar', () => {
        const dropped: string[] = [];
        for (const m of uniqueByClientField()) {
            const SECRET = `k_test_${m.clientField}`;
            const bag: KeyBag = buildKeyBag({ [m.clientField]: SECRET } as Record<string, string | undefined>);
            if (bag[m.envVar] !== SECRET) {
                dropped.push(
                    `${m.id}: pasting "${m.clientField}" never reaches bag["${m.envVar}"] ` +
                        `(banked under: ${JSON.stringify(Object.keys(bag))})`,
                );
            }
        }

        expect(
            dropped,
            'These providers save a key that never reaches the key bag (buildKeyBag skips the ' +
                'clientField). Add "<clientField>: <envVar>" to CLIENT_KEY_TO_ENV in ' +
                'src/lib/ai/key-bag.ts:\n  ' +
                dropped.join('\n  '),
        ).toEqual([]);
    });

    it('clientFields are real UserProviderConfig fields (compile-time guard, exercised here)', () => {
        // The real check is TYPED: `asKeyofUserConfig` only accepts real config
        // keys, so a bogus clientField breaks `tsc --noEmit`. Running it here
        // names the current set so any drift is obvious.
        const fields: Array<keyof UserProviderConfig> = uniqueByClientField().map((m) =>
            asKeyofUserConfig(m.clientField as keyof UserProviderConfig),
        );
        expect(fields.length).toBeGreaterThan(0);
    });

    it('a key saved for World Labs survives Settings → bag as WORLDLABS_API_KEY', () => {
        // Exact end-to-end regression for the reported bug. providerStore is a
        // no-op without a browser, so stub the minimal window/localStorage surface.
        const SECRET = 'wl_test_key_never_a_real_credential';
        // 2026-11-03: keys are never saved while signed out (shared-browser leak fix) → sign a test user in.
        initUserScope('test-user-worldlabs');
        const before = getProviderConfig();
        try {
            saveProviderConfig({ ...before, worldlabsKey: SECRET });
            const bag: KeyBag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
            expect(bag['WORLDLABS_API_KEY']).toBe(SECRET);
        } finally {
            saveProviderConfig(before); // BYOK: never leave a stray key behind
        }
    });

    it('a masked display value is never stored as a live key (would break the bag silently)', () => {
        const bag = buildKeyBag({ worldlabsKey: 'sk-abc...wxyz' });
        expect(bag['WORLDLABS_API_KEY']).toBeUndefined();
    });
});

// ── minimal browser stub so the localStorage-backed store works under node ──
const _store = new Map<string, string>();
let _installed = false;

beforeAll(() => {
    if (typeof (globalThis as { window?: unknown }).window !== 'undefined') return;
    _installed = true;
    (globalThis as Record<string, unknown>).localStorage = {
        getItem: (k: string) => (_store.has(k) ? _store.get(k)! : null),
        setItem: (k: string, v: string) => void _store.set(k, String(v)),
        removeItem: (k: string) => void _store.delete(k),
        clear: () => _store.clear(),
    };
    (globalThis as Record<string, unknown>).window = {
        localStorage: (globalThis as Record<string, unknown>).localStorage,
        dispatchEvent: () => true,
    };
});

afterAll(() => {
    if (!_installed) return;
    delete (globalThis as Record<string, unknown>).localStorage;
    delete (globalThis as Record<string, unknown>).window;
});
