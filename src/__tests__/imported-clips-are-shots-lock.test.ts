// @vitest-environment jsdom
/* imported-clips-are-shots (owner 2026-12-15, live v2.20 blocker): "once we bring an XML file all those segments they
   need to get a shot card … the app needs to recognize it as a segment, as a clip on its own". Every imported VIDEO clip
   becomes a REAL shot through THE existing card heal (segments.ts cardsMissingForClips, run by MuybridgeCanvasBridge
   healCards) — so every clip tool reaches it through the normal shot path (tool-card-door shotNodeForClip). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { exportFcp7Xml, parseTimelineXml } from '../vendor/ltx-editor/frontend/lib/timeline-import';
import { importParsedTimeline, initializeFromProject } from '../vendor/ltx-editor/frontend/views/editor/editor-actions';
import { createDefaultTimeline, type Project } from '../vendor/ltx-editor/frontend/types/project-model';
import { cardsMissingForClips, nameShots, isOwnFootageClip, isShotCopy, SINK_COPY_PREFIX, type ClipLike, type Segment } from '@/lib/segments';
import { shotNodeForClip, planToolCardForClip } from '@/components/vpb/ltx/tool-card-door';
import { v1ShotsInCutOrder } from '@/components/vpb/ltx/finish-film';
import { cardSourceTake } from '@/components/vpb/card-source-take';

const src = (p: string) => readFileSync(p, 'utf8');
const ids = () => { let n = 0; return () => `shot-${++n}`; };

/** An editor state with one imported XML: 3 video clips, the first two cut from the SAME camera file, + one sound. */
function importedState() {
    const xml = exportFcp7Xml({
        name: 'Real edit', fps: 24, width: 1920, height: 1080,
        clips: [
            { name: 'A001_C003.mp4', filePath: '/footage/A001_C003.mp4', trackIndex: 0, type: 'video', startTime: 0, duration: 2, trimStart: 1, sourceDuration: 20, width: 1920, height: 1080 },
            { name: 'A001_C003.mp4', filePath: '/footage/A001_C003.mp4', trackIndex: 0, type: 'video', startTime: 2, duration: 3, trimStart: 9, sourceDuration: 20, width: 1920, height: 1080 },
            { name: 'B002_C001.mp4', filePath: '/footage/B002_C001.mp4', trackIndex: 0, type: 'video', startTime: 5, duration: 2, trimStart: 0, sourceDuration: 8, width: 1920, height: 1080 },
            { name: 'music.wav', filePath: '/footage/music.wav', trackIndex: 0, type: 'audio', startTime: 0, duration: 7, trimStart: 0, sourceDuration: 7 },
        ],
    });
    const parsed = parseTimelineXml(xml, 'edit.xml');
    expect(parsed).not.toBeNull();
    const base = initializeFromProject({ id: 'p', name: 'p', assets: [], bins: {}, timelines: [createDefaultTimeline()] } as unknown as Project);
    const st = importParsedTimeline(base, parsed!);
    const tl = st.editorModel.timelines.find((t) => t.id === st.editorModel.activeTimelineId)!;
    return { st, tl };
}

describe('a) XML import of 3 video clips (two cut from ONE file) → 3 shots, named from the XML, linked by clip id', () => {
    it('3 shots, one per clip id, take 1 = the imported file; sound stays sound', () => {
        const { tl, st } = importedState();
        const videos = tl.clips.filter((c) => c.type === 'video');
        expect(videos).toHaveLength(3);
        expect(new Set(videos.map((c) => c.assetId)).size).toBe(2); // two clips share one camera file
        const shots = cardsMissingForClips(tl.clips, [], { timelineId: tl.id, tracks: tl.tracks, makeId: ids(), now: 1 });
        expect(shots.map((s) => s.clipId).sort()).toEqual(videos.map((c) => c.id).sort());
        for (const s of shots) {
            const clip = videos.find((c) => c.id === s.clipId)!;
            expect(s).toMatchObject({ timelineId: tl.id, start: clip.startTime, duration: clip.duration, status: 'done', source: { kind: 'video', assetId: clip.assetId } });
        }
        // names from the XML; the second cut of the same file gets its own name (the store keeps ONE holder of a name)
        expect(shots.map((s) => s.shotLetter)).toEqual(['A001_C003.mp4', 'A001_C003.mp4 (2)', 'B002_C001.mp4']);
        const shown = nameShots(shots, () => undefined);
        expect(shots.map((s) => shown.get(s.id))).toEqual(['A001_C003.mp4', 'A001_C003.mp4 (2)', 'B002_C001.mp4']);
        // take 1 = the file: the XML's file lands in the "Imported" bin — use-clip-ai's take filler calls it "Your footage"
        const asset = st.editorModel.assets.find((a) => a.id === videos[0].assetId)!;
        expect(st.editorModel.bins[asset.binId!]).toBe('Imported');
        expect(src('src/components/vpb/ltx/use-clip-ai.ts')).toMatch(/fromXml = [^\n]*=== 'Imported'[\s\S]{0,200}model: 'Your footage'/);
    });

    it('a file dropped on the timeline ("Imported: <file>") and a Bin video are shots too; stills, sound, version layers and sent shot copies are not', () => {
        const c = (o: Partial<ClipLike>): ClipLike => ({ id: 'x', trackIndex: 0, startTime: 0, duration: 2, type: 'video', assetId: 'asset-1', ...o });
        const clips = [
            c({ id: 'drop', asset: { prompt: 'Imported: beach.mov' } }),
            c({ id: 'bin', assetId: 'asset-bin', asset: { prompt: 'a long AI prompt about a beach' } }),
            c({ id: 'still', type: 'image', assetId: 'asset-pic' }),
            c({ id: 'snd', type: 'audio', assetId: 'asset-snd' }),
            c({ id: 'layer', assetId: 'version-clip1-1-abc' }),
            c({ id: 'sent', assetId: 'send-video-seg1-1-abc' }),
        ];
        const shots = cardsMissingForClips(clips, [], { timelineId: 't', tracks: [{ id: 'V1', kind: 'video' }], makeId: ids() });
        expect(shots.map((s) => s.clipId)).toEqual(['drop', 'bin']);
        expect(shots[0].shotLetter).toBe('beach.mov');
        expect(shots[1].shotLetter).toBeUndefined(); // an AI prompt is no name — the shot gets its letter
    });
});

