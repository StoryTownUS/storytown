/* ═══════════════════════════════════════════════════════════════
   DEV ONLY — the canvas speed TEST FILM (owner GO 2026-11-13, "Muybridge SPEED").

   Pure builder: given a project id and a handful of media keys (tiny ffmpeg testsrc clips/pictures,
   stored ONCE in the Bin and REUSED by key), it returns everything a throwaway local project needs so
   /muybridge opens a full movie: scenes, segments (shots), the saved LTX cut (clips + takes) and the
   canvas wiring (shot cards + picture cards + finishing cards + cables).

   The page that writes it is `src/app/dev/speed-test/page.tsx` (404 outside development). The project id
   starts with DEV_LOCAL_ID_PREFIX, so it is never cloud-synced or counted (lib/dev-local-project.ts).
   No AI, no cost. Identity by id everywhere (seg-/clip-/asset- ids are stable per index).
   ═══════════════════════════════════════════════════════════════ */
import type { Scene, CanvasWiring } from '@/lib/schema';
import type { Segment } from '@/lib/segments';

export interface SpeedTestKeys { clips: string[]; pictures: string[]; /** `kinds` film only */ extra?: { pic32: string; pic916: string; clip916: string; tone: string } }
export interface SpeedTestSize { scenes: number; shots: number; pictures: number; finishing: number; /** + one card of EVERY other kind (light-size 2026-11-14) */ kinds?: boolean }

/** The two shapes we measure: the owner's live "AD Full Run" (78 cards) and the 1000-shot film (~1350 cards).
 *  Each wired picture ALSO gets the canvas's own auto picture card on open (the shot's `firstKey`), so the
 *  card count is shots + 2 × pictures + finishing. */
export const SPEED_TEST_SIZES: Record<'78' | '1000' | 'kinds', SpeedTestSize> = {
    '78': { scenes: 6, shots: 52, pictures: 10, finishing: 6 },
    '1000': { scenes: 60, shots: 1000, pictures: 150, finishing: 50 },
    /** LIGHT CARD SIZE round 2 (2026-11-14): a few shots + sound shots (with / without sound), a 3:2 and a 9:16 shot, and
     *  one card of every other registered kind — full vs light is measured per kind on it. */
    kinds: { scenes: 2, shots: 6, pictures: 2, finishing: 2, kinds: true },
};

const SHOT_SECONDS = 2;          // the test clips are 2 s
const COLS = 45;                 // shot columns per wall line → a roughly square board
const STEP_X = 600, STEP_Y = 1300, PIC_DY = -420, FIN_DY = 420;
const pad = (n: number) => String(n).padStart(4, '0');

