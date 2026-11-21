/* Authorship Phase 2 step 2: our own OpenTimestamps (Bitcoin stamp) client. Real files only — the official samples,
   one our client upgraded to Bitcoin, and a real Maya Test seal our client stamped at three live calendars. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { otsDigest } from '@/lib/authorship/seal';
import {
    parseOts, serializeOts, parseTimestamp, serializeTimestamp, allAttestations, HEADER_MAGIC,
    stamp, upgrade, checkOts, matchesBlockMerkleRoot, MIN_CALENDARS, type Fetch, type Timestamp,
} from '@/lib/authorship/ots';

const V = join(process.cwd(), 'src/lib/authorship/vectors/ots');
const bin = (f: string) => new Uint8Array(readFileSync(join(V, f)));
const ROOT_358391 = '8a1b66ecb7cbd07d8139a7e7d7f2c41aab1f5009b8364aaf61d03ad245e47e00'; // mempool.space, Nov 4 2026
const ROOT_428648 = '078cdde9c89f2e3c58c96b1658627fd9298c63c6618954ea24ac3b5a13fe18da';
const maya = JSON.parse(readFileSync(join(V, 'maya-seal.json'), 'utf8'));

describe('the .ots format', () => {
    it('reads the official samples and writes them back byte for byte', () => {
        for (const f of ['hello-world.txt', 'incomplete.txt']) {
            const b = bin(`${f}.ots`);
            const p = parseOts(b);
            expect(bytesToHex(p.digest)).toBe(bytesToHex(sha256(bin(f))));
            expect(bytesToHex(serializeOts(p.digest, p.timestamp))).toBe(bytesToHex(b));
        }
    });
    it('the anchored sample points at the real Bitcoin block 358391', () => {
        const c = checkOts(bin('hello-world.txt.ots'), sha256(bin('hello-world.txt')));
        expect(c.problem).toBeNull();
        expect(c.bitcoin).toEqual([{ height: 358391, merkleRoot: ROOT_358391 }]);
        expect(matchesBlockMerkleRoot(c.bitcoin[0], ROOT_358391.toUpperCase())).toBe(true);
        expect(matchesBlockMerkleRoot(c.bitcoin[0], ROOT_428648)).toBe(false);
    });
    it('our upgrade of the 2016 sample reached block 428648 and still starts from the same file', () => {
        const up = bin('incomplete-upgraded.txt.ots');
        const c = checkOts(up, sha256(bin('incomplete.txt')));
        expect(c.problem).toBeNull();
        expect(c.calendars).toEqual([{ calendar: 'https://alice.btc.calendar.opentimestamps.org', block: 428648 }]);
        expect(c.bitcoin).toEqual([{ height: 428648, merkleRoot: ROOT_428648 }]);
        // the upgrade only ADDED to the original proof
        const before = allAttestations(parseOts(bin('incomplete.txt.ots')).timestamp).map(a => bytesToHex(a.msg));
        const after = allAttestations(parseOts(up).timestamp).map(a => bytesToHex(a.msg));
        for (const m of before) expect(after).toContain(m);
    });
    it('a real Maya Test seal, stamped by our client at 3 calendars', () => {
        const c = checkOts(bin('maya-seal.ots'), otsDigest(maya.statement));
        expect(c.problem).toBeNull();
        expect(c.calendars.map(x => x.calendar)).toEqual([
            'https://alice.btc.calendar.opentimestamps.org',
            'https://bob.btc.calendar.opentimestamps.org',
            'https://finney.calendar.eternitywall.com',
        ]);
        expect(c.calendars.every(x => x.block === null)).toBe(true);
        // a different seal (one character of the statement) → refused
        const other = { ...maya.statement, at: maya.statement.at.replace('2026', '2027') };
        expect(checkOts(bin('maya-seal.ots'), otsDigest(other)).problem).toMatch(/different seal/);
    });
    it('the first real Story Town seal in Bitcoin: blocks 974611 + 974617, and the upgrade only added', () => {
        const c = checkOts(bin('maya-seal-anchored.ots'), otsDigest(maya.statement));
        expect(c.problem).toBeNull();
        expect(c.calendars).toEqual([
            { calendar: 'https://alice.btc.calendar.opentimestamps.org', block: 974611 },
            { calendar: 'https://bob.btc.calendar.opentimestamps.org', block: null },
            { calendar: 'https://finney.calendar.eternitywall.com', block: 974617 },
        ]);
        expect(c.bitcoin).toEqual([
            { height: 974611, merkleRoot: '3eda31a88f410386502e73e318b3c2f92f5614cba3be35b41cb2967a074c9637' },
            { height: 974617, merkleRoot: '9cad0a051dbd3c6aa47c4f6410416f7ad033bcb56855a7eda918c9d2720f56ce' },
        ]);
        const before = allAttestations(parseOts(bin('maya-seal.ots')).timestamp).map(a => bytesToHex(a.msg));
        const after = allAttestations(parseOts(bin('maya-seal-anchored.ots')).timestamp).map(a => bytesToHex(a.msg));
        for (const m of before) expect(after).toContain(m);
    });
    it('every single-byte change of a real proof is caught or harmless — never a crash', () => {
        const b = bin('incomplete-upgraded.txt.ots');
        const d = sha256(bin('incomplete.txt'));
        const original = checkOts(b, d);
        const claim = (c: ReturnType<typeof checkOts>) => c.bitcoin.map(x => `${x.height}:${x.merkleRoot}`).join();
        let hintOnly = 0;
        for (let i = 0; i < b.length; i++) {
            const t = b.slice();
            t[i] ^= 0x01;
            const c = checkOts(t, d);
            if (c.problem || claim(c) !== claim(original)) continue; // broken file, or a different block/root → header check fails
            // What's left may only touch the "where to ask for updates" hint (calendar address / pending marker),
            // never the Bitcoin claim.
            expect(JSON.stringify(c.calendars)).not.toBe(JSON.stringify(original.calendars));
            hintOnly++;
        }
        // 8 bytes of the pending marker + 40 of the 45 address characters (the other 5 flips make a character that is not allowed → refused)
        expect(hintOnly).toBe(48);
    });
    it('refuses broken input loudly', () => {
        const d = new Uint8Array(32);
        expect(checkOts(new Uint8Array([1, 2, 3]), d).problem).toMatch(/can't be read/);
        expect(checkOts(HEADER_MAGIC, d).problem).toMatch(/can't be read/);
        const good = bin('hello-world.txt.ots');
        expect(checkOts(new Uint8Array([...good, 0]), parseOts(good).digest).problem).toMatch(/extra bytes/);
        // nesting bomb: 300 sha256 ops deep
        const deep = new Uint8Array([...Array(300).fill(0x08), 0x00, ...hexToBytes('0588960d73d71901'), 1, 1]);
        expect(() => parseTimestamp(deep, d)).toThrow(/too deep/);
        // the same operation twice at one node
        const rep = new Uint8Array([0xff, 0x08, 0x00, ...hexToBytes('0588960d73d71901'), 1, 1, 0x08, 0x00, ...hexToBytes('0588960d73d71901'), 1, 1]);
        expect(() => parseTimestamp(rep, d)).toThrow(/repeated/);
    });
});

// ── calendars, with a fake network ──────────────────────────────────────────────────────────────────────────────

const pendingReply = (uri: string) => (msg: Uint8Array) => {
    const t: Timestamp = { msg, attestations: [], ops: [{ op: { op: 'append', arg: new Uint8Array([7]) }, stamp: { msg: new Uint8Array([...msg, 7]), attestations: [{ kind: 'pending', uri }], ops: [] } }] };
    return serializeTimestamp(t);
};
const reply = (status: number, body = new Uint8Array()) => ({ status, arrayBuffer: async () => body.slice().buffer });

describe('stamping', () => {
    const digest = otsDigest(maya.statement);
    const nonce = () => new Uint8Array(16).fill(9);
    it('sends only a blinded fingerprint, keeps the stamp if ≥2 calendars took it', async () => {
        const sent: string[] = [];
        const f: Fetch = async (url, init) => {
            sent.push(bytesToHex(init.body!));
            if (url.startsWith('https://down')) throw new Error('offline');
            if (url.startsWith('https://bad')) return reply(500);
            const cal = url.startsWith('https://a') ? 'https://alice.example' : 'https://bob.example';
            return reply(200, pendingReply(cal)(init.body!));
        };
        const r = await stamp(digest, { fetch: f, random16: nonce, calendars: ['https://a.pool', 'https://b.pool', 'https://down', 'https://bad'] });
        expect(r.accepted).toEqual(['https://alice.example', 'https://bob.example']);
        expect(r.failed.map(x => x.calendar).sort()).toEqual(['https://bad', 'https://down']);
        expect(r.timestamp).not.toBeNull();
        // what left the device is sha256(digest ‖ nonce), never the digest itself
        expect(new Set(sent)).toEqual(new Set([bytesToHex(sha256(new Uint8Array([...digest, ...nonce()])))]));
        expect(sent.includes(bytesToHex(digest))).toBe(false);
        const file = serializeOts(digest, r.timestamp!);
        expect(checkOts(file, digest).calendars.map(c => c.calendar)).toEqual(['https://alice.example', 'https://bob.example']);
    });
    it(`fewer than ${MIN_CALENDARS} distinct calendars → no stamp kept (two pools pointing at one calendar count once)`, async () => {
        const f: Fetch = async (url, init) => url.includes('down') ? reply(503) : reply(200, pendingReply('https://alice.example')(init.body!));
        const r = await stamp(digest, { fetch: f, random16: nonce, calendars: ['https://a.pool', 'https://a2.pool', 'https://down'] });
        expect(r.accepted).toEqual(['https://alice.example']);
        expect(r.timestamp).toBeNull();
    });
    it('a reply with no pending receipt, or garbage, is a failure not an acceptance', async () => {
        const f: Fetch = async (url) => url.includes('junk') ? reply(200, new Uint8Array([0xf0])) : reply(200, new Uint8Array([0x08, 0x00, ...hexToBytes('0588960d73d71901'), 1, 1]));
        const r = await stamp(digest, { fetch: f, random16: nonce, calendars: ['https://junk', 'https://nopending'] });
        expect(r.accepted).toEqual([]);
        expect(r.failed.length).toBe(2);
    });
});

describe('upgrading', () => {
    it('takes the real 2016 sample to Bitcoin from the reply alice gave on Nov 4 (and nothing else changes)', async () => {
        const up = parseOts(bin('incomplete-upgraded.txt.ots'));
        const t = parseOts(bin('incomplete.txt.ots')).timestamp;
        // the calendar's reply = the subtree under the pending node in the upgraded file
        const pend = allAttestations(t).find(a => a.att.kind === 'pending')!;
        let subtree: Timestamp | null = null;
        const find = (n: Timestamp) => { if (bytesToHex(n.msg) === bytesToHex(pend.msg) && n.ops.length) subtree = n; n.ops.forEach(o => find(o.stamp)); };
        find(up.timestamp);
        const body = serializeTimestamp({ ...subtree!, attestations: [] });
        const asked: string[] = [];
        const f: Fetch = async (url) => { asked.push(url); return reply(200, body); };
        const r = await upgrade(t, { fetch: f });
        expect(asked).toEqual([`https://alice.btc.calendar.opentimestamps.org/timestamp/${bytesToHex(pend.msg)}`]);
        expect(r).toEqual({ changed: true, anchored: ['https://alice.btc.calendar.opentimestamps.org'], waiting: [] });
        expect(bytesToHex(serializeOts(up.digest, t))).toBe(bytesToHex(bin('incomplete-upgraded.txt.ots')));
        // asking again: already anchored, no network call
        asked.length = 0;
        expect((await upgrade(t, { fetch: f })).changed).toBe(false);
        expect(asked).toEqual([]);
    });
    it('still pending (404) or offline / blocked by the browser = waiting; a broken reply = loud', async () => {
        const t = parseOts(bin('maya-seal.ots')).timestamp;
        const r404 = await upgrade(t, { fetch: async () => reply(404) });
        expect(r404.changed).toBe(false);
        expect(r404.waiting.length).toBe(3);
        const off = await upgrade(t, { fetch: async () => { throw new TypeError('Failed to fetch'); } });
        expect(off.waiting.length).toBe(3);
        await expect(upgrade(t, { fetch: async () => reply(200, new Uint8Array([0xf0])) })).rejects.toThrow();
        expect(bytesToHex(serializeOts(otsDigest(maya.statement), t))).toBe(bytesToHex(bin('maya-seal.ots')));
    });
});
