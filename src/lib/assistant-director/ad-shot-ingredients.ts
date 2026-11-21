/* ═══════════════════════════════════════════════════════════════
   Assistant Director — switch a storyboard shot's ingredient (Job 15)
   ───────────────────────────────────────────────────────────────
   `setShotIngredient(shotId, ingredientId, on)` — the SAME function the
   card's Ingredients click calls (src/lib/shot-ingredients.ts: one action,
   two doors). Reversible and free. Off = left out of the next picture
   (cast off = no reference picture sent and not named to the Prompt Composer).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool, ADToolResult } from './ad-types';
import { setShotIngredient, FIXED_INGREDIENTS } from '@/lib/shot-ingredients';

export const setShotIngredientTool: ADTool = {
    key: 'setShotIngredient',
    area: 'storyboard',
    label: 'Switch an ingredient of a shot on or off',
    description:
        "Switch ONE ingredient of a storyboard shot's picture on or off — the same as clicking its name in the card's Ingredients section. " +
        `ingredientId: ${FIXED_INGREDIENTS.join(' | ')} | cast:<Bible character id>. ` +
        'Off = left out of the next picture (a cast member off sends no reference picture and is not named). ' +
        'The Prompt Composer paragraph goes out of date after a switch — run writeShotDescription again before the picture. Reversible and free.',
    classification: 'reversible',
    params: [
        { id: 'shotId', type: 'string', required: true, description: 'The storyboard shot id (from readProject shotIds).' },
        { id: 'ingredientId', type: 'string', required: true, description: `One of ${FIXED_INGREDIENTS.join(', ')}, or cast:<Bible character id>.` },
        { id: 'on', type: 'boolean', required: true, description: 'true = put it in the picture, false = leave it out.' },
    ],
    run: async (args): Promise<ADToolResult> => {
        try {
            const r = setShotIngredient(String(args.shotId ?? ''), String(args.ingredientId ?? ''), args.on === true);
            return { ok: true, message: r.message, data: { ingredientsOff: r.off } };
        } catch (e) {
            return { ok: false, message: e instanceof Error ? e.message : String(e) };
        }
    },
};
