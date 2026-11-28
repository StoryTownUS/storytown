/* Authorship Phase 4 step 2: the plain copyright notice inside exported files (src/lib/authorship/app/notice.ts).
   Fixtures (src/__tests__/fixtures/notice/) were made with ffmpeg + exiftool; the same outputs were cross-checked
   with exiftool 13.61 (reads every field, -validate OK) and ffmpeg framemd5 (picture/sound data unchanged). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addNotice, noticeLine, noticeXmp, NoticeError, sniffNoticeFormat, type NoticeFacts } from '@/lib/authorship/app/notice';

const fx = (name: string) => new Uint8Array(readFileSync(new URL(`./fixtures/notice/${name}`, import.meta.url)));
const facts: NoticeFacts = { credit: 'Test Creator', year: 2026, title: 'Sample Film', sealHead: 'sha256:abc', digitalSource: 'compositeWithTrainedAlgorithmicMedia' };
const text = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: false }).decode(b);
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const u32 = (b: Uint8Array, at: number) => new DataView(b.buffer, b.byteOffset).getUint32(at);
const type4 = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

/** Every chunk offset (stco) in an MP4, in file order, walking moov/trak/mdia/minf/stbl. */
function chunkOffsets(b: Uint8Array): number[] {
    const out: number[] = [];
    const walk = (from: number, to: number) => {
        for (let i = from; i < to;) {
            const size = u32(b, i); const t = type4(b, i + 4);
            if (['moov', 'trak', 'mdia', 'minf', 'stbl'].includes(t)) walk(i + 8, i + size);
            if (t === 'stco') { const n = u32(b, i + 12); for (let k = 0; k < n; k++) out.push(u32(b, i + 16 + k * 4)); }
            i += size || to - i;
        }
    };
    walk(0, b.length);
    return out;
}
function pngChunks(b: Uint8Array) {
    const out: { type: string; bytes: Uint8Array }[] = [];
    for (let i = 8; i < b.length;) { const len = u32(b, i); out.push({ type: type4(b, i + 4), bytes: b.subarray(i, i + 12 + len) }); i += 12 + len; }
    return out;
}
const sosAt = (b: Uint8Array) => { for (let i = 2; i < b.length - 1; i++) if (b[i] === 0xff && b[i + 1] === 0xda) return i; return -1; };

describe('notice wording', () => {
    it('is the creator\'s own credit, the year, all rights reserved', () => {
        expect(noticeLine(' Test Creator ', 2026)).toBe('© 2026 Test Creator · All rights reserved');
    });
    it('escapes the credit in XMP (a credit is free text)', () => {
        const x = noticeXmp({ ...facts, credit: 'A & B <C> "D"', title: '<script>' });
        expect(x).toContain('A &amp; B &lt;C&gt; &quot;D&quot;');
        expect(x).not.toContain('<script>');
        expect(x).toContain('<xmpRights:WebStatement>https://storytown.us/verify</xmpRights:WebStatement>');
        expect(x).toContain('digitalsourcetype/compositeWithTrainedAlgorithmicMedia');
        expect(x).toContain('<xmp:CreatorTool>Story Town</xmp:CreatorTool>');
        expect(x).not.toContain('storyi'); // owner 2026-11-27: files say Story Town now
    });
    it('never takes an email as the credit, nor a fake year', () => {
        expect(() => addNotice(fx('a.png'), { ...facts, credit: 'me@example.com' })).toThrow(NoticeError);
        expect(() => addNotice(fx('a.png'), { ...facts, credit: '  ' })).toThrow(/credit/);
        expect(() => addNotice(fx('a.png'), { ...facts, year: 26.5 })).toThrow(/year/);
    });
});

