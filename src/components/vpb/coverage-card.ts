/* COVERAGE & BLOCKING CARD (Job 3, 2026-11-09, owner: "the placement of the camera before creating one image — that's how
   they have control"). The canvas card holds ids only: { sceneId, locationId }. Behind it is a LOOSE scene (Scene.loose —
   hidden from Storyboard / shot list / Write / the AD's scene readers until "Attach to scene", Job 4). Everything on it
   is the Coverage page's OWN actions (coverage-actions / dance-actions / camera-actions) — no copies:
     location   coverageSceneFor(locationId) — the location's loose scene (the SAME one its Location card's floor plan uses);
                a place only in screenplay scenes gets its own loose scene with that scene's room laid on it
     people     addCoveragePeople → addToSceneCast + placeCharacter (the Floor plan's "+ Character", AD placeCharacterOnFloorPlan)
     cameras    addCoverageCamera → ONE shot row + giveShotACamera (ONE Ctrl+Z step)
   The loose scene's shot rows sit on its made-up script line (coverage-actions looseLineId), so moves / walks reach the words. */

import { useProjectStore } from '@/stores/project-store';
import { coverageStep } from '@/lib/undo/coverage-undo';
import { roomBounds, type FloorPlan } from '@/lib/coverage';
import { isSetRoomId, planWaitsForSetRoom } from '@/lib/coverage/room-apply';
import { sceneLocationId } from '@/lib/coverage/scene-location';
import { ROOM_LIBRARY } from '@/lib/coverage/room-library';
import { isBackgroundGroup } from '@/lib/background-cast';
import * as C from '@/components/coverage/coverage-actions';
import type { Project } from '@/lib/schema';
import { getCanvasCardDoors, type CanvasCardSpot, type CanvasCardDoorResult } from './ltx/muybridge-handle';
import { locationPlanScene, locationSceneIds } from './location-steps';
import { lostLooseMessage } from '@/lib/coverage/lost-loose';

export const COVERAGE_NODE_TYPE = 'coverageNode';
/** Everything the card saves: ids only. null = not picked yet (the card asks). */
export interface CoverageCardData { sceneId: string | null; locationId: string | null }

function project(): Project {
    const p = useProjectStore.getState().project;
    if (!p) throw new Error('Open a project first.');
    return p;
}

/** The loose scene behind a Coverage & Blocking card for this location: the first LOOSE scene at the place (a Location
 *  card's floor plan scene included — one plan, two doors); none → made. `made` = a new scene was made. */
export function coverageSceneFor(locationId: string): { sceneId: string; made: boolean } {
    const p = project();
    const loc = p.bibleEntities.find((e) => e.id === locationId);
    if (!loc || loc.type !== 'location') throw new Error('That location is no longer in the Story Bible.');
    const ids = locationSceneIds(p, locationId);
    const loose = ids.find((id) => p.scenes.find((s) => s.id === id)?.loose);
    if (loose) return { sceneId: loose, made: false };
    // the place is in no scene yet → the Location card's own make (ONE loose scene named after it)
    if (!ids.length) return locationPlanScene(locationId, { make: true })!;
    // the place is only in screenplay scenes: a loose scene of its own, never a screenplay scene (that would show)
    const st = useProjectStore.getState();
    const scene = st.addScene(loc.name);
    st.updateScene(scene.id, { loose: true, location: loc.name });
    const back = useProjectStore.getState().project?.scenes.find((s) => s.id === scene.id);
    if (!back?.loose) throw new Error(`The Coverage & Blocking scene for ${loc.name} did not save.`);
    copyRoom(ids[0], scene.id);
    return { sceneId: scene.id, made: true };
}

/** Lay the screenplay scene's room on the new loose scene (same ready room, else same size) — a plan with no room waits. */
function copyRoom(fromSceneId: string, toSceneId: string): void {
    const from = C.readSceneCoverage(fromSceneId)?.floorPlan;
    const heading = project().scenes.find((s) => s.id === fromSceneId)?.heading;
    if (!from || planWaitsForSetRoom(from, heading)) return;
    C.openSceneCoverage(toSceneId);
    if (from.roomId && (ROOM_LIBRARY.some((r) => r.id === from.roomId) || isSetRoomId(from.roomId))) { C.pickRoom(toSceneId, from.roomId); return; }
    const b = roomBounds(from);
    C.setRoomSize(toSceneId, b.maxX - b.minX, b.maxY - b.minY);
}

