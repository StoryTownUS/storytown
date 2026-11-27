/* fal brain: cost icon + cheaper Auto (owner 2026-11-03, t_2343e8de)
   "$.40 per call is very expensive… Better using a direct API or OpenRouter."

   1. Cost icon: every "via fal.ai" row in BrainPicker gets a CircleDollarSign icon
      with the exact owner-specified title text. @testing-library/react is NOT
      installed (Axon, 2026-10-26) and BrainPicker's dropdown only renders after a
      client click (no hydration under renderToStaticMarkup), so — same convention
      as muybridge-canvas-corner-icons.test.tsx — this asserts on the component
      SOURCE rather than a rendered tree.
   2. Cheaper Auto: with ONLY a fal key (no direct/OpenRouter key), Auto must pick
      a mid-tier (standard) model via a fixed maker order — anthropic, google,
      openai — regardless of the task's own tier. A direct key leaves Auto
      unchanged (pickFalModelForTask is never consulted in that path). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pickFalModelForTask, TIER_MODELS, toFalModelId } from '@/lib/llm/model-tiers';
import { resolveLLM } from '@/lib/llm/llm-resolver';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const EXACT_TITLE =
    'Costs more per message. A direct key (OpenAI, Anthropic, Google) or OpenRouter is cheaper.';

describe('fal brain cost icon — BrainPicker source', () => {
    const src = read('components/settings/BrainPicker.tsx');

    it('imports the lucide cost icon', () => {
        expect(src).toMatch(/import\s*\{\s*CircleDollarSign\s*\}\s*from\s*'lucide-react'/);
    });

    it('carries the EXACT owner-specified hover/title text, verbatim, on the icon wrapper', () => {
        expect(src).toContain(EXACT_TITLE);
        expect(src).toMatch(/title=\{FAL_COST_TITLE\}/);
    });

    it('flags every "via fal.ai" row (viaFal) and renders the icon only for those rows', () => {
        expect(src).toMatch(/viaFal:\s*route === 'via fal\.ai'/);
        expect(src).toMatch(/\{opt\.viaFal\s*&&\s*\(\s*<span[\s\S]{0,150}<CircleDollarSign/);
    });

    it('is a plain icon — no badge/box wrapper around it', () => {
        // The icon's wrapper exists only to carry the title/hover text; it must
        // not become a bordered/background-styled badge or chip element.
        const iconBlock = /\{opt\.viaFal[\s\S]{0,600}<\/span>\s*\)\}/.exec(src)?.[0];
        expect(iconBlock, 'cost icon JSX block not found').toBeTruthy();
        expect(iconBlock).toContain('<CircleDollarSign');
        expect(iconBlock).not.toMatch(/badge|chip/i);
    });
});

describe('fal brain cost CSS — amber in light, lighter amber in dark', () => {
    const css = read('styles/brain-picker.css');

    it('light mode: #d97706', () => {
        expect(css).toMatch(/\.brain-picker__cost-icon\s*\{[^}]*#d97706/);
    });

    it('dark mode ([data-theme="dark"]): #f59e0b', () => {
        expect(css).toMatch(/\[data-theme="dark"\]\s*\.brain-picker__cost-icon\s*\{[^}]*#f59e0b/);
    });
});

describe('cheaper Auto — fal-only picks mid-tier (standard), never flagship', () => {
    it('pickFalModelForTask always resolves to the STANDARD tier, any/no task', () => {
        const flagshipAnthropic = TIER_MODELS.anthropic.flagship;
        const standardAnthropic = TIER_MODELS.anthropic.standard;
        const result = pickFalModelForTask('open-thought' as never);
        expect(result).not.toBe(toFalModelId('anthropic', flagshipAnthropic));
        expect(result).toBe(toFalModelId('anthropic', standardAnthropic));
    });

    it('maker order is anthropic → google → openai, so anthropic/claude-sonnet-5.5 wins', () => {
        expect(pickFalModelForTask()).toBe('anthropic/claude-sonnet-5.5');
    });

    it('Auto(fal only, open-thought task) resolves to anthropic/claude-sonnet-5.5', () => {
        const resolved = resolveLLM({ falKey: 'fk' }, { task: 'open-thought' as never });
        expect(resolved.provider).toBe('fal');
        expect(resolved.model).toBe('anthropic/claude-sonnet-5.5');
    });

    it('Auto(openai key) is UNCHANGED — still resolves to the OpenAI flagship, no fal involved', () => {
        const resolved = resolveLLM({ openaiKey: 'ok' }, { task: 'open-thought' as never });
        expect(resolved.provider).toBe('openai');
        expect(resolved.model).toBe(TIER_MODELS.openai.flagship);
    });

    it('a direct key always wins over fal even when a fal key is ALSO present', () => {
        const resolved = resolveLLM(
            { falKey: 'fk', anthropicKey: 'ak' },
            { task: 'open-thought' as never },
        );
        expect(resolved.provider).toBe('anthropic');
        expect(resolved.model).toBe(TIER_MODELS.anthropic.flagship);
    });
});
