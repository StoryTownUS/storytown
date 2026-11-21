/* t_125d5fda — Story tab: Logline / Narrative Summary / Story World (and Title tab Contact) grow
   to fit their text via the shared AutosizeTextarea (same as beats). Node env: source checks. */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';

const src = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');
const nav = src('src/components/screenplay/NavigatorPanel.tsx');
const css = src('src/app/globals.css');

/** The JSX element (tag + props) that binds `value={binding}`. */
function elementFor(binding: string): string {
    const i = nav.indexOf(`value={${binding}}`);
    expect(i, binding).toBeGreaterThan(-1);
    const start = nav.lastIndexOf('<', i);
    return nav.slice(start, nav.indexOf('/>', i) + 2);
}

describe('Story tab text fields autosize', () => {
    it('imports the shared AutosizeTextarea (no second copy)', () => {
        expect(nav).toMatch(/import \{ AutosizeTextarea \} from '@\/components\/ui\/autosize-textarea'/);
    });

    for (const [binding, handler] of [
        ['storyLogline', 'onStoryLoglineChange'],
        ['storyNarrative', 'onStoryNarrativeChange'],
        ['storyWorld', 'onStoryWorldChange'],
        ['titleCard.contact', 'onTitleCardChange'],
    ] as const) {
        it(`${binding} renders through AutosizeTextarea with the same onChange`, () => {
            const el = elementFor(binding);
            expect(el.startsWith('<AutosizeTextarea')).toBe(true);
            expect(el).toContain(handler);
            expect(el).toContain('spe-autosize');
        });
    }

    it('autosize fields have no resize handle and no inner scrollbar; empty height kept', () => {
        const rule = css.match(/\.spe-title-textarea\.spe-autosize\s*\{([^}]*)\}/);
        expect(rule).not.toBeNull();
        expect(rule![1]).toMatch(/resize:\s*none/);
        expect(rule![1]).toMatch(/overflow:\s*hidden/);
        // Narrative was rows={4}: keep that taller empty height.
        expect(elementFor('storyNarrative')).toMatch(/minHeight/);
    });
});
