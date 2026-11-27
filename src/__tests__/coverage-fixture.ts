/* Shared fixture: the Klotho symphony hall from the coverage proof
   (~/StoryTown/render-tests/coverage-proof/plan.py). Not a test file itself. */

import type { CameraSetup, FloorPlan } from '@/lib/coverage/types';

export const HALL: FloorPlan = {
    id: 'klotho-hall',
    walls: [
        { id: '1', name: 'stage end', a: { x: 0, y: 0 }, b: { x: 40, y: 0 } },
        { id: '2', name: 'right side', a: { x: 40, y: 0 }, b: { x: 40, y: 34 } },
        { id: '3', name: 'back of the house', a: { x: 40, y: 34 }, b: { x: 0, y: 34 } },
        { id: '4', name: 'left side', a: { x: 0, y: 34 }, b: { x: 0, y: 0 } },
    ],
    actors: [
        { id: 'conductor', name: 'conductor', x: 20, y: 13.5, facingDeg: -90, pronoun: 'he' },
        { id: 'horns', name: 'horn section', x: 13, y: 4.5, facingDeg: 90, pronoun: 'they' },
    ],
};

export const SETUP_1A: CameraSetup = {
    id: 's1a', label: '1A', framing: 'WS', lens: '24mm', x: 20, y: 31, aim: { x: 20, y: 6 },
    subjectIds: ['conductor'], lineIds: ['l1', 'l2', 'l3'], order: 1,
};
export const SETUP_1B: CameraSetup = {
    id: 's1b', label: '1B', framing: 'MS', lens: '50mm', x: 17, y: 7.5, aim: { x: 20, y: 13.5 },
    subjectIds: ['conductor'], lineIds: ['l1'], order: 2,
};
export const SETUP_1C: CameraSetup = {
    id: 's1c', label: '1C', framing: 'CU', lens: '85mm', x: 16.5, y: 11, aim: { x: 13, y: 4.5 },
    subjectIds: ['horns'], lineIds: ['l2'], order: 3,
};
