/* ═══════════════════════════════════════════════════════════════
   Story Town — Prompt Pipeline Tests

   Tests the critical path: UI params → NarrativeConfig → Prompt

   The prompt pipeline is the brain of the product. These tests ensure:
   1. story-planner maps UI parameters correctly to engine config
   2. Sequence mode (narrative/freeform) produces different prompt structures
   3. Story Scale affects beat counts and word budgets
   4. Writer's Voice injects correct directorial approach
   5. Emotional arcs produce the right directives
   6. Template auto-selection maps messageType correctly
   7. Prompt builder produces valid, complete prompts from config

   Run: npx vitest run src/__tests__/prompt-pipeline.test.ts
   ═══════════════════════════════════════════════════════════════ */

import { describe, it, expect } from 'vitest';
import { mapParametersToConfig } from '@/engine/story-planner';
import { buildPrompt } from '@/engine/prompt-builder';
import type { ConsoleFormState, SliderValues } from '@/lib/types';

// ─── Helpers ───

function makeSliders(overrides: Partial<SliderValues> = {}): SliderValues {
    return {
        voice: 50,
        tension: 50,
        wit: 50,
        poetics: 50,
        texture: 50,
        ...overrides,
    };
}

function makeForm(overrides: Partial<any> = {}): ConsoleFormState {
    return {
        anchor: {
            projectName: 'Test Project',
            keywords: ['safety', 'community'],
            antiKeywords: ['blame'],
            storyVision: 'A community comes together after a storm.',
            storyWorld: '',
            contentType: 'story',
            storyScale: 'standard',
            writerVoice: undefined,
            emotionalArc: 'hope',
            visualTone: 'cinematic',
            projectMode: 'single',
            sourceMode: 'scratch',
            hybridMode: false,
            uploadedPhotos: [],
            sequenceMode: 'narrative',
            ...(overrides.anchor || {}),
        },
        production: {
            platform: 'youtube',
            duration: '60' as any,
            mustIncludeFacts: [],
            pinnedFactIndices: [],
            ...(overrides.production || {}),
        },
        creative: {
            sliders: makeSliders(overrides.sliders),
            pacing: 'moderate' as any,
            structureType: '',
            emotionalArc: 'hope' as any,
            riskMode: 'standard',
            ...(overrides.creative || {}),
        },
        messageType: overrides.messageType || 'narrative',
    } as ConsoleFormState;
}

// ══════════════════════════════════════════════════════════════
//  1. Sequence Mode → Config Mapping
// ══════════════════════════════════════════════════════════════

describe('Sequence Mode Mapping', () => {
    it('narrative mode produces sequenceMode: "narrative"', () => {
        const form = makeForm({ anchor: { sequenceMode: 'narrative' } });
        const config = mapParametersToConfig(form);
        expect(config.sequenceMode).toBe('narrative');
    });

    it('freeform mode produces sequenceMode: "freeform"', () => {
        const form = makeForm({ anchor: { sequenceMode: 'freeform' } });
        const config = mapParametersToConfig(form);
        expect(config.sequenceMode).toBe('freeform');
    });

    it('legacy storyMode "montage" maps to freeform', () => {
        const form = makeForm({ anchor: { storyMode: 'montage', sequenceMode: undefined } });
        const config = mapParametersToConfig(form);
        expect(config.sequenceMode).toBe('freeform');
    });

    it('defaults to narrative when no mode specified', () => {
        const form = makeForm({ anchor: { sequenceMode: undefined, storyMode: undefined } });
        const config = mapParametersToConfig(form);
        expect(config.sequenceMode).toBe('narrative');
    });
});

// ══════════════════════════════════════════════════════════════
//  2. Story Scale → Beat Count
// ══════════════════════════════════════════════════════════════

describe('Story Scale → Beat Count', () => {
    const scales = [
        { scale: 'micro', minBeats: 3, maxBeats: 5 },
        { scale: 'tight', minBeats: 4, maxBeats: 8 },
        { scale: 'standard', minBeats: 8, maxBeats: 30 },
        { scale: 'extended', minBeats: 12, maxBeats: 35 },
        { scale: 'epic', minBeats: 15, maxBeats: 40 },
        { scale: 'saga', minBeats: 20, maxBeats: 50 },
    ];

    scales.forEach(({ scale, minBeats, maxBeats }) => {
        it(`${scale} scale produces ${minBeats}-${maxBeats} beats`, () => {
            const form = makeForm({ anchor: { storyScale: scale } });
            const config = mapParametersToConfig(form);
            expect(config.targetBeatCount).toBeGreaterThanOrEqual(minBeats);
            expect(config.targetBeatCount).toBeLessThanOrEqual(maxBeats);
        });
    });

    it('micro produces fewer beats than saga', () => {
        const micro = mapParametersToConfig(makeForm({ anchor: { storyScale: 'micro' } }));
        const saga = mapParametersToConfig(makeForm({ anchor: { storyScale: 'saga' } }));
        expect(micro.targetBeatCount).toBeLessThan(saga.targetBeatCount);
    });
});

