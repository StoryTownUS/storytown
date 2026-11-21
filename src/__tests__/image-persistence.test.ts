/* ═══════════════════════════════════════════════════════════════
   Story Town — Image Persistence & Media Integrity Tests
   
   These tests cover the core symptom: images and version history
   must survive page reload. They also verify that updateShotRow's
   deep merge (Phase 3-pre) correctly preserves concurrent media writes.
   
   Run: npx vitest run src/__tests__/image-persistence.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect, beforeEach } from 'vitest';
import { useProjectStore } from '@/stores/project-store';
import { createShotRow } from '@/lib/schema';
import type { ShotRow, ShotMedia } from '@/lib/schema';

// ─── Helper: reset store between tests ───

function resetStore() {
    const store = useProjectStore.getState();
    store.newProject('Media Test Project');
}

function getStore() {
    return useProjectStore.getState();
}

function getProject() {
    return useProjectStore.getState().project!;
}

// ══════════════════════════════════════════════════════════════
//  1. Version History Persistence
//
//  Verifies that image version history (A/B/C takes) survives
//  a simulated reload via media.imageVersions[] (persistent IndexedDB keys).
//
//  Phase 0:   Canary test — FAILED (media.versions never written)
//  Phase 3A:  Dual-write added — PASSES (imageRef + versions + versionMeta)
//  Phase 3A.5: Renamed → imageVersions + imageVersionMeta (canonical names)
//  Phase 3C:  UI reads migrated from imageHistory → media.imageVersions
// ══════════════════════════════════════════════════════════════

describe('Version History Persistence', () => {
    beforeEach(resetStore);

    it('Phase 3A.5: dual-write populates media.imageVersions — version history survives reload', () => {
        // This test simulates what use-vpb-generation.ts does AFTER Phase 3A.5:
        //   1. Writes imageRef + imageVersions + imageVersionMeta to media (dual-write)
        //   2. imageHistory continues to be written separately (use-shot-sync)
        //
        // Result: on reload, version history is recoverable from media.imageVersions
        // (persistent IndexedDB keys), not from imageHistory (ephemeral blob URLs).
        
        const store = getStore();
        const scene = store.addScene('EXT. PARK - DAY');
        const shot = store.addShotRow(scene.id, 'Jake walks through the park');
        const projectId = getProject().id;

        // ── Take A: Phase 3A.5 dual-write pattern ──
        const takeAKey = `shot-img:${projectId}:${shot.id}`;
        store.updateShotRow(shot.id, {
            media: {
                imageRef: takeAKey,
                imageVersions: [takeAKey],
                imageVersionMeta: [{ ref: takeAKey, generatedAt: Date.now(), provider: 'test', label: 'Take A' }],
            },
            status: 'done',
        });
        // use-shot-sync still writes imageHistory separately:
        store.updateShotRow(shot.id, {
            imageHistory: [{ url: 'blob:take-a-url', generatedAt: Date.now(), provider: 'test' }],
        });

        // ── Take B: regeneration — Phase 3A.5 dual-write with append ──
        const existingMedia = getProject().shotRows.find(sr => sr.id === shot.id)!.media;
        const takeBKey = `shot-img:${projectId}:${shot.id}:take-b`;
        store.updateShotRow(shot.id, {
            media: {
                imageRef: takeBKey,
                imageVersions: [...(existingMedia?.imageVersions || []), takeBKey],
                imageVersionMeta: [...(existingMedia?.imageVersionMeta || []), { ref: takeBKey, generatedAt: Date.now(), provider: 'test', label: 'Take B' }],
            },
            status: 'done',
        });
        const existingHistory = getProject().shotRows.find(sr => sr.id === shot.id)!.imageHistory || [];
        store.updateShotRow(shot.id, {
            imageHistory: [...existingHistory, { url: 'blob:take-b-url', generatedAt: Date.now(), provider: 'test' }],
        });

        // ── Simulated reload ──
        const reloadedShot = getProject().shotRows.find(sr => sr.id === shot.id)!;

        // Current image IS recoverable:
        expect(reloadedShot.media?.imageRef).toBe(takeBKey);

        // imageHistory IS on ShotRow (but contains blob URLs that die on reload):
        expect(reloadedShot.imageHistory).toHaveLength(2);

        // Phase 3A.5: media.imageVersions has persistent IndexedDB keys
        expect(reloadedShot.media?.imageVersions ?? []).toHaveLength(2);
        expect(reloadedShot.media?.imageVersions![0]).toBe(takeAKey);
        expect(reloadedShot.media?.imageVersions![1]).toBe(takeBKey);
        expect(reloadedShot.media?.imageVersionMeta).toHaveLength(2);
    });

    it('DESIRED: dual-write pattern populates media.imageVersions alongside imageRef', () => {
        // This test shows the CORRECT pattern (Phase 3A.5 canonical names).
        const store = getStore();
        const scene = store.addScene('INT. ROOM - NIGHT');
        const shot = store.addShotRow(scene.id, 'Elena reads a letter');
        const projectId = getProject().id;

        // Take A with dual-write:
        const takeAKey = `shot-img:${projectId}:${shot.id}:take-a`;
        store.updateShotRow(shot.id, {
            media: {
                imageRef: takeAKey,
                imageVersions: [takeAKey],
                imageVersionMeta: [{
                    ref: takeAKey,
                    generatedAt: Date.now(),
                    provider: 'test-provider',
                    label: 'Take A',
                }],
            },
            status: 'done',
        });

        // Take B with dual-write:
        const takeBKey = `shot-img:${projectId}:${shot.id}:take-b`;
        const existingMedia = getProject().shotRows.find(sr => sr.id === shot.id)?.media;
        store.updateShotRow(shot.id, {
            media: {
                ...existingMedia,
                imageRef: takeBKey,
                imageVersions: [...(existingMedia?.imageVersions || []), takeBKey],
                imageVersionMeta: [...(existingMedia?.imageVersionMeta || []), {
                    ref: takeBKey,
                    generatedAt: Date.now(),
                    provider: 'test-provider',
                    label: 'Take B',
                }],
            },
        });

        const reloadedShot = getProject().shotRows.find(sr => sr.id === shot.id)!;
        
        // Both takes are recoverable:
        expect(reloadedShot.media!.imageVersions).toHaveLength(2);
        expect(reloadedShot.media!.imageVersions![0]).toBe(takeAKey);
        expect(reloadedShot.media!.imageVersions![1]).toBe(takeBKey);
        expect(reloadedShot.media!.imageVersionMeta).toHaveLength(2);
    });
});

// ══════════════════════════════════════════════════════════════
//  2. Shallow Merge Race Condition
//
//  updateShotRow uses Object.assign (shallow merge).
//  If two concurrent writes both spread existingRow.media,
//  the second one clobbers the first's changes to media.
//
//  This test verifies the hazard exists and documents the fix:
//  callers must read-then-spread media atomically, or the store
//  must switch to deep merge for nested objects.
// ══════════════════════════════════════════════════════════════

describe('updateShotRow Merge Semantics', () => {
    beforeEach(resetStore);

    it('sequential media writes preserve all fields (read-then-spread pattern)', () => {
        const store = getStore();
        const scene = store.addScene('EXT. STREET - DAY');
        const shot = store.addShotRow(scene.id, 'Car chase');

        // Write 1: image generation sets imageRef
        const imageKey = `shot-img:proj:${shot.id}`;
        store.updateShotRow(shot.id, {
            media: { imageRef: imageKey },
        });

        // Write 2: audio generation reads current media, then spreads
        const currentMedia = getProject().shotRows.find(sr => sr.id === shot.id)!.media;
        const audioKey = `shot-audio:proj:${shot.id}`;
        store.updateShotRow(shot.id, {
            media: { ...currentMedia, audioRef: audioKey },
        });

        // BOTH should survive
        const result = getProject().shotRows.find(sr => sr.id === shot.id)!;
        expect(result.media!.imageRef).toBe(imageKey);
        expect(result.media!.audioRef).toBe(audioKey);
    });

    it('FIXED (Phase 3-pre): concurrent writes WITHOUT read-then-spread no longer clobber media fields', () => {
        // Phase 3-pre: updateShotRow now shallow-merges `media`.
        // Even if a writer passes stale/empty media, only the keys it
        // explicitly sets are written — sibling keys are preserved.
        const store = getStore();
        const scene = store.addScene('INT. STUDIO - NIGHT');
        const shot = store.addShotRow(scene.id, 'Singer performs');

        // Write 1: image generation sets imageRef
        const imageKey = `shot-img:proj:${shot.id}`;
        store.updateShotRow(shot.id, {
            media: { imageRef: imageKey },
        });

        // Write 2: audio generation passes ONLY audioRef (no spread needed)
        const audioKey = `shot-audio:proj:${shot.id}`;
        store.updateShotRow(shot.id, {
            media: { audioRef: audioKey },
        });

        // imageRef is PRESERVED — shallow merge keeps sibling keys
        const result = getProject().shotRows.find(sr => sr.id === shot.id)!;
        expect(result.media!.imageRef).toBe(imageKey);
        expect(result.media!.audioRef).toBe(audioKey);
    });

    it('top-level fields are not affected by media shallow merge', () => {
        const store = getStore();
        const scene = store.addScene('EXT. BEACH - SUNSET');
        const shot = store.addShotRow(scene.id, 'Waves crash', {
            beatLabel: 'Opening',
            emotion: 'serene',
        });

        // Updating one top-level field doesn't clobber another
        store.updateShotRow(shot.id, { emotion: 'powerful' });

        const result = getProject().shotRows.find(sr => sr.id === shot.id)!;
        expect(result.emotion).toBe('powerful');
        expect(result.beatLabel).toBe('Opening'); // preserved
        expect(result.action).toBe('Waves crash'); // preserved
    });
});
