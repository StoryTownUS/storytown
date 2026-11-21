/**
 * Blocking v2 (b) — lights spread by what they are; the sun / moon / street lamps stand OUTSIDE the room.
 * Owner 2026-10-29: "not all lights direct the light in one direction. some light all around or down … the sun or
 * street lamps need to be placed outside the floor plan." Pure lib (light-library, light-outside, lightWords) +
 * the diagram as static markup.
 */
import { describe, it, expect } from 'vitest';
import type { FloorPlan, RoomLight, RoomOpening } from '@/lib/coverage/types';
import { emptySceneCoverage } from '@/lib/coverage/model';
import type { CameraPose } from '@/lib/coverage';
import {
    LIGHT_LIBRARY, lightPreset, findLightPreset, spreadOfLight, SPREAD_OF_KIND, lightPlacement, clampLightPoint, lightAt,
    lightSpotProblem, windowsLitBy, windowShafts, outsideLightWarning, outsideSideOf, standsOutside, lightWords, OUTSIDE_BAND_M, outsideBandOf,
    LIGHT_KINDS, ROOM_LIBRARY, applyRoom,
} from '@/lib/coverage';
import { lightAfterDrag } from '@/components/coverage/BlockingDiagram';

// a 10 × 8 room; one window on the East wall
const WIN: RoomOpening = { id: 'win-east', kind: 'window', name: 'tall window', side: 'East', at: 4, w: 2 } as RoomOpening;
const ROOM = (openings: RoomOpening[] = [WIN], setting?: 'exterior'): FloorPlan => ({
    id: 'room', setting,
    walls: [
        { id: 'n', name: 'north', a: { x: 0, y: 0 }, b: { x: 10, y: 0 } },
        { id: 'e', name: 'east', a: { x: 10, y: 0 }, b: { x: 10, y: 8 } },
        { id: 's', name: 'south', a: { x: 10, y: 8 }, b: { x: 0, y: 8 } },
        { id: 'w', name: 'west', a: { x: 0, y: 8 }, b: { x: 0, y: 0 } },
    ],
    actors: [], openings,
} as FloorPlan);
const lightOf = (preset: string, x: number, y: number, extra: Partial<RoomLight> = {}): RoomLight => {
    const p = lightPreset(preset);
    return { id: `light-${preset}`, name: p.name, preset, kind: p.kind, warmth: p.warmth, quality: p.quality, x, y, aimDeg: 90, ...(p.above ? { above: true } : {}), ...extra };
};
// camera in the West of the room looking East
const CAM: CameraPose = { x: 1, y: 4, aim: { x: 9, y: 4 } } as CameraPose;

describe('spread: every preset says how it spreads (owner\'s table)', () => {
    it('existing presets keep their ids and get the owner\'s spread', () => {
        const want: Record<string, string> = {
            'noon-sun': 'outside', 'golden-sun': 'outside', overcast: 'outside', 'blue-hour': 'outside', moonlight: 'outside', 'window-sun': 'outside',
            pendant: 'down', fluorescent: 'down', 'street-lamp': 'down',
            'table-lamp': 'around', candle: 'around', firelight: 'around', 'neon-sign': 'around',
            'desk-lamp': 'beam', 'stage-spot': 'beam',
        };
        for (const [id, s] of Object.entries(want)) expect(lightPreset(id).spread, id).toBe(s);
        expect(lightPreset('candle').flicker).toBe(true);
        expect(lightPreset('firelight').flicker).toBe(true);
    });
    it('the new presets are in, each with words, warmth, quality, above and aliases', () => {
        const want: Record<string, [string, boolean?]> = {
            lightning: ['outside', true], 'city-glow': ['outside'], skylight: ['down'],
            'bare-bulb': ['around'], 'floor-lamp': ['around'], chandelier: ['down'], downlights: ['down'], 'pool-table-lamp': ['down'],
            lantern: ['around', true], 'string-lights': ['around'], 'tv-glow': ['beam', true], 'screen-glow': ['beam'], 'fridge-light': ['beam'],
            flashlight: ['beam'], 'car-headlights': ['beam'], 'police-lights': ['around', true], 'projector-beam': ['beam'],
        };
        for (const [id, [s, f]] of Object.entries(want)) {
            const p = lightPreset(id);
            expect(p.spread, id).toBe(s);
            expect(!!p.flicker, id).toBe(!!f);
            expect(p.words.length, id).toBeGreaterThan(3);
            expect(p.aliases.length, id).toBeGreaterThan(0);
        }
        expect(lightPreset('lightning').words).toBe('a cold flash of lightning');
        expect(lightPreset('city-glow').words).toBe('the dim orange glow of the city at night');
        expect(lightPreset('tv-glow').words).toBe('the flickering blue glow of a television');
        expect(lightPreset('skylight').indoorsOnly).toBe(true);
    });
    it('no alias (or name) is in two presets', () => {
        const seen = new Map<string, string>();
        for (const p of LIGHT_LIBRARY) {
            for (const a of new Set([p.name.toLowerCase(), ...p.aliases.map((x) => x.toLowerCase())])) {
                expect(seen.get(a), `"${a}" is in ${seen.get(a)} and ${p.id}`).toBeUndefined();
                seen.set(a, p.id);
            }
        }
    });
    it('the split-out lights are found by their words', () => {
        expect(findLightPreset('a floor lamp').id).toBe('floor-lamp');
        expect(findLightPreset('the chandelier').id).toBe('chandelier');
        expect(findLightPreset('table lamp').id).toBe('table-lamp');
        expect(findLightPreset('fairy lights').id).toBe('string-lights');
        expect(findLightPreset('headlights').id).toBe('car-headlights');
        expect(findLightPreset('the TV').id).toBe('tv-glow');
    });
    it('a light with no preset spreads by its kind; no kind = a beam (old saves keep their aim)', () => {
        for (const k of LIGHT_KINDS) expect(['around', 'down', 'beam', 'outside'], k).toContain(SPREAD_OF_KIND[k]);
        // every ready room's starting lights get a spread
        for (const room of ROOM_LIBRARY) {
            for (const l of applyRoom(emptySceneCoverage('scene-x'), room.id).floorPlan.lights ?? []) {
                expect(['around', 'down', 'beam', 'outside'], `${room.id}/${l.id}`).toContain(spreadOfLight(l));
                if (l.kind === 'sun' || l.kind === 'moon') expect(spreadOfLight(l)).toBe('outside');
            }
        }
        expect(SPREAD_OF_KIND.sun).toBe('outside');
        expect(SPREAD_OF_KIND.moon).toBe('outside');
        expect(SPREAD_OF_KIND.pendant).toBe('down');
        expect(SPREAD_OF_KIND.streetlight).toBe('down');
        expect(SPREAD_OF_KIND['stage-light']).toBe('down');
        expect(SPREAD_OF_KIND.lamp).toBe('around');
        expect(SPREAD_OF_KIND.tv).toBe('beam');
        expect(spreadOfLight({ kind: 'fire' })).toBe('around');
        expect(spreadOfLight({})).toBe('beam');
    });
});