// ══════════════════════════════════════════════════════════════
//  3. Template Auto-Selection
// ══════════════════════════════════════════════════════════════

describe('Template Auto-Selection', () => {
    it('narrative messageType → classic-three-acts', () => {
        const config = mapParametersToConfig(makeForm({ messageType: 'narrative' }));
        expect(config.template.name).toContain('Three');
    });

    it('visual-essay messageType → montage/mood template', () => {
        const config = mapParametersToConfig(makeForm({ messageType: 'visual-essay' }));
        expect(config.template.name.toLowerCase()).toMatch(/montage|mood/);
    });

    it('crisis messageType → urgency/alert template', () => {
        const config = mapParametersToConfig(makeForm({ messageType: 'crisis' }));
        expect(config.template.name.toLowerCase()).toMatch(/urgency|bulletin|alert/);
    });

    it('storyVision with "FAQ" overrides messageType', () => {
        const config = mapParametersToConfig(makeForm({
            messageType: 'narrative',
            anchor: { storyVision: 'FAQ about water safety' },
        }));
        expect(config.template.name.toLowerCase()).toMatch(/faq/);
    });

    it('storyVision with "myth" keyword triggers myth template', () => {
        const config = mapParametersToConfig(makeForm({
            messageType: 'narrative',
            anchor: { storyVision: 'A myth vs fact video about recycling' },
        }));
        expect(config.template.name.toLowerCase()).toMatch(/myth/);
    });
});

// ══════════════════════════════════════════════════════════════
//  4. Emotional Arc Directives
// ══════════════════════════════════════════════════════════════

describe('Emotional Arc Directives', () => {
    it('hope arc includes struggle → possibility language', () => {
        const config = mapParametersToConfig(makeForm({ anchor: { emotionalArc: 'hope' } }));
        const directive = config.toneDirectives.join(' ');
        expect(directive).toMatch(/hope/i);
    });

    it('urgency arc includes immediate action language', () => {
        const config = mapParametersToConfig(makeForm({ anchor: { emotionalArc: 'urgency' } }));
        const directive = config.toneDirectives.join(' ');
        expect(directive).toMatch(/urgency|act now/i);
    });

    it('genre arc (drama) suppresses slider tone directives', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { emotionalArc: 'drama' },
            sliders: { voice: 100, tension: 100 },  // extreme sliders
        }));
        // Genre arcs own tone — slider directives should NOT appear
        const toneText = config.toneDirectives.join(' ');
        expect(toneText).toMatch(/drama/i);
        expect(toneText).not.toMatch(/explosive|epic scale/i);
    });

    it('narrative arc (hope) blends with slider tone directives', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { emotionalArc: 'hope' },
            sliders: { voice: 100 },  // epic voice
        }));
        const toneText = config.toneDirectives.join(' ');
        expect(toneText).toMatch(/hope/i);
        expect(toneText).toMatch(/epic/i);  // slider tone should also appear
    });
});

// ══════════════════════════════════════════════════════════════
//  5. Tone & Style Directives from Sliders
// ══════════════════════════════════════════════════════════════

describe('Slider → Tone/Style Directives', () => {
    it('low voice slider → intimate narration', () => {
        const config = mapParametersToConfig(makeForm({ sliders: { voice: 10 } }));
        const toneText = config.toneDirectives.join(' ');
        expect(toneText.toLowerCase()).toMatch(/intimate|whisper|confessional/);
    });

    it('high voice slider → epic narration', () => {
        const config = mapParametersToConfig(makeForm({ sliders: { voice: 95 } }));
        const toneText = config.toneDirectives.join(' ');
        expect(toneText.toLowerCase()).toMatch(/epic|mythic|declarative/);
    });

    it('low poetics → raw language', () => {
        const config = mapParametersToConfig(makeForm({ sliders: { poetics: 10 } }));
        const styleText = config.styleDirectives.join(' ');
        expect(styleText.toLowerCase()).toMatch(/raw|unadorned/);
    });

    it('high poetics → lyrical/visual poetry', () => {
        const config = mapParametersToConfig(makeForm({ sliders: { poetics: 90 } }));
        const styleText = config.styleDirectives.join(' ');
        expect(styleText.toLowerCase()).toMatch(/poetry|lush|malick/);
    });
});

// ══════════════════════════════════════════════════════════════
//  6. Risk Mode Directives
// ══════════════════════════════════════════════════════════════

