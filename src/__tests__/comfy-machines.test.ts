import { describe, it, expect } from 'vitest';
import { getComfyMachines, selectComfyMachine, setComfyMachine, type UserProviderConfig } from '@/lib/providerStore';

// 2026-10-18: two saved ComfyUI machines (render box + rented cloud GPU). comfyUrl/comfyToken = the one in use.
const base: UserProviderConfig = { preferredCloud: 'nano-banana', comfyEnabled: true };

describe('ComfyUI machines', () => {
    it('an older config (only comfyUrl) becomes the render box', () => {
        const m = getComfyMachines({ ...base, comfyUrl: 'https://box.ts.net' });
        expect(m.local.url).toBe('https://box.ts.net');
        expect(m.cloud.url).toBeUndefined();
    });
    it('switching swaps the live address and token, and keeps both saved', () => {
        let c: UserProviderConfig = { ...base, comfyUrl: 'https://box.ts.net' };
        c = setComfyMachine(c, 'cloud', { url: 'http://localhost:8188', token: 'tok' });
        expect(c.comfyUrl).toBe('https://box.ts.net');           // cloud edit did not touch the live one
        c = selectComfyMachine(c, 'cloud');
        expect([c.comfyUrl, c.comfyToken, c.comfyActive]).toEqual(['http://localhost:8188', 'tok', 'cloud']);
        c = selectComfyMachine(c, 'local');
        expect([c.comfyUrl, c.comfyToken]).toEqual(['https://box.ts.net', undefined]);
        expect(c.comfyMachines?.cloud?.url).toBe('http://localhost:8188');
    });
    it('editing the machine in use updates the live address', () => {
        let c = selectComfyMachine({ ...base }, 'cloud');
        c = setComfyMachine(c, 'cloud', { url: 'https://pod.ts.net' });
        expect(c.comfyUrl).toBe('https://pod.ts.net');
        c = setComfyMachine(c, 'cloud', { url: '' });
        expect(c.comfyUrl).toBeUndefined();
    });
});
