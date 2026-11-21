/* ═══════════════════════════════════════════════════════════════
   Character breakdown (v1.12) — a character "at a glance", the way a
   production breakdown sees them. Counted from the screenplay RECORD and
   the writer's own breakdown marks/story days. Nothing guessed.

   - scenes the character is in (speaks, or is named in the action)
   - lines spoken (dialogue under their cue)
   - cast number (#1 = most scenes, then most lines, then first seen)
   - story days across their scenes ("Day 1 → Day 3")
   - Wardrobe / Makeup marks that belong to them, per scene

   Scene indexes match segmentIntoScenes() (what the Bible's continuity
   strip uses for its columns: sc1, sc2, …).
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { segmentIntoScenes } from '@/lib/screenplay-model';
import type { ResolvedMark } from '@/lib/script-breakdown';
import { markText } from '@/lib/script-breakdown';

/** "NOUS (V.O.)" / "Nous (CONT'D)" → "NOUS" */
export function cueName(text: string): string {
    return text.replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
}

function escapeRe(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-word, case-insensitive mention ("Hermes's" counts, "Hermesian" doesn't). */
export function mentions(text: string, name: string): boolean {
    const n = name.trim();
    if (!n) return false;
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(n)}(?=$|[^\\p{L}\\p{N}])`, 'iu').test(text);
}

interface Walked {
    /** scene index per line (same numbering as segmentIntoScenes) */
    sceneOf: number[];
    /** the speaking character (cue) a dialogue/parenthetical line belongs to */
    speakerOf: (string | null)[];
    /** scene-heading line id per scene index (undefined for an untitled opening) */
    headingIdOf: (string | undefined)[];
}

/** Scenes are numbered EXACTLY like the Bible's strip columns: segmentIntoScenes()
 *  (a heading without INT./EXT. — "MONTAGE…", "WITHIN THE PORTAL" — folds into the next
 *  real scene, and lines after the last real scene join it). */
function walk(lines: ScreenplayLine[]): Walked {
    const segs = segmentIntoScenes(lines);
    const sceneById = new Map<string, number>();
    const headingIdOf: (string | undefined)[] = [];
    segs.forEach((sg, si) => {
        for (const l of sg.lines) if (l.id) sceneById.set(l.id, si);
        const h = sg.lines.find((l) => l.type === 'scene-heading');
        headingIdOf[si] = h?.id;
    });
    // Lines the splitter dropped (non-real heading lines) belong to the next real scene.
    const sceneOf: number[] = new Array(lines.length);
    let next = Math.max(0, segs.length - 1); // a stray heading after the last real scene joins it
    for (let i = lines.length - 1; i >= 0; i--) {
        const s = sceneById.get(lines[i].id);
        if (s !== undefined) next = s;
        sceneOf[i] = s ?? next;
    }
    const speakerOf: (string | null)[] = [];
    let speaker: string | null = null;
    for (const l of lines) {
        if (l.type === 'character') speaker = cueName(l.text);
        else if (l.type !== 'dialogue' && l.type !== 'parenthetical') speaker = null;
        speakerOf.push(l.type === 'dialogue' || l.type === 'parenthetical' ? speaker : null);
    }
    return { sceneOf, speakerOf, headingIdOf };
}

export interface CharacterPresence {
    /** scene indexes (ascending) the character is in */
    sceneIdx: number[];
    /** dialogue lines they speak */
    lineCount: number;
    firstSceneIdx?: number;
}

export function characterPresence(lines: ScreenplayLine[], name: string): CharacterPresence {
    const target = cueName(name);
    const { sceneOf, speakerOf } = walk(lines);
    const scenes = new Set<number>();
    let lineCount = 0;
    lines.forEach((l, i) => {
        if (l.type === 'character' && cueName(l.text) === target) scenes.add(sceneOf[i]);
        else if (l.type === 'dialogue' && speakerOf[i] === target) { lineCount++; scenes.add(sceneOf[i]); }
        else if (l.type !== 'scene-heading' && l.type !== 'character' && mentions(l.text, name)) scenes.add(sceneOf[i]);
    });
    const sceneIdx = [...scenes].sort((a, b) => a - b);
    return { sceneIdx, lineCount, firstSceneIdx: sceneIdx[0] };
}

/** Cast numbers: #1 = most scenes, then most lines, then first seen. Keyed by upper-case name. */
export function castNumbers(lines: ScreenplayLine[], names: string[]): Map<string, number> {
    const rows = names
        .filter((n) => n.trim())
        .map((n) => ({ key: cueName(n), p: characterPresence(lines, n) }))
        .filter((r) => r.p.sceneIdx.length > 0);
    rows.sort((a, b) =>
        b.p.sceneIdx.length - a.p.sceneIdx.length
        || b.p.lineCount - a.p.lineCount
        || (a.p.firstSceneIdx ?? 1e9) - (b.p.firstSceneIdx ?? 1e9),
    );
    return new Map(rows.map((r, i) => [r.key, i + 1]));
}

/** Story day per scene index (from the scene heading's story-day tag). */
export function storyDayPerScene(lines: ScreenplayLine[], storyDays: Record<string, string> | undefined): (string | undefined)[] {
    const { headingIdOf } = walk(lines);
    return headingIdOf.map((id) => (id ? storyDays?.[id] : undefined));
}

/** The distinct story days across the given scenes, in film order. */
export function storyDaysAcross(perScene: (string | undefined)[], sceneIdx: number[]): string[] {
    const out: string[] = [];
    for (const i of sceneIdx) {
        const d = perScene[i];
        if (d && !out.includes(d)) out.push(d);
    }
    return out;
}

export interface SceneDeptMarks { wardrobe: string[]; makeup: string[] }

/**
 * Wardrobe and Makeup marks that belong to this character, per scene index.
 * A mark belongs to them when its line names them, or it sits in their dialogue.
 * (A mark on a line naming nobody is not assigned to anyone — never guessed.)
 */
export function deptMarksByScene(
    lines: ScreenplayLine[],
    resolved: ResolvedMark[],
    name: string,
): Map<number, SceneDeptMarks> {
    const target = cueName(name);
    const { sceneOf, speakerOf } = walk(lines);
    const indexOf = new Map(lines.map((l, i) => [l.id, i]));
    const out = new Map<number, SceneDeptMarks>();
    for (const r of resolved) {
        const cat = r.mark.category;
        if (!r.at || r.at.length === 0 || (cat !== 'wardrobe' && cat !== 'makeup')) continue;
        const li = indexOf.get(r.at[0].lineId);
        if (li === undefined) continue;
        const line = lines[li];
        const theirs = mentions(line.text, name) || speakerOf[li] === target;
        if (!theirs) continue;
        const s = sceneOf[li];
        const bucket = out.get(s) ?? { wardrobe: [], makeup: [] };
        const text = markText(r.mark);
        const list = cat === 'wardrobe' ? bucket.wardrobe : bucket.makeup;
        if (!list.some((t) => t.toUpperCase() === text.toUpperCase())) list.push(text);
        out.set(s, bucket);
    }
    return out;
}

/** The scene index (strip column) of every line — same numbering as segmentIntoScenes(). */
export function sceneIndexPerLine(lines: ScreenplayLine[]): number[] {
    return walk(lines).sceneOf;
}
