// @vitest-environment jsdom
/* Owner 2026-11-06: the Settings window's Save is grey like Cancel on open, orange after a real change,
   grey again after undo — on EVERY tab (the footer is shared). Mounts the real SettingsPanel. */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@/lib/auth', () => ({
    useAuth: () => ({ planKnown: true,
        user: null, tier: 'free', proStorageGb: null, proStorageError: null,
        refreshTier: async () => 'free', signOut: async () => {},
    }),
}));

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import SettingsPanel from '@/components/SettingsPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); host = null; root = null; });

/** React-controlled input: set the value through the native setter, then fire `input`. */
function typeInto(el: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('SettingsPanel Save button', () => {
    it('grey on open, orange after a change, grey after undo', () => {
        host = document.createElement('div');
        document.body.appendChild(host);
        root = createRoot(host);
        act(() => { root!.render(React.createElement(SettingsPanel, { onClose: () => {} })); });
        const save = () => document.querySelector('[data-testid="settings-save"]') as HTMLButtonElement;
        expect(save().className).toBe('stw-btn');
        expect(save().dataset.changed).toBe('false');

        const profileTab = [...document.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'Profile') as HTMLButtonElement;
        act(() => { profileTab.click(); });
        expect(save().className).toBe('stw-btn'); // switching tabs is not a change
        const city = document.querySelector('input[placeholder="e.g. Sunblood Pictures"]') as HTMLInputElement;
        act(() => { typeInto(city, 'Sunblood'); });
        expect(save().className).toBe('stw-btn g');
        expect(save().dataset.changed).toBe('true');
        act(() => { typeInto(city, ''); });
        expect(save().className).toBe('stw-btn');
    });
});
