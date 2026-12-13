/**
 * LOCK (H-RUN-109, owner 2026-11-11): every made sound is saved in the vault under its own key; a blob: path is
 * never saved; the result check reads the vault.
 *
 * The live bug: a voice made for the Muybridge timeline (Eleven v3 via fal) was placed with insertAssetsToTimeline,
 * so its asset lived ONLY inside the clip. The saver resolved vault keys for project.assets only, so the clip was
 * saved with its session blob: URL and no key — gone after a reload. The AD's result check passed because it read
 * the LIVE key map, not what the saver writes. (The 316-byte image/png under the voice's key is the vault's dedupe
 * POINTER — the audio bytes live under cas:… — not an overwrite.)
 */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getProjectData, __resetProjectData } from '@/lib/project-data-store';
import { readFileSync } from 'node:fs';

const vault = new Map<string, string>();   // mediaKey → fresh session URL (what resolveMediaUrls hands back)
vi.mock('@/lib/media-url-cache', () => ({
    resolveMediaUrls: async (keys: string[]) => new Map(keys.filter(k => vault.has(k)).map(k => [k, vault.get(k)!])),
    // keepResult's read-back: a fresh session URL for a key that is really in the (fake-indexeddb) vault.
    resolveMediaUrl: async (k: string) => {
        const { getMedia } = await import('@/lib/media-store');
        if (!(await getMedia(k))) return null;
        if (!vault.has(k)) vault.set(k, `blob:http://localhost:3000/live-${vault.size}`);
        return vault.get(k)!;
    },
}));
vi.mock('@/lib/local-footage', () => ({
    LOCAL_PREFIX: 'local:', isLocalPath: (p?: string) => !!p && p.startsWith('local:'), localIdOf: () => undefined,
    urlForLocal: async () => null, linkState: async () => 'ok', getRecord: async () => null,
}));

const mem = new Map<string, string>();
(globalThis as any).window = globalThis;
(globalThis as any).addEventListener ??= () => {};
(globalThis as any).removeEventListener ??= () => {};
(globalThis as any).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, v); },
    removeItem: (k: string) => { mem.delete(k); },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size; },
};

import { saveLtxProject, loadLtxProject, rememberPathKey, durableClipKey, getUnresolvedFootage, LOST_RECORDING } from '@/components/vpb/ltx/ltx-persist';
import { checkLanding, type LandingReaders } from '@/lib/assistant-director/ad-landing-check';
import { makePointerBlob, readPointer } from '@/lib/media-dedupe';

const PID = 'e20c8772-proj';
const KEY = `edit-take-video:${PID}:1731-voice`;
/** A sound clip whose asset lives ONLY in the clip (how the sound doors place it). */
const soundCut = (path: string, takePath = path, assetId = 'seg-asset-voice') => ({
    version: 2, id: PID, name: 'Muybridge', createdAt: 1, updatedAt: 1, bins: {}, assets: [],
    timelines: [{ id: 'tl-1', name: 'Timeline', createdAt: 1, tracks: [], subtitles: [],
        clips: [{ id: 'clip-voice', assetId, type: 'audio', startTime: 0, duration: 3, trackIndex: 1,
            asset: { id: assetId, type: 'audio', path, prompt: 'Hello there', resolution: '', duration: 3, createdAt: 1,
                takes: [{ path: takePath, createdAt: 1 }], activeTakeIndex: 0 } }] }],
    activeTimelineId: 'tl-1',
}) as any;
const savedRaw = () => getProjectData(`st:ltx-project:${PID}`)!;

