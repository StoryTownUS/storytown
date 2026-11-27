/* ═══════════════════════════════════════════════════════════════
   Script breakdown (v1.10) — the writer marks what the production needs.

   A mark is attached to EXACT words (line id + character range + the words
   themselves), the same way shots are. It never edits the screenplay.
   If the words it points at are edited away, the mark is "out of step":
   shown and rung on the bell — never silently dropped or moved.

   Categories follow the industry breakdown sheet, trimmed to what StoryTown
   needs now (the owner 2026-10-10). Colours match the app's own palette
   (character orange, prop blue — src/styles/st-design.css) and otherwise the
   industry convention (yellow featured extras, green-ish background, pink
   vehicles/animals, brown sound, wardrobe circled, makeup asterisk).

   Story day: the day in the STORY's timeline a scene happens on ("Day 1",
   "Day -15", "Flashback 1987") — not the order of the movie. Wardrobe and
   makeup continuity are planned from it. Stored per scene-heading line id.
   ═══════════════════════════════════════════════════════════════ */

import type { ScreenplayLine } from '@/lib/screenplay-model';
import { resolveSpans, type ScriptSpan, type ResolvedSpan } from '@/lib/shot-script-link';

export type BreakdownCategory =
    | 'cast'
    | 'featured-extra'
    | 'background'
    | 'prop'
    | 'set-dressing'
    | 'wardrobe'
    | 'makeup'
    | 'vehicle-animal'
    | 'sound';

export interface BreakdownCategoryInfo {
    id: BreakdownCategory;
    label: string;
    /** One line for the menu tooltip. */
    hint: string;
}

/** Menu order. */
export const BREAKDOWN_CATEGORIES: BreakdownCategoryInfo[] = [
    { id: 'cast', label: 'Cast', hint: 'A character, speaking or not' },
    { id: 'featured-extra', label: 'Featured extra', hint: 'No lines, but specific action (the waiter who pours)' },
    { id: 'background', label: 'Background', hint: 'Crowds and atmosphere' },
    { id: 'prop', label: 'Prop', hint: 'Anything an actor touches' },
    { id: 'set-dressing', label: 'Set dressing', hint: 'Fills the frame, nobody handles it' },
    { id: 'wardrobe', label: 'Wardrobe', hint: 'Costume need for this scene (torn jacket, blood on the shirt)' },
    { id: 'makeup', label: 'Makeup / hair', hint: 'Wounds, ageing, tattoos, a special look' },
    { id: 'vehicle-animal', label: 'Vehicle / animal', hint: 'Picture cars and animals on camera' },
    { id: 'sound', label: 'Sound / music', hint: 'Sound that must exist on the day (a song played on camera)' },
];

export const BREAKDOWN_LABEL: Record<BreakdownCategory, string> = Object.fromEntries(
    BREAKDOWN_CATEGORIES.map((c) => [c.id, c.label]),
) as Record<BreakdownCategory, string>;

export function isBreakdownCategory(v: unknown): v is BreakdownCategory {
    return typeof v === 'string' && v in BREAKDOWN_LABEL;
}

export interface BreakdownMark {
    id: string;
    category: BreakdownCategory;
    /** The exact words it is attached to. */
    spans: ScriptSpan[];
    createdAt: number;
}

export interface ResolvedMark {
    mark: BreakdownMark;
    /** Where its words are now; null = the words were edited away (out of step). */
    at: ResolvedSpan[] | null;
}

export function resolveMarks(marks: BreakdownMark[] | undefined, lines: ScreenplayLine[]): ResolvedMark[] {
    return (marks ?? []).map((mark) => ({ mark, at: resolveSpans(mark.spans, lines) }));
}

/** The words a mark covers, as one string ("the orb", "torn jacket"). */
export function markText(mark: BreakdownMark): string {
    return mark.spans.map((s) => s.quote).join(' ').replace(/\s+/g, ' ').trim();
}

/** Same category + same words in the same place = the same mark (no doubles). */
export function sameMark(a: Pick<BreakdownMark, 'category' | 'spans'>, b: Pick<BreakdownMark, 'category' | 'spans'>): boolean {
    if (a.category !== b.category || a.spans.length !== b.spans.length) return false;
    return a.spans.every((s, i) => s.lineId === b.spans[i].lineId && s.start === b.spans[i].start && s.end === b.spans[i].end);
}

/** Per line id: the ranges to paint, for the editor decoration. */
export function marksByLine(resolved: ResolvedMark[]): Map<string, Array<{ start: number; end: number; category: BreakdownCategory; id: string }>> {
    const out = new Map<string, Array<{ start: number; end: number; category: BreakdownCategory; id: string }>>();
    for (const r of resolved) {
        if (!r.at) continue;
        for (const s of r.at) {
            const list = out.get(s.lineId) ?? [];
            list.push({ start: s.start, end: s.end, category: r.mark.category, id: r.mark.id });
            out.set(s.lineId, list);
        }
    }
    return out;
}

export interface SceneBreakdown {
    sceneLineId: string;
    heading: string;
    storyDay?: string;
    items: Partial<Record<BreakdownCategory, string[]>>;
}

/**
 * The breakdown sheet, scene by scene: every marked element, grouped by category,
 * with the scene's story day. Out-of-step marks are left out (they're flagged elsewhere).
 */
export function sceneBreakdowns(
    lines: ScreenplayLine[],
    marks: BreakdownMark[] | undefined,
    storyDays: Record<string, string> | undefined,
): SceneBreakdown[] {
    const sceneOf = new Map<string, number>();
    const scenes: SceneBreakdown[] = [];
    for (const l of lines) {
        if (l.type === 'scene-heading' && l.text.trim()) {
            scenes.push({ sceneLineId: l.id, heading: l.text.trim(), storyDay: storyDays?.[l.id], items: {} });
        }
        if (scenes.length > 0) sceneOf.set(l.id, scenes.length - 1);
    }
    for (const r of resolveMarks(marks, lines)) {
        if (!r.at || r.at.length === 0) continue;
        const si = sceneOf.get(r.at[0].lineId);
        if (si === undefined) continue;
        const text = markText(r.mark);
        const list = scenes[si].items[r.mark.category] ?? [];
        if (!list.some((t) => t.toUpperCase() === text.toUpperCase())) list.push(text);
        scenes[si].items[r.mark.category] = list;
    }
    return scenes;
}

/** Clean a typed story day: trims, keeps the writer's words, caps the length. */
export function cleanStoryDay(input: string): string {
    return input.replace(/\s+/g, ' ').trim().slice(0, 40);
}
