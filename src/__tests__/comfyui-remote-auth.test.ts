/* ═══════════════════════════════════════════════════════════════
   t_e4209a44 — ComfyUI remote-auth: header present when token set,
   loud refusal when a public https address has no token, and the
   token is never present in a key-bag/console-log string.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect, vi } from 'vitest';
import {
    encodeComfyKey,
    parseComfyKey,
    isPublicComfyHost,
    assertComfyAuthorized,
    ComfyUnauthorizedPublicHostError,
    comfyAuthHeaders,
    withComfyAccessTokenParam,
} from '@/lib/studio-bridge/comfy-auth';
import { buildKeyBag } from '@/lib/ai/key-bag';

describe('encodeComfyKey / parseComfyKey — round trip', () => {
    it('round-trips a url with no token', () => {
        const key = encodeComfyKey('http://localhost:8188/');
        expect(key).toBe('http://localhost:8188');
        expect(parseComfyKey(key)).toEqual({ baseUrl: 'http://localhost:8188' });
    });

    it('round-trips a url WITH a token, token never appears in plain text before the marker', () => {
        const key = encodeComfyKey('https://pod.example.com:8188', 'sekrit-tok-123');
        expect(key.startsWith('https://pod.example.com:8188#x-storytown-token=')).toBe(true);
        const { baseUrl, token } = parseComfyKey(key);
        expect(baseUrl).toBe('https://pod.example.com:8188');
        expect(token).toBe('sekrit-tok-123');
    });

    it('url-encodes special characters in the token', () => {
        const key = encodeComfyKey('https://pod.example.com', 'a/b+c=d');
        const { token } = parseComfyKey(key);
        expect(token).toBe('a/b+c=d');
    });
});

describe('isPublicComfyHost', () => {
    it('localhost and 127.0.0.1 are never public', () => {
        expect(isPublicComfyHost('http://localhost:8188')).toBe(false);
        expect(isPublicComfyHost('https://localhost:8188')).toBe(false);
        expect(isPublicComfyHost('http://127.0.0.1:8188')).toBe(false);
    });

    it('*.ts.net (Tailscale) is never public, http or https', () => {
        expect(isPublicComfyHost('http://my-gpu.tailnet.ts.net:8188')).toBe(false);
        expect(isPublicComfyHost('https://my-gpu.tailnet.ts.net')).toBe(false);
    });

    it('a plain http address (not localhost/ts.net) is NOT flagged public (mixed-content blocks it anyway)', () => {
        expect(isPublicComfyHost('http://1.2.3.4:8188')).toBe(false);
    });

    it('an https address that is not localhost/ts.net IS public', () => {
        expect(isPublicComfyHost('https://my-rented-pod.example.com')).toBe(true);
        expect(isPublicComfyHost('https://1.2.3.4')).toBe(true);
    });
});

describe('assertComfyAuthorized — loud refusal, house law', () => {
    it('refuses a public https address with no token', () => {
        expect(() => assertComfyAuthorized('https://my-rented-pod.example.com', undefined))
            .toThrow(ComfyUnauthorizedPublicHostError);
        expect(() => assertComfyAuthorized('https://my-rented-pod.example.com', undefined))
            .toThrow(/public/i);
    });

    it('allows a public https address once a token is set', () => {
        expect(() => assertComfyAuthorized('https://my-rented-pod.example.com', 'tok')).not.toThrow();
    });

    it('never refuses localhost or *.ts.net, token or not', () => {
        expect(() => assertComfyAuthorized('http://localhost:8188', undefined)).not.toThrow();
        expect(() => assertComfyAuthorized('https://box.tailnet.ts.net', undefined)).not.toThrow();
    });
});

describe('comfyAuthHeaders — Authorization header present only when a token is set', () => {
    it('adds Authorization: Bearer <token> when a token is present', () => {
        expect(comfyAuthHeaders('abc123')).toEqual({ Authorization: 'Bearer abc123' });
    });

    it('merges with other headers without dropping them', () => {
        expect(comfyAuthHeaders('abc123', { 'Content-Type': 'application/json' }))
            .toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer abc123' });
    });

    it('sends no Authorization header at all when no token is set', () => {
        const headers = comfyAuthHeaders(undefined, { 'Content-Type': 'application/json' });
        expect(headers).toEqual({ 'Content-Type': 'application/json' });
        expect('Authorization' in headers).toBe(false);
    });
});

describe('withComfyAccessTokenParam — /view link auth for plain <img>/fetch loads', () => {
    it('appends access_token when a token is set', () => {
        expect(withComfyAccessTokenParam('https://box/view?filename=a.png', 'tok'))
            .toBe('https://box/view?filename=a.png&access_token=tok');
    });

    it('leaves the url untouched when no token is set', () => {
        expect(withComfyAccessTokenParam('https://box/view?filename=a.png', undefined))
            .toBe('https://box/view?filename=a.png');
    });
});

describe('buildKeyBag — token rides inside COMFYUI_URL, never logged in plain text', () => {
    it('encodes comfyUrl + comfyToken into one COMFYUI_URL key-bag value', () => {
        const bag = buildKeyBag({ comfyUrl: 'https://pod.example.com:8188', comfyToken: 'super-secret-token' });
        expect(bag.COMFYUI_URL).toContain('https://pod.example.com:8188');
        expect(bag.COMFYUI_URL).toContain(encodeURIComponent('super-secret-token'));
    });

    it('never calls console.warn/error with the raw token anywhere in buildKeyBag', () => {
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        buildKeyBag({ comfyUrl: 'https://pod.example.com:8188', comfyToken: 'super-secret-token' });
        const allLoggedText = [...warnSpy.mock.calls, ...errorSpy.mock.calls].flat().join(' ');
        expect(allLoggedText).not.toContain('super-secret-token');
        warnSpy.mockRestore();
        errorSpy.mockRestore();
    });

    it('omits COMFYUI_URL entirely when the user never opted into local/remote ComfyUI', () => {
        const bag = buildKeyBag({ openaiKey: 'sk-abc' });
        expect(bag.COMFYUI_URL).toBeUndefined();
    });
});
