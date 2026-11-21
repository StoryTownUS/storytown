/* LOCATION STEPS on a Bible card (Job 2, 2026-11-09, owner: "the location is paramount… picture → world → floor plan").
   No new storage. Each step is an EXISTING action:
     world       components/coverage/location-set-actions buildLocationSet (the Bible's "Build 3D set", AD buildLocationSet3D)
     ready room  components/coverage/coverage-actions pickRoom (Coverage's Room list, AD pickRoom)
     floor plan  the REAL FloorPlanPanel on the location's scene (LocationPlanWindow)
   A floor plan belongs to a SCENE (project.coverage[sceneId]) — the record the Coverage page reads. The location's plan
   = the first scene AT this location (sceneLocationId, story order). No scene there yet → `locationPlanScene(.., { make })`
   makes ONE LOOSE scene named after the place (Scene.loose, Job 3 — hidden from Storyboard / shot list / Write, never a
   script leftover) and says so. */

import { useProjectStore } from '@/stores/project-store';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { planWaitsForSetRoom } from '@/lib/coverage/room-apply';
import { roomBounds } from '@/lib/coverage';
import type { Project } from '@/lib/schema';
import type { FloorPlan } from '@/lib/coverage';

type Proj = Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'> & { coverage?: Project['coverage'] };

function project(): Project {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('Open a project first.');
    return p;
}

/** Every scene at this location, story order (ids). PURE over the project. */
export function locationSceneIds(p: Proj, locationId: string): string[] {
    return [...p.scenes].sort((a, b) => a.order - b.order)
        .filter((s) => sceneLocationId(s, p.shotRows ?? [], p.bibleEntities) === locationId)
        .map((s) => s.id);
}

/** The location's floor plan as it stands: its scene, the plan (null = not opened yet), and whether a room is ON it
 *  (picked / sized / drawn — not the untouched default). PURE. */
export function locationPlanOf(p: Proj, locationId: string): { sceneId: string | null; others: number; plan: FloorPlan | null; hasRoom: boolean } {
    const ids = locationSceneIds(p, locationId);
    const sceneId = ids[0] ?? null;
    const plan = sceneId ? p.coverage?.[sceneId]?.floorPlan ?? null : null;
    const heading = sceneId ? p.scenes.find((s) => s.id === sceneId)?.heading : undefined;
    return { sceneId, others: Math.max(0, ids.length - 1), plan, hasRoom: !!plan && !planWaitsForSetRoom(plan, heading) };
}

/** "Room 6.2 × 4.8 m" for a plan. */
export function roomLine(plan: FloorPlan): string {
    const b = roomBounds(plan);
    const r = (v: number) => Math.round(v * 10) / 10;
    return `Room ${r(b.maxX - b.minX)} × ${r(b.maxY - b.minY)} m`;
}

/** The scene holding this location's floor plan. `make` → when the place is in no scene yet, make ONE Storyboard
 *  scene named after it (read back: it must resolve to THIS location, else nothing is kept and it says why). */
export function locationPlanScene(locationId: string, opts: { make?: boolean } = {}): { sceneId: string; made: boolean } | null {
    const p = project();
    const loc = p.bibleEntities.find((e) => e.id === locationId);
    if (!loc || loc.type !== 'location') throw new Error('That location is no longer in the Story Bible.');
    const found = locationSceneIds(p, locationId)[0];
    if (found) return { sceneId: found, made: false };
    if (!opts.make) return null;
    const st = useProjectStore.getState();
    const scene = st.addScene(loc.name);
    st.updateScene(scene.id, { loose: true, location: loc.name });
    if (locationSceneIds(project(), locationId)[0] !== scene.id) {
        st.deleteScene(scene.id);
        throw new Error(`Another location has the same place name as ${loc.name}, so its floor plan can't get its own scene. Rename one of them in the Story Bible.`);
    }
    return { sceneId: scene.id, made: true };
}

/** The AD's door to the "Use a ready room" step: the location's scene (made if needed — removed again when the pick
 *  fails, so nothing half-made stays), then the SAME pickRoom the Floor plan's Room list calls. RoomReplaceNeeded passes
 *  through (the caller asks). roomId `set:<locationId>` = the room measured from the location's world. */
export async function pickLocationRoom(locationId: string, roomId: string, opts: { replace?: boolean } = {}) {
    const { pickRoom } = await import('@/components/coverage/coverage-actions');
    const at = locationPlanScene(locationId, { make: true })!;
    try {
        return { ...pickRoom(at.sceneId, roomId, opts), sceneId: at.sceneId, madeScene: at.made };
    } catch (e) {
        if (at.made) useProjectStore.getState().deleteScene(at.sceneId);
        throw e;
    }
}

/** Plain words for a scene made to hold a plan. */
export function madeSceneWords(name: string): string {
    return `Made a floor plan for "${name}". It stays off the Storyboard until you attach it to a scene.`;
}