describe('b) an old project with imported clips and no shots → shots made once, a second load changes nothing', () => {
    it('idempotent by clip id', () => {
        const { tl } = importedState();
        const args = { timelineId: tl.id, tracks: tl.tracks, makeId: ids(), now: 1 };
        const first = cardsMissingForClips(tl.clips, [], args);
        expect(first).toHaveLength(3);
        expect(cardsMissingForClips(tl.clips, first, args)).toHaveLength(0);
        expect(cardsMissingForClips(tl.clips, first, { ...args, ownOnly: true })).toHaveLength(0);
    });

    it('the bridge runs the heal on mount AND (own footage only) on every clip-id change; a Finished copy is skipped', () => {
        const b = src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx');
        expect(b).toMatch(/useEffect\(\(\) => \{ healCards\(\); \}, \[healCards\]\)/);
        expect(b).toMatch(/useEffect\(\(\) => \{ healCards\(true\); \}, \[clipIdsKey, healCards\]\)/);
        expect(b).toMatch(/finished \? tl\.clips\.filter\(\(c\) => !isOwnFootageClip\(c\)\)/);
    });
});

describe('c) made shots (seg-asset-) behave exactly as before', () => {
    const made = (o: Partial<ClipLike>): ClipLike => ({ id: 'm1', trackIndex: 0, startTime: 0, duration: 2, type: 'video', assetId: 'seg-asset-1', ...o });
    it('a paste of a made shot is still no second card', () => {
        const card = { id: 's', timelineId: 't', trackId: 'V1', start: 0, duration: 2, job: 'text-to-video', source: { kind: 'video' }, prompt: '', clipId: 'm1', status: 'done', createdAt: 0, updatedAt: 0 } as Segment;
        expect(cardsMissingForClips([made({}), made({ id: 'm2', startTime: 4 })], [card], { timelineId: 't', tracks: [{ id: 'V1', kind: 'video' }] })).toHaveLength(0);
    });
    it('the clip-id-change run (ownOnly) never heals a made clip — its card\'s clipId lands a moment later', () => {
        expect(cardsMissingForClips([made({})], [], { timelineId: 't', tracks: [{ id: 'V1', kind: 'video' }], ownOnly: true })).toHaveLength(0);
        expect(isOwnFootageClip(made({}))).toBe(false);
    });
});

describe('d) every clip tool finds the imported clip\'s shot (no refusal)', () => {
    const { tl } = importedState();
    const shots = cardsMissingForClips(tl.clips, [], { timelineId: tl.id, tracks: tl.tracks, makeId: ids(), now: 1 });
    const clip = shots[1].clipId!;
    const nodes = shots.map((s, i) => ({ id: `segment-${s.id}`, type: 'segmentNode', position: { x: i * 400, y: 0 }, data: {} }));

    it('Reimagine / Change it / tool rows: shotNodeForClip → the shot card', () => {
        const r = shotNodeForClip(clip, nodes, shots);
        expect(r).toMatchObject({ ok: true, segmentId: shots[1].id });
        expect(planToolCardForClip('matte', clip, nodes, shots).ok).toBe(true);
    });

    it('Finish the film: the imported clip is a shot, not skipped as "no shot card"', () => {
        const v1 = v1ShotsInCutOrder(tl, shots);
        expect(v1.map((x) => x.segmentId)).toEqual(shots.map((x) => x.id)); // every V1 clip has its shot, by clip id
    });

    it('the source = the file linked from the drive (`local:`) — sent through media-store getMedia, not refused', () => {
        const pick = cardSourceTake({ kind: 'video', mediaKey: 'local:file-1', savedMediaKey: 'local:file-1', takes: [] }, shots[1].id, undefined);
        expect(pick).toMatchObject({ key: 'local:file-1', record: { segmentId: shots[1].id, key: 'local:file-1' } });
        expect(src('src/lib/media-store.ts')).toMatch(/key\.startsWith\('local:'\)\) return \(await import\('\.\/local-footage'\)\)\.readLocalForSend/);
        expect(src('src/components/vpb/ltx/ltx-persist.ts')).toMatch(/if \(assetId\) \{ const l = assetLocalIds\.get\(assetId\); if \(l\) return `\$\{LOCAL_PREFIX\}\$\{l\}`; \}/);
    });
});

