/* ═══════════════════════════════════════════════════════════════
   t_06153ebc — what ONE Storyboard picture SENDS to the model (Coverage wording, COVERAGE-PLAN §1d / §1).

   The job: when a shot has a made background crop, the picture request carries
     (1) that crop as the FIRST reference image ("Image 1 is the background behind them …"),
     (2) then each in-frame character's Story Bible picture,
     and the prompt says which reference is which. Shots with no crop are unchanged.

   ONE source (same as the card + the AD): the crop comes from `backgroundCropFor` /
   `readShotBackgroundCrop` (the t_fecded87 lens crop), the characters from `shotCast`
   + `shotReferenceKeys` (the shot's own ticked pictures). The card's "Sent: …" line and
   the render both call THIS — one function.

   PURE-ish: reads the open project + screenplay (no network, no React, no randomness).
   Ids everywhere; array order means nothing (Bible order for characters). The MediaKey → URL
   step happens in the render through the media vault — never a blob: URL here.
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import type { Project } from '@/lib/schema';
import type { SceneCoverage, SavedBackgroundCrop } from './model';
import { backgroundCropFor, type ShotBackgroundCropView } from '@/components/coverage/background-crop-actions';
import { coverageAsShown } from '@/components/coverage/coverage-actions';
import { shotCast, shotBibleContext, shotReferenceKeys, placeShots } from '@/lib/shot-bible-context';
import { isUnseenVoice } from '@/lib/character-kind';
import { KEEP_PLATE_TEXT_WORDS } from './clean-plate';
import { isIngredientOn, castIngredientId } from '@/lib/shot-ingredients';

/** Slug a label to a safe filename: a-z0-9 and dashes only. */
function slugify(s: string): string {
    return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'ref';
}

/** One reference picture the model will receive, in send order. */
export interface SentRef {
    /** 'background' = the lens crop; 'character' = a Bible picture of someone in frame. */
    kind: 'background' | 'character';
    /** "background North (85mm crop)" · "Conductor" — the words the card shows and the prompt names. */
    label: string;
    /** The Bin key (MediaKey). Resolved to a URL by the render through the media vault, never a blob: here. */
    mediaKey: string;
    /** Bible id of the character (kind='character' only) — identity, never position. */
    entityId?: string;
    /** Filename sent to the bridge: slugged label, unique within this shot (e.g. 'conductor.jpg', 'maya-2.jpg'). */
    filename: string;
}

export interface ShotSentRefs {
    /** Ordered: the background crop first, then characters by Bible order. Empty = nothing extra to send. */
    refs: SentRef[];
    /**
     * The sentence prepended to the prompt naming which reference is which
     * ("References sent: Image 1 is the background North (85mm crop), the room behind them. Image 2 is Conductor.").
     * '' when nothing is sent.
     */
    promptLead: string;
    /** "background North (85mm crop) + Conductor" — exactly what was sent, for the card ("Sent: …"). */
    words: string;
    /** The made crop (null when the shot has none, or it is stale). */
    crop: SavedBackgroundCrop | null;
    /** Loud words when the crop exists but is out of date (the render sends WITHOUT it and says so). '' otherwise. */
    staleWords: string;
}

/** The stale-crop words: the crop is saved but the camera/lens/pictures moved on. */
export const STALE_CROP_WORDS = 'background view out of date — press Make background view';

function project(): Project | undefined {
    return useProjectStore.getState().project ?? undefined;
}

/** The scene + coverage line that hold this shot (identity by shot id, never position). */
function lineOfShot(p: Project, shotId: string): { sceneId: string; lineId: string; cov: SceneCoverage } | null {
    const coverage = p.coverage;
    if (!coverage) return null;
    for (const [sceneId, cov] of Object.entries(coverage)) {
        const line = cov.lines.find((l) => l.shotId === shotId);
        if (line) return { sceneId, lineId: line.id, cov };
    }
    return null;
}

/** AD-P1: the scene + coverage line that hold this shot, by shot id (lineOfShot, exposed — no new logic). */
export function shotCoverageLine(shotId: string): { sceneId: string; lineId: string } | null {
    const p = project();
    const found = p ? lineOfShot(p, shotId) : null;
    return found ? { sceneId: found.sceneId, lineId: found.lineId } : null;
}

