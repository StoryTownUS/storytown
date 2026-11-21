import { describe, it, expect } from 'vitest';
import { jobChoices, durationChoices, resolutionChoices, shapeChoices, CONNECTED_JOBS } from '../components/vpb/SegmentSettings';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';
import { modelsForJob, type JobSpec } from '@/lib/capability-map';

/* ─── The card BACK's own pickers (t_5ddc632c) ────────────────────────────────────────
   The owner's mockup puts the job, the model, the duration, the project shape and the
   resolution straight on the shot card's back. The Properties panel already draws all five.
   Rule: ONE action, TWO doors — the card and the panel read the SAME builders, so they can
   never disagree. These tests pin the builders' behaviour against the REAL capability map:

     • a value the chosen model can't do is GREYED with a reason (`off` + `why`), never hidden
     • the model's OWN duration / resolution / aspect shapes decide the rows
     • identity is the value, never a row's position
   ─────────────────────────────────────────────────────────────────────────────────────── */

/** A spec of the shape a real model declares (used where the map's own entry is awkward). */
const spec = (over: Partial<JobSpec>): JobSpec => ({ job: 'text-to-video', inputs: ['text'], output: 'video', ...over });

describe('card back: the job picker', () => {
    it('offers every job the map names, connected ones first, the rest greyed with why', () => {
        const rows = jobChoices('text-to-video');
        expect(rows.length).toBeGreaterThan(5);
        // The shot's own job is the first row (a menu shows the current value up top).
        expect(rows[0].value).toBe('text-to-video');
        // Every row that is not connected is greyed AND carries a reason — never a dead row.
        for (const r of rows) {
            if (r.off) expect(r.why).toBeTruthy();
            else expect(CONNECTED_JOBS.has(r.value)).toBe(true);
        }
    });

    it('greys the jobs the Studio Bridge cannot run yet, and never hides one', () => {
        const rows = jobChoices('text-to-video');
        const off = rows.filter(r => r.off);
        expect(off.length).toBeGreaterThan(0);              // e.g. extend / retake / lipsync
        expect(off.every(r => !!r.why)).toBe(true);
        // Nothing the map knows is dropped: the row count equals the full vocabulary.
        expect(rows.length).toBe(new Set(rows.map(r => r.value)).size);
    });
});

describe('card back: the duration picker (read from the chosen model)', () => {
    it('lists the model’s own allowed lengths, sorted, when it names them', () => {
        const rows = durationChoices(spec({ durationsSec: [10, 5, 8] }), 5);
        expect(rows.map(r => r.value)).toEqual([5, 8, 10]);
    });

    it('a length-follows-input model (audio-to-video) is one greyed row, never fake seconds', () => {
        const rows = durationChoices(spec({ job: 'audio-to-video', inputs: ['audio'], lengthFollowsInput: true }), 6);
        expect(rows).toHaveLength(1);
        expect(rows[0].off).toBe(true);
        expect(rows[0].why).toBeTruthy();
    });

    it('a min..max model offers whole seconds inside the range, never outside it', () => {
        const rows = durationChoices(spec({ minSec: 2, maxSec: 5 }), 3);
        expect(rows.map(r => r.value)).toEqual([2, 3, 4, 5]);
    });

    it('a model that states no length at all gives no rows (the card shows nothing, not a guess)', () => {
        expect(durationChoices(spec({}), 5)).toEqual([]);
    });
});

