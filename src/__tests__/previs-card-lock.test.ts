/* previs-4-card (owner GO + autopilot 2026-11-30) — LOCK: the Previs card on the Muybridge canvas, cabled into a shot = its
   Movement. NO SPEND: the bridge is never called — the send is checked at the request builder (the manifest's own
   requestTransformer, no network) and the vault is a mock.
   1 the card is put on the canvas by itself on the first print, next to its shot card, and cabled in (once per shot)
   2 the cable: a Previs card → a shot = { kind: 'previs', shotRowId } (ids only, read at run time); refused into a sound /
     an Edit card; one writer (planCable)
   3 the PICKED take is what the send gets (movementRide → sourceVideo; the body → video-to-video → Seedance 2.5's video_urls)
   4 greyed for a model whose manifest has no movement flag: not sent, the cable kept, the reason in plain words
   5 length: "4.0 s · fits" / too long → dimmed with the maker's range, never trimmed
   6 another frame shape → "Print for 9:16" (the SAME print function, at that shape); a take already printed at the shape is used
   7 reused on a second shot it keeps its birth name
   8 no blob: is saved (card data = { shotRowId }, the cable = ids)
   9 the AD: cablePrevisToShot = the same writer (registered last, CONFIRMS read-back); the shot's words say the movement */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { MENU_MODELS } from '@/lib/menu-models';
import type { PrevisTake } from '@/lib/set3d/previs-print';
import { capabilityOfBody } from '@/lib/ai/video-capability';
import { FAL_SEEDANCE_2_5_MANIFEST as falSeedance25Manifest } from '@/lib/studio-bridge/manifests/fal-seedance-2.5';
import {
    movementReader, movementRide, movementRow, movementWords, previsCardsToPlace, takeForShape, PREVIS_NODE_TYPE, PREVIS_OUT,
} from '@/components/vpb/previs-card';
import { cablesInto, planCable, applyCables, CABLE_IN } from '@/components/vpb/canvas-cables';
import { nodeKindFromType, resolveConnectionMeaning } from '@/components/vpb/muybridge-connect';
import { scrubWiredInfo } from '@/stores/segment-wired-store';
import { nodeTypes } from '@/components/vpb/canvas-node-types';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';
import { TARGET_PARAMS } from '@/lib/assistant-director/ad-target-check';

const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const pickOf = (manifestId: string, modelId?: string) => {
    const m = MENU_MODELS.find((x) => x.manifestId === manifestId && (!modelId || x.modelId === modelId))!;
    return `${m.manifestId}|${m.modelId}`;
};
const SEEDANCE = pickOf('fal-seedance-2.5');
const KLING3 = pickOf('fal-kling-v3');

const take = (n: number, over: Partial<PrevisTake> = {}): PrevisTake => ({
    n, previsKey: `shot-previs-video:p:shot-a:previs:t${n}`, guideKey: `shot-previs-video:p:shot-a:guide:t${n}`, previsAssetId: `a${n}`, guideAssetId: `g${n}`,
    shotName: '1A', sceneId: 'scene-1', lineId: 'l1', madeAt: n, width: 1280, height: 704, fps: 24, frames: 96, lengthS: 4, blockingKey: 'k', guideOf: 'people-only', ...over,
});
const ROW = { id: 'shot-a', previsTakes: [take(1), take(2), take(3)], previsPicked: 2, previsNextTake: 4 };