/** Where a card's blocking lives NOW: its loose scene — or, once attached (and the loose scene holds nothing), the
 *  screenplay scene it went into. Read live, so Ctrl+Z of the attach (blocking back in the loose scene) shows it again.
 *  "Holds" = shots, people or lines — NOT a bare floor plan: opening the loose scene after the attach (the Location card's
 *  floor plan, an AD coverage tool given the card's scene id) re-seeds an EMPTY coverage there, and that once flipped the
 *  card back to the empty loose scene — every camera and out point gone. */
export function coverageHome(p: Pick<Project, 'scenes' | 'shotRows'> & { coverage?: Project['coverage'] }, looseId: string): string {
    const scene = p.scenes.find((s) => s.id === looseId);
    const cov = p.coverage?.[looseId];
    const holds = p.shotRows.some((r) => r.sceneId === looseId)
        || !!cov && (Object.keys(cov.actorPositions ?? {}).length > 0 || cov.lines.length > 0 || cov.setups.length > 0);
    if (!scene?.attachedTo || holds) return looseId;
    return p.scenes.some((s) => s.id === scene.attachedTo) ? scene.attachedTo : looseId;
}

/** What the card shows, read live from the scene (never a copy). */
export interface CoverageCardState {
    sceneId: string;
    /** Attached: the screenplay scene's heading the blocking now lives in. */
    attachedHeading?: string;
    locationName: string;
    plan: FloorPlan | null;
    people: { id: string; name: string }[];
    cameras: { shotId: string; name: string; lineId: string | null }[];
}
export function coverageCardState(p: Pick<Project, 'scenes' | 'shotRows' | 'bibleEntities'> & { coverage?: Project['coverage'] }, d: CoverageCardData): CoverageCardState | null {
    if (!d.sceneId) return null;
    const sid = coverageHome(p, d.sceneId);
    const scene = p.scenes.find((s) => s.id === sid);
    if (!scene) return null;
    const cov = p.coverage?.[sid];
    const loc = d.locationId ? p.bibleEntities.find((e) => e.id === d.locationId) : undefined;
    const people = Object.values(cov?.actorPositions ?? {}).map((a) => ({ id: a.id, name: a.name }));
    const cameras = p.shotRows.filter((r) => r.sceneId === sid).sort((a, b) => a.order - b.order)
        .map((r) => ({ shotId: r.id, name: r.action || 'Camera', lineId: cov?.lines.find((l) => l.shotId === r.id)?.id ?? null }));
    return { sceneId: sid, ...(sid !== d.sceneId ? { attachedHeading: scene.heading } : {}),
        locationName: loc?.name ?? scene.location ?? scene.heading, plan: cov?.floorPlan ?? null, people, cameras };
}

/** "2 people · 3 cameras" — the card's one-line summary of the done steps. */
export function coverageSummary(s: Pick<CoverageCardState, 'people' | 'cameras'>): string {
    const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
    const lit = s.cameras.filter((c) => c.lineId).length;
    return [n(s.people.length, 'person', 'people'), n(lit, 'camera', 'cameras')].join(' · ');
}

/** The Bible characters that can be put in the scene (background groups have areas, not spots). */
export function coveragePeopleChoices(sceneId: string): { id: string; name: string; placed: boolean }[] {
    const placed = new Set(Object.keys(C.readSceneCoverage(sceneId)?.actorPositions ?? {}));
    return (project().bibleEntities ?? []).filter((e) => e.type === 'character' && !isBackgroundGroup(e))
        .map((e) => ({ id: e.id, name: e.name, placed: placed.has(e.id) }));
}

/** People step: each character goes into the scene's cast and onto the floor plan (spread across the room's middle) —
 *  the SAME addToSceneCast + placeCharacter the Floor plan and the AD call. ONE Ctrl+Z step. Returns the names placed. */
