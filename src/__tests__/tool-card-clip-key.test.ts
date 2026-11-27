/* TOOLS-D2b review fix: ONE clip-key resolver for tool cards (button + AD same function).
 * `clipKeyOfToolInput` replaces three identical copies that used to live in
 * MuybridgeMatteNode.tsx, MuybridgeMergeNode.tsx and MuybridgeNodeGraph.tsx. */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { clipKeyOfToolInput, type ClipKeyNode } from '@/components/vpb/ltx/tool-card-clip-key';

describe('clipKeyOfToolInput', () => {
    it('segmentNode with a durable clip key resolves it', () => {
        const nodes: ClipKeyNode[] = [{ id: 'segment-shot1', type: 'segmentNode' }];
        const key = clipKeyOfToolInput('segment-shot1', nodes, {
            segments: [{ id: 'shot1', clipId: 'clip-9' }],
            getClipKey: (clipId) => (clipId === 'clip-9' ? { mediaKey: 'media:durable-key' } : undefined),
            shotRows: [],
        });
        expect(key).toBe('media:durable-key');
    });

    it('segmentNode whose clip reads blob: resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'segment-shot1', type: 'segmentNode' }];
        const key = clipKeyOfToolInput('segment-shot1', nodes, {
            segments: [{ id: 'shot1', clipId: 'clip-9' }],
            getClipKey: () => ({ mediaKey: 'blob:http://localhost/abc' }),
            shotRows: [],
        });
        expect(key).toBeUndefined();
    });

    it('segmentNode whose clip reads data: also resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'segment-shot1', type: 'segmentNode' }];
        const key = clipKeyOfToolInput('segment-shot1', nodes, {
            segments: [{ id: 'shot1', clipId: 'clip-9' }],
            getClipKey: () => ({ mediaKey: 'data:image/png;base64,abc' }),
            shotRows: [],
        });
        expect(key).toBeUndefined();
    });

    it('segmentNode with no matching segment, or a segment with no clipId, resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'segment-shot1', type: 'segmentNode' }];
        expect(clipKeyOfToolInput('segment-shot1', nodes, {
            segments: [],
            getClipKey: () => ({ mediaKey: 'media:x' }),
            shotRows: [],
        })).toBeUndefined();
        expect(clipKeyOfToolInput('segment-shot1', nodes, {
            segments: [{ id: 'shot1' }],
            getClipKey: () => ({ mediaKey: 'media:x' }),
            shotRows: [],
        })).toBeUndefined();
    });

    it('cardNode with an imageRef resolves the ref', () => {
        const nodes: ClipKeyNode[] = [{ id: 'card-1', type: 'cardNode', data: { shotRowId: 'row-1' } }];
        const key = clipKeyOfToolInput('card-1', nodes, {
            segments: [],
            getClipKey: () => undefined,
            shotRows: [{ id: 'row-1', media: { imageRef: 'media:storyboard-ref' } }],
        });
        expect(key).toBe('media:storyboard-ref');
    });

    it('cardNode with a blob: imageRef resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'card-1', type: 'cardNode', data: { shotRowId: 'row-1' } }];
        const key = clipKeyOfToolInput('card-1', nodes, {
            segments: [],
            getClipKey: () => undefined,
            shotRows: [{ id: 'row-1', media: { imageRef: 'blob:http://localhost/x' } }],
        });
        expect(key).toBeUndefined();
    });

    it('unknown node id resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'segment-shot1', type: 'segmentNode' }];
        expect(clipKeyOfToolInput('not-a-real-node', nodes, {
            segments: [],
            getClipKey: () => undefined,
            shotRows: [],
        })).toBeUndefined();
    });

    it('unknown node kind (e.g. an import/modifier card) resolves to undefined', () => {
        const nodes: ClipKeyNode[] = [{ id: 'import-1', type: 'importNode', data: { mediaKey: 'media:not-read-here' } }];
        expect(clipKeyOfToolInput('import-1', nodes, {
            segments: [],
            getClipKey: () => undefined,
            shotRows: [],
        })).toBeUndefined();
    });
});

describe('one clip-key resolver — no copies left in the tool cards or the canvas', () => {
    const repoRoot = resolve(__dirname, '..', '..');
    const read = (relPath: string) => readFileSync(resolve(repoRoot, relPath), 'utf8');

    const files = [
        'src/components/vpb/MuybridgeMatteNode.tsx',
        'src/components/vpb/MuybridgeMergeNode.tsx',
        'src/components/vpb/MuybridgeNodeGraph.tsx',
        'src/components/vpb/MuybridgeFinishingNode.tsx',
    ];

    it('there is no second resolver file outside ltx/', () => {
        expect(existsSync(resolve(repoRoot, 'src/components/vpb/tool-card-clip-key.ts'))).toBe(false);
    });

    it('each file imports clipKeyOfToolInput from the shared resolver', () => {
        for (const f of files) {
            const src = read(f);
            expect(src.includes('clipKeyOfToolInput')).toBe(true);
            expect(src).toMatch(/from ['"].*tool-card-clip-key['"]/);
        }
    });

    it('none of them still defines its own clipKeyOfNode copy', () => {
        for (const f of files) {
            const src = read(f);
            expect(src).not.toMatch(/function clipKeyOfNode\s*\(/);
        }
    });

    it('MuybridgeMatteNode.tsx and MuybridgeMergeNode.tsx carry NO media?.imageRef resolver of their own (that belongs only to the shared module)', () => {
        for (const f of ['src/components/vpb/MuybridgeMatteNode.tsx', 'src/components/vpb/MuybridgeMergeNode.tsx']) {
            const src = read(f);
            expect(src.includes('media?.imageRef')).toBe(false);
        }
    });
});
