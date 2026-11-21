// @vitest-environment jsdom
/* ─── BRIDGE-S1d — "Do I have a key?" asks the Bridge ───
 * KeyGate's first-run gate and Settings' key count must be derived from the manifests
 * (heldKeyKinds/key-access.ts), never a hand-kept field list — a hand list silently
 * dropped openrouterKey/higgsfieldKey (and any future provider). */
import { describe, it, expect, beforeEach } from 'vitest';
import { saveProviderConfig, getProviderConfig, type UserProviderConfig } from '@/lib/providerStore';
import { initUserScope } from '@/lib/user-storage';

const BLANK: UserProviderConfig = { preferredCloud: 'nano-banana', comfyEnabled: false };

describe('BRIDGE-S1d', () => {
    beforeEach(() => {
        // Keys are never saved while signed out (shared-browser leak fix) — sign a test user in.
        initUserScope('test-user-bridge-s1d');
        saveProviderConfig(BLANK);
    });

    it('KeyGate.hasAnyKey(): an OpenRouter-only key is enough to dismiss the gate', async () => {
        const { hasAnyKey } = await import('@/components/KeyGate');
        expect(hasAnyKey()).toBe(false); // no keys yet
        saveProviderConfig({ ...getProviderConfig(), openrouterKey: 'sk-or-test-123' });
        expect(hasAnyKey()).toBe(true);
    });

    it('KeyGate.hasAnyKey(): no keys at all keeps the gate up', async () => {
        const { hasAnyKey } = await import('@/components/KeyGate');
        expect(hasAnyKey()).toBe(false);
    });

    it('SettingsPanel.computeActiveKeyCount(): OpenRouter + Higgsfield counts 2', async () => {
        const { computeActiveKeyCount } = await import('@/components/SettingsPanel');
        const cfg: UserProviderConfig = {
            ...BLANK,
            openrouterKey: 'sk-or-test-123',
            higgsfieldKey: 'hf-test-456',
        };
        expect(computeActiveKeyCount(cfg)).toBe(2);
    });

    it('SettingsPanel.computeActiveKeyCount(): local ComfyUI opt-in does not inflate the remote-key count', async () => {
        const { computeActiveKeyCount } = await import('@/components/SettingsPanel');
        const cfg: UserProviderConfig = {
            ...BLANK,
            openrouterKey: 'sk-or-test-123',
            comfyEnabled: true,
            comfyUrl: 'http://localhost:8188',
        };
        expect(computeActiveKeyCount(cfg)).toBe(1);
    });

    it('SettingsPanel.computeActiveKeyCount(): zero keys counts zero', async () => {
        const { computeActiveKeyCount } = await import('@/components/SettingsPanel');
        expect(computeActiveKeyCount(BLANK)).toBe(0);
    });
});
