/* Authorship Phase 4 step 3: the export door (src/lib/authorship/app/stamp.ts). It never throws, never blocks a
   save, says on the Bell exactly what a file is missing, and never saves a broken maker credential. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { nameForBytes, stampExport, type StampDeps } from '@/lib/authorship/app/stamp';
import { RecordKeeper } from '@/lib/authorship/app/keeper';
import { _closeAllForTests } from '@/lib/authorship/app/store';

const fx = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/notice/${name}`, import.meta.url)));
const text = (b: Uint8Array) => new TextDecoder().decode(b);
let bells: { kind: string; message: string; detail?: string }[] = [];
const deps = (over: Partial<StampDeps> = {}): StampDeps => ({
    credit: async () => 'Test Creator',
    seal: async () => 'sha256:head-1',
    bell: (kind, message, detail) => { bells.push({ kind, message, detail }); },
    now: () => new Date(Date.UTC(2026, 10, 5)),
    ...over,
});
/** A stand-in signer: appends a marker so the result is "longer than the noticed file", like a real credential. */
const fakeSigner: StampDeps['credentials'] = async r => new Uint8Array([...r.bytes, ...new TextEncoder().encode('SIGNED')]);

beforeEach(() => { bells = []; });

describe('export door', () => {
    it('notice + credentials: carries both, points at the seal, no Bell', async () => {
        const r = await stampExport({ bytes: fx('a.png'), projectId: 'p1', title: 'Film' }, deps({ credentials: fakeSigner }));
        expect(r.carries).toBe('stamped');
        expect(r.sealHead).toBe('sha256:head-1');
        expect(text(r.saved)).toContain('© 2026 Test Creator · All rights reserved');
        expect(text(r.saved)).toContain('sha256:head-1');
        expect(text(r.saved).endsWith('SIGNED')).toBe(true);
        expect(bells).toEqual([]);
    });

    it('the signer gets the noticed file AND the original', async () => {
        const src = fx('a.jpg');
        let got: Parameters<NonNullable<StampDeps['credentials']>>[0] | undefined;
        await stampExport({ bytes: src, projectId: 'p1', digitalSource: 'compositeWithTrainedAlgorithmicMedia' }, deps({ credentials: async q => { got = q; return fakeSigner!(q); } }));
        expect(got!.original).toBe(src);
        expect(got!.format).toBe('jpeg');
        expect(got!.facts).toMatchObject({ credit: 'Test Creator', year: 2026, sealHead: 'sha256:head-1', digitalSource: 'compositeWithTrainedAlgorithmicMedia' });
        expect(got!.hadContentCredentials).toBe(false);
    });

    it('no signer yet: notice only, said on the Bell (never a silent green)', async () => {
        const r = await stampExport({ bytes: fx('fast.mp4'), projectId: 'p1' }, deps());
        expect(r.carries).toBe('noticed');
        expect(r.reason).toBe('no-credentials');
        expect(bells).toHaveLength(1);
        expect(bells[0].message).toMatch(/without Content Credentials \(not set up yet\)/);
    });

    it('signer fails: notice only + the real reason on the Bell', async () => {
        const r = await stampExport({ bytes: fx('a.png'), projectId: 'p1' }, deps({ credentials: async () => { throw new Error('signing server unreachable'); } }));
        expect(r.carries).toBe('noticed');
        expect(r.reason).toBe('credentials-failed');
        expect(bells[0].detail).toBe('signing server unreachable');
    });

    it('a signer that returns nothing real is a failure, not a success', async () => {
        const r = await stampExport({ bytes: fx('a.png'), projectId: 'p1' }, deps({ credentials: async q => q.bytes }));
        expect(r.carries).toBe('noticed');
        expect(r.reason).toBe('credentials-failed');
    });

    it("a file with its maker's Content Credentials: if ours can't be added, the ORIGINAL is saved untouched", async () => {
        const src = fx('maker-cc.png');
        for (const credentials of [undefined, async () => { throw new Error('offline'); }]) {
            bells = [];
            const r = await stampExport({ bytes: src, projectId: 'p1' }, deps({ credentials }));
            expect(r.carries).toBe('original');
            expect(r.reason).toBe('kept-maker-credential');
            expect(r.saved).toBe(src);
            expect(bells[0].message).toMatch(/maker's Content Credentials/);
        }
        let had = false;
        const ok = await stampExport({ bytes: src, projectId: 'p1' }, deps({ credentials: async q => { had = q.hadContentCredentials; return fakeSigner!(q); } }));
        expect(had).toBe(true);
        expect(ok.carries).toBe('stamped');
    });

    it('no credit set: saved as it came, Bell says where to set it', async () => {
        const src = fx('a.png');
        const r = await stampExport({ bytes: src, projectId: 'p1' }, deps({ credit: async () => '  ' }));
        expect(r.saved).toBe(src);
        expect(r.reason).toBe('no-credit');
        expect(bells[0].message).toMatch(/Settings → Authorship → Credit as/);
    });

    it("someone else's notice: never overwritten, saved as it came", async () => {
        const src = fx('theirs.jpg');
        const r = await stampExport({ bytes: src, projectId: 'p1' }, deps({ credentials: fakeSigner }));
        expect(r.saved).toBe(src);
        expect(r.reason).toBe('theirs');
        expect(bells[0].message).toMatch(/someone else's copyright/);
    });

    it('a format that cannot carry it (e.g. a PDF): saved as it came, quietly', async () => {
        const src = new TextEncoder().encode('%PDF-1.7 …');
        const r = await stampExport({ bytes: src, projectId: 'p1' }, deps());
        expect(r).toMatchObject({ carries: 'original', reason: 'unsupported' });
        expect(bells).toEqual([]);
    });

    it('a broken file: saved as it came, error on the Bell', async () => {
        const src = fx('a.png').subarray(0, 40);
        const r = await stampExport({ bytes: src, projectId: 'p1' }, deps());
        expect(r.carries).toBe('original');
        expect(bells[0].kind).toBe('error');
    });

    it('seal fails: still noticed (without the seal link), Bell says so; no project = no seal asked', async () => {
        const r = await stampExport({ bytes: fx('a.png'), projectId: 'p1' }, deps({ seal: async () => { throw new Error('locked'); }, credentials: fakeSigner }));
        expect(r.carries).toBe('stamped');
        expect(r.sealHead).toBeNull();
        expect(bells[0].message).toMatch(/link to your sealed record/);
        let asked = false;
        await stampExport({ bytes: fx('a.png'), projectId: null }, deps({ seal: async () => { asked = true; return 'x'; }, credentials: fakeSigner }));
        expect(asked).toBe(false);
    });

    it('credit lookup throws: saved as it came, error on the Bell (door never throws)', async () => {
        const r = await stampExport({ bytes: fx('a.png'), projectId: 'p1' }, deps({ credit: async () => { throw new Error('auth down'); } }));
        expect(r.carries).toBe('original');
        expect(bells[0]).toMatchObject({ kind: 'error', detail: 'auth down' });
    });
});

describe('keeper.latestSeal (what an export points at when nothing new happened)', () => {
    const subtle = webcrypto.subtle as unknown as SubtleCrypto;
    beforeEach(() => { _closeAllForTests(); (globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory(); });
    it('null before any seal; then the newest seal; a second export seal is null but latestSeal still answers', async () => {
        const k = new RecordKeeper({ userId: 'user-a', now: () => new Date(Date.UTC(2026, 10, 5)), subtle, bell: () => {} });
        await k.record('p1', { type: 'write.script_saved', w: 'big', refs: [{ role: 'script', id: 's1', content: { kind: 'text', value: 'INT. KITCHEN' } }] });
        expect(await k.latestSeal('p1')).toBeNull();
        const s = await k.seal('p1', 'export');
        expect(s).not.toBeNull();
        expect(await k.seal('p1', 'export')).toBeNull();
        expect((await k.latestSeal('p1'))?.statement.head).toBe(s!.statement.head);
        expect(await k.latestSeal('other')).toBeNull();
    });
});

describe('nameForBytes (the saved name tells the truth about the file)', () => {
    it('a JPEG never leaves as .png; PNG/WebP/MP4/MOV get their own; unknown keeps the given name', () => {
        expect(nameForBytes('Maya_1A_T1.png', fx('a.jpg'))).toBe('Maya_1A_T1.jpg');
        expect(nameForBytes('x.jpg', fx('a.png'))).toBe('x.png');
        expect(nameForBytes('x', fx('lossy.webp'))).toBe('x.webp');
        expect(nameForBytes('clip.mp4', fx('fast.mp4'))).toBe('clip.mp4');
        expect(nameForBytes('clip.mp4', fx('a.mov'))).toBe('clip.mov');
        expect(nameForBytes('voice.mp3', new Uint8Array([0x49, 0x44, 0x33, 4, 0]))).toBe('voice.mp3');
        expect(nameForBytes('Shot.v2.png', fx('a.jpg'))).toBe('Shot.v2.jpg');
    });
});