export function addCoveragePeople(sceneId: string, characterIds: readonly string[]): string[] {
    if (!characterIds.length) throw new Error('Pick at least one person first.');
    C.openSceneCoverage(sceneId);
    return coverageStep('Put people in the scene', () => {
        const plan = C.readSceneCoverage(sceneId)!.floorPlan;
        const r = roomBounds(plan);
        const cx = (r.minX + r.maxX) / 2, cy = (r.minY + r.maxY) / 2, w = r.maxX - r.minX;
        const step = Math.min(1.2, (w * 0.6) / Math.max(1, characterIds.length));
        return characterIds.map((id, i) => {
            C.addToSceneCast(sceneId, id);
            const x = cx + (i - (characterIds.length - 1) / 2) * step;
            return C.placeCharacter(sceneId, id, { x, y: cy }).name;
        });
    });
}

/** Cameras step: ONE new shot row on the loose scene's made-up line + its camera (giveShotACamera — the Coverage page's
 *  "give a shot a camera", AD giveShotACamera). ONE Ctrl+Z step (the row and the camera go together).
 *  Attached card (the loose scene's blocking now lives in a screenplay scene, coverageHome): the camera goes into THAT
 *  scene, on the same made-up line as the cameras the attach moved there — the card and the Storyboard show it. Given
 *  the screenplay scene's own id: the card attached to it, if any; else the plain rule (its shots get cameras on Coverage). */
export function addCoverageCamera(sceneId: string): { shotId: string; lineId: string; name: string; sceneId: string } {
    const p = project();
    const given = p.scenes.find((s) => s.id === sceneId);
    if (!given) throw new Error(lostLooseMessage(p, sceneId));
    const scene = given.loose ? given
        : p.scenes.find((s) => s.loose && s.attachedTo === given.id && coverageHome(p, s.id) === given.id);
    if (!scene) throw new Error(`"${given.heading}" is a screenplay scene with no Coverage & Blocking card attached — give its shots a camera on the Coverage page.`);
    const home = coverageHome(p, scene.id);
    const looseLine = C.looseLineId(scene.id);
    const n = p.shotRows.filter((r) => r.sceneId === home && (home === scene.id || r.sourceLineIds?.includes(looseLine))).length + 1;
    const loc = p.bibleEntities.find((e) => e.id === sceneLocationId(scene, p.shotRows, p.bibleEntities));
    return coverageStep('Add a camera', () => {
        const row = useProjectStore.getState().addShotRow(home, `Camera ${n}`, {
            source: 'user', sourceLineIds: [looseLine], ...(loc ? { locationId: loc.id } : {}),
        });
        const line = C.giveShotACamera(home, row.id);
        return { shotId: row.id, lineId: line.id, name: row.action, sceneId: home };
    });
}

const CLOSED = 'The Muybridge canvas isn\'t open — open it first, then put the Coverage & Blocking card on it.';

/** Put a Coverage & Blocking card on the open canvas (right-click "Coverage & Blocking", a Location card's "Block this
 *  location", AD putCoverageCardOnCanvas). With a location: its loose scene is found / made first. */
