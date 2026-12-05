/* ═══════════════════════════════════════════════════════════════
   THE SHOT PACKAGE — Step 4 (owner 2026-11-16): every Storyboard shot gets its FULL package from the technical
   script, or a loud stop. Never a picture from an old / empty prompt (a tester S18: a Teresa close-up on a grey wall,
   bios of people not in frame, no room, no moment).

   ONE pure function: `buildShotPackage(row, project, lines)` →
     words     the shot's tech lines' words, in order (no tech lines → its script words / card action: today's path)
     present   the people PRESENT on those lines (dialogue speaker unless 'voice'), each with their Bible card's
               age / look / wardrobe; with a placed camera, only those the camera sees. photo / mentioned / memory /
               voice are NEVER cast.
     location  the location card (+ whether its 3D set exists)
     props     prop cards named on the lines; a person only in a PHOTO rides along as the photo (a prop), never cast
     shot      size / lens / move / angle / view type (insert, POV) from the shot card
     lineReads S24: for each DIALOGUE tech line the shot covers → its selected line read (media key, speaker id, length,
               stale = the line changed since the read) or 'missing'. A voice-only speaker is read, never cast.
   Every field says where it came from (`from`). `packageStop(pkg)` = ONE plain message naming what is missing, with
   a fix where one exists ("Open Amanda's card"), or null. The Prompt Composer reads `packageSheet(pkg)`.
   Readers: lib/shot-description/write.ts (the Composer + THE picture gate both doors use). Identity by id.
   ═══════════════════════════════════════════════════════════════ */

import type { BibleEntity, Project, Scene, ShotRow, TechLine } from '@/lib/schema';
import type { ScreenplayLine } from '@/lib/screenplay-model';
import { techLinesOfShot, castOfLines, nameOfIn } from '@/lib/technical-script/tech-lines';
import { shotCast, shotScriptText } from '@/lib/shot-bible-context';
import { findEntryByName } from '@/lib/entity-name-key';
import { mentions } from '@/lib/character-breakdown';
import { ingredientsOffOf, castIngredientId } from '@/lib/shot-ingredients';
import { sizeLabel } from '@/lib/coverage/lining';
import { lineReadsOfLines, type PackageLineRead } from '@/lib/line-reads';

export type PackageFrom = 'tech-lines' | 'script' | 'shot-card' | 'story-bible' | 'scene-heading';

export interface PackagePerson {
    id: string;
    name: string;
    /** false = the line names this id but no Story Bible card exists (a stop). */
    hasCard: boolean;
    hasPicture: boolean;
    age?: string;
    look?: string;
    wardrobe?: string;
    from: PackageFrom;
}

export interface ShotPackage {
    shotId: string;
    words: { text: string; lines: Array<Pick<TechLine, 'id' | 'kind' | 'text' | 'speaker'>>; from: PackageFrom };
    present: PackagePerson[];
    location: { id: string; name: string; description?: string; set3d: boolean; hasPicture: boolean; from: PackageFrom } | null;
    props: Array<{ id: string; name: string; from: PackageFrom; /** names of people seen in this photo / picture */ shows?: string[]; /** their Bible ids (KLOTHO-A2: their card picture rides in the photo) */ showIds?: string[] }>;
    shot: { size?: string; lens?: string; move?: string; angle?: string; viewType?: string; from: 'shot-card' };
    /** S24: the selected read of each dialogue line the shot covers, or 'missing'. */
    lineReads: PackageLineRead[];
}

export type PackageProject = Pick<Project, 'scenes' | 'bibleEntities'> & Partial<Pick<Project, 'coverage' | 'shotRows' | 'lineReads' | 'lineReadPick'>>;

const hasPic = (e: BibleEntity) => !!(e.media?.imageRef || (e.imageUrl && !e.imageUrl.startsWith('blob:')));

function personOf(id: string, byId: ReadonlyMap<string, BibleEntity>, nameOf: (id: string) => string, from: PackageFrom): PackagePerson {
    const e = byId.get(id);
    if (!e) return { id, name: nameOf(id), hasCard: false, hasPicture: false, from };
    const look = (e.profile?.text ?? '').trim() || e.description?.trim() || undefined;
    return {
        id, name: e.name, hasCard: true, hasPicture: hasPic(e), from,
        ...(e.age?.trim() ? { age: e.age.trim() } : {}),
        ...(look ? { look } : {}),
        ...(e.wardrobe?.trim() ? { wardrobe: e.wardrobe.trim() } : {}),
    };
}