describe('Risk Mode', () => {
    it('safe mode → measured, no surprises', () => {
        const config = mapParametersToConfig(makeForm({ creative: { riskMode: 'safe' } }));
        const riskText = config.riskDirectives.join(' ');
        expect(riskText.toLowerCase()).toMatch(/safe|measured/);
    });

    it('bold mode → scroll-stopping language', () => {
        const config = mapParametersToConfig(makeForm({ creative: { riskMode: 'bold' } }));
        const riskText = config.riskDirectives.join(' ');
        expect(riskText.toLowerCase()).toMatch(/bold|scroll/);
    });
});

// ══════════════════════════════════════════════════════════════
//  7. Prompt Builder — End-to-End
// ══════════════════════════════════════════════════════════════

describe('Prompt Builder E2E', () => {
    it('narrative mode prompt includes NARRATIVE section, not MONTAGE', () => {
        const config = mapParametersToConfig(makeForm({ anchor: { sequenceMode: 'narrative' } }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/SEQUENCE MODE: NARRATIVE/);
        expect(systemPrompt).not.toMatch(/SEQUENCE MODE: FREEFORM/);
    });

    it('freeform mode prompt includes FREEFORM section, not NARRATIVE', () => {
        const config = mapParametersToConfig(makeForm({ anchor: { sequenceMode: 'freeform' } }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/SEQUENCE MODE: FREEFORM/);
        expect(systemPrompt).not.toMatch(/SEQUENCE MODE: NARRATIVE\n/);
    });

    it('story world appears in system prompt', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { storyWorld: '1970s Buenos Aires' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/1970s Buenos Aires/);
    });

    it('historical story world triggers STRICT constraints', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { storyWorld: '1940s wartime London' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/HISTORICAL.*STRICT/i);
        expect(systemPrompt).toMatch(/WARDROBE.*TECHNOLOGY/i);
    });

    it('modern story world uses lighter grounding', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { storyWorld: 'Modern-day Austin, Texas' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/SETTING CONTEXT/);
        expect(systemPrompt).not.toMatch(/HISTORICAL.*STRICT/i);
    });

    it('writer voice appears in system prompt', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { writerVoice: 'poet' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/WRITER'S VOICE: POET/);
        expect(systemPrompt).toMatch(/LYRICAL|CONTEMPLATIVE/i);
    });

    it('keywords appear in system prompt', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { keywords: ['resilience', 'hope', 'unity'] },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/resilience/);
        expect(systemPrompt).toMatch(/hope/);
        expect(systemPrompt).toMatch(/unity/);
    });

    it('anti-keywords appear in NEVER-USE section', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { antiKeywords: ['blame', 'fear'] },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/blame/);
        expect(systemPrompt).toMatch(/NEVER use/i);
    });

    it('must-include facts appear verbatim in user prompt', () => {
        const config = mapParametersToConfig(makeForm({
            production: { mustIncludeFacts: ['Speed limit is 20 MPH', 'Call 311'], pinnedFactIndices: [] },
        }));
        const { userPrompt } = buildPrompt(config);
        expect(userPrompt).toMatch(/Speed limit is 20 MPH/);
        expect(userPrompt).toMatch(/Call 311/);
    });

    it('micro scale includes MICRO rules in prompt', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { storyScale: 'micro' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/STORY SCALE: MICRO/);
        expect(systemPrompt).toMatch(/1-2 scenes/);
    });

    it('saga scale includes SAGA rules in prompt', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { storyScale: 'saga' },
        }));
        const { systemPrompt } = buildPrompt(config);
        expect(systemPrompt).toMatch(/STORY SCALE: SAGA/);
        expect(systemPrompt).toMatch(/18-25 scenes/);
    });
});

// ══════════════════════════════════════════════════════════════
//  8. Config Integrity — Fields are never undefined
// ══════════════════════════════════════════════════════════════

describe('Config Integrity', () => {
    it('all critical fields are populated with defaults', () => {
        const config = mapParametersToConfig(makeForm());
        expect(config.sequenceMode).toBeDefined();
        expect(config.storyScale).toBeDefined();
        expect(config.template).toBeDefined();
        expect(config.template.name).toBeTruthy();
        expect(config.toneDirectives.length).toBeGreaterThan(0);
        expect(config.styleDirectives.length).toBeGreaterThan(0);
        expect(config.riskDirectives.length).toBeGreaterThan(0);
        expect(config.targetBeatCount).toBeGreaterThan(0);
        expect(config.language).toBeTruthy();
    });

    it('config keywords pass through from form', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { keywords: ['water', 'safety', 'kids'] },
        }));
        expect(config.keywords).toEqual(['water', 'safety', 'kids']);
    });

    it('config antiKeywords pass through from form', () => {
        const config = mapParametersToConfig(makeForm({
            anchor: { antiKeywords: ['death', 'panic'] },
        }));
        expect(config.antiKeywords).toEqual(['death', 'panic']);
    });
});