describe('1 · the card appears by itself on the first print, next to its shot, cabled in', () => {
    const seg = { id: 'seg-1', shotRowId: 'shot-a' };
    const shotNode = { id: 'segment-seg-1', type: 'segmentNode', data: { segmentId: 'seg-1' } };
    it('a printed shot whose shot card is on the canvas → one card to place, by the shot card', () => {
        expect(previsCardsToPlace([ROW], [seg], [shotNode])).toEqual([{ shotRowId: 'shot-a', shotNodeId: 'segment-seg-1' }]);
    });
    it('never twice: already placed once, or the card is already there, or no take, or the shot is not on the canvas', () => {
        expect(previsCardsToPlace([{ ...ROW, previsCardPlaced: true }], [seg], [shotNode])).toEqual([]);
        expect(previsCardsToPlace([ROW], [seg], [shotNode, { id: 'previs-1', type: PREVIS_NODE_TYPE, data: { shotRowId: 'shot-a' } }])).toEqual([]);
        expect(previsCardsToPlace([{ id: 'shot-a' }], [seg], [shotNode])).toEqual([]);
        expect(previsCardsToPlace([ROW], [seg], [])).toEqual([]);
    });
    it('the canvas places it, flags the row FIRST, and cables it through THE writer once the card is in the nodes', () => {
        const g = read('components/vpb/MuybridgeNodeGraph.tsx');
        const eff = g.slice(g.indexOf('previsCardsToPlace(p.shotRows'), g.indexOf('const onPaneDrop'));
        expect(eff.indexOf('previsCardPlaced: true')).toBeLessThan(eff.indexOf('placePrevisCard('));
        expect(eff).toMatch(/writeCableRef\.current\(c\)/);
        expect(g).toMatch(/type: PREVIS_NODE_TYPE, position: flowPos, selected: true, data: \{ shotRowId: card\.shotRowId \}/);
    });
    it('the card kind is registered (saved key previsNode) and on StCard', () => {
        expect(PREVIS_NODE_TYPE).toBe('previsNode');
        expect(Object.keys(nodeTypes)).toContain('previsNode');
        expect(read('components/vpb/PrevisCardNode.tsx')).toMatch(/<StCard kind=\{PREVIS_NODE_TYPE\}/);
    });
});

describe('2 · the cable: ids only, the ONE rule', () => {
    const nodes = [
        { id: 'pv', type: 'previsNode', data: { shotRowId: 'shot-a' } },
        { id: 'segment-s1', type: 'segmentNode', data: { segmentId: 's1' } },
    ];
    const edge = { source: 'pv', sourceHandle: PREVIS_OUT, target: 'segment-s1', targetHandle: CABLE_IN };
    it('cablesInto reads { kind: previs, shotRowId } — no file, no take copy on the shot', () => {
        expect(cablesInto('segment-s1', nodes, [edge])).toEqual([{ kind: 'previs', shotRowId: 'shot-a' }]);
        expect(scrubWiredInfo({ cables: [{ kind: 'previs', shotRowId: 'shot-a' }] }).cables).toEqual([{ kind: 'previs', shotRowId: 'shot-a' }]);
    });
    it('planCable: the Previs card → a shot = its point; a sound or Edit card is refused; it carries no words', () => {
        const plan = planCable({ source: nodes[0], targetId: 'segment-s1', sourceKind: nodeKindFromType('previsNode'), targetKind: 'shot', edges: [] });
        expect(plan).toMatchObject({ ok: true, sourceHandle: PREVIS_OUT, ref: { kind: 'previs', shotRowId: 'shot-a' }, already: false });
        expect(resolveConnectionMeaning({ sourceKind: 'previs', targetKind: 'sound' }).ok).toBe(false);
        expect(resolveConnectionMeaning({ sourceKind: 'previs', targetKind: 'edit' }).ok).toBe(false);
        expect(applyCables('rain', [], [{ kind: 'previs', shotRowId: 'shot-a' }], { shotRows: [], scenes: [], bibleEntities: [] }).text).toBe('rain');
    });
});