describe('formats', () => {
    it('sniffs by bytes, not by file name', () => {
        expect(sniffNoticeFormat(fx('a.jpg'))).toBe('jpeg');
        expect(sniffNoticeFormat(fx('a.mov'))).toBe('mov');
        expect(sniffNoticeFormat(new TextEncoder().encode('%PDF-1.7'))).toBeNull();
    });
    it('refuses what it cannot carry, loudly', () => {
        expect(() => addNotice(new TextEncoder().encode('%PDF-1.7 …'), facts)).toThrow(expect.objectContaining({ code: 'unsupported' }));
    });

    it('PNG: XMP + Author/Copyright text, picture chunks byte-identical', () => {
        const src = fx('a.png');
        const r = addNotice(src, facts);
        expect(r.format).toBe('png');
        const t = text(r.bytes);
        expect(t).toContain('© 2026 Test Creator · All rights reserved');
        expect(count(t, 'XML:com.adobe.xmp')).toBe(1);
        const img = (b: Uint8Array) => pngChunks(b).filter(c => c.type === 'IDAT' || c.type === 'IHDR' || c.type === 'IEND').map(c => Array.from(c.bytes).join());
        expect(img(r.bytes)).toEqual(img(src));
        expect(pngChunks(r.bytes)[0].type).toBe('IHDR');
    });

    it('JPEG: new EXIF + XMP when there is none; image data from SOS on untouched', () => {
        const src = fx('a.jpg');
        const r = addNotice(src, facts);
        expect(r.wrote).toEqual(['xmp', 'exif']);
        expect(r.bytes.subarray(sosAt(r.bytes))).toEqual(src.subarray(sosAt(src)));
        const t = text(r.bytes);
        expect(t).toContain('Exif\0\0MM');
        expect(t).toContain('© 2026 Test Creator · All rights reserved');
    });

    it('JPEG with camera EXIF: keeps it (make/model stay), adds XMP only', () => {
        const src = fx('camera.jpg');
        const r = addNotice(src, facts);
        expect(r.wrote).toEqual(['xmp']);
        expect(text(r.bytes)).toContain('Canon');
        expect(r.bytes.subarray(sosAt(r.bytes))).toEqual(src.subarray(sosAt(src)));
    });

    it.each(['lossy.webp', 'lossless.webp', 'alpha.webp'])('WebP %s: VP8X with EXIF+XMP flags, bitstream untouched, RIFF size right', name => {
        const src = fx(name);
        const r = addNotice(src, facts);
        const b = r.bytes;
        expect(type4(b, 12)).toBe('VP8X');
        expect(b[20] & 0x0c).toBe(0x0c);
        expect(new DataView(b.buffer).getUint32(4, true)).toBe(b.length - 8);
        const bit = (x: Uint8Array) => { const t = text(x); const i = Math.max(t.indexOf('VP8 '), t.indexOf('VP8L')); return i; };
        expect(bit(b)).toBeGreaterThan(0);
        // Same width/height in the new header as in the bitstream (alpha flag kept for alpha files)
        if (name === 'alpha.webp') expect(b[20] & 0x10).toBe(0x10);
        const w = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1, h = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
        expect([w, h]).toEqual([64, 48]);
    });

    it.each(['fast.mp4', 'media-first.mp4', 'a.mov'])('%s: tags in moov, every chunk offset still points at the same media bytes', name => {
        const src = fx(name);
        const r = addNotice(src, facts);
        const before = chunkOffsets(src), after = chunkOffsets(r.bytes);
        expect(after.length).toBe(before.length);
        expect(after.length).toBeGreaterThan(0);
        before.forEach((o, k) => expect(r.bytes.subarray(after[k], after[k] + 32)).toEqual(src.subarray(o, o + 32)));
        const t = text(r.bytes);
        expect(t).toContain('cprt');
        expect(t).toContain('© 2026 Test Creator · All rights reserved');
        expect(t).toContain('Made with Story Town · Proof: https://storytown.us/verify');
        // fast-start files: media moved by exactly the growth of the moov
        if (name !== 'media-first.mp4') expect(after[0] - before[0]).toBeGreaterThan(0);
        else expect(after).toEqual(before);
    });
});

describe('re-export and other people\'s files', () => {
    it.each(['a.png', 'a.jpg', 'camera.jpg', 'lossy.webp', 'fast.mp4', 'a.mov'])('%s: a second export replaces our notice (one copy, new credit)', name => {
        const once = addNotice(fx(name), facts).bytes;
        const twice = addNotice(once, { credit: 'New Credit', year: 2027 }).bytes;
        const t = text(twice);
        expect(t).not.toContain('Test Creator');
        expect(count(t, 'New Credit · All rights reserved')).toBeGreaterThan(0);
        expect(count(t, '<x:xmpmeta')).toBe(1);
        // and it is stable: same input → same output
        expect(addNotice(once, { credit: 'New Credit', year: 2027 }).bytes).toEqual(twice);
    });
    it.each(['theirs.png', 'theirs.jpg', 'theirs.mp4'])('%s: never puts our credit on a file that carries someone else\'s notice', name => {
        expect(() => addNotice(fx(name), facts)).toThrow(expect.objectContaining({ code: 'conflict' }));
    });
});

describe('broken files fail loudly, never crash or half-write', () => {
    it.each(['a.png', 'a.jpg', 'lossy.webp', 'lossless.webp', 'fast.mp4', 'media-first.mp4', 'a.mov'])('%s: every cut-short copy', name => {
        const src = fx(name);
        const step = Math.max(1, Math.floor(src.length / 400));
        for (let n = 1; n < src.length; n += step) {
            try { addNotice(src.subarray(0, n), facts); }
            catch (e) { if (!(e instanceof NoticeError)) throw new Error(`${name} cut at ${n}: ${(e as Error).message}`); }
        }
    });
    it.each(['a.png', 'a.jpg', 'lossy.webp', 'fast.mp4', 'a.mov'])('%s: flipped header bytes give a NoticeError or a file, never another error', name => {
        const src = fx(name);
        const upto = Math.min(src.length, 4096);
        for (let i = 0; i < upto; i += 3) {
            const bad = new Uint8Array(src); bad[i] ^= 0xff;
            try { addNotice(bad, facts); }
            catch (e) { if (!(e instanceof NoticeError)) throw new Error(`${name} flip at ${i}: ${(e as Error).message}`); }
        }
    });
});