export function buildSpeedTestFilm(pid: string, keys: SpeedTestKeys, size: SpeedTestSize, now = Date.now()) {
    const { clips: ck, pictures: pk } = keys;
    const scenes: Scene[] = Array.from({ length: size.scenes }, (_, i) => ({
        id: `speed-scene-${pad(i + 1)}`,
        heading: `INT. SPEED TEST ROOM ${i + 1} - DAY`,
        location: `SPEED TEST ROOM ${i + 1}`,
        timeOfDay: 'DAY',
        characterIds: [],
        order: i,
        revision: 0,
        storyboardOnly: true,
        createdAt: now,
        updatedAt: now,
    }) as unknown as Scene);

    const segments: Segment[] = [];
    const assets: Record<string, unknown>[] = [];
    const tlClips: Record<string, unknown>[] = [];
    const mediaKeys: Record<string, string> = {};
    const thumbKeys: Record<string, string> = {};
    const takeKeys: Record<string, Record<number, string>> = {};
    const extras: CanvasWiring['extras'] = [];
    const edges: NonNullable<CanvasWiring['edges']> = [];
    const positions: Record<string, { x: number; y: number }> = {};
    const picEvery = Math.max(1, Math.floor(size.shots / Math.max(1, size.pictures)));
    const finEvery = Math.max(1, Math.floor(size.shots / Math.max(1, size.finishing)));
    let pics = 0, fins = 0;

    for (let i = 0; i < size.shots; i++) {
        const n = pad(i + 1);
        const segId = `speed-seg-${n}`, clipId = `speed-clip-${n}`, assetId = `seg-asset-speed-${n}`;
        const takes = i % 7 === 0 ? 3 : i % 3 === 0 ? 2 : 1;
        const active = takes - 1;
        const tk: Record<number, string> = {};
        for (let t = 0; t < takes; t++) tk[t] = ck[(i + t) % ck.length];
        takeKeys[assetId] = tk;
        mediaKeys[assetId] = tk[active];
        if (takes === 1) thumbKeys[assetId] = pk[i % pk.length];
        assets.push({
            id: assetId, type: 'video', path: '', prompt: `Speed test shot ${i + 1}`, resolution: '320x180',
            duration: SHOT_SECONDS, width: 320, height: 180, createdAt: now, activeTakeIndex: active,
            takes: Array.from({ length: takes }, () => ({ path: '', createdAt: now, duration: SHOT_SECONDS, width: 320, height: 180 })),
        });
        tlClips.push({
            id: clipId, assetId, type: 'video', startTime: i * SHOT_SECONDS, duration: SHOT_SECONDS, trimStart: 0, trimEnd: 0,
            speed: 1, reversed: false, muted: false, volume: 100, trackIndex: 0, asset: null, flipH: false, flipV: false,
            transitionIn: { type: 'none', duration: 0.5 }, transitionOut: { type: 'none', duration: 0.5 },
            colorCorrection: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, exposure: 0, highlights: 0, shadows: 0 },
            opacity: 100, takeIndex: active,
        });
        const shotNode = `segment-${segId}`;
        const at = { x: (i % COLS) * STEP_X, y: Math.floor(i / COLS) * STEP_Y };
        positions[shotNode] = at;
        extras.push({ id: shotNode, type: 'segmentNode', position: at, data: { segmentId: segId } } as CanvasWiring['extras'][number]);

        // A picture wired into every Nth shot (image-to-video — fields agree with the wire, so no rewrite on open).
        let firstKey: string | undefined;
        if (pics < size.pictures && i % picEvery === 0) {
            const picId = `speed-pic-${pad(++pics)}`;
            firstKey = pk[pics % pk.length];
            const p = { x: at.x, y: at.y + PIC_DY };
            positions[picId] = p;
            extras.push({ id: picId, type: 'importNode', position: p, data: { label: `Picture ${pics}`, mediaKey: firstKey, imageUrl: null } } as CanvasWiring['extras'][number]);
            edges.push({ id: `speed-e-pic-${pad(pics)}`, source: picId, target: shotNode, sourceHandle: 'image-out', targetHandle: 'pictures', type: 'smoothBezier' } as NonNullable<CanvasWiring['edges']>[number]);
        }
        // A finishing card under every Nth shot (upscale / grade alternate), its result = a test clip.
        if (fins < size.finishing && i % finEvery === Math.floor(finEvery / 2)) {
            const finId = `speed-fin-${pad(++fins)}`;
            const p = { x: at.x, y: at.y + FIN_DY };
            positions[finId] = p;
            extras.push({ id: finId, type: fins % 2 ? 'upscaleNode' : 'gradeNode', position: p, data: { resultMediaKey: ck[fins % ck.length] } } as CanvasWiring['extras'][number]);
            edges.push({ id: `speed-e-fin-${pad(fins)}`, source: shotNode, target: finId, sourceHandle: 'out', targetHandle: 'finish-clip-in', type: 'smoothBezier' } as NonNullable<CanvasWiring['edges']>[number]);
        }
        segments.push({
            id: segId, timelineId: 'tl-1', trackId: 'track-v1', start: i * SHOT_SECONDS, duration: SHOT_SECONDS,
            job: firstKey ? 'image-to-video' : 'text-to-video',
            source: { kind: 'video', assetId }, prompt: `Speed test shot ${i + 1}`,
            clipId, takeAssetId: assetId, status: 'done', createdAt: now, updatedAt: now,
            ...(firstKey ? { firstKey } : {}),
        } as Segment);
    }

    if (size.kinds && keys.extra) addEveryKind(pid, keys, size, now, { segments, assets, tlClips, mediaKeys, extras, edges, positions, scenes });

    const saved = {
        project: {
            version: 2, id: pid, name: 'Muybridge', createdAt: now, updatedAt: now, bins: {}, activeTimelineId: 'tl-1', assets,
            timelines: [{
                id: 'tl-1', name: 'Timeline', createdAt: now, subtitles: [], clips: tlClips,
                tracks: [
                    { id: 'track-v1', name: 'V1', muted: false, locked: false, sourcePatched: true, kind: 'video' },
                    { id: 'track-a1', name: 'A1', muted: false, locked: false, sourcePatched: true, kind: 'audio' },
                ],
            }],
        },
        mediaKeys, thumbKeys, takeKeys, savedAt: now,
    };
    const canvasWiring = { version: 2, positions, extras, edges } as unknown as CanvasWiring;
    return { scenes, segments, saved, canvasWiring, cards: extras.length, cables: edges.length };
}

/** The `kinds` film's one Story Bible entry (the page writes it on the project with a picture). */
export const SPEED_BIBLE_ID = 'speed-bible-sal';

type KindsAcc = { segments: Segment[]; assets: Record<string, unknown>[]; tlClips: Record<string, unknown>[]; mediaKeys: Record<string, string>;
    extras: CanvasWiring['extras']; edges: NonNullable<CanvasWiring['edges']>; positions: Record<string, { x: number; y: number }>; scenes: Scene[] };

