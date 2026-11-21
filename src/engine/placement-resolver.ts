/* V0.2 Stub — Placement Resolver (removed in clean sweep) */

import type { Shot } from '@/lib/types';

export interface PlacementInput {
    shot: Shot;
    shotIndex: number;
    visibleCharacterIds: string[];
    characters: any[];
    cinematography?: any;
    previousPlacements?: any;
    activeZoneId?: string;
}

export function resolvePlacements(_input: PlacementInput): any[] {
    // Stub: no placements resolved — composite workflow will skip masking
    return [];
}
