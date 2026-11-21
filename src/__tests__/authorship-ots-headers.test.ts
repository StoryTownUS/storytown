/* Authorship Phase 2 step 5: does Bitcoin agree with the block a proof points at? Explorer answers below are
   REAL, fetched Nov 5 2026 from mempool.space and blockstream.info (both agreed) — never typed from memory. */
import { describe, it, expect } from 'vitest';
import { checkBlocks, type HeaderFetch } from '@/lib/authorship/ots/headers';

const REAL: Record<number, { hash: string; merkle_root: string; timestamp: number }> = {
    974611: { hash: '000000000000000000004feca03b4190c6d25c11843694311e1574cc16d1cc9c', merkle_root: '3eda31a88f410386502e73e318b3c2f92f5614cba3be35b41cb2967a074c9637', timestamp: 1793842172 },
    974617: { hash: '000000000000000000013dcff04de1e1567cbe0aa2c19abe5e38de81e036f51b', merkle_root: '9cad0a051dbd3c6aa47c4f6410416f7ad033bcb56855a7eda918c9d2720f56ce', timestamp: 1793849505 },
    974618: { hash: '0000000000000000000152d609434dbb2e8b431bae8bbcdbe8cc04de6e06059d', merkle_root: 'e7789258d275cfff3d3b478d7f3dfb0e9cdcc5f567daeddf60ac09a53adad67a', timestamp: 1793850021 },
};
const explorer = (opts: { down?: boolean; lie?: boolean } = {}): HeaderFetch & { urls: string[] } => {
    const urls: string[] = [];
    const f = (async (url: string) => {
        urls.push(url);
        if (opts.down) throw new TypeError('fetch failed');
        const h = /\/block-height\/(\d+)$/.exec(url);
        if (h) { const b = REAL[Number(h[1])]; return { ok: !!b, status: b ? 200 : 404, text: async () => b?.hash ?? 'Block not found' }; }
        const k = /\/block\/([0-9a-f]{64})$/.exec(url)!;
        const [height, b] = Object.entries(REAL).find(([, v]) => v.hash === k[1])!;
        const root = opts.lie ? 'f'.repeat(64) : b.merkle_root;
        return { ok: true, status: 200, text: async () => JSON.stringify({ id: b.hash, height: Number(height), merkle_root: root, timestamp: b.timestamp }) };
    }) as HeaderFetch & { urls: string[] };
    f.urls = urls;
    return f;
};
const ours = [
    { height: 974611, merkleRoot: '3eda31a88f410386502e73e318b3c2f92f5614cba3be35b41cb2967a074c9637' },
    { height: 974617, merkleRoot: '9cad0a051dbd3c6aa47c4f6410416f7ad033bcb56855a7eda918c9d2720f56ce' },
];

describe('checking blocks against Bitcoin', () => {
    it('the first real Story Town seal: Bitcoin agrees on both blocks, with the block times', async () => {
        const f = explorer();
        const r = await checkBlocks(ours, ['https://mempool.space/api/'], f);
        expect(r.map(b => [b.height, b.ok, b.time])).toEqual([
            [974611, true, '2026-11-05T01:29:32.000Z'],
            [974617, true, '2026-11-05T03:31:45.000Z'],
        ]);
        expect(f.urls[0]).toBe('https://mempool.space/api/block-height/974611');
    });
    it('a proof edited to point at the next block → Bitcoin disagrees', async () => {
        const r = await checkBlocks([{ height: 974618, merkleRoot: ours[1].merkleRoot }], ['https://mempool.space/api', 'https://blockstream.info/api'], explorer());
        expect(r[0].ok).toBe(false);
        expect(r[0].sources.every(s => s.problem && s.merkleRoot === REAL[974618].merkle_root)).toBe(true);
    });
    it('two sources must BOTH agree: one lying source fails the check', async () => {
        const good = explorer(), liar = explorer({ lie: true });
        const both: HeaderFetch = (u) => (u.startsWith('https://evil') ? liar : good)(u);
        const r = await checkBlocks(ours.slice(0, 1), ['https://mempool.space/api', 'https://evil.example/api'], both);
        expect(r[0].ok).toBe(false);
    });
    it("a source that can't answer is 'couldn't check', never a pass", async () => {
        const r = await checkBlocks(ours, ['https://mempool.space/api'], explorer({ down: true }));
        expect(r.every(b => b.ok === null && b.sources[0].problem === 'fetch failed')).toBe(true);
        const unknown = await checkBlocks([{ height: 1, merkleRoot: 'a'.repeat(64) }], ['https://mempool.space/api'], explorer());
        expect(unknown[0].ok).toBeNull();
        await expect(checkBlocks(ours, [], explorer())).rejects.toThrow(/no block source/);
    });
    it('each block is asked once even if several seals point at it', async () => {
        const f = explorer();
        await checkBlocks([ours[0], ours[0], ours[1]], ['https://mempool.space/api'], f);
        expect(f.urls.length).toBe(4);
    });
});
