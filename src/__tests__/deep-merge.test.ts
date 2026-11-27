/* ═══════════════════════════════════════════════════════════════
   Phase 3-pre — Deep-merge regression test for updateShotRow

   Proves that nested objects (media, meta) are shallow-merged,
   not replaced, when callers write to a single sub-field.

   Pattern: write failing test → watch it fail → ship fix → watch it pass.
   ═══════════════════════════════════════════════════════════════ */

import { describe, test, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';

describe('updateShotRow deep-merge', () => {
    let sceneId: string;
    let shotId: string;

    beforeEach(() => {
        // Reset store and create a fresh project with one scene + one shot
        useProjectStore.getState().newProject('deep-merge-test');

        const project = useProjectStore.getState().project!;
        sceneId = project.scenes[0]?.id ?? '';

        // If no default scene, add one
        if (!sceneId) {
            const scene = useProjectStore.getState().addScene('INT. TEST LAB. DAY');
            sceneId = scene.id;
        }

        const shot = useProjectStore.getState().addShotRow(sceneId, 'Test action');
        shotId = shot.id;
    });

    test('media field writes do not clobber each other', () => {
        const { updateShotRow } = useProjectStore.getState();

        // Two independent writers each set one media sub-field
        updateShotRow(shotId, { media: { imageRef: 'k1' } });
        updateShotRow(shotId, { media: { videoRef: 'k2' } });

        const shot = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shotId)!;

        // Both fields must survive — shallow Object.assign would clobber imageRef
        expect(shot.media?.imageRef).toBe('k1');
        expect(shot.media?.videoRef).toBe('k2');
    });

    test('meta field writes do not clobber each other', () => {
        const { updateShotRow } = useProjectStore.getState();

        // Two plugins each write their own meta key
        updateShotRow(shotId, { meta: { pluginA: 'valueA' } });
        updateShotRow(shotId, { meta: { pluginB: 'valueB' } });

        const shot = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shotId)!;

        // Both plugin keys must survive
        expect(shot.meta?.pluginA).toBe('valueA');
        expect(shot.meta?.pluginB).toBe('valueB');
    });

    test('top-level fields still replace (not merge)', () => {
        const { updateShotRow } = useProjectStore.getState();

        updateShotRow(shotId, { action: 'first action' });
        updateShotRow(shotId, { action: 'second action' });

        const shot = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shotId)!;

        // Top-level: last write wins (replace semantics)
        expect(shot.action).toBe('second action');
    });

    test('arrays inside media replace (caller responsible for spreading)', () => {
        const { updateShotRow } = useProjectStore.getState();

        // First write: 1 version
        updateShotRow(shotId, { media: { imageVersions: ['v1'] } });
        // Second write: caller replaces the array intentionally
        updateShotRow(shotId, { media: { imageVersions: ['v1', 'v2'] } });

        const shot = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shotId)!;

        expect(shot.media?.imageVersions).toEqual(['v1', 'v2']);
    });

    test('media merge preserves existing fields when adding new ones', () => {
        const { updateShotRow } = useProjectStore.getState();

        // Writer 1: image generation
        updateShotRow(shotId, { media: { imageRef: 'img-key', thumbnailRef: 'thumb-key' } });
        // Writer 2: audio generation
        updateShotRow(shotId, { media: { audioRef: 'audio-key' } });
        // Writer 3: video generation
        updateShotRow(shotId, { media: { videoRef: 'video-key' } });

        const shot = useProjectStore.getState().project!.shotRows.find(sr => sr.id === shotId)!;

        expect(shot.media?.imageRef).toBe('img-key');
        expect(shot.media?.thumbnailRef).toBe('thumb-key');
        expect(shot.media?.audioRef).toBe('audio-key');
        expect(shot.media?.videoRef).toBe('video-key');
    });
});