describe('3 · the PICKED take is what the send gets (mock vault, no bridge call)', () => {
    it('picked = take 2 of 3 → take 2\'s Previs file rides as the source video; frames go as reference pictures', async () => {
        const m = movementRow(ROW, SEEDANCE, '16:9')!;
        expect(m.lit).toBe(true);
        expect(m.take.n).toBe(2);
        const getMedia = vi.fn(async (k: string) => new Blob([k], { type: 'video/mp4' }));
        const frame = new Blob(['first'], { type: 'image/png' });
        const ride = await movementRide(m, { frame, refs: ['data:image/png;base64,QQ=='] }, getMedia);
        expect(getMedia).toHaveBeenCalledWith(ROW.previsTakes[1].previsKey);
        expect(await ride.sourceVideo.text()).toBe(ROW.previsTakes[1].previsKey);
        expect(ride.shotMode).toBe('video-to-video');
        expect(ride.refImages).toHaveLength(2);
        expect(ride.refImages[0]).toMatch(/^data:image\/png;base64,/);
    });
    it('a take gone from the vault stops loudly — nothing is sent', async () => {
        await expect(movementRide(movementRow(ROW, SEEDANCE, '16:9')!, {}, async () => null)).rejects.toThrow(/no longer in the media vault/);
    });
    it('the body → video-to-video → Seedance 2.5 reference-to-video with the take as video_urls (request builder only)', () => {
        expect(capabilityOfBody({ sourceVideoBase64: 'AAA' }, { keyframes: 0, mid: false, end: false, image: true })).toBe('video-to-video');
        const out = falSeedance25Manifest.requestTransformer!({ type: 'video', capability: 'video-to-video', prompt: 'rain', sourceVideo: 'https://x/take2.mp4', duration: 4, providerOptions: { refImageUrls: ['https://x/first.png'] } } as never) as unknown as { url: string; body: Record<string, unknown> };
        expect(out.url).toMatch(/seedance-2\.5\/us\/reference-to-video$/);
        expect(out.body.video_urls).toEqual(['https://x/take2.mp4']);
        expect(out.body.image_urls).toEqual(['https://x/first.png']);
    });
    it('the runner sends the ride in place of the shot\'s own reference send (ONE door, shotRefSend\'s shape)', () => {
        const r = read('components/vpb/ltx/use-segment-runner.ts');
        // previs-5-true-price: the movement is the CELL's (videoCell read it for cell.pick + its shape and priced it)
        expect(r).toMatch(/const mv = cell\.movement;/);
        expect(r).toMatch(/\.\.\.\(ride \?\? await shotRefSend\(send\)\)/);
        expect(r).toMatch(/frame: ride \? null : frame/);
    });
});

