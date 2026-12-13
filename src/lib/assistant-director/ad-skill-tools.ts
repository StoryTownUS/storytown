/* ═══════════════════════════════════════════════════════════════
   Assistant Director — openSkill (AD-K1)
   Reads one craft playbook (ad-skills.ts) into the AD's context: which tool
   for which job and how to word the request. Read-only text: no app button
   behind it (nothing changes), so LOOK_ONLY. Department 'project' = in the
   catalog on every page. Last in the registry (cache order).
   ═══════════════════════════════════════════════════════════════ */

import type { ADTool } from './ad-types';
import { getADSkill, openSkillText, skillNames } from './ad-skills';
import { openMakerGuide } from './ad-maker-guides';

export const openSkill: ADTool = {
    key: 'openSkill',
    area: 'project',
    label: 'Read a craft playbook',
    description:
        'Read one of the Skills pages listed in your house rules (which tool for which job, how to word the request, ' +
        'the model list). Call it when a request matches a skill, before choosing a tool. Before writing or improving a ' +
        "prompt for a model, call it with that model's name (e.g. \"Kling 4.0\") — it opens the maker's own prompt guide. " +
        'Free and changes nothing.',
    classification: 'reversible',
    params: [{ id: 'name', type: 'string', required: true, description: `The skill name: ${skillNames().join(', ')} — or a model's name for its maker's prompt guide.` }],
    run: async (args) => {
        // maker-guides (owner 2026-12-10): not a skill page → a maker guide page or a model's name (lazy-loaded text).
        const guide = getADSkill(String(args?.name ?? '').trim().toLowerCase()) ? undefined : await openMakerGuide(args?.name);
        if (guide && !guide.ok) return { ok: false, message: guide.message, errorKind: 'unsupported' };
        if (guide) return { ok: true, message: `Read ${guide.name} — the maker's own prompt guide.`, data: { skill: guide.name, text: guide.text } };
        const r = openSkillText(args?.name);
        if (!r.ok) return { ok: false, message: r.message, errorKind: 'bad-params' };
        // Short step line for the director; the page rides in data.text (studioNote sends it as plain text and never
        // cuts openSkill — every page ≤ SKILL_PAGE_LIMIT, ad-skill-attach.ts; the longest today is video ~10.9k).
        const withList = r.text.includes('# Model list') && r.name !== 'model-list' ? ' (with the model list)' : '';
        return { ok: true, message: `Read the ${r.name} playbook${withList}.`, data: { skill: r.name, text: r.text } };
    },
};

export const AD_SKILL_TOOLS: readonly ADTool[] = [openSkill];