describe('a made sound survives a reload', () => {
    beforeEach(async () => { await __resetProjectData(); mem.clear(); vault.clear(); });

    it('saves the vault key (never blob:) for a sound whose asset lives only in its clip', async () => {
        const live = 'blob:http://localhost:3000/aaaa-voice';
        rememberPathKey(live, KEY);                      // what keepResult does
        expect(saveLtxProject(PID, soundCut(live))).toBe(true);
        expect(savedRaw()).not.toContain('blob:');
        const saved = JSON.parse(savedRaw());
        expect(saved.mediaKeys['seg-asset-voice']).toBe(KEY);
        expect(saved.takeKeys['seg-asset-voice'][0]).toBe(KEY);

        // Reload: the key resolves to a NEW session URL, the clip plays it.
        vault.set(KEY, 'blob:http://localhost:3000/bbbb-fresh');
        const back = await loadLtxProject(PID);
        const clip = back!.timelines[0].clips[0];
        expect(clip.asset!.path).toBe('blob:http://localhost:3000/bbbb-fresh');
        expect(clip.asset!.takes![0].path).toBe('blob:http://localhost:3000/bbbb-fresh');
        expect(durableClipKey(back!, 'clip-voice')).toBe(KEY);   // the next save (and the export) still know it
    });

    it('never saves a blob: it cannot place — not on the clip, not on a take', () => {
        expect(saveLtxProject(PID, soundCut('blob:http://localhost:3000/unknown-1', 'blob:http://localhost:3000/unknown-2', 'seg-asset-unsaved'))).toBe(true);
        expect(savedRaw()).not.toContain('blob:');
        expect(durableClipKey(soundCut('blob:http://localhost:3000/unknown-3', undefined, 'seg-asset-unsaved'), 'clip-voice')).toBeNull();
    });

    it('an old save holding a dead blob: is marked "recording lost — remake", never a silent empty clip', async () => {
        mem.set(`st:ltx-project:${PID}`, JSON.stringify({ project: soundCut('blob:http://localhost:3000/dead-from-yesterday', undefined, 'seg-asset-old'), mediaKeys: {} }));
        const back = await loadLtxProject(PID);
        const clip = back!.timelines[0].clips[0];
        expect(clip.asset!.path).toBe('');
        const lost = getUnresolvedFootage().find(u => u.assetId === 'seg-asset-old');
        expect(lost?.state).toBe('lost');
        expect(lost?.name).toContain(LOST_RECORDING);
    });

    it('the clip shows LOST on the timeline (loud, on the clip)', () => {
        const src = readFileSync('src/vendor/ltx-editor/frontend/views/editor/VideoEditorTimelineEditingPanel.tsx', 'utf8');
        expect(src).toMatch(/=== 'lost'[\s\S]{0,200}>LOST</);
    });
});

describe('the result check reads the VAULT (what a reload reads), not the live URL', () => {
    const readers = (file: { size: number; type: string } | null, clip: { mediaKey: string | null; savedMediaKey?: string | null }, durationS?: number): LandingReaders => ({
        readFile: async () => file,
        binItem: () => null,
        timelineClip: () => ({ kind: 'audio', ...clip }),
        shotPicture: () => null,
        probe: async () => ({ opens: true, durationS }),
    });
    const claim = [{ kind: 'video' as const, clipId: 'clip-voice', what: 'clip clip-voice' }];

    it('a live key the saver would NOT write fails: "it would be lost on reload"', async () => {
        const v = await checkLanding(claim, readers({ size: 50_000, type: 'audio/mpeg' }, { mediaKey: KEY, savedMediaKey: null }, 3));
        expect(v.ok).toBe(false);
        expect(v.problems.join()).toMatch(/lost on reload/);
    });

    it('a saved real sound passes (audio/*, > 1 KB, real length)', async () => {
        const v = await checkLanding(claim, readers({ size: 50_000, type: 'audio/mpeg' }, { mediaKey: KEY, savedMediaKey: KEY }, 3));
        expect(v.ok).toBe(true);
    });

    it('a tiny picture under the key, an untyped file, or no length is not a saved sound', async () => {
        const c = { mediaKey: KEY, savedMediaKey: KEY };
        expect((await checkLanding(claim, readers({ size: 316, type: 'image/png' }, c, 3))).ok).toBe(false);
        expect((await checkLanding(claim, readers({ size: 50_000, type: 'image/png' }, c, 3))).ok).toBe(false);
        expect((await checkLanding(claim, readers({ size: 50_000, type: '' }, c, 3))).ok).toBe(false);
        expect((await checkLanding(claim, readers({ size: 50_000, type: 'audio/mpeg' }, c, undefined))).ok).toBe(false);
    });

    it('the live reader hands the check the SAVER\'s key (durableClipKey)', () => {
        const src = readFileSync('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx', 'utf8');
        expect(src).toMatch(/savedMediaKey:\s*model \? durableClipKey\(model, clip\.id\)/);
    });
});

