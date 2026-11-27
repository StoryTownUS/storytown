/* AD-T1 (2026-11-04): every AD tool names a department (`area`), and the departments list
   (AD_AREAS) is complete. DATA ONLY — the pin at the bottom proves the tool catalog the
   model reads (`describeADTools()`) is byte-identical to main before the tags went in. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { AD_TOOLS, describeADTools } from '@/lib/assistant-director/ad-tools';
import { AD_AREAS, AD_PAGES, getADArea } from '@/lib/assistant-director/ad-areas';

describe('AD tool departments (areas)', () => {
    it('every tool key is unique', () => {
        const seen = new Map<string, number>();
        for (const t of AD_TOOLS) seen.set(t.key, (seen.get(t.key) ?? 0) + 1);
        const twice = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
        expect(twice).toEqual([]);
    });

    it('every tool names a department that exists in AD_AREAS', () => {
        const bad = AD_TOOLS.filter((t) => !t.area || !getADArea(t.area)).map((t) => `${t.key}:${String(t.area)}`);
        expect(bad).toEqual([]);
    });

    it('department ids are unique', () => {
        const ids = AD_AREAS.map((a) => a.id);
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('every department has a label, one plain sentence, at least one live page and at least one tool', () => {
        for (const a of AD_AREAS) {
            expect(a.label.trim(), a.id).not.toBe('');
            expect(a.description.trim(), a.id).not.toBe('');
            expect(a.description.trim().endsWith('.'), `${a.id}: description is one sentence`).toBe(true);
            expect(a.description.trim().slice(0, -1), `${a.id}: ONE sentence`).not.toMatch(/\.\s/);
            expect(a.pages.length, `${a.id}: pages`).toBeGreaterThan(0);
            for (const p of a.pages) expect(AD_PAGES, `${a.id}: page ${p}`).toContain(p);
            expect(AD_TOOLS.filter((t) => t.area === a.id).length, `${a.id}: tools`).toBeGreaterThan(0);
        }
    });

    it('every live page has at least one department (the project one works everywhere)', () => {
        for (const p of AD_PAGES) expect(AD_AREAS.some((a) => a.pages.includes(p)), p).toBe(true);
        expect(getADArea('project')?.pages).toEqual(AD_PAGES);
    });

    it('the tool catalog the model reads is byte-identical to main (the tags changed nothing it sees)', () => {
        // Snapshot taken from main (a6dd8ac5) BEFORE any area tag went in. If you change a tool's
        // key/description/params ON PURPOSE, regenerate this file in the same commit and say so.
        const before = readFileSync(new URL('./fixtures/ad-describe-tools.main-2026-11-04.txt', import.meta.url), 'utf8');
        const now = describeADTools();
        expect(now.length).toBe(before.length);
        expect(now === before).toBe(true);
    });
});