export function putCoverageCardOnCanvas(locationId: string | null, at: CanvasCardSpot = {}): CanvasCardDoorResult & { sceneId?: string; made?: boolean } {
    const doors = getCanvasCardDoors();
    if (!doors) return { ok: false, error: CLOSED };
    let scene: { sceneId: string; made: boolean } | null = null;
    if (locationId) {
        try { scene = coverageSceneFor(locationId); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
    }
    const r = doors.putCoverageCard({ sceneId: scene?.sceneId ?? null, locationId }, { ...at, free: true });
    return r.ok && scene ? { ...r, sceneId: scene.sceneId, made: scene.made } : r;
}

/* ─── Job 4: "Attach to scene" — a loose Coverage & Blocking scene's blocking + its shots go into a screenplay scene. ─── */

/** The screenplay's real scenes (number + heading), the SAME list the Coverage page, Write and the AD read. */
export function attachChoices(): { sceneId: string; label: string }[] {
    return C.currentSceneScripts().map((s) => ({ sceneId: s.sceneId, label: `${s.number}. ${s.heading}` }));
}

type Cov = NonNullable<Project['coverage']>[string];
/** The loose blocking laid into the scene's own: cameras, lines and their per-line moves / starts / crops added (ids are
 *  unique); a person already placed in the scene keeps their spot; the scene's floor plan stays (none → the loose one). */
function mergeCoverage(into: Cov | undefined, from: Cov, sceneId: string): Cov {
    if (!into) return { ...from, sceneId };
    const add = <T extends { id: string }>(a: T[], b: T[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
    const keyed = <K extends 'cameraMoves' | 'actorMoves' | 'actorStarts' | 'offSet' | 'actorActions' | 'actorSteps' | 'cameraKeys' | 'backgroundCrops'>(k: K) =>
        (from[k] || into[k] ? { ...(from[k] ?? {}), ...(into[k] ?? {}) } : undefined) as Cov[K];
    // the scene's own rule for comings and goings stays; people placed into an empty scene bring theirs
    const follows = into.followsScript || (!Object.keys(into.actorPositions).length && from.followsScript);
    return {
        ...into, ...(follows ? { followsScript: true as const } : {}),
        setups: add(into.setups, from.setups),
        lines: add(into.lines, from.lines),
        actorPositions: { ...from.actorPositions, ...into.actorPositions },
        cameraMoves: keyed('cameraMoves'), actorMoves: keyed('actorMoves'), actorStarts: keyed('actorStarts'), offSet: keyed('offSet'), actorActions: keyed('actorActions'), actorSteps: keyed('actorSteps'), cameraKeys: keyed('cameraKeys'), backgroundCrops: keyed('backgroundCrops'),
    };
}

/** Move a loose scene's blocking + shots into a screenplay scene (card footer, right-click, AD attachCoverageToScene).
 *  ONE Ctrl+Z step (Coverage undo): undo puts the blocking + shots back in the loose scene, and the card shows it again
 *  (coverageHome). Returns the plain sentence. */
export function attachCoverageToScene(looseSceneId: string, targetSceneId: string): { sceneId: string; heading: string; shots: number; words: string } {
    const p = project();
    const loose = p.scenes.find((s) => s.id === looseSceneId);
    if (!loose) throw new Error(lostLooseMessage(p, looseSceneId));
    if (!loose.loose) throw new Error(`"${loose.heading}" is already a screenplay scene — there is nothing to attach.`);
    const target = attachChoices().find((c) => c.sceneId === targetSceneId);
    const scene = p.scenes.find((s) => s.id === targetSceneId);
    if (!target || !scene || scene.loose) throw new Error(`Pick one of the screenplay's scenes: ${attachChoices().map((c) => c.label).join('; ') || 'the screenplay has none yet'}.`);
    const rows = p.shotRows.filter((r) => r.sceneId === looseSceneId).sort((a, b) => a.order - b.order);
    const cov = p.coverage?.[looseSceneId];
    if (!rows.length && !cov) throw new Error('Nothing to attach yet — put a person or a camera in the room first.');
    coverageStep(`Attach to ${scene.heading}`, () => {
        const st = useProjectStore.getState();
        const now = st.project!;
        const after = 1 + Math.max(-1, ...now.shotRows.filter((r) => r.sceneId === targetSceneId).map((r) => r.order));
        const ids = rows.map((r) => r.id);
        const shotRows = now.shotRows.map((r) => (r.sceneId === looseSceneId ? { ...r, sceneId: targetSceneId, order: after + ids.indexOf(r.id) } : r));
        const coverage = { ...(now.coverage ?? {}) };
        if (cov) { delete coverage[looseSceneId]; coverage[targetSceneId] = mergeCoverage(coverage[targetSceneId], cov, targetSceneId); }
        st.restoreProjectFields({ shotRows, coverage });
    });
    useProjectStore.getState().updateScene(looseSceneId, { attachedTo: targetSceneId });
    const back = useProjectStore.getState().project!;
    if (back.shotRows.some((r) => r.sceneId === looseSceneId) || (cov && !back.coverage?.[targetSceneId])) {
        throw new Error(`The blocking did not move into ${scene.heading}.`);
    }
    const n = rows.length;
    return { sceneId: targetSceneId, heading: scene.heading, shots: n,
        words: `Attached to ${target.label}: the blocking${n ? ` and ${n} shot${n === 1 ? '' : 's'}` : ''} ${n ? 'are' : 'is'} in that scene now (Ctrl+Z puts ${n ? 'them' : 'it'} back).` };
}
