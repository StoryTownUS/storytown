/* ═══════════════════════════════════════════════════════════════
   RETIRED (t_673ac818, owner 10-31: "the idea of the four walls is gone"): a location's 4 side pictures.
   Nothing makes, shows or sends them any more. Only the TYPE stays, so old projects that saved
   `BibleEntity.sideWords` / `media.sideRefs` still load (the data stays, unused; the pictures stay in the Bin).
   The scene → location helpers moved to scene-location.ts.
   ═══════════════════════════════════════════════════════════════ */

/** @deprecated The 4 side pictures are retired; kept only so old saved data type-checks. */
export type LocationSide = 'north' | 'east' | 'south' | 'west';