describe('every sound door keeps its bytes in the vault', () => {
    it('the 316-byte png under a sound key is the vault pointer to the audio, not an overwrite', async () => {
        const p = { cas: `cas:${PID}:${'a'.repeat(64)}`, hash: 'a'.repeat(64), type: 'audio/mpeg', size: 48_000 };
        const blob = makePointerBlob(p);
        expect(blob.type).toBe('image/png');
        expect(await readPointer(blob)).toEqual(p);
    });

    it('the shot sound runner puts its asset in the editor (so the saver and a new take see it)', () => {
        const src = readFileSync('src/components/vpb/ltx/use-segment-runner.ts', 'utf8');
        expect(src).toMatch(/actions\.addAssetToEditor\(asset\);\s*actions\.insertAssetsToTimeline\(\{ assets: \[asset\], trackIndex, startTime: seg\.start \}\)/);
    });

    it('keepResult stores the sound blob itself under its own take key (sounds, voices, music, effects)', () => {
        const src = readFileSync('src/components/vpb/ltx/clip-ai.ts', 'utf8');
        expect(src).toMatch(/await putMediaToBin\(blob, \{ mediaKey: key,/);
        expect(src).toMatch(/rememberPathKey\(url, key\)/);
    });

    it('no sound door says "ready"/places a clip after a failed vault save', () => {
        const panel = readFileSync('src/components/vpb/MuybridgePanel.tsx', 'utf8');
        expect(panel).not.toMatch(/console\.warn\('\[Muybridge\] (Audio|SFX) bridge failed/);
        const bridge = readFileSync('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx', 'utf8');
        expect(bridge).not.toMatch(/vault write failed — the clip still plays this session/);
    });
});

/* H-RUN-110 (live, after H-RUN-109): "Remake Shot SA's voice (it shows LOST) with Eleven v3". fal billed, then the AD said
   "the clip sits on the timeline, but no saved file is behind it". Cause: a LOST clip from an old save holds its asset
   ONLY in clip.asset; the remake's applyGeneratedTake → addAssetTake mapped editorModel.assets only, so the new take
   was dropped silently and the clip kept its empty path. Here: the REAL door (keepResult → putMediaToBin → real
   media-store on fake-indexeddb, dedupe pointer and all) → applyGeneratedTake → save → result check → reload → export. */
describe('remaking a sound (incl. a LOST clip) saves, survives reload, passes the check, exports', () => {
    beforeEach(async () => { await __resetProjectData(); mem.clear(); vault.clear(); });
    const audio = () => new Blob([new Uint8Array(48_000).map((_, i) => (i * 7) % 251)], { type: 'audio/mpeg' });

    it('the vault key holds the 316-byte pointer; getMedia (what the check reads) resolves it to the real audio', async () => {
        const { putMedia, getMedia, getContentHash } = await import('@/lib/media-store');
        await putMedia(KEY, audio());
        expect(await getContentHash(KEY)).toMatch(/^[0-9a-f]{64}$/);   // the named key IS a dedupe pointer
        const b = await getMedia(KEY);
        expect(b?.type).toBe('audio/mpeg');
        expect(b?.size).toBe(48_000);
        const { liveReaders } = await import('@/lib/assistant-director/ad-landing-check');
        expect(await (await liveReaders()).readFile(KEY)).toEqual({ size: 48_000, type: 'audio/mpeg' });
    });

    it('a remake of a LOST clip lands its take, is saved, passes the check, reloads and exports', async () => {
        const { keepResult } = await import('@/components/vpb/ltx/clip-ai');
        const { createInitialEditorState } = await import('@ltx-editor/views/editor/editor-state');
        const { applyGeneratedTake } = await import('@ltx-editor/views/editor/editor-actions');
        const { liveReaders } = await import('@/lib/assistant-director/ad-landing-check');
        const { packageClipsFrom } = await import('@/components/vpb/ltx/edit-package');
        const { getMedia } = await import('@/lib/media-store');

        // The old save: a voice saved as its dead blob: → loads as a LOST clip, asset only inside the clip.
        mem.set(`st:ltx-project:${PID}`, JSON.stringify({ project: soundCut('blob:http://localhost:3000/dead', undefined, 'seg-asset-sa'), mediaKeys: {} }));
        const lost = (await loadLtxProject(PID))!;
        expect(lost.assets).toEqual([]);
        expect(lost.timelines[0].clips[0].asset!.path).toBe('');

        // The remake door: keep the made sound (real vault), then put it on the clip as a new take.
        const url = await keepResult(audio(), 'audio', 'Eleven v3 — Hello there');
        let state = createInitialEditorState({ assets: lost.assets, bins: lost.bins ?? {}, timelines: lost.timelines, activeTimelineId: lost.activeTimelineId } as any);
        state = applyGeneratedTake(state, 'seg-asset-sa', { path: url, createdAt: 2 }, { modelName: 'ElevenLabs', size: 'no pixels (sound)' }, 'clip-voice');
        const asset = state.editorModel.assets.find(a => a.id === 'seg-asset-sa');
        expect(asset?.path).toBe(url);                               // the take really landed (was silently dropped)

        const model = { ...lost, assets: state.editorModel.assets, timelines: state.editorModel.timelines };
        const key = durableClipKey(model, 'clip-voice');
        expect(key).toMatch(/^edit-take-video:/);                   // a saved file IS behind it

        // The AD's result check, reading the REAL vault through its live reader (pointer resolved).
        const r = await liveReaders();
        const v = await checkLanding([{ kind: 'video', clipId: 'clip-voice', what: 'Shot SA voice' }], {
            ...r, timelineClip: () => ({ kind: 'audio', mediaKey: key, savedMediaKey: key }), probe: async () => ({ opens: true, durationS: 3 }),
        });
        expect(v.problems).toEqual([]);

        // Save → reload: the clip plays the vault's fresh URL.
        expect(saveLtxProject(PID, model)).toBe(true);
        expect(savedRaw()).not.toContain('blob:');
        vault.set(key!, 'blob:http://localhost:3000/after-reload');
        const back = (await loadLtxProject(PID))!;
        const clip = back.timelines[0].clips[0];
        expect(back.assets.find(a => a.id === 'seg-asset-sa')?.path).toBe('blob:http://localhost:3000/after-reload');
        expect(durableClipKey(back, 'clip-voice')).toBe(key);

        // Export reads the same key and gets the real audio bytes.
        const [pkg] = packageClipsFrom({ projectId: PID, timelineName: 'Timeline', clips: [clip], tracks: [], assets: back.assets } as any);
        expect(pkg.mediaKey).toBe(key);
        expect((await getMedia(pkg.mediaKey!))?.type).toBe('audio/mpeg');
    });

    it('the shot sound runner never says "New take" for a take that did not land on its clip', () => {
        const src = readFileSync('src/components/vpb/ltx/use-segment-runner.ts', 'utf8');
        expect(src).toMatch(/applyGeneratedTake\(existing\.assetId[\s\S]{0,400}if \(landed\?\.path !== url\) throw/);
    });
});
