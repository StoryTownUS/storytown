/* ═══════════════════════════════════════════════════════════════
   Slice 3 — Project Derivation Tests
   
   5-case derivation matrix + toLegacyPhase/fromLegacyPhase
   round-trip coverage.
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import {
    derivePhase,
    toLegacyPhase,
    fromLegacyPhase,
} from '@/lib/project-derivation';
import type { Project, PipelinePhase } from '@/lib/schema';
import { createProject, createShotRow, createScene } from '@/lib/schema';

/* ─── Helpers ─── */

function makeProject(overrides?: Partial<Project>): Project {
    return { ...createProject('Test'), ...overrides };
}

function projectWithShots(): Project {
    const p = makeProject();
    const scene = createScene('INT. STUDIO - DAY', 0);
    p.scenes = [scene];
    p.shotRows = [
        createShotRow(scene.id, 0, 'Jake enters the studio'),
        createShotRow(scene.id, 1, 'Jake looks around'),
    ];
    return p;
}

/* ═══════════════════════════════════════════════════════════════ */
/*  derivePhase — 5-case matrix                                   */
/* ═══════════════════════════════════════════════════════════════ */

describe('derivePhase', () => {
    it('returns "write" for null project (cold boot)', () => {
        expect(derivePhase(null)).toBe('write');
    });

    it('returns "write" for empty project (no shots, no finishStartedAt)', () => {
        const p = makeProject({ shotRows: [], finishStartedAt: null });
        expect(derivePhase(p)).toBe('write');
    });

    it('returns "design" for project with shotRows but no finishStartedAt', () => {
        const p = projectWithShots();
        p.finishStartedAt = null;
        expect(derivePhase(p)).toBe('design');
    });

    it('returns "produce" for project with finishStartedAt set', () => {
        const p = projectWithShots();
        p.finishStartedAt = 1680000000000;
        expect(derivePhase(p)).toBe('produce');
    });

    it('returns "produce" for finish-on-empty edge case (finishStartedAt set, no shots)', () => {
        const p = makeProject({ shotRows: [], finishStartedAt: 1680000000000 });
        expect(derivePhase(p)).toBe('produce');
    });

    it('returns "write" for legacy project with undefined finishStartedAt (pre-migration)', () => {
        // Simulates a project loaded from IDB before ensureFormDefaults runs
        const p = makeProject({ shotRows: [] });
        delete (p as any).finishStartedAt;
        expect((p as any).finishStartedAt).toBeUndefined();
        expect(derivePhase(p)).toBe('write');
    });
});

/* ═══════════════════════════════════════════════════════════════ */
/*  toLegacyPhase / fromLegacyPhase — round-trip                  */
/* ═══════════════════════════════════════════════════════════════ */

describe('toLegacyPhase', () => {
    it('maps write → generate', () => expect(toLegacyPhase('write')).toBe('generate'));
    it('maps design → review', () => expect(toLegacyPhase('design')).toBe('review'));
    it('maps produce → edit', () => expect(toLegacyPhase('produce')).toBe('edit'));
});

describe('fromLegacyPhase', () => {
    it('maps generate → write', () => expect(fromLegacyPhase('generate')).toBe('write'));
    it('maps review → design', () => expect(fromLegacyPhase('review')).toBe('design'));
    it('maps edit → produce', () => expect(fromLegacyPhase('edit')).toBe('produce'));
});

describe('round-trip', () => {
    const canonicalPhases: PipelinePhase[] = ['write', 'design', 'produce'];
    it.each(canonicalPhases)('canonical → legacy → canonical preserves %s', (phase) => {
        expect(fromLegacyPhase(toLegacyPhase(phase))).toBe(phase);
    });
});
