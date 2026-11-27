/* The ONE shape of a brand-new Story Bible entry — BibleStudio's add buttons and the Muybridge canvas's
   "New character / location / prop" both build it here, then save it through bible-actions add*.
   (Moved verbatim out of BibleStudio's addChar / addLoc / addProp, 2026-11-09 — never fork it.) */

import type { CharacterBible, LocationBible, ObjectBible } from '@/lib/agents/types';

export function newCharacterBible(name = 'New Character'): CharacterBible {
    return {
        id: `char-${Date.now()}`, name,
        appearance: { raceOrSpecies: '', gender: 'Unspecified', hair: '', clothing: '', age: '', distinguishing: '' },
        personality: '', firstAppearanceShotId: '', shotIds: [],
    };
}

export function newLocationBible(environment: 'interior' | 'exterior' = 'exterior', name?: string): LocationBible {
    return {
        id: `loc-${Date.now()}`,
        name: name ?? (environment === 'interior' ? 'New Interior Location' : 'New Exterior Location'),
        angles: [], environment, timeOfDay: 'golden hour',
        keyFeatures: [], shotIds: [],
    };
}

export function newPropBible(name = 'New Prop'): ObjectBible {
    return {
        id: `prop-${Date.now()}`, name,
        description: '', significance: '', visualDetails: '', shotIds: [],
    };
}