describe('card back: the resolution picker', () => {
    it('greys the sizes the model cannot make, with why — the model’s own list decides', () => {
        const rows = resolutionChoices(spec({ resolutions: ['720p', '1080p'] }), 'fal-veo', '1080p', false);
        const fourK = rows.find(r => r.value === '4k');
        expect(fourK?.off).toBe(true);
        expect(fourK?.why).toBeTruthy();
        // A size the model CAN make is not greyed.
        expect(rows.find(r => r.value === '720p')?.off).toBeFalsy();
    });

    it('caps the local GPU box’s drafts at 1080p (the VRAM rule the panel uses)', () => {
        const rows = resolutionChoices(spec({ resolutions: ['720p', '1080p', '1440p', '2160p'] }), 'comfyui', '1080p', true);
        // LTX-1: your GPU's rows are REAL pixels (exact W×H, snapped to 32) — never "720p".
        expect(rows.map(r => r.label)).toEqual(['1920×1088', '1280×704']);
        expect(rows.some(r => /p$|4k/i.test(String(r.value)))).toBe(false);
        expect(rows.find(r => r.label === '1280×704')?.value).toBe('1280×704');
    });

    it('shows the film’s own size as the unset row, with NO "Film" word (v1.97, t_ab28eeb4)', () => {
        const rows = resolutionChoices(spec({ resolutions: ['720p', '1080p'] }), 'fal-x', '1080p', false);
        const unset = rows.find(r => r.value === '');
        // Owner 2026-11-13: real pixels only — an engine with no measured size says so (never a bare "1080p").
        expect(unset?.label).toBe('1080p · exact size shown after the first take');
        // NO row anywhere says "Film" — the menu is plain numbers.
        expect(rows.every(r => !/Film/.test(r.label))).toBe(true);
    });

    it('lists the film’s own size ONCE — no duplicate (v1.97, t_ab28eeb4)', () => {
        const rows = resolutionChoices(spec({ resolutions: ['720p', '1080p'] }), 'fal-x', '1080p', false);
        const names = rows.map(r => r.label);
        expect(names.filter(n => n.startsWith('1080p'))).toHaveLength(1);
        // The single 1080p row is the UNSET one (the shot follows the film unless it overrides).
        expect(rows.find(r => r.label.startsWith('1080p'))?.value).toBe('');
    });
});

describe('card back: the project shape picker', () => {
    it('shows the film’s own shape first (unset = follow the film), with NO "Film" word', () => {
        const rows = shapeChoices(null, '16:9', undefined);
        expect(rows[0].value).toBe('');
        expect(rows[0].label).toBe('16:9');
        expect(rows.every(r => !/Film/.test(r.label))).toBe(true);
        expect(rows.some(r => r.value === '16:9')).toBe(false);   // the film's own shape isn't repeated
        expect(rows.some(r => r.value === '9:16')).toBe(true);
    });

    it('greys a shape the model can’t make, with why, and never hides it', () => {
        const rows = shapeChoices(spec({ aspects: ['16:9'] }), '16:9', undefined);
        const tall = rows.find(r => r.value === '9:16');
        expect(tall).toBeDefined();
        expect(tall?.off).toBe(true);
        expect(tall?.why).toBeTruthy();
    });

    it('a shot already pinned to a shape shows that shape among the choices', () => {
        const rows = shapeChoices(null, '16:9', '9:16');
        expect(rows.some(r => r.value === '9:16' && !r.off)).toBe(true);
    });

    it('offers EVERY ratio the model supports — never only the three presets (owner #5)', () => {
        // A model declaring a wide vocabulary must have every one of its ratios as a live row.
        const rows = shapeChoices(spec({ aspects: ['16:9', '4:3', '21:9', '2:3'] }), '16:9', undefined);
        for (const a of ['4:3', '21:9', '2:3']) {
            const row = rows.find(r => r.value === a);
            expect(row, `${a} should be offered`).toBeDefined();
            expect(row?.off).toBeFalsy();
        }
    });

    it('greys a vocabulary ratio the model cannot make instead of hiding it', () => {
        const rows = shapeChoices(spec({ aspects: ['16:9'] }), '16:9', undefined);
        // The whole vocabulary is visible; the ones the model can't make carry `why`.
        for (const a of ['4:3', '2:3', '5:4']) {
            const row = rows.find(r => r.value === a);
            expect(row, `${a} should be listed`).toBeDefined();
            expect(row?.off).toBe(true);
            expect(row?.why).toBeTruthy();
        }
    });
});

describe('card back: the pickers are the map’s own facts (no invented options)', () => {
    it('every model the map lists for a job can be offered a duration row from its spec', () => {
        for (const { spec: s } of modelsForJob(CAPABILITY_MAP, 'text-to-video')) {
            const rows = durationChoices(s, 5);
            // Either the model states a length (rows exist) or it states none (no rows) — never a throw.
            expect(Array.isArray(rows)).toBe(true);
        }
    });
});
