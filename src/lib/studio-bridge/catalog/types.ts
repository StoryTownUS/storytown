/** GRID 5c — the ONE shared shape every catalog door (fal, OpenRouter, …) maps its model
 *  sheet rows into for the owner's "To study" shelf.
 *
 *  Widen `door` here (and ONLY here) when a new catalog source is added. `fal-catalog.ts`
 *  re-exports both types from this file so existing `from '../catalog/fal-catalog'` imports
 *  keep working — never declare a second copy of either type.
 */

export interface CatalogEntry {
    door: 'fal' | 'openrouter' | 'higgsfield';
    endpointId: string;
    name: string;
    medium: 'picture' | 'video' | 'sound' | '3d';
    category: string;
    status: string;
    retiresAt: string | null;
    replacement: string | null;
    description: string;
    /** GRID 5d, higgsfield ONLY. Higgsfield's `model_slug` (our `endpointId`) does not reliably
     *  match the Studio Bridge manifest's endpoint id — e.g. the sheet's `genjutsu` vs the
     *  manifest's `higgsfield/genjutsu/motion-transfer/v1.0`, or `soul-2` vs
     *  `higgsfield-ai/soul/v2/standard` — so the sheet's own `modes[].slug` values (which DO
     *  match a manifest id exactly) are carried here for the "already studied" check in
     *  `shelfFromCatalog`. Unused (undefined) for fal/openrouter — never read for those doors. */
    modeSlugs?: string[];
}

export interface StudyShelfRow extends CatalogEntry {
    state: 'not proven yet';
}