/** The characters in frame for this shot, in Bible order, with the ONE picture each sends. */
function inFrameCharacters(p: Project, shotRowId: string): SentRef[] {
    const shot = p.shotRows?.find((r) => r.id === shotRowId);
    if (!shot || !p.bibleEntities) return [];
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    const cast = shotCast(shot, lines, p.bibleEntities, p); // t_f7da2c22: the camera decides who is in frame
    // shotBibleContext gives each character their ticked pictures (refsSent) — the SAME set the
    // render sends today ("what's ticked is what's sent").
    const place = placeShots(p.shotRows ?? [], lines, p.scenes).get(shotRowId) ?? {};
    const ctx = shotBibleContext(shot, place, p.bibleEntities, cast.all, p.id);
    const out: SentRef[] = [];
    for (const key of shotReferenceKeys(ctx)) {
        const ent = p.bibleEntities.find((e) => e.id === key.entityId);
        if (!ent || isUnseenVoice(ent.name)) continue; // never a body, even if a picture was cached
        if (!isIngredientOn(shot, castIngredientId(ent.id))) continue; // Job 15: cast switched off on the card → not sent, not named
        // Character filename = slug of character name (owner #16: files named after character)
        // e.g. "Sal" → "sal.jpg", "Maya" → "maya.jpg"
        const baseFilename = slugify(ent.name) + '.jpg';
        out.push({ kind: 'character', label: key.label, mediaKey: key.mediaKey, entityId: key.entityId, filename: baseFilename });
    }
    return out;
}

/**
 * What ONE Storyboard picture sends, in order: the background crop first (when made + current),
 * then each in-frame character's Bible picture, plus the prompt sentence naming them.
 * null = the shot has no coverage (the request is exactly as before).
 */
export function shotSentRefs(shotId: string | null | undefined): ShotSentRefs | null {
    if (!shotId) return null;
    const p = project();
    if (!p?.coverage) return null;
    const found = lineOfShot(p, shotId);
    if (!found) return null;

    const refs: SentRef[] = [];
    const leads: string[] = [];
    let crop: SavedBackgroundCrop | null = null;
    let staleWords = '';

    // ── 1. the background behind the subject, rendered from the location's 3D set (the FIRST image) ──
    let view: ShotBackgroundCropView | null;
    try {
        // Read the cameras AS SHOWN (shot-list lens/size applied) — the same view "Make background view" cuts from.
        // Raw coverage here made a just-recut crop look stale whenever the shot list changed a lens (live: Maya 1D, 200mm).
        view = backgroundCropFor(p, coverageAsShown(found.cov), found.lineId, 'start');
    } catch {
        // no coverage line / bad id — the crop step is simply skipped (the render's own read reports loudly)
        view = null;
    }
    // Job 15: Background switched off on the card → no crop sent (and no stale warning: it is not wanted).
    if (!isIngredientOn(p.shotRows?.find((r) => r.id === shotId), 'background')) view = null;
    if (view && view.made) {
        crop = view.made;
        const filename = 'background.jpg'; // owner #16: background.jpg
        refs.push({ kind: 'background', label: `background ${view.words}`, mediaKey: view.made.mediaKey, filename });
    } else if (view && foundSavedCrop(found.cov, found.lineId)) {
        // A crop WAS saved for this shot but currentBackgroundCrop rejected it (poseKey changed, or an old
        // side-picture cut from before t_673ac818 / the set is gone) → stale, said loudly, never sent.
        staleWords = STALE_CROP_WORDS;
    }

    // ── 2. the characters in frame, by Bible id ──
    const characters = inFrameCharacters(p, shotId);
    refs.push(...characters);

    // ── De-duplicate filenames: same name twice → -2, -3, etc. ──
    // Loop on a `used` Set so a name can never collide with an already-used one
    // (e.g. a.jpg, a.jpg, a-2.jpg must end up three different names).
    const used = new Set<string>();
    for (const ref of refs) {
        let base = ref.filename;
        let attempt = base;
        let n = 2;
        while (used.has(attempt)) {
            attempt = base.replace(/\.jpg$/, `-${n}.jpg`);
            n++;
        }
        ref.filename = attempt;
        used.add(attempt);
    }

    // ── build the prompt sentence naming which reference is which ──
    if (view?.made) {
        // t_7cb3e3af: a cleaned plate's signs are already right — the picture must not re-letter them.
        const keep = view.made.cleaned ? ` ${KEEP_PLATE_TEXT_WORDS}` : '';
        leads.push(`Image 1 is the ${refs[0].label}, the room behind them.${keep}`);
    }
    let idx = refs[0]?.kind === 'background' ? 2 : 1;
    for (const c of characters) {
        leads.push(`Image ${idx} is ${c.label.split(' · ')[0]}.`);
        idx++;
    }

    return {
        refs,
        promptLead: leads.length ? `References sent: ${leads.join(' ')}` : '',
        words: refs.map((r) => r.label).join(' + '),
        crop,
        staleWords,
    };
}

/** Is a crop saved for this shot's first frame at all (regardless of whether it is still current)? */
function foundSavedCrop(cov: SceneCoverage, lineId: string): boolean {
    return !!cov.backgroundCrops?.[lineId]?.start;
}