/** THE package for one shot. Pure. `who`: a still holds its first frame's people; a video holds everyone in the shot. */
export function buildShotPackage(row: ShotRow, project: PackageProject, lines: readonly ScreenplayLine[], who: 'first-frame' | 'whole-shot' = 'first-frame'): ShotPackage {
    const scene: Scene | undefined = project.scenes.find((s) => s.id === row.sceneId);
    const bible = project.bibleEntities;
    const byId = new Map(bible.map((e) => [e.id, e]));
    const nameOf = nameOfIn(bible, scene?.techNames);
    const off = ingredientsOffOf(row);
    const tls = techLinesOfShot(row, scene?.techLines ?? []).filter((t) => t.kind !== 'divider');
    const onLines = tls.length > 0;

    // words — the tech lines (in script order); else the card's own words / its script lines (never empty by choice)
    const words: ShotPackage['words'] = onLines
        ? { text: tls.map((t) => t.text.trim()).filter(Boolean).join(' '), lines: tls.map(({ id, kind, text, speaker }) => ({ id, kind, text, ...(speaker ? { speaker } : {}) })), from: 'tech-lines' }
        : row.action?.trim()
            ? { text: row.action.trim(), lines: [], from: 'shot-card' }
            : { text: shotScriptText(row, lines as ScreenplayLine[]), lines: [], from: 'script' };

    // present — ONE source with the card chips and the picture's faces: shotCast (Step 4b) already takes a lined
    // shot's people from the lines' presence (photo / mentioned / memory / voice never cast; the camera narrows)
    const cast = shotCast(row, lines as ScreenplayLine[], bible as BibleEntity[], project);
    const excluded = new Set(row.castExcludeIds ?? []);
    // a person present on the lines with NO Bible card is not in shotCast (it lists cards) — kept here so the stop names them
    const ids = [...(who === 'whole-shot' ? cast.inShot : cast.inFrame), ...castOfLines(tls).filter((id) => !byId.has(id))];
    const present = ids
        .filter((id) => !excluded.has(id) && !off.has(castIngredientId(id)))
        .map((id) => personOf(id, byId, nameOf, onLines ? 'tech-lines' : 'script'));

    // location — the shot card's link, else the scene heading's card
    const locCard = (row.locationId ? byId.get(row.locationId) : undefined)
        ?? (scene?.heading ? findEntryByName(bible, 'location', scene.heading) : undefined);
    const location: ShotPackage['location'] = locCard && locCard.type === 'location'
        ? {
            id: locCard.id, name: locCard.name, set3d: !!locCard.set3d, hasPicture: hasPic(locCard),
            from: row.locationId === locCard.id ? 'shot-card' : 'scene-heading',
            ...(locCard.description?.trim() ? { description: locCard.description.trim() } : {}),
        }
        : null;

    // props — linked on the card + prop cards named on the lines; a photo-only person rides in the photo
    const props: ShotPackage['props'] = [];
    for (const id of row.propIds ?? []) { const e = byId.get(id); if (e) props.push({ id, name: e.name, from: 'shot-card' }); }
    for (const e of bible) {
        if (e.type !== 'object' || props.some((p) => p.id === e.id)) continue;
        if (words.text && mentions(words.text, e.name)) props.push({ id: e.id, name: e.name, from: onLines ? 'tech-lines' : 'script' });
    }
    const inPhoto = [...new Set(tls.flatMap((t) => Object.entries(t.presence).filter(([, st]) => st === 'photo').map(([id]) => id)))]
        .filter((id) => !present.some((p) => p.id === id));
    if (inPhoto.length) {
        const shows = inPhoto.map((id) => byId.get(id)?.name ?? nameOf(id));
        const photo = props.find((p) => /\b(photo|photograph|picture|portrait|frame|snapshot|polaroid)s?\b/i.test(p.name));
        if (photo) { photo.shows = shows; photo.showIds = inPhoto; }
        else props.push({ id: `photo-of:${inPhoto.join('+')}`, name: `a photo of ${shows.join(' and ')}`, from: 'tech-lines', shows, showIds: inPhoto });
    }

    return {
        shotId: row.id, words, present, location, props,
        lineReads: lineReadsOfLines(project, tls),
        shot: {
            from: 'shot-card',
            ...(row.shotFraming ? { size: sizeLabel(row.shotFraming) } : {}),
            ...(row.focalLength ? { lens: String(row.focalLength) } : {}),
            ...(row.movement ? { move: row.movement } : {}),
            ...(row.cameraAngle ? { angle: String(row.cameraAngle) } : {}),
            ...(row.viewType ? { viewType: row.viewType } : {}),
        },
    };
}

export interface PackageStop { message: string; fix?: { label: string; entityId?: string } }

/** ONE plain message naming everything missing (and the fix where one exists), or null = the package is whole. */
export function packageStop(pkg: ShotPackage): PackageStop | null {
    const missing: string[] = [];
    let fix: PackageStop['fix'];
    if (!pkg.words.text.trim()) missing.push('no action words (nothing on the card and no script lines)');
    const noCard = pkg.present.filter((p) => !p.hasCard);
    if (noCard.length) {
        missing.push(`${noCard.map((p) => p.name).join(', ')} ${noCard.length === 1 ? 'is' : 'are'} in the shot but ${noCard.length === 1 ? 'has' : 'have'} no Story Bible card`);
        fix = { label: 'Open the Story Bible' };
    }
    if (!pkg.location) missing.push('no location (the scene has no heading with a Story Bible place)');
    if (!missing.length) return null;
    return { message: `This shot can't be made yet: ${missing.join('; ')}. Nothing was sent.`, ...(fix ? { fix } : {}) };
}

/** The package as the Prompt Composer reads it (plain lines; `from` kept so the writer knows what is the script's). */
export function packageSheet(pkg: ShotPackage): string[] {
    const out: string[] = [];
    if (pkg.location) out.push(`Place (Story Bible): ${pkg.location.name}${pkg.location.description ? ` — ${pkg.location.description}` : ''}${pkg.location.set3d ? ' (its 3D set is built)' : ''}.`);
    for (const p of pkg.present) {
        const bits = [p.age, p.wardrobe ? `wears ${p.wardrobe}` : ''].filter(Boolean);
        out.push(`In the room: ${p.name}${bits.length ? ` (${bits.join('; ')})` : ''}.`);
    }
    for (const pr of pkg.props) out.push(`Prop: ${pr.name}${pr.shows?.length ? ` — ${pr.shows.join(' and ')} appear ONLY in this picture, never in the room` : ''}.`);
    const s = pkg.shot;
    const cam = [s.size, s.lens ? `${s.lens} lens` : '', s.angle, s.move && s.move !== 'static' ? `camera ${s.move}` : '',
        s.viewType === 'insert' ? 'INSERT: a close detail of the object, no faces' : s.viewType === 'pov' ? 'POV: what the character sees' : ''].filter(Boolean);
    if (cam.length) out.push(`Shot card: ${cam.join(', ')}.`);
    return out;
}
