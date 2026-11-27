/**
 * menu-bus — one right-click menu at a time, app-wide.
 *
 * Every right-click / context menu in Story Town announces itself on open
 * and closes itself when a DIFFERENT menu opens.  A menu that is already
 * open is forced closed as a side-effect of a new menu opening anywhere.
 *
 * Communication happens via a window CustomEvent ('storytown:menu-open')
 * so it works across React trees, portals, and LTX vendor code without
 * shared state or imports coupling the two halves of the app.
 *
 * Usage (in a component that renders a right-click menu):
 *
 *   useEffect(() => {
 *       if (!menuOpen) return;           // menuOpen is your state boolean
 *       announceMenuOpen(MENU_OWNER_ID); // tell everyone else to close
 *       const unsub = onOtherMenuOpen(MENU_OWNER_ID, () => setMenuOpen(null));
 *       return unsub;                    // clean up when this menu closes
 *   }, [menuOpen]);
 */

export type MenuOwnerId =
    | 'canvas-context'    // GraphContextMenu (MuybridgeNodeGraph canvas right-click)
    | 'canvas-frame'      // frameMenu (wire frame-picker)
    | 'timeline-clip'     // clipContextMenu (right-click a clip or background)
    | 'timeline-tab'      // timelineContextMenu (right-click a timeline tab)
    | 'timeline-trackruler' // stMenu / TrackRulerMenu (track header, ruler, segment)
    | 'assets-asset'      // assetContextMenu (Assets panel)
    | 'assets-take'       // takeContextMenu (Assets panel)
    | 'bin-asset'         // BinContextMenu (Bin drawer)
    | 'bin-folder';       // BinFolderTree context menu

const EVENT = 'storytown:menu-open';

/**
 * Call when YOUR menu opens.  Every OTHER menu that is listening will
 * receive this event and close itself.  You are NOT notified of your
 * own announcement.
 */
export function announceMenuOpen(ownerId: MenuOwnerId): void {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { ownerId } }));
}

/**
 * Subscribe to other menus opening.  Returns an unsubscribe function.
 * When another menu (ownerId !== your ownerId) announces, `close` is called.
 */
export function onOtherMenuOpen(
    ownerId: MenuOwnerId,
    close: () => void,
): () => void {
    const handler = (e: Event) => {
        const { ownerId: otherId } = (e as CustomEvent<{ ownerId: string }>).detail ?? {};
        if (otherId && otherId !== ownerId) close();
    };
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
}
