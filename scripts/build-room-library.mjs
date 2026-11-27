#!/usr/bin/env node
// One-time copy of the 20 ready rooms + the shelf into the app as typed data (Coverage §23/§24).
//
//   node scripts/build-room-library.mjs ~/StoryTown/internal/room-templates
//
// Reads <dir>/rooms/*.json + <dir>/shelf.json and writes src/lib/coverage/room-library.ts.
// The app never fetches these files: the rooms ship inside the code (no public/ files).
// Run again only when the room data itself changes; review the diff.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = process.argv[2];
if (!dir) { console.error('usage: node scripts/build-room-library.mjs <room-templates dir>'); process.exit(1); }
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'lib', 'coverage', 'room-library.ts');

const shelf = JSON.parse(readFileSync(join(dir, 'shelf.json'), 'utf8'));
const files = readdirSync(join(dir, 'rooms')).filter((f) => f.endsWith('.json')).sort();
const rooms = files.map((f) => {
    const r = JSON.parse(readFileSync(join(dir, 'rooms', f), 'utf8'));
    for (const k of ['id', 'name', 'setting', 'w', 'd', 'keywords', 'walls', 'openings', 'pieces', 'lights']) {
        if (r[k] === undefined) throw new Error(`${f}: missing "${k}"`);
    }
    if (r.northDeg !== undefined && r.northDeg !== 0) throw new Error(`${f}: northDeg must be 0 (North = top)`);
    if (r.units !== undefined && r.units !== 'm') throw new Error(`${f}: units must be metres`);
    // keep only the fields the app reads (northDeg / units / version are checked above)
    return {
        id: r.id, name: r.name, setting: r.setting, w: r.w, d: r.d, keywords: r.keywords,
        walls: { North: r.walls.North, East: r.walls.East, South: r.walls.South, West: r.walls.West },
        openings: r.openings, pieces: r.pieces, lights: r.lights,
    };
});

const j = (v) => JSON.stringify(v);
const lines = [
    '/* ═══════════════════════════════════════════════════════════════',
    '   Coverage §23/§24 — the room library: the 20 ready rooms + the shelf, as typed data.',
    '',
    '   GENERATED ONCE — do not hand-edit. Source: ~/StoryTown/internal/room-templates',
    '   (rooms/*.json + shelf.json, made by Axon). Regenerate with:',
    '       node scripts/build-room-library.mjs ~/StoryTown/internal/room-templates',
    '   Same frame as FloorPlan (types.ts): metres, y DOWN, North = the top of the plan.',
    '   Openings: `at` = metres along that side from its clockwise start (North: from the West',
    '   corner, East: from the North corner, South: from the East corner, West: from the South corner).',
    '   Pieces: x, y = centre; w × d before turning; rot = degrees (90 / 270 swap w and d on the plan).',
    '   ═══════════════════════════════════════════════════════════════ */',
    '',
    "import type { PlanSetting, RoomOpeningKind, RoomSide } from './types';",
    '',
    'export interface LibraryOpening { kind: RoomOpeningKind; side: RoomSide; at: number; w: number; name: string }',
    'export interface LibraryPiece { kind: string; name: string; x: number; y: number; w: number; d: number; rot: number }',
    '/** A light as the room file has it: a spot (x, y), or a side, or an opening it comes through, or none (over the room). */',
    'export interface LibraryLight {',
    '    kind: string; name: string; on: boolean;',
    '    x?: number; y?: number; side?: RoomSide; through?: string; above?: boolean; colour?: string; note?: string;',
    '}',
    'export interface LibraryRoom {',
    '    id: string; name: string; setting: PlanSetting; w: number; d: number;',
    '    /** What in a scene heading points at this room (for the later AI pick; not used to pick here). */',
    '    keywords: readonly string[];',
    '    /** The words for each side. */',
    '    walls: Readonly<Record<RoomSide, string>>;',
    '    openings: readonly LibraryOpening[];',
    '    pieces: readonly LibraryPiece[];',
    '    lights: readonly LibraryLight[];',
    '}',
    'export interface ShelfPiece { w: number; d: number; h: number; shape: string; label: string }',
    'export interface ShelfOpening { w: number; label: string }',
    'export interface ShelfLight { label: string; colour: string; quality: \'hard\' | \'soft\'; via?: string; above?: boolean }',
    '',
    '/** The shelf: every piece / opening / light kind with its real default size and colour. */',
    'export const ROOM_SHELF: {',
    '    readonly pieces: Readonly<Record<string, ShelfPiece>>;',
    '    readonly openings: Readonly<Record<RoomOpeningKind, ShelfOpening>>;',
    '    readonly lights: Readonly<Record<string, ShelfLight>>;',
    '} = {',
    `    pieces: ${j(shelf.pieces)},`,
    `    openings: ${j(shelf.openings)},`,
    `    lights: ${j(shelf.lights)},`,
    '};',
    '',
    `/** The ${rooms.length} ready rooms, in name order of their files. */`,
    'export const ROOM_LIBRARY: readonly LibraryRoom[] = [',
    ...rooms.map((r) => `    ${j(r)},`),
    '];',
    '',
];
writeFileSync(out, lines.join('\n'));
console.log(`wrote ${rooms.length} rooms → ${out}`);
