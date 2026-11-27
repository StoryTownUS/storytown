/* ═══════════════════════════════════════════════════════════════
   Assistant Director — switchPersonality (AD-P2, owner approved 2026-11-06)

   ONE action, THREE doors: this tool, the chat header picker and Settings → AD
   all call switchADPersonality (ad-persona-switch.ts), refusals included. The
   tool never pretends: it reports who is on NOW, read back from Settings, or
   the plan's own refusal sentence with the way to Pro (Settings → Plan).
   The switch line in the chat is written by the APP (switchADPersonality),
   never by the AI. Area 'project' = in the always set (every page).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';

/** The words the tool adds to a Pro refusal: where the director can see Pro. */
export const PRO_OFFER_WORDS = 'Offer the director the Plan tab (Settings → Plan) to see Pro; do not switch, and never say you did.';

export const switchPersonality: ADTool = {
    key: 'switchPersonality',
    area: 'project',
    label: 'Switch the AD personality',
    description:
        'Hand the picture to another AD personality, when the director asks for one ("let Margaux look at this"): ' +
        'pyotr, walt, dani, margaux, or plain (no personality). The same switch as the AD header and Settings. ' +
        'The conversation and every notebook stay; the next reply comes from the new personality. ' +
        'Free accounts keep ONE personality: a refusal comes back in plain words; pass it on as it is.',
    classification: 'reversible',
    params: [{
        id: 'id', type: 'enum', options: ['pyotr', 'walt', 'dani', 'margaux', 'plain'], required: true,
        description: 'Who goes on: pyotr, walt, dani, margaux, or plain for no personality.',
    }],
    run: async (args) => {
        const { switchADPersonality } = await import('./ad-persona-switch');
        const r = await switchADPersonality(String(args.id ?? args.name ?? ''));
        if (!r.ok) return { ok: false, message: r.needsPro ? `${r.reason} ${PRO_OFFER_WORDS}` : r.reason, data: { needsPro: r.needsPro } };
        const save = r.saveProblem ? ` ${r.saveProblem}` : '';
        return {
            ok: true,
            message: r.changed
                ? `${r.name} is on now. The app already showed the director "${r.line}", so do not repeat it. From your next reply on you are ${r.name}.${save}`
                : `${r.name} was already on; nothing changed.${save}`,
            data: { on: r.id, name: r.name, changed: r.changed },
        };
    },
};

export const AD_PERSONA_TOOLS: readonly ADTool[] = [switchPersonality];
