/**
 * LOCK (owner 2026-11-11 "go"): the AD's brain is routed BY THE KIND OF WORK, not pinned to the top model.
 *   creative = flagship · working = standard (DEFAULT) · chores = economy. One table: src/lib/llm/ad-brain-tiers.ts.
 * (a) every AD brain call goes through the table — no hard-coded flagship / 'open-thought' tier for the AD;
 * (b) real director lines classify right; (c) unsure → working, never flagship by default; (d) a named brain is never tiered.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AD_BRAIN_TIERS, AD_CHORE_TASKS, AD_CREATIVE_TOOLS, classifyDirectorLine, classifyADTurn, adBrainModel } from '@/lib/llm/ad-brain-tiers';
import { TASK_TIERS } from '@/lib/llm/llmModels';
import { TIER_MODELS } from '@/lib/llm/model-tiers';
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools';

const ROUTE = readFileSync(join(__dirname, '..', 'app', 'api', 'chat', 'open-thought', 'route.ts'), 'utf8');
const code = ROUTE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, ''); // comments may name things; code may not

describe('the table', () => {
    it('creative = flagship, working = standard, chore = economy', () => {
        expect(AD_BRAIN_TIERS).toEqual({ creative: 'flagship', working: 'standard', chore: 'economy' });
    });
    it("the AD's chore side calls resolve to the economy tier", () => {
        for (const t of AD_CHORE_TASKS) expect(TASK_TIERS[t]).toBe(AD_BRAIN_TIERS.chore);
    });
    it('every creative tool is a real AD tool', () => {
        const keys = new Set(AD_TOOLS.map((t) => t.key));
        for (const k of AD_CREATIVE_TOOLS) expect(keys.has(k), k).toBe(true);
    });
    it('each maker gets its own tier model (Sol/Terra, Opus/Sonnet, Pro/Flash)', () => {
        for (const p of ['openai', 'anthropic', 'google'] as const) {
            expect(adBrainModel(p, 'creative')).toBe(TIER_MODELS[p].flagship);
            expect(adBrainModel(p, 'working')).toBe(TIER_MODELS[p].standard);
            expect(adBrainModel(p, 'chore')).toBe(TIER_MODELS[p].economy);
        }
        expect(adBrainModel('fal', 'creative')).not.toMatch(/opus|sol\b|pro/); // fal-only Auto never runs a flagship
    });
});

describe('(a) every AD brain call goes through the table', () => {
    it('the brain route never resolves the flagship open-thought task or a literal model id', () => {
        expect(code).not.toMatch(/resolveModelForTask/);
        expect(code).not.toMatch(/'open-thought'/);
        expect(code).not.toMatch(/flagship/);
        expect(code).not.toMatch(/['"](gpt-|claude-|gemini-)/);
    });
    it('the first call and the out-of-credits Auto switch both use adBrainModel', () => {
        expect(code).toMatch(/classifyADTurn\(messages, adDirectorLine\)/);
        expect((code.match(/adBrainModel\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
    });
    it('the AD client sends the director line', () => {
        const hook = readFileSync(join(__dirname, '..', 'lib', 'assistant-director', 'use-assistant-director.ts'), 'utf8');
        expect(hook).toMatch(/adDirectorLine:/);
    });
});

describe('(b) real director lines', () => {
    const CREATIVE = [
        "rewrite Sal's line warmer",
        'write a logline',
        'Write the opening scene where Mara finds the letter',
        'punch up the dialogue in scene 4',
        'draft a treatment for the second act',
        "make Sal's line funnier",
        'give me notes on act 2 — is the ending earned?',
        'brainstorm three story ideas about a lighthouse keeper',
        'write the VO for the opening',
        "flesh out Rosa's backstory",
        'can you rewrite the action lines in scene 2 so they are shorter?',
        'come up with a better title',
        'reescribe el diálogo de la escena 3',
    ];
    const WORKING = [
        'switch 1A to Take B',
        'how much would 4K cost?',
        'open the Story Bible',
        'rename scene 3 to "The Docks"',
        'move shot 2 after shot 5',
        'make a picture for shot 4',
        'what model is shot 3 using?',
        'set the aspect ratio to 2.39',
        'upscale the hero frame',
        'read scene 2 to me',
        'how much would it cost to write the whole script?',
        'put the music on the timeline',
        'place Sal by the door on the floor plan',
    ];
    for (const l of CREATIVE) it(`creative: ${l}`, () => expect(classifyDirectorLine(l)).toBe('creative'));
    for (const l of WORKING) it(`working: ${l}`, () => expect(classifyDirectorLine(l)).toBe('working'));
});

describe('(c) unsure → working, never flagship by default', () => {
    it.each(['', '   ', 'ok', 'hmm', 'yes', 'go ahead', 'thanks!', 'what do you see?'])('"%s" → working', (l) => {
        expect(classifyDirectorLine(l)).toBe('working');
    });
    it('no messages at all → working', () => expect(classifyADTurn(undefined)).toBe('working'));
    it('mid-job: a working job that plans or runs a story-writing tool is upgraded to creative', () => {
        const msgs = [
            { role: 'user', content: 'fix scene 3' },
            { role: 'assistant', content: 'On it.\n```ad-action\n{ "tool": "readScene", "args": {} }\n```' },
            { role: 'user', content: '[studio] readScene done: …' },
        ];
        expect(classifyADTurn(msgs, 'fix scene 3')).toBe('working');
        const later = [...msgs,
            { role: 'assistant', content: '```ad-action\n{ "tool": "writeSceneLines", "args": {} }\n```' },
            { role: 'user', content: '[studio] writeSceneLines done: 4 lines' }];
        expect(classifyADTurn(later, 'fix scene 3')).toBe('creative');
    });
    it("an older job's creative tool does not upgrade the director's new working line", () => {
        const msgs = [
            { role: 'user', content: 'write a logline' },
            { role: 'assistant', content: '{ "tool": "setLogline", "args": {} }' },
            { role: 'user', content: '[studio] setLogline done: saved' },
            { role: 'user', content: 'switch 1A to Take B' },
        ];
        expect(classifyADTurn(msgs, 'switch 1A to Take B')).toBe('working');
        expect(classifyADTurn(msgs)).toBe('working'); // no line sent (mobile) → the last non-note user message
    });
    it('the director line is found behind the summary note the client prefixes', () => {
        const msgs = [{ role: 'user', content: '[studio] Earlier in this chat: …\n\nwrite a logline' }];
        expect(classifyADTurn(msgs, 'write a logline')).toBe('creative');
    });
});

describe('(d) a named brain is never tiered', () => {
    it('the route only classifies when the director named no model', () => {
        expect(code).toMatch(/pickedModel \? undefined : classifyADTurn/);
        expect(code).toMatch(/let model = pickedModel \|\|/);
    });
    it('a named brain never switches on out-of-credits (H-RUN-100 kept)', () => {
        // ai-fallback-honest (2026-11-23): the switch moved to the ONE shared place (studio-bridge/credit-switch.ts).
        expect(code).toMatch(/routeWithCreditSwitch\(\{[\s\S]*?named: !!brain/);
        const sw = readFileSync(join(process.cwd(), 'src/lib/studio-bridge/credit-switch.ts'), 'utf8');
        expect(sw).toMatch(/if \(job\.named\) \{[\s\S]*?throw new OutOfCreditsError/); // ai-out-of-credits: with the offers
    });
});