describe('outside: the ring, the band, the room', () => {
    const plan = ROOM();
    it('ONE rule decides who stands where', () => {
        expect(lightPlacement({ preset: 'noon-sun' })).toBe('ring');
        expect(lightPlacement({ preset: 'lightning' })).toBe('ring');
        expect(lightPlacement({ preset: 'street-lamp' })).toBe('band');
        expect(lightPlacement({ preset: 'car-headlights' })).toBe('band');
        expect(lightPlacement({ preset: 'police-lights' })).toBe('band');
        expect(lightPlacement({ preset: 'city-glow' })).toBe('band');
        expect(lightPlacement({ preset: 'skylight' })).toBe('inside');
        expect(lightPlacement({ preset: 'table-lamp' })).toBe('inside');
        expect(lightPlacement({ kind: 'sun' })).toBe('ring');
        expect(lightPlacement({ kind: 'streetlight' })).toBe('band');
    });
    it('a sun dragged anywhere slides round the ring outside the walls, and aims at the middle', () => {
        const sun = lightOf('golden-sun', 11.5, 4);
        const moved = lightAt(plan, sun, { x: 5, y: 2 });          // dragged inside, toward the North
        expect(moved).toMatchObject({ x: 5, y: -0.32 });            // on the ring, North side (t_0f8c7b74: slim ring = 0.64 m, sun on its middle)
        expect(standsOutside(plan, moved)).toBe(true);
        expect(outsideSideOf(plan, moved)).toBe('North');
        expect(moved.aimDeg).toBe(90);                              // straight at the middle (down the plan)
        expect(clampLightPoint(plan, sun, { x: 40, y: 4 })).toEqual({ x: 10.32, y: 4 });
        expect(outsideBandOf(plan)).toBe(0.64);                      // 8% of the 8 m short side
    });
    it('band lamps may stand out in the band (or inside); never past it', () => {
        const st = lightOf('street-lamp', 5, 4);
        expect(clampLightPoint(plan, st, { x: -0.5, y: 4 })).toEqual({ x: -0.5, y: 4 });
        expect(clampLightPoint(plan, st, { x: -20, y: 4 })).toEqual({ x: -outsideBandOf(plan), y: 4 });
        expect(clampLightPoint(plan, st, { x: 5, y: 4 })).toEqual({ x: 5, y: 4 });
    });
    it('every other lamp clamps inside; the AD asking for it outside is a loud error', () => {
        const lamp = lightOf('table-lamp', 5, 4);
        expect(clampLightPoint(plan, lamp, { x: -2, y: 4 })).toEqual({ x: 0, y: 4 });
        expect(() => lightAt(plan, lamp, { x: -2, y: 4 }, { loud: true })).toThrow(/can't go outside the room/);
        expect(lightSpotProblem(plan, { ...lamp, x: -2 })).toMatch(/can't go outside/);
        expect(lightSpotProblem(plan, lightOf('street-lamp', -2, 4))).toBeNull();
        expect(lightSpotProblem(plan, lightOf('street-lamp', -9, 4))).toMatch(/too far out/);
    });
});

describe('indoors: an outside light reaches the room only through windows on its side', () => {
    it('the East window: the sun on the East side lights it — shafts long when low, short when high', () => {
        const plan = ROOM();
        const low = lightOf('golden-sun', 11.5, 4), high = lightOf('noon-sun', 11.5, 4);
        expect(windowsLitBy(plan, low).map((o) => o.id)).toEqual(['win-east']);
        const [sLow] = windowShafts(plan, low), [sHigh] = windowShafts(plan, high);
        expect(sLow.windowId).toBe('win-east');
        const depth = (s: typeof sLow) => 10 - Math.min(...s.points.map((p) => p.x));
        expect(depth(sLow)).toBeCloseTo(4);
        expect(depth(sHigh)).toBeCloseTo(1.5);
        expect(outsideLightWarning(plan, low)).toBeNull();
    });
    it('a side with no window: no shaft, a warning for the Bell, and the words say NOTHING about it', () => {
        const plan = ROOM();
        const west = lightOf('golden-sun', -1.5, 4);
        expect(windowsLitBy(plan, west)).toEqual([]);
        expect(windowShafts(plan, west)).toEqual([]);
        expect(outsideLightWarning(plan, west)).toMatch(/West side.*no window/);
        expect(lightWords(west, CAM, { plan })).toBe('');
    });
    it('the words: through the window on its side (the camera faces it: from behind), long low shadows', () => {
        const plan = ROOM();
        expect(lightWords(lightOf('golden-sun', 11.5, 4), CAM, { plan }))
            .toBe('low warm golden sunlight comes through the tall window on the East side, from behind, long low shadows');
        expect(lightWords(lightOf('noon-sun', 11.5, 4), CAM, { plan }))
            .toBe('harsh noon sunlight comes through the tall window on the East side, from above, short hard shadows');
    });
    it('outdoors there are no walls to pass: no warning, no shafts', () => {
        const plan = ROOM([], 'exterior');
        const sun = lightOf('golden-sun', -1.5, 4);
        expect(outsideLightWarning(plan, sun)).toBeNull();
        expect(windowShafts(plan, sun)).toEqual([]);
        expect(lightWords(sun, CAM, { plan })).toContain('low warm golden sunlight');
    });
});

describe('words by spread: around and down ignore the aim; only a beam points', () => {
    const plan = { ...ROOM(), pieces: [{ id: 'table', name: 'dining table', x: 5, y: 4, w: 2, d: 1 }] } as FloorPlan;
    it('around: glows, lighting everything around it — the same whatever its aim', () => {
        const a = lightWords(lightOf('table-lamp', 6.2, 4, { aimDeg: 0 }), CAM, { plan });
        const b = lightWords(lightOf('table-lamp', 6.2, 4, { aimDeg: 200 }), CAM, { plan });
        expect(a).toBe(b);
        expect(a).toMatch(/glows .*the dining table, lighting everything around it/);
    });
    it('down: hangs above the table, a pool of light falls on it — the same whatever its aim', () => {
        const a = lightWords(lightOf('pendant', 5, 4, { aimDeg: 0 }), CAM, { plan });
        expect(a).toBe(lightWords(lightOf('pendant', 5, 4, { aimDeg: 123 }), CAM, { plan }));
        expect(a).toContain('above the dining table');
        expect(a).toContain('a pool of light falls on it');
    });
    it('beam: points at who it is aimed at', () => {
        const w = lightWords(lightOf('desk-lamp', 2, 4, { aimDeg: 0 }), CAM, { plan, people: [{ name: 'Elena', x: 4, y: 4 }] });
        expect(w).toBe('a warm hard desk lamp beam points at Elena');
    });
    it('flicker shows in the words', () => {
        expect(lightWords(lightOf('lantern', 6.2, 4), CAM, { plan })).toMatch(/^a flickering warm soft lantern|^a warm soft flickering lantern/);
    });
});

describe('the diagram drag: only a beam turns; the sun slides round the ring', () => {
    it('lightAfterDrag', () => {
        const plan = ROOM();
        expect(lightAfterDrag(lightOf('table-lamp', 5, 4), 'lightAim', { x: 8, y: 4 }, plan)).toBeNull();
        expect(lightAfterDrag(lightOf('desk-lamp', 5, 4), 'lightAim', { x: 8, y: 4 }, plan)!.aimDeg).toBe(0);
        const sun = lightAfterDrag(lightOf('moonlight', 11.5, 4), 'light', { x: 5, y: 7 }, plan)!;
        expect(sun).toMatchObject({ x: 5, y: 8.32, aimDeg: 270 });
    });
});
