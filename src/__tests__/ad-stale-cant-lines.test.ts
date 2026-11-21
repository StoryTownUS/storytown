/* AD-T2b — a "not possible / can't" line in the rules text or the state report must stay true.
   Live hole 2026-11-04 (Muybridge page): the state report still said "Not possible in this version:
   editing the screenplay text", so the AD refused to ADD an action line although writeSceneLines does
   exactly that (it only saw the tool's name under "More tools"). Lines name tools BY KEY so this
   test can check them against the registry. */
import { describe, it, expect } from 'vitest';
import { buildStateReport, canDoNowLines, type StateReportInput } from '@/lib/assistant-director/ad-state-report';
import { buildADDirective } from '@/lib/assistant-director/ad-protocol';
import { AD_TOOLS, getADTool, MORE_TOOLS_KEY } from '@/lib/assistant-director/ad-tools';

const base: StateReportInput = {
    projectName: 'Maya Test', path: '/muybridge', timeline: null, openShotId: null, selectedShotIds: [],
    scenes: 1, storyboardShots: 0, storyboardShotsWithPicture: 0, askedAboutShot: null,
};

const keys = new Set(AD_TOOLS.map((t) => t.key));
/** Every word in "(a, b, c)" that looks like a tool key. */
const namedKeys = (line: string) =>
    [...line.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(/[,\s]+/)).filter((w) => /^[a-z][a-zA-Z0-9]+$/.test(w) && /[A-Z]/.test(w));

describe('state report: the screenplay line matches the tools that exist', () => {
    const lines = canDoNowLines(base);
    const notPossible = lines.filter((l) => /not possible/i.test(l));

    it('while writeSceneLines exists, the report never says adding to the screenplay is impossible', () => {
        expect(getADTool('writeSceneLines')).toBeTruthy();
        for (const l of notPossible) {
            const cant = l.slice(l.search(/not possible/i));
            expect(cant, l).not.toMatch(/\badd/i);
            expect(cant, l).not.toMatch(/editing the screenplay text/i);
        }
        expect(buildStateReport(base)).not.toMatch(/Not possible in this version: editing the screenplay text/);
    });

    it('it says what IS possible, naming the tools by key — and every named key is a real tool', () => {
        const line = lines.find((l) => /screenplay/i.test(l) && /writeSceneLines/.test(l));
        expect(line, 'a screenplay line naming writeSceneLines').toBeTruthy();
        const named = namedKeys(line!);
        expect(named).toEqual(expect.arrayContaining(['writeSceneLines', 'addScene', 'beatToScene', 'treatmentToScene']));
        for (const k of named) expect(keys.has(k), `${k} is named in the state report but is not a tool`).toBe(true);
    });

    it('deleting or changing written text stays not possible (owner 2026-10-25: no script/scene deletes)', () => {
        expect(notPossible.join('\n')).toMatch(/deleting or changing/i);
        expect(notPossible.join('\n')).toMatch(/Write tab/);
    });
});

describe('rules text: the More-tools door is a door, not a wall', () => {
    const d = buildADDirective('muybridge');
    const rules = d.slice(0, d.indexOf('Available tools:'));

    it('says a More-tools tool IS available and is called directly (its department opens), never refused', () => {
        expect(rules).toContain('A tool named under More tools IS available');
        expect(rules).toContain(MORE_TOOLS_KEY);
        expect(rules).toMatch(/Never tell the director you can't do something a More-tools tool does/);
    });

    it('every tool key the rules text names in a "can / cannot" rule is a real tool', () => {
        // Tool keys are named in brackets: "(beatToScene / treatmentToScene)", "(writeSceneLines: …)". Ids are not tools.
        const named = [...rules.matchAll(/\(([^)]*)\)/g)].flatMap((m) => m[1].split(/[^a-zA-Z0-9]+/));
        const toolish = named.filter((w) => /^[a-z]+[A-Z][a-zA-Z]+$/.test(w) && !/Id$/.test(w));
        expect(toolish).toEqual(expect.arrayContaining(['writeSceneLines', 'addScene', 'beatToScene', 'treatmentToScene']));
        for (const k of toolish) expect(keys.has(k) || k === MORE_TOOLS_KEY, `${k} is named in the rules but is not a tool`).toBe(true);
    });
});
