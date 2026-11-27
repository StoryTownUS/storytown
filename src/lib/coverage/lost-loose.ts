/* LOST LOOSE SCENES (2026-11-09). A Coverage & Blocking card's loose scene (Scene.loose) was dropped on project load by
   project-store purgeOrphanScenes (0 shots + a heading that isn't INT./EXT. — a loose scene is named after its place, and
   "Attach to scene" moves every shot out of it). The card kept its sceneId; its cameras sat in the screenplay scene.
   The certain marker: every camera the card made is a shot row tied to the loose scene's made-up line
   `loose:<looseSceneId>` (coverage-actions looseLineId), and the attach keeps that tie. PURE: no store. */

import { createScene, type BibleEntity, type Project, type Scene, type ShotRow } from '../schema';

const LOOSE_LINE = 'loose:';   // = coverage-actions looseLineId(id) — kept literal so the store needn't import the Coverage page

/** The screenplay scene a missing loose scene's cameras now sit in — only when ALL of them sit in one live scene. */
export function lostLooseHome(p: { scenes: readonly Scene[]; shotRows: readonly ShotRow[] }, looseId: string): Scene | null {
    if (p.scenes.some((s) => s.id === looseId)) return null;
    const rows = p.shotRows.filter((r) => r.sourceLineIds?.includes(LOOSE_LINE + looseId));
    const homes = new Set(rows.map((r) => r.sceneId));
    if (homes.size !== 1) return null;
    const home = p.scenes.find((s) => s.id === rows[0].sceneId);
    return home && !home.loose ? home : null;
}

/** The plain words for a card / AD tool whose scene is gone. */
export function lostLooseMessage(p: { scenes: readonly Scene[]; shotRows: readonly ShotRow[] }, looseId: string): string {
    const home = lostLooseHome(p, looseId);
    return home
        ? `This card's blocking moved into the screenplay scene "${home.heading}" (scene ${home.id}) — reopen the project to reconnect the card, or work on it on the Coverage page.`
        : 'This card\'s blocking can\'t be found — it may have moved to a script scene. Open the Coverage page, or pick a location to start again.';
}

/** Load-time recovery: each missing loose scene whose cameras all sit in one screenplay scene comes back (same id,
 *  hidden, attachedTo that scene) — the card, its camera points and the AD tools find it again. Adds only, never removes. */
export function restoreLostLooseScenes(project: Project, entities: readonly BibleEntity[] = project.bibleEntities ?? []): Project {
    const ids = new Set<string>();
    for (const r of project.shotRows) for (const l of r.sourceLineIds ?? []) if (l.startsWith(LOOSE_LINE)) ids.add(l.slice(LOOSE_LINE.length));
    const back: Scene[] = [];
    for (const id of ids) {
        const home = lostLooseHome(project, id);
        if (!home) continue;
        const locId = project.shotRows.find((r) => r.sourceLineIds?.includes(LOOSE_LINE + id) && r.locationId)?.locationId;
        const name = entities.find((e) => e.id === locId)?.name ?? 'Coverage & Blocking';
        back.push({ ...createScene(name, project.scenes.length + back.length), id, location: name, loose: true, attachedTo: home.id });
    }
    if (!back.length) return project;
    console.warn(`[project-store] Brought back ${back.length} Coverage & Blocking scene(s) an older load dropped: ${back.map((s) => s.id).join(', ')}`);
    return { ...project, scenes: [...project.scenes, ...back] };
}
