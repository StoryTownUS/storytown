/* ─── Image engine presence (Job 36) ───
 * "Is there ANY image engine this browser can use?" — mirrors the provider list
 * built in use-vpb-generation (text-to-image manifests with a BYOK key, or the
 * local ComfyUI toggle). Read-only: it never changes what is sent.
 * Used by the top-bar "No image engine" warning and the loud no-engine toast. */

import { useEffect, useState } from 'react';
import { getProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { PROVIDERS } from '@/lib/studio-bridge/registry';
import { useToastStore } from '@/stores/toast-store';

/** The one user-facing line for "you tried to make a picture with no engine". */
export const NO_IMAGE_ENGINE_MESSAGE = 'No image engine — add a key in Settings → Access';

type ToastFn = (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;

/** Loud no-engine notice: the caller's toast if wired, else the global toast store. Never silent. */
export function notifyNoImageEngine(onToast?: ToastFn): void {
    if (onToast) onToast(NO_IMAGE_ENGINE_MESSAGE, 'error');
    else useToastStore.getState().showToast(NO_IMAGE_ENGINE_MESSAGE, 'error');
}

export function hasImageEngine(config: UserProviderConfig = getProviderConfig()): boolean {
    if (config.comfyEnabled) return true;
    const rec = config as unknown as Record<string, unknown>;
    return PROVIDERS.some(m =>
        m.capabilities.includes('text-to-image')
        && m.id !== 'comfyui'
        && !!rec[m.auth.clientField],
    );
}

/** Live version: re-checks when keys change in this tab (provider-keys-changed) or another (storage). */
export function useHasImageEngine(): boolean {
    // Start "true" so SSR / first paint never flashes the warning; corrected on mount.
    const [has, setHas] = useState(true);
    useEffect(() => {
        const update = () => setHas(hasImageEngine());
        update();
        window.addEventListener('provider-keys-changed', update);
        window.addEventListener('storage', update);
        return () => {
            window.removeEventListener('provider-keys-changed', update);
            window.removeEventListener('storage', update);
        };
    }, []);
    return has;
}
