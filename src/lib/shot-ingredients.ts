/* ═══════════════════════════════════════════════════════════════
   Job 15 — a storyboard shot's INGREDIENTS, each switchable on/off.
   ───────────────────────────────────────────────────────────────
   One list of what goes into the picture, by ID (never position):
     cast:<entityId>  a character in frame — their Bible picture is sent and they are named
     background       the 3D-set view crop (sent picture) + the "Behind them" words
     set              the fixed "keep the place exactly as in the background picture" line
     lens             the lens line the Prompt Composer must say ("35mm lens")
     lights           the Coverage light words
     script           the shot's script lines ("The moment") given to the Prompt Composer
   Off = the shot row's `ingredientsOff` holds the id (missing = every ingredient on).
   Props and the "why" line are SHOWN on the card but are not sent with the Composer
   paragraph, so they get no switch (no dead controls).

   ONE action, TWO doors: `setShotIngredient` is what the card's click AND the AD's
   setShotIngredient tool call. The picture step reads the same list:
   shotSentRefs (refs), currentShotFacts (Composer facts) and the render's set line.
   A switch changes the facts → the Composer paragraph goes stale → the picture
   stops loudly until it is rewritten (the c8 rule — kept).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import type { ShotRow } from '@/lib/schema';
import type { PlacementParts } from '@/lib/coverage/placement-words';
import type { ShotFacts } from '@/lib/shot-description/facts';

export const FIXED_INGREDIENTS = ['background', 'set', 'lens', 'lights', 'script'] as const;
export type FixedIngredient = (typeof FIXED_INGREDIENTS)[number];

/** Card names for the fixed ingredients. */
export const INGREDIENT_NAMES: Record<FixedIngredient, string> = {
    background: 'Background',
    set: 'Set',
    lens: 'Lens',
    lights: 'Lights',
    script: 'Script line',
};

const CAST_PREFIX = 'cast:';

/** The ingredient id of one character (Bible id). */
export function castIngredientId(entityId: string): string {
    return `${CAST_PREFIX}${entityId}`;
}

/** Bible id inside a cast ingredient id, or null. */
export function castEntityOf(ingredientId: string): string | null {
    return ingredientId.startsWith(CAST_PREFIX) && ingredientId.length > CAST_PREFIX.length
        ? ingredientId.slice(CAST_PREFIX.length) : null;
}

/** Is this a known ingredient id shape? (cast ids are checked against the Bible by setShotIngredient) */
export function isIngredientId(id: string): boolean {
    return (FIXED_INGREDIENTS as readonly string[]).includes(id) || castEntityOf(id) !== null;
}

type OffRow = Pick<ShotRow, 'ingredientsOff'> | null | undefined;

/** The off set of a shot row (empty = all on). */
export function ingredientsOffOf(row: OffRow): Set<string> {
    return new Set(row?.ingredientsOff ?? []);
}

export function isIngredientOn(row: OffRow, ingredientId: string): boolean {
    return !(row?.ingredientsOff ?? []).includes(ingredientId);
}

/** Pure: the new off list after switching one id. Same list back when nothing changes. */
export function withIngredient(off: readonly string[] | undefined, ingredientId: string, on: boolean): string[] {
    const list = [...(off ?? [])];
    const has = list.includes(ingredientId);
    if (on) return has ? list.filter((x) => x !== ingredientId) : list;
    return has ? list : [...list, ingredientId];
}

export interface IngredientResult { ok: boolean; message: string; off: string[] }

/** Card words for an ingredient id ("Lens", "Maya"). */
export function ingredientName(ingredientId: string, nameOf?: (entityId: string) => string | undefined): string {
    const ent = castEntityOf(ingredientId);
    if (ent) return nameOf?.(ent) ?? ent;
    return INGREDIENT_NAMES[ingredientId as FixedIngredient] ?? ingredientId;
}

/**
 * THE action (card click + AD tool). Switches one ingredient of one shot by id, saves it on the
 * shot row, reads it back. Loud: unknown shot / unknown ingredient / not saved → throws.
 */
export function setShotIngredient(shotId: string, ingredientId: string, on: boolean): IngredientResult {
    const st = useProjectStore.getState();
    const p = st.project;
    const row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row) throw new Error(`That shot isn't on the storyboard (${shotId}).`);
    const id = ingredientId.trim();
    if (!isIngredientId(id)) {
        throw new Error(`"${ingredientId}" is not an ingredient. Use one of: ${FIXED_INGREDIENTS.join(', ')}, or cast:<Bible id>.`);
    }
    const ent = castEntityOf(id);
    const nameOf = (eid: string) => p.bibleEntities.find((e) => e.id === eid)?.name;
    if (ent && !p.bibleEntities.some((e) => e.id === ent && e.type === 'character')) {
        throw new Error(`No Bible character has the id "${ent}".`);
    }
    const next = withIngredient(row.ingredientsOff, id, on);
    st.updateShotRow(shotId, { ingredientsOff: next.length ? next : undefined });
    const saved = useProjectStore.getState().project?.shotRows.find((r) => r.id === shotId);
    if (isIngredientOn(saved, id) !== on) throw new Error(`The switch for ${ingredientName(id, nameOf)} did not save.`);
    const name = ingredientName(id, nameOf);
    return {
        ok: true,
        off: saved?.ingredientsOff ?? [],
        message: on
            ? `${name} is back on for this shot — it goes into the next picture.`
            : `${name} is off for this shot — left out of the next picture${ent ? ' (no reference picture, not named)' : ''}.`,
    };
}

/** Pure: the Coverage people minus the cast switched off (they are not named to the Prompt Composer). */
export function partsWithoutOff(parts: PlacementParts, off: ReadonlySet<string>): PlacementParts {
    if (!off.size) return parts;
    const keep = <T extends { id: string }>(xs: readonly T[]) => xs.filter((x) => !off.has(castIngredientId(x.id)));
    return {
        ...parts,
        foreground: keep(parts.foreground),
        middle: keep(parts.middle),
        background: { ...parts.background, people: keep(parts.background.people) },
    };
}

/** Pure: blank the switched-off fixed ingredients in the Composer facts. */
export function factsWithoutOff(facts: ShotFacts, off: ReadonlySet<string>): ShotFacts {
    if (!off.size) return facts;
    return {
        ...facts,
        ...(off.has('background') ? { behind: '' } : {}),
        ...(off.has('lights') ? { light: '' } : {}),
        ...(off.has('script') ? { moment: '' } : {}),
        ...(off.has('lens') ? { lensMm: 0 } : {}),
    };
}

/** The render's fixed set sentence, or '' when the Set ingredient is off. */
export function setLineFor(row: OffRow, keepSetLine: string): string {
    return isIngredientOn(row, 'set') ? keepSetLine : '';
}
