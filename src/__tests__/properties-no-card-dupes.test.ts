/* ═══════════════════════════════════════════════════════════════
   ONE COMPONENT, TWO DOORS — the card and Properties never draw their own copy of a field.

   History: t_91af2849 (2026-10-24) removed model / length / aspect / resolution from the panel because "a field with
   two doors can silently disagree with itself". Owner GO 2026-11-13 brought them BACK to the top of the Inputs tab —
   but as the SAME components the card draws (ModelMenu / DurationPicker / AspectPicker / ResolutionPicker, exported
   by SegmentSettings.tsx), so the two doors share one component and one store value and cannot disagree.

   These tests read the source as TEXT and pin that no second copy appears (a private list, a private setter).
   STILL card-only: the prompt (card back). Keyframes stay an INPUT list (t_e40a799e), never a read-out row.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const PANEL = readFileSync(resolve(__dirname, '../components/vpb/SegmentSettings.tsx'), 'utf8');
const CARD = readFileSync(resolve(__dirname, '../components/vpb/SegmentCard.tsx'), 'utf8');

/** The Direction tab body — from its pane div to the Advanced tab, so pins are scoped. */
const directionTab = (() => {
    const from = PANEL.indexOf("tab === 'Direction'");
    const to = PANEL.indexOf("tab === 'Advanced'", from);
    return PANEL.slice(from, to > from ? to : undefined);
})();

describe('Card and Properties share ONE component per field (owner GO 2026-11-13, supersedes t_91af2849)', () => {
    it('the words live ONCE: the box at the top of the panel (owner GO 2026-11-14) — no tab copy, no card-back textarea', () => {
        expect(directionTab).not.toContain('segset-prompt-');
        expect(directionTab).not.toMatch(/<Sect title=\{[^}]*'Script'[^}]*\}/);
        expect(PANEL).toContain('<ShotPromptBox seg={seg}');
        expect(CARD).not.toContain('<textarea');
    });

    it('the four pickers are defined ONCE (SegmentSettings) and the panel renders them; the card only its header Model', () => {
        for (const c of ['ModelMenu', 'DurationPicker', 'AspectPicker', 'ResolutionPicker']) {
            expect(PANEL.match(new RegExp(`export function ${c}\\b`, 'g')), `${c} defined once`).toHaveLength(1);
            expect(PANEL, `panel renders ${c}`).toContain(`<${c} seg={seg} plan={plan}`);
            expect(CARD, `card never defines its own ${c}`).not.toMatch(new RegExp(`(function|const) ${c}\\b`));
        }
        // owner GO 2026-11-14: the card BACK holds no setting — only the header line keeps its Model picker.
        expect(CARD).toContain('<ModelMenu seg={seg} plan={plan}');
        for (const c of ['DurationPicker', 'AspectPicker', 'ResolutionPicker']) expect(CARD, `card back has no ${c}`).not.toContain(`<${c}`);
    });

    it('the card keeps NO private setter for model / length / shape / size', () => {
        expect(CARD).not.toMatch(/update\(seg\.id,\s*\{\s*modelPick/);
        expect(CARD).not.toMatch(/update\(seg\.id,\s*\{\s*duration:/);
        expect(CARD).not.toMatch(/update\(seg\.id,\s*\{\s*resolution:/);
        expect(CARD).not.toContain('setProjectAspect(');
        // …and no private list: the rows come from the ONE plan (`useSegmentPlan` → shotPlanRows builders).
        expect(CARD).not.toContain('buildModelOptions(');
        expect(CARD).not.toContain('durationChoices(');
        expect(CARD).not.toContain('resolutionChoices(');
        expect(CARD).not.toContain('shapeChoices(');
    });

    it('Keyframes is an INPUT list, not a panel read-out row (t_e40a799e)', () => {
        expect(PANEL).not.toContain('k="Keyframes"');
        expect(PANEL).toContain('function PicturesRow');
        expect(CARD).not.toContain('k="Keyframes"');
    });

    it('the "Model can\'t do X" reasons still read the chosen model both doors pick', () => {
        expect(PANEL).toContain('useSegmentPlan');
        expect(PANEL).toContain('cantSay');
        expect(CARD).toContain('useSegmentPlan');
    });

    it('the surviving Direction rows stay', () => {
        for (const k of ['Move', 'Motion path', 'Multi-shot', 'Enhance prompt', 'Prompt rewrite', 'Prompt strength', 'Synced sound']) {
            expect(directionTab, `${k} must stay in Direction`).toContain(`k="${k}"`);
        }
    });
});
