import { describe, it, expect } from 'vitest';
import { splitPlanSteps } from '@/lib/assistant-director/ad-job';
import * as loop from '@/lib/assistant-director/ad-loop';

describe('#34 plans hold change steps only', () => {
    it('drops look steps and unknown tools', () => {
        const steps = [
            { tool: 'pickRoom', what: 'From the 3D set' },
            { tool: 'readFloorPlan', what: 'check the plan again' },
            { tool: 'checkTheWall', what: 'made-up tool' },
            { tool: 'buildLocationSet3D', what: "Rosie's Bar" },
        ];
        const { kept, looks } = splitPlanSteps(steps, (k) => k !== 'checkTheWall');
        expect(kept.map((s) => s.what)).toEqual(['From the 3D set', "Rosie's Bar"]);
        expect(looks).toHaveLength(2);
    });
});

describe('t_673ac818: the side pictures are retired — no "only the walls he named" rule left', () => {
    it('ad-loop no longer has the wall-picture guard', () => {
        expect('offWallNote' in loop).toBe(false);
        expect('wallsDirectorNamed' in loop).toBe(false);
    });
});
