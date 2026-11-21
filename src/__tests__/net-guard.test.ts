import { describe, it, expect, afterEach } from 'vitest';
import { isPrivateAddress, assertFetchableUrl, BlockedUrlError } from '@/lib/net-guard';

describe('net-guard (security audit 2026-11-01: server fetches must not reach the private network on the live site)', () => {
    const vercel = process.env.VERCEL;
    afterEach(() => { if (vercel === undefined) delete process.env.VERCEL; else process.env.VERCEL = vercel; });

    it('flags private / loopback / metadata addresses', () => {
        for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.10', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
            expect(isPrivateAddress(ip), ip).toBe(true);
        }
    });

    it('lets public addresses through', () => {
        for (const ip of ['8.8.8.8', '172.32.0.1', '151.101.1.1', '2606:4700::1111']) {
            expect(isPrivateAddress(ip), ip).toBe(false);
        }
    });

    it('on the live site, refuses a private target and non-http schemes', async () => {
        process.env.VERCEL = '1';
        await expect(assertFetchableUrl('http://169.254.169.254/latest/meta-data')).rejects.toBeInstanceOf(BlockedUrlError);
        await expect(assertFetchableUrl('http://127.0.0.1:8188')).rejects.toBeInstanceOf(BlockedUrlError);
        await expect(assertFetchableUrl('file:///etc/passwd')).rejects.toBeInstanceOf(BlockedUrlError);
    });

    it("on the user's own machine, local ComfyUI / Ollama stay reachable", async () => {
        delete process.env.VERCEL;
        await expect(assertFetchableUrl('http://localhost:8188')).resolves.toBeInstanceOf(URL);
        await expect(assertFetchableUrl('ftp://x')).rejects.toBeInstanceOf(BlockedUrlError);
    });
});
