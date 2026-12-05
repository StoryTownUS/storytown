/* The ingredient-id rules with no store behind them (moved out of shot-ingredients.ts, which still exports them), so the
   pure shot reader (shot-read.ts) uses the same ones. */
import type { ShotRow } from '@/lib/schema';

export const CAST_PREFIX = 'cast:';

/** The ingredient id of one character (Bible id). */
export function castIngredientId(entityId: string): string {
    return `${CAST_PREFIX}${entityId}`;
}

export function isIngredientOn(row: Pick<ShotRow, 'ingredientsOff'> | null | undefined, ingredientId: string): boolean {
    return !(row?.ingredientsOff ?? []).includes(ingredientId);
}
