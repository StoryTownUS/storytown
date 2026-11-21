/* One Story Bible step 6 extras: H-RUN-3 (setDirectorStyle free text), H-RUN-65 (one-line look book). */
import { describe, it, expect } from 'vitest';
import { directingStyleFor } from '@/lib/assistant-director/ad-direct-style';
import { inlineSubjectLooks } from '@/lib/ai-chat/visual-bible-mapper';

describe('H-RUN-3: setDirectorStyle takes presets only', () => {
    it('a preset (or its alias) is used as is', () => {
        expect(directingStyleFor('intimate').style).toBe('intimate');
        expect(directingStyleFor('Classical').style).toBe('classical');
    });
    it('free words naming one preset map to it, and the reply says so', () => {
        const r = directingStyleFor('an intimate drama');
        expect(r.style).toBe('intimate');
        expect(r.message).toMatch(/not a preset.*"intimate"/);
    });
    it('free words naming none are refused with the list — nothing saved', () => {
        const r = directingStyleFor('Hitchcock-style suspense');
        expect(r.style).toBeUndefined();
        expect(r.message).toMatch(/not a directing style preset — nothing changed/);
        expect(r.message).toContain('classical');
    });
});

describe('H-RUN-65: a look book typed on one chat line', () => {
    it('splits at the known names', () => {
        const r = inlineSubjectLooks("Warm sodium night, wet streets. SAL - grey beard, cook's apron. MAYA: soaked red hoodie. Rosie's Diner — teal booths, red neon sign", ['Sal', 'Maya', "Rosie's Diner", 'Dot']);
        expect(r.lead).toBe('Warm sodium night, wet streets.');
        expect(r.subjects).toEqual([
            { name: 'Sal', look: "grey beard, cook's apron." },
            { name: 'Maya', look: 'soaked red hoodie.' },
            { name: "Rosie's Diner", look: 'teal booths, red neon sign' },
        ]);
    });
    it('no known name → no subjects', () => {
        expect(inlineSubjectLooks('just a mood: neon and rain', ['Sal']).subjects).toEqual([]);
    });
});