/** The `kinds` film's extra row: sound shots, a 3:2 / 9:16 shot and one card of every other registered kind. */
function addEveryKind(pid: string, keys: SpeedTestKeys, size: SpeedTestSize, now: number, a: KindsAcc) {
    const x = keys.extra!;
    const y0 = (Math.floor(size.shots / COLS) + 1) * STEP_Y;
    let col = 0;
    const put = (id: string, type: string, data: Record<string, unknown>) => {
        const at = { x: (col % 8) * STEP_X, y: y0 + Math.floor(col / 8) * STEP_Y }; col++;
        a.positions[id] = at;
        a.extras.push({ id, type, position: at, data } as CanvasWiring['extras'][number]);
    };
    let t = size.shots * SHOT_SECONDS;
    const shot = (n: string, job: string, track: 'track-v1' | 'track-a1', key: string | null, extra: Record<string, unknown> = {}) => {
        const segId = `speed-seg-${n}`, clipId = `speed-clip-${n}`, assetId = `seg-asset-speed-${n}`;
        if (key) {
            const kind = track === 'track-a1' ? 'audio' : 'video';
            a.assets.push({ id: assetId, type: kind, path: '', prompt: n, duration: SHOT_SECONDS, createdAt: now, activeTakeIndex: 0,
                takes: [{ path: '', createdAt: now, duration: SHOT_SECONDS }] });
            a.tlClips.push({ id: clipId, assetId, type: kind, startTime: t, duration: SHOT_SECONDS, trimStart: 0, trimEnd: 0, speed: 1, reversed: false,
                muted: false, volume: 100, trackIndex: track === 'track-a1' ? 1 : 0, asset: null, flipH: false, flipV: false,
                transitionIn: { type: 'none', duration: 0.5 }, transitionOut: { type: 'none', duration: 0.5 },
                colorCorrection: { brightness: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, exposure: 0, highlights: 0, shadows: 0 },
                opacity: 100, takeIndex: 0 });
            a.mediaKeys[assetId] = key;
        }
        a.segments.push({ id: segId, timelineId: 'tl-1', trackId: track, start: t, duration: SHOT_SECONDS, job, prompt: `Kinds ${n}`,
            ...(key ? { clipId, takeAssetId: assetId, source: { kind: track === 'track-a1' ? 'audio' : 'video', assetId }, status: 'done' } : { source: { kind: 'words' }, status: 'empty' }),
            createdAt: now, updatedAt: now, ...extra } as unknown as Segment);
        t += SHOT_SECONDS;
        put(`segment-${segId}`, 'segmentNode', { segmentId: segId });
        return `segment-${segId}`;
    };
    shot('k-sound-1', 'text-to-music', 'track-a1', x.tone);
    shot('k-sound-2', 'text-to-sfx', 'track-a1', x.tone);
    shot('k-sound-empty', 'text-to-speech', 'track-a1', null);
    shot('k-916', 'text-to-video', 'track-v1', x.clip916, { aspect: '9:16' });
    // A 3:2 picture wired into a shot that is NOT made yet: its front shows that picture (the live 1536×1024 case).
    const s32 = shot('k-32', 'image-to-video', 'track-v1', null, { firstKey: x.pic32, prompt: 'A 3:2 picture wired in' });
    put('speed-k-pic32', 'importNode', { label: 'Picture 3:2', mediaKey: x.pic32, imageUrl: null });
    a.edges.push({ id: 'speed-e-k32', source: 'speed-k-pic32', target: s32, sourceHandle: 'image-out', targetHandle: 'pictures', type: 'smoothBezier' } as NonNullable<CanvasWiring['edges']>[number]);
    put('speed-k-pic916', 'importNode', { label: 'Picture 9:16', mediaKey: x.pic916, imageUrl: null });
    put('speed-k-sound-pic', 'importNode', { label: 'Sound file', mediaKey: x.tone, mediaType: 'audio', imageUrl: null });
    for (const type of ['refineNode', 'upscaleNode', 'decompressNode', 'gradeNode', 'matteNode', 'mergeNode']) {
        put(`speed-k-${type}`, type, { resultMediaKey: keys.clips[0] });
        put(`speed-k-${type}-empty`, type, {});
    }
    put('speed-k-sound', 'soundNode', { label: 'Tone', mediaKey: x.tone, duration: SHOT_SECONDS });
    put('speed-k-bible', 'bibleNode', { kind: 'character' });
    put('speed-k-bible-sal', 'bibleNode', { kind: 'character', entityId: SPEED_BIBLE_ID });   // the page adds this entry (with a picture)
    put('speed-k-coverage', 'coverageNode', { sceneId: a.scenes[0]?.id });
    put('speed-k-sticky', 'stickyNote', { text: 'A note' });
    for (const type of ['promptNode', 'emotionNode', 'fxNode', 'transitionNode', 'reframeNode']) put(`speed-k-${type}`, type, {});
    put('speed-k-output', 'output', {});
    put('speed-k-sceneaudio', 'sceneAudioNode', { sceneId: a.scenes[0]?.id });
    put('shot-k-card', 'cardNode', { shotIndex: 0 });
    void pid;
}
