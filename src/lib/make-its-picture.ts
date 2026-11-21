/* REFERENCE PICTURES (owner 2026-11-13 follow-up): THE "Make its picture" door. Opens the Story Bible on THAT entry
   (by id) with its picture tool open — the same workstation the Bible card's right-click "Image editor" opens
   (bible-view-store openPictureTool → BibleStudio's detail panel). Make box chips + picker, the canvas Bible card and
   the Edit / shot card hold lines all call THIS (via components/bible/MakeItsPicture). The AD has its own Bible picture
   tool. Its own file (not bible-actions): it reaches the app's page-switch door, which pulls in the canvas handles. */
import { useProjectStore } from '@/stores/project-store';
import { useBibleViewStore } from '@/stores/bible-view-store';
import { getADNavigator } from '@/lib/assistant-director/ad-page-wait';

/** Opens the entry's picture tool in the Story Bible. A gone entry / no page door throws (the caller says it loudly).
 *  Returns the entry's name. */
export function makeItsPicture(entityId: string): string {
    const e = useProjectStore.getState().project?.bibleEntities.find((x) => x.id === entityId);
    if (!e) throw new Error('That entry is no longer in the Story Bible.');
    // The app's page-switch door (beginPageSwitch + router.push), registered on every page by the AD hook.
    const nav = getADNavigator();
    if (!nav) throw new Error('The app could not move to the Story Bible — open it from the top bar.');
    useBibleViewStore.getState().openPictureTool(e.id);
    if (!nav.path().startsWith('/bible')) nav.go('/bible');
    return e.name;
}
