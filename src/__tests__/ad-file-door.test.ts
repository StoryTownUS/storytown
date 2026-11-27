/* ═══════════════════════════════════════════════════════════════
   AD-T5 — a file pasted / dropped / attached in the AD chat is an IMPORT door.

   Live bug (2026-11-05): the owner attached storyi-logo.png in the AD chat; the
   chat sent ANY unknown type to file.text(), so the PNG was read as "a long
   document", the Bin stayed empty and the AD could not use the picture.

   Now: the kind is read from the first bytes + MIME (sniffFileKind), media goes
   through importFileToBin — the SAME function as the Bin's Import button (one
   action, two doors) — and an unknown type is loud.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import type { BinAsset } from '@/lib/schema';

const H = vi.hoisted(() => ({ assets: [] as BinAsset[], failPut: new Set<string>() }));

vi.mock('@/stores/project-store', () => {
    const state = () => ({
        project: { id: 'p1', binAssets: H.assets },
        addBinAsset: (a: BinAsset) => { H.assets.push(a); },
        updateBinAsset: () => {},
    });
    return { useProjectStore: Object.assign(() => undefined, { getState: state, subscribe: () => () => {}, setState: () => {} }) };
});
vi.mock('@/lib/media-store', () => ({
    putMedia: async (key: string) => { for (const n of H.failPut) if (key.endsWith(n)) throw new Error('the disk is full'); },
    getContentHash: async () => null,
}));
vi.mock('@/lib/bin-media', async (orig) => {
    const a = await orig<typeof import('@/lib/bin-media')>();
    return { ...a, putMediaToBin: vi.fn(a.putMediaToBin) };
});
vi.mock('@/lib/bin-import', async (orig) => {
    const a = await orig<typeof import('@/lib/bin-import')>();
    return { ...a, importFileToBin: vi.fn(a.importFileToBin) };
});

import { putMediaToBin } from '@/lib/bin-media';
import { importFileToBin, importFilesToBin, importFailureLine } from '@/lib/bin-import';
import { sniffFileKind, cantReadLine } from '@/lib/file-kind';
import {
    takeFileDoor, addedToBinTurns, fileProblemTurns, AD_FILE_ACCEPT, type FileDoorIO,
} from '@/lib/assistant-director/ad-file-door';

const bytes = (...xs: Array<number | string>): Uint8Array => {
    const out: number[] = [];
    for (const x of xs) {
        if (typeof x === 'number') out.push(x);
        else for (const ch of x) out.push(ch.charCodeAt(0));
    }
    while (out.length < 16) out.push(0);
    return new Uint8Array(out);
};
const PNG = bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 'IHDR');
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 'JFIF');
const GIF = bytes('GIF89a');
const WEBP = bytes('RIFF', 0x24, 0, 0, 0, 'WEBPVP8 ');
const MP4 = bytes(0, 0, 0, 0x20, 'ftypisom', 0, 0, 2, 0);
const MOV = bytes(0, 0, 0, 0x14, 'ftypqt  ', 0, 0, 0, 0);
const M4A = bytes(0, 0, 0, 0x20, 'ftypM4A ', 0, 0, 0, 0);
const WEBM = bytes(0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81);
const MP3_ID3 = bytes('ID3', 4, 0, 0, 0, 0, 0, 0x23);
const MP3_SYNC = bytes(0xff, 0xfb, 0x90, 0x64);
const WAV = bytes('RIFF', 0x24, 0x08, 0, 0, 'WAVEfmt ');
const PDF = bytes('%PDF-1.7', 0x0a, '%');
const ZIP = bytes('PK', 3, 4, 0x14, 0, 6, 0); // .docx is a zip

const fileOf = (head: Uint8Array, name: string, type = ''): File =>
    new File([head as BlobPart, new Uint8Array(200)], name, { type });

function io(over: Partial<FileDoorIO> = {}) {
    return {
        addedToBin: vi.fn(),
        readDocument: vi.fn(async () => {}),
        importTimeline: vi.fn(async () => {}),
        problem: vi.fn(),
        ...over,
    } satisfies FileDoorIO;
}

describe('sniffFileKind — real byte headers, never a guess from text', () => {
    it.each([
        ['png', PNG, 'image'], ['jpeg', JPEG, 'image'], ['gif', GIF, 'image'], ['webp', WEBP, 'image'],
        ['mp4', MP4, 'video'], ['mov', MOV, 'video'], ['webm', WEBM, 'video'],
        ['mp3 (ID3)', MP3_ID3, 'audio'], ['mp3 (frame)', MP3_SYNC, 'audio'], ['wav', WAV, 'audio'], ['m4a', M4A, 'audio'],
        ['pdf', PDF, 'pdf'],
    ])('%s bytes → %s (no MIME, no name)', (_n, head, kind) => {
        expect(sniffFileKind(head, '', 'file')).toBe(kind);
    });

    it('bytes win over the name and the MIME (a PNG called notes.txt is a picture)', () => {
        expect(sniffFileKind(PNG, 'text/plain', 'notes.txt')).toBe('image');
    });

    it('text formats are named by their extension (they have no magic number)', () => {
        const plain = bytes('INT. DINER - NIGHT');
        for (const n of ['a.fountain', 'a.fdx', 'a.txt', 'a.md']) expect(sniffFileKind(plain, '', n)).toBe('text');
        expect(sniffFileKind(bytes('<?xml version'), '', 'cut.xml')).toBe('timeline');
        expect(sniffFileKind(bytes('<?xml version'), '', 'cut.fcpxml')).toBe('timeline');
        expect(sniffFileKind(plain, 'text/plain', 'clipboard')).toBe('text');
    });

    it('a docx / zip / unknown blob is unknown — and the line says the type', () => {
        expect(sniffFileKind(ZIP, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'draft.docx')).toBe('unknown');
        expect(cantReadLine('draft.docx', '')).toBe("I can't read DOCX files yet.");
        expect(sniffFileKind(bytes(1, 2, 3), '', 'blob')).toBe('unknown');
    });
});

describe('the AD chat door', () => {
    beforeEach(() => {
        H.assets.length = 0;
        H.failPut.clear();
        vi.mocked(putMediaToBin).mockClear();
        vi.mocked(importFileToBin).mockClear();
    });

    it('a pasted PNG → putMediaToBin once, a Bin row, and the AD note carries the Bin id', async () => {
        const door = io();
        const file = fileOf(PNG, 'storyi-logo.png', 'image/png');
        const textSpy = vi.spyOn(file, 'text');
        const out = await takeFileDoor(file, door);

        expect(out.road).toBe('bin');
        expect(putMediaToBin).toHaveBeenCalledTimes(1);
        const [blob, meta] = vi.mocked(putMediaToBin).mock.calls[0];
        expect(blob).toBe(file); // the file itself — full resolution, no re-encode, no blob: URL
        expect(meta.type).toBe('import');
        expect(meta.mediaKey).toMatch(/^import-image:p1:\d+-[a-z0-9]+-storyi-logo\.png$/);

        expect(H.assets).toHaveLength(1);
        expect(H.assets[0].label).toBe('storyi-logo.png');
        expect(out.result?.binAssetId).toBe(H.assets[0].id);

        expect(door.readDocument).not.toHaveBeenCalled();
        expect(textSpy).not.toHaveBeenCalled(); // never read as text
        expect(door.addedToBin).toHaveBeenCalledWith(out.result);

        const turns = addedToBinTurns(out.result!);
        expect(turns.find((t) => t.action)?.action).toEqual({ message: 'Added to the Bin: storyi-logo.png', ok: true });
        const note = turns.find((t) => t.hidden)!.content;
        expect(note).toContain(H.assets[0].id);
        expect(note).toContain('storyi-logo.png');
        expect(note).toContain('still');
        expect(note.length).toBeLessThan(800); // a short note, never the bytes
        // The honesty layer sees it as a real receipt (so "I added your picture" is checked against it).
        const { receiptsSinceDirector } = await import('@/lib/assistant-director/ad-honesty');
        expect(receiptsSinceDirector(turns)).toMatchObject([{ tool: 'importToBin', ok: true, message: 'Added to the Bin: storyi-logo.png' }]);
    });

    it('a PNG with no MIME type (some pastes) is still a picture — read from its bytes', async () => {
        const out = await takeFileDoor(fileOf(PNG, 'image', ''), io());
        expect(out.road).toBe('bin');
        expect(vi.mocked(putMediaToBin).mock.calls[0][1].mediaKey).toMatch(/^import-image:/);
    });

    it('video and sound land as clip / sound', async () => {
        const v = await takeFileDoor(fileOf(MP4, 'take.mp4', 'video/mp4'), io());
        const a = await takeFileDoor(fileOf(WAV, 'room.wav', 'audio/wav'), io());
        expect(v.result?.role).toBe('video');
        expect(a.result?.role).toBe('audio');
        expect(addedToBinTurns(v.result!).find((t) => t.hidden)!.content).toContain('clip');
        expect(H.assets.map((x) => x.mediaKey.split(':')[0])).toEqual(['import-video', 'import-audio']);
    });

    it('a PDF still goes to the reader (no Bin)', async () => {
        const door = io();
        const out = await takeFileDoor(fileOf(PDF, 'script.pdf', 'application/pdf'), door);
        expect(out.road).toBe('document');
        expect(door.readDocument).toHaveBeenCalledWith(expect.any(File), 'pdf');
        expect(importFileToBin).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('a fountain / fdx script goes to the reader; an XML edit to Import Timeline', async () => {
        const door = io();
        await takeFileDoor(fileOf(bytes('Title: Diner'), 'diner.fountain'), door);
        await takeFileDoor(fileOf(bytes('<?xml version'), 'diner.fdx'), door);
        await takeFileDoor(fileOf(bytes('<?xml version'), 'cut.xml', 'text/xml'), door);
        expect(door.readDocument).toHaveBeenCalledTimes(2);
        expect(door.importTimeline).toHaveBeenCalledTimes(1);
        expect(putMediaToBin).not.toHaveBeenCalled();
    });

    it('an unknown type is LOUD — the real type named, nothing read, nothing imported', async () => {
        const door = io();
        const out = await takeFileDoor(fileOf(ZIP, 'draft.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), door);
        expect(out.road).toBe('cant-read');
        expect(door.problem).toHaveBeenCalledWith(expect.any(File), "I can't read DOCX files yet.");
        expect(door.readDocument).not.toHaveBeenCalled();
        expect(putMediaToBin).not.toHaveBeenCalled();
        expect(fileProblemTurns('draft.docx', out.line!)[1].action).toEqual({ message: "I can't read DOCX files yet.", ok: false });
    });

    it('a failed import says the real reason (never a silent fail, never a generic error)', async () => {
        H.failPut.add('broken.png');
        const door = io();
        const out = await takeFileDoor(fileOf(PNG, 'broken.png', 'image/png'), door);
        expect(out.road).toBe('failed');
        expect(door.problem.mock.calls[0][1]).toBe("Couldn't add “broken.png” to the Bin: the disk is full");
        expect(door.addedToBin).not.toHaveBeenCalled();
    });
});

describe('one action, two doors — the Bin button and the AD chat import the same way', () => {
    beforeEach(() => { H.assets.length = 0; H.failPut.clear(); vi.mocked(putMediaToBin).mockClear(); vi.mocked(importFileToBin).mockClear(); });

    it('the chat door calls importFileToBin (the Bin library function)', async () => {
        await takeFileDoor(fileOf(PNG, 'a.png', 'image/png'), io());
        expect(importFileToBin).toHaveBeenCalledTimes(1);
    });

    it('the Bin button (importFilesToBin) writes the SAME kind of Bin row as the chat door', async () => {
        await importFilesToBin([fileOf(PNG, 'bin.png', 'image/png')], { folderId: 'bf-1' });
        await takeFileDoor(fileOf(PNG, 'chat.png', 'image/png'), io());
        const [binMeta, chatMeta] = vi.mocked(putMediaToBin).mock.calls.map((c) => c[1]);
        expect(binMeta.type).toBe(chatMeta.type);
        expect(binMeta.mediaKey.split(':')[0]).toBe(chatMeta.mediaKey.split(':')[0]);
        expect(binMeta.folderId).toBe('bf-1'); // the Bin still files into the open folder
    });

    it('BinDrawer has no private import copy left: it calls the bin-import library', () => {
        const src = readFileSync(path.join(__dirname, '../components/vpb/BinDrawer.tsx'), 'utf8');
        expect(src).toMatch(/import \{[^}]*importFilesToBin[^}]*\} from '@\/lib\/bin-import'/);
        expect(src).not.toMatch(/type: 'import'/);
        expect(src).not.toMatch(/import-\$\{role\}/);
        const lib = readFileSync(path.join(__dirname, '../lib/bin-import.ts'), 'utf8');
        expect(lib).toMatch(/importFilesToBin[\s\S]*await importFileToBin\(file, opts\)/);
    });

    it('a batch keeps going past a failed file and gives ONE warning with the count + first reason', async () => {
        H.failPut.add('bad1.png'); H.failPut.add('bad2.png');
        const batch = await importFilesToBin([
            fileOf(PNG, 'bad1.png', 'image/png'), fileOf(PNG, 'ok.png', 'image/png'), fileOf(PNG, 'bad2.png', 'image/png'),
        ]);
        expect(batch.imported.map((r) => r.label)).toEqual(['ok.png']);
        expect(importFailureLine(batch)).toEqual({ message: "2 files didn't import into the Bin", detail: 'bad1.png: the disk is full' });
        expect(importFailureLine({ imported: batch.imported, failed: [] })).toBeNull();
        const drawer = readFileSync(path.join(__dirname, '../components/vpb/BinDrawer.tsx'), 'utf8');
        expect(drawer).toMatch(/appToast\.warning\(`\$\{warn\.message\}/);
    });
});

describe('the AD panel wiring', () => {
    const overlay = readFileSync(path.join(__dirname, '../components/assistant-director/AssistantDirectorOverlay.tsx'), 'utf8');

    it('no file is read as text by guessing any more', () => {
        expect(overlay).not.toMatch(/Unknown type — let the ingest engine try/);
        expect(overlay).toMatch(/takeFileDoor\(file,/);
    });

    it('the + picker offers pictures, clips, sounds and scripts', () => {
        for (const a of ['image/*', 'video/*', 'audio/*', '.fountain', '.fdx', '.pdf', '.xml']) expect(AD_FILE_ACCEPT).toContain(a);
        expect(overlay).toMatch(/accept=\{AD_FILE_ACCEPT\}/);
    });

    it('a pasted file and a dropped file take the same road as +', () => {
        expect(overlay).toMatch(/e\.clipboardData\.files/);
        expect(overlay).toMatch(/onDrop=\{\(e\) => \{[\s\S]{0,700}handleFiles\(files\)/);
    });
});