describe('e) the AD door is the SAME function', () => {
    it('AD addToolCard (change) → the clip menu\'s addChangeCardToClip → the canvas modifier door → shotNodeForClip', () => {
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/const r = addChangeCardToClip\(row\.tool, clipId\)/);
        expect(src('src/components/vpb/ltx/StoryTownMenuItems.tsx')).toMatch(/const door = getModifierCardForClip\(\)/);
        expect(src('src/components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/const shot = shotNodeForClip\(clipId, nodesRef\.current, useSegments\.getState\(\)\.segments\)/);
        expect(src('src/lib/assistant-director/ad-muybridge-tools.ts')).toMatch(/const add = getToolCardAdder\(\)/);
    });
});

/* Axon review 2026-12-15: canvas "Add to timeline" (and the Bin) share ONE sink — only the director's own footage is new. */
describe('f) Add to timeline: a copy of a shot / card is no new shot; own footage from the Bin is', () => {
    const shot = { id: 's1', clipId: 'c1', versions: [{ id: 'v1', takeIndex: 1, mediaKey: 'mod-restyle:p:n:t1', name: 'Restyle', at: 0 }] } as unknown as Segment;
    const takeKeysOf = (id: string) => (id === 'c1' ? ['seg-asset-key-1', 'mod-restyle:p:n:t1'] : []);
    const sinkClip = (copy: boolean): ClipLike => ({ id: 'new', trackIndex: 0, startTime: 0, duration: 2, type: 'video', assetId: `${copy ? SINK_COPY_PREFIX : 'mb-'}1-abc` });
    const heal = (copy: boolean) => cardsMissingForClips([sinkClip(copy)], [shot], { timelineId: 't', tracks: [{ id: 'V1', kind: 'video' }], ownOnly: true });

    it('(1) from a shot card → no new shot', () => {
        const copy = isShotCopy({ fromCardId: 'segment-s1', mediaKey: 'seg-asset-key-1' }, [shot], takeKeysOf);
        expect(copy).toBe(true);
        expect(heal(copy)).toHaveLength(0);
    });
    it('(2) from a tool-result card → no new shot (and its key dragged from the Bin is a shot\'s version → no new shot)', () => {
        expect(heal(isShotCopy({ fromCardId: 'finishing-9', mediaKey: 'finishing:upscale-video:x' }, [shot], takeKeysOf))).toHaveLength(0);
        expect(isShotCopy({ mediaKey: 'mod-restyle:p:n:t1' }, [shot], takeKeysOf)).toBe(true);
    });
    it('(3) a Bin video of the director\'s own footage → one shot', () => {
        const copy = isShotCopy({ mediaKey: 'bin-own-file-key' }, [shot], takeKeysOf);
        expect(copy).toBe(false);
        expect(heal(copy)).toHaveLength(1);
    });
    it('(4) the menu and the AD addCardToTimeline run the SAME addNodeToTimeline, which marks fromCardId; the Bin door does not', () => {
        const graph = src('src/components/vpb/MuybridgeNodeGraph.tsx');
        expect(graph).toMatch(/fromCardId: nodeId,/);
        expect(graph).toMatch(/addToTimeline: addNodeToTimeline,/);
        expect(src('src/lib/assistant-director/ad-muybridge-doors.ts')).toMatch(/line = await doors\.addToTimeline\(cardId\)/);
        expect(src('src/components/vpb/use-bin-item-actions.ts')).not.toMatch(/fromCardId/);
        expect(src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx')).toMatch(/id: `\$\{copy \? SINK_COPY_PREFIX : 'mb-'\}/);
    });
});

describe('g) take 1 = the file, made WITH the shot (owner: "recorded as Your footage with its real measured size")', () => {
    it('the heal gives a new own-footage shot\'s file its Take 1 and hands it to THE take filler (measures + "Your footage")', () => {
        const b = src('src/components/vpb/ltx/MuybridgeCanvasBridge.tsx');
        expect(b).toMatch(/takeOneForOwnFootage\(missing\.flatMap/);
        expect(b).toMatch(/pinAssetPath\(a\.id, a\.path\)/);
        expect(b).toMatch(/takes: \[\{ path: a\.path, bigThumbnailPath[^\n]*\n[^\n]*createdAt: a\.createdAt \}\], activeTakeIndex: 0/);
        expect(b).toMatch(/void getTakeRecipeFiller\(\)\?\.\(f\.id, f\.path\)/);
        // the filler measures a take with no width/height (never the XML's declared size)
        expect(src('src/components/vpb/ltx/use-clip-ai.ts')).toMatch(/needSize = asset\.type !== 'audio' && !\(t\.width && t\.height\)/);
    });
});