describe('4 · greyed like a file-open box — read from the manifest, never a hand list', () => {
    it('Seedance 2.5 reads + sends; Kling 3.0 Pro doesn\'t take one; Seedance 2.0 reads it through another door', () => {
        expect(movementReader(SEEDANCE)).toMatchObject({ reads: true, sends: true });
        expect(movementReader(KLING3)).toMatchObject({ reads: false, sends: false });
        expect(movementReader(pickOf('fal-seedance'))).toMatchObject({ reads: true, sends: false });
    });
    it('greyed = not sent, cable kept, the reason in plain words', async () => {
        const m = movementRow(ROW, KLING3, '16:9')!;
        expect(m.lit).toBe(false);
        expect(m.why).toBe(`${movementReader(KLING3).name} doesn't take a movement video`);
        await expect(movementRide(m, {}, async () => new Blob(['x']))).rejects.toThrow(/doesn't take a movement video/);
        // the cable is still read (switch back → it lights up again, same take)
        expect(cablesInto('segment-s1', [{ id: 'pv', type: 'previsNode', data: { shotRowId: 'shot-a' } }],
            [{ source: 'pv', sourceHandle: PREVIS_OUT, target: 'segment-s1', targetHandle: CABLE_IN }])).toHaveLength(1);
        expect(movementRow(ROW, SEEDANCE, '16:9')!.lit).toBe(true);
    });
    it('the cable itself is drawn dim by the same rule', () => {
        expect(read('components/vpb/SmoothBezierEdge.tsx')).toMatch(/usePrevisCableGreyed\(sourceHandleId, target\)[\s\S]*opacity=\{greyed \? 0\.3 : 1\}/);
    });
});

describe('5 · length fit — said on the row, never trimmed', () => {
    it('4.0 s on Seedance 2.5 fits; 31 s is dimmed with the maker\'s range', () => {
        expect(movementRow(ROW, SEEDANCE, '16:9')!.length).toBe('4.0 s · fits');
        const long = movementRow({ previsTakes: [take(1, { lengthS: 31 })] }, SEEDANCE, '16:9')!;
        expect(long.lit).toBe(false);
        expect(long.length).toBe('31.0 s · Seedance 2.5 takes 1.8–30.2 s here');
        expect(long.why).toMatch(/1\.8–30\.2 s movement video here — this take is 31\.0 s/);
    });
});

describe('6 · another frame shape → "Print for 9:16", never stretched', () => {
    it('a 16:9 take on a 9:16 shot → printFor 9:16, dimmed', () => {
        const m = movementRow(ROW, SEEDANCE, '9:16')!;
        expect(m.printFor).toBe('9:16');
        expect(m.lit).toBe(false);
    });
    it('a take already printed at 9:16 is the one that shot uses (the 16:9 shot keeps its picked take)', () => {
        const row = { previsTakes: [take(1), take(2, { width: 704, height: 1280 })], previsPicked: 1 };
        expect(takeForShape(row, '9:16')!.n).toBe(2);
        expect(takeForShape(row, '16:9')!.n).toBe(1);
        expect(movementRow(row, SEEDANCE, '9:16')!.lit).toBe(true);
    });
    it('Print for 9:16 = THE print function at that shape (the room\'s Print and the AD\'s printShotPrevis)', () => {
        const a = read('components/coverage/previs-print-actions.ts');
        expect(a).toMatch(/export function printShotPrevis\(shot: string, opts: \{ aspect\?: string \} = \{\}\)/);
        expect(a).toMatch(/printInputsOf\(sceneId, lineId, opts\.aspect\)/);
        expect(a).toMatch(/previsPixels\(aspect \?\? row\.aspectRatioOverride/);
        expect(read('components/vpb/PrevisCardNode.tsx')).toMatch(/a\.printShotPrevis\(ref\.shotRowId, \{ aspect \}\)/);
    });
});

describe('7 · reused on a second shot it keeps its birth name', () => {
    it('two shots, one Previs card → both say "Previs 1A · take 2"', () => {
        expect(movementRow(ROW, SEEDANCE, '16:9')!.name).toBe('Previs 1A · take 2');
        expect(movementRow(ROW, KLING3, '16:9')!.name).toBe('Previs 1A · take 2');
        const nodes = [{ id: 'pv', type: 'previsNode', data: { shotRowId: 'shot-a' } }];
        const e = (t: string) => ({ source: 'pv', sourceHandle: PREVIS_OUT, target: t, targetHandle: CABLE_IN });
        expect(cablesInto('segment-s2', nodes, [e('segment-s1'), e('segment-s2')])).toEqual([{ kind: 'previs', shotRowId: 'shot-a' }]);
    });
});

describe('8 · no blob: saved', () => {
    it('the card saves { shotRowId } only; the display URL is resolved, never written; the cable is ids', () => {
        const card = read('components/vpb/PrevisCardNode.tsx');
        expect(card).not.toMatch(/updateNodeData|createObjectURL/);
        expect(card).toMatch(/resolveMediaUrl\(key\)/);
        expect(JSON.stringify(cablesInto('segment-s1', [{ id: 'pv', type: 'previsNode', data: { shotRowId: 'shot-a' } }],
            [{ source: 'pv', sourceHandle: PREVIS_OUT, target: 'segment-s1', targetHandle: CABLE_IN }]))).not.toMatch(/blob:/);
        expect(read('components/vpb/previs-card.ts')).not.toMatch(/createObjectURL/);
    });
});

describe('9 · the AD: same writer, read back, the shot\'s words', () => {
    it('cablePrevisToShot is appended last, goes through the canvas connector, and has a read-back + target kinds', () => {
        expect(AD_TOOLS[AD_TOOLS.length - 3].key).toBe('cablePrevisToShot'); // take-reuse +1 2026-12-11 (reuseTakeRecipe); shot-lengths +1 2026-12-01 (setPrevisLength);
        expect(read('lib/assistant-director/ad-previs-print-tools.ts')).toMatch(/import\('@\/components\/vpb\/previs-card'\)/);
        expect(read('components/vpb/previs-card.ts')).toMatch(/const connect = getCanvasConnector\(\)/);
        expect(CONFIRMS.cablePrevisToShot).toBeTypeOf('function');
        expect(TARGET_PARAMS.cablePrevisToShot).toEqual({ previs: 'storyboard-shot', shot: 'muybridge-shot' });
        expect(read('components/vpb/MuybridgeNodeGraph.tsx')).toMatch(/sourceKind === 'bible' \|\| sourceKind === 'coverage' \|\| sourceKind === 'previs'/);
    });
    it('the shot\'s words: "movement: Previs 1A take 2 (Seedance 2.5 reads it)" / greyed with why', () => {
        expect(movementWords(movementRow(ROW, SEEDANCE, '16:9')!)).toBe('movement: Previs 1A take 2 (Seedance 2.5 reads it)');
        expect(movementWords(movementRow(ROW, KLING3, '16:9')!)).toMatch(/^movement: Previs 1A take 2 \(greyed — .* doesn't take a movement video\)$/);
        expect(read('lib/assistant-director/ad-canvas-read.ts')).toMatch(/movementOf: \(segId\) => \[shotMovementWords\(segId\)/);
    });
});
