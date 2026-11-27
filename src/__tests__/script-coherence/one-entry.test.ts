/* LOCK (owner 2026-11-16): "One entry per character / prop / location". a tester's script had two headings that differ
   ONLY by the apostrophe (AMANDA’S vs AMANDA'S) → two location cards, two places. There were 3+ separate name cleaners
   and `auto-${name.toLowerCase()…}` ids built in 7 places. Now ONE rule (lib/entity-name-key.ts) and every door that
   creates or matches an entry / a heading uses it. Old saved ids stay valid (matched by name key, never rebuilt). */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Hoisted: some modules read localStorage while they load (before a plain top-level assignment would run).
vi.hoisted(() => {
    const mem = new Map<string, string>();
    (globalThis as any).localStorage = {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => { mem.set(k, String(v)); },
        removeItem: (k: string) => { mem.delete(k); },
        clear: () => mem.clear(),
        key: (i: number) => Array.from(mem.keys())[i] ?? null,
        get length() { return mem.size; },
    };
});
vi.mock('@/lib/repository', () => ({
    getRepository: () => ({
        saveProject: async () => {}, loadProject: async () => null, listProjectIds: async () => [], listProjects: async () => [],
        deleteProject: async () => {}, saveRestorePoint: async () => {}, listRestorePoints: async () => [],
        deleteRestorePoint: async () => {}, loadRestorePoint: async () => null,
    }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/coverage' }));

import { entityNameKey, entityAutoId, findEntryByName, foldNameChars } from '@/lib/entity-name-key';
import { headingKey } from '@/lib/script-scene-order';
import { normHeading } from '@/lib/shot-script-link';
import { plainPlaceName } from '@/lib/coverage/scene-location';
import { extractEntities } from '@/lib/entity-extractor';
import * as bibleActions from '@/lib/bible-actions';
import { executeADTool } from '@/lib/assistant-director/ad-executor';
import { useProjectStore } from '@/stores/project-store';
import { importOnShelf, fixture } from './shelf';

const SRC = join(__dirname, '..', '..');
const entries = () => useProjectStore.getState().project!.bibleEntities;

beforeEach(() => { useProjectStore.getState().newProject('one entry'); });

describe('the ONE name rule', () => {
    it('every spelling of a place is one key: ’ vs \', caps, "the", INT./EXT., time of day, dashes, spaces', () => {
        const k = entityNameKey('location', "Amanda's Living Room");
        for (const v of ['INT. AMANDA’S LIVING ROOM - DAY', "INT. AMANDA'S LIVING ROOM - DAY", 'EXT. Amanda‘s  living room — NIGHT',
            'amanda`s living room', 'The Amanda’s Living Room', "INT. AMANDA'S LIVING ROOM – MOMENTS LATER"]) {
            expect(entityNameKey('location', v), v).toBe(k);
        }
        expect(entityNameKey('location', 'INT. KITCHEN - DAY')).not.toBe(entityNameKey('location', 'INT. LIVING ROOM - DAY'));
    });
    it('every spelling of a person is one key: (V.O.), (O.S.), (CONT\'D) with either apostrophe, caps, spaces', () => {
        for (const v of ['MARIA (V.O.)', 'Maria', "MARIA (CONT'D)", 'MARIA (CONT’D)', ' maria  (O.S.)']) expect(entityNameKey('character', v), v).toBe('maria');
        expect(entityNameKey('character', 'O’BRIEN')).toBe(entityNameKey('character', "O'BRIEN"));
    });
    it('props: "the" and apostrophes fold; the auto id comes from the key', () => {
        expect(entityNameKey('object', 'The Wedding Photo')).toBe(entityNameKey('object', 'wedding photo'));
        expect(entityAutoId('location', 'INT. AMANDA’S LIVING ROOM - DAY')).toBe("auto-amanda's-living-room");
        expect(entityAutoId('character', 'MARIA (V.O.)')).toBe('auto-maria');
    });
    it('T3 headingKey / normHeading / plainPlaceName fold the apostrophe too (every heading match follows)', () => {
        expect(headingKey('INT. AMANDA’S LIVING ROOM - DAY')).toBe(headingKey("int. amanda's living room – day"));
        expect(normHeading('INT. AMANDA’S LIVING ROOM - DAY')).toBe(normHeading("INT. AMANDA'S LIVING ROOM - DAY"));
        expect(plainPlaceName('INT. AMANDA’S LIVING ROOM - DAY')).toBe(plainPlaceName("Amanda's Living Room"));
        expect(foldNameChars('a’b—c')).toBe("a'b-c");
    });
    it('T2 the rule-based extractor makes ONE location for both headings and one person for MARIA / MARIA (V.O.)', () => {
        const L = (type: string, text: string, i: number) => ({ id: `l${i}`, type, text }) as never;
        const ex = extractEntities([
            L('scene-heading', 'INT. MARIA’S KITCHEN - NIGHT', 0), L('character', 'MARIA', 1), L('dialogue', 'Hi.', 2),
            L('scene-heading', "INT. MARIA'S KITCHEN - NIGHT", 3), L('character', 'MARIA (V.O.)', 4), L('dialogue', 'Bye.', 5),
        ]);
        expect(ex.locations).toHaveLength(1);
        expect(ex.characters.map((c) => c.name)).toEqual(['MARIA']);
    });
});

describe('every door that creates an entry → one entry', () => {
    it('the store itself (every door lands in addBibleEntity): a second spelling returns the entry already there', () => {
        const a = useProjectStore.getState().addBibleEntity('location', 'Amanda’s Living Room');
        const b = useProjectStore.getState().addBibleEntity('location', "AMANDA'S LIVING ROOM");
        expect(b.id).toBe(a.id);
        expect(entries().filter((e) => e.type === 'location')).toHaveLength(1);
        // a blank "New Character" is a placeholder, not a name — two may exist
        useProjectStore.getState().addBibleEntity('character', 'New Character');
        useProjectStore.getState().addBibleEntity('character', 'New Character');
        expect(entries().filter((e) => e.name === 'New Character')).toHaveLength(2);
    });
    it('createEntry (AD, look book, import): the twin\'s new words JOIN the one entry, never replace them', () => {
        const a = bibleActions.createEntry('character', 'Maria', { look: 'Red coat.' });
        const b = bibleActions.createEntry('character', 'MARIA (V.O.)', { look: 'Smudged lipstick.' });
        expect(b.id).toBe(a.id);
        expect(entries()).toHaveLength(1);
        expect(bibleActions.entryWords(b).look).toMatch(/Red coat\.[\s\S]*Smudged lipstick\./);
    });
    it('the old add* doors (Bible page, import merge, legacy sync) with another auto id → still one', () => {
        bibleActions.addLocation({ id: 'auto-maria’s-kitchen', name: 'Maria’s Kitchen', environment: 'interior', timeOfDay: 'night', keyFeatures: [], angles: [], shotIds: [] } as never);
        bibleActions.addLocation({ id: "auto-maria's-kitchen", name: "Maria's Kitchen", environment: 'interior', timeOfDay: 'night', keyFeatures: [], angles: [], shotIds: [] } as never);
        expect(entries().map((e) => e.id)).toEqual(['auto-maria’s-kitchen']);
    });
    it('the AD\'s addBibleCards: a card named in another spelling fills the one entry', async () => {
        bibleActions.createEntry('location', 'Maria’s Kitchen');
        const out = await executeADTool({ tool: 'addBibleCards', args: { cards: { locations: [{ name: "MARIA'S KITCHEN", description: 'Warm light.' }] } } }, { approved: true });
        expect(out.status, JSON.stringify(out)).toBe('done');
        expect(entries().filter((e) => e.type === 'location')).toHaveLength(1);
    });
    it('T6 a saved project with the OLD curly id: re-import keeps that id; shots + scenes link to it, no twin', async () => {
        useProjectStore.getState().addBibleEntity('location', 'Maria’s Kitchen', '', { id: 'auto-maria’s-kitchen' });
        useProjectStore.getState().addBibleEntity('character', 'Maria', '', { id: 'auto-maria' });
        const r = await importOnShelf(fixture('standin-quarter.fountain'), 'standin.fountain', { fresh: false });
        expect(r.bibleEntities.filter((e) => e.type === 'location').map((e) => e.id)).toEqual(['auto-maria’s-kitchen']);
        for (const s of r.shotRows) expect(s.locationId).toBe('auto-maria’s-kitchen');
        expect(r.scenes.every((s) => s.characterIds.includes('auto-maria'))).toBe(true);
        expect(findEntryByName(r.bibleEntities, 'location', "INT. MARIA'S KITCHEN - NIGHT")?.id).toBe('auto-maria’s-kitchen');
    });
});

describe('T1/T2 no door cleans names on its own', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== '__tests__' && f !== 'vendor') walk(p); } else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    walk(SRC);
    it('no `auto-${name.toLowerCase()…}` id is built outside entity-name-key.ts', () => {
        const bad = files.filter((f) => /`auto-\$\{[^`]*toLowerCase\(\)/.test(readFileSync(f, 'utf8'))).map((f) => f.replace(SRC, 'src'));
        expect(bad).toEqual([]);
    });
    it('entity-extractor\'s cue cleaner is a thin wrapper over the one rule (no regex of its own)', () => {
        const src = readFileSync(join(SRC, 'lib/entity-extractor.ts'), 'utf8');
        expect(src).toMatch(/function normalizeCharName\(raw: string\): string \{\s*return normalizeCharacterName\(foldNameChars\(raw\)\);\s*\}/);
    });
    it('headingKey folds through the one rule', () => {
        expect(readFileSync(join(SRC, 'lib/script-scene-order.ts'), 'utf8')).toMatch(/foldNameChars\(heading/);
    });
});
