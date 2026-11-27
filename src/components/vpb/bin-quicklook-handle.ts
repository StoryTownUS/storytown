/* ═══════════════════════════════════════════════════════════════
   bin-quicklook-handle — the Bin's Quick Look viewer, reachable from OUTSIDE the drawer
   (like muybridge-handle's getGapCloser). BinDrawer registers its opener on mount; any caller
   (the AD's showBinItem, another panel) asks for an item BY ID and gets the SAME viewer a
   double-click opens (BinDrawer.openQuickLookFor). Never opens the Bin panel (bin-viewer-top).
   Loud: no Bin mounted → throws; unknown id → the opener throws. Never a silent false success.
   ═══════════════════════════════════════════════════════════════ */

/** Returns true once the viewer is asked to open for `assetId`; throws on an unknown id. */
export type BinQuickLookOpener = (assetId: string) => true;

let opener: BinQuickLookOpener | null = null;

/** BinDrawer calls this on mount (and with null on unmount). */
export function setBinQuickLookOpener(fn: BinQuickLookOpener | null): void { opener = fn; }

/** Null = no Bin is mounted on this page → the caller must say so, never pretend. */
export function getBinQuickLookOpener(): BinQuickLookOpener | null { return opener; }

/** Open Quick Look on one Bin item by id. Throws when no Bin is mounted or the id is unknown. */
export function openBinQuickLook(assetId: string): true {
    if (!opener) throw new Error('The Bin is not available on this page — Quick Look could not open.');
    return opener(assetId);
}
