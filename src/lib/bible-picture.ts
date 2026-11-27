/* ═══════════════════════════════════════════════════════════════
   Bible card picture — ONE way to make a card's picture
   ───────────────────────────────────────────────────────────────
   The same call the Story Bible's own "Generate" button makes
   (/api/bible-auto-roll, Nano Banana on the user's Google or fal key),
   and the same save (persistBibleImage → Bin + version history). The
   AD uses this so a picture made in the chat IS the Bible card's
   picture — one place per fact (the owner, 2026-10-15).

   mode: 'generate' (first take) · 'redo' (fresh take, same brief) ·
         'change' (keep it, apply the director's note) ·
         'surprise' (a bold different take on the same card).
   ═══════════════════════════════════════════════════════════════ */

import { useProjectStore } from '@/stores/project-store';
import { bibleEntitiesToProductionBibles } from '@/lib/project-bible-adapter';
import * as bibleActions from '@/lib/bible-actions';
import { persistBibleImage } from '@/lib/bible-media';
import { getProviderConfig } from '@/lib/providerStore';
import { DEFAULT_VISUAL_STYLE } from '@/lib/imageTypes';
import { pickedImageEngine } from '@/lib/image-make';
import { pictureCell } from '@/lib/image-tools/picture-cell';
import { contradictsCard } from '@/lib/bible-card-check';
import type { PictureTier } from '@/lib/resolution-floor';
import { bell } from '@/stores/error-log-store';

export type BiblePictureMode = 'generate' | 'redo' | 'change' | 'surprise';
type CardKind = 'character' | 'location' | 'object';

export interface BiblePictureResult { ok: boolean; message: string; imageUrl?: string; kind?: CardKind; name?: string }

/** The model for Story Bible pictures: the one the director CHOSE in the Model menu (same pick as the image tool
 *  and storyboard — one choice, every door). Maya test hole #13: this used to ignore the pick, so with a Google key
 *  portraits ran on Nano Banana 2 while every label said Pro. Nothing chosen → Nano Banana by the user's key. */
// BRIDGE-S3 (2026-11-06): no more hand-picked nano-banana/fal-nano-banana fallback —
// that silently decided the ENGINE by which key happened to be set, bypassing the
// Studio Bridge's own priority. A null return now means "no explicit pick — send the
// whole key bag to the Bridge with NO preferredProvider and let route() choose."
export function bibleImageProvider(want?: string): { providerId: string; modelId: string } | null {
    // MONEY-GRID: a NAMED engine goes through the one decider (picture-cell) — exactly it, or a loud refusal.
    if (want?.trim()) {
        const cell = pictureCell('text-to-image', want, {}, 'Story Bible picture');
        if ('error' in cell) throw new Error(cell.error);
        return { providerId: cell.engine.providerId, modelId: cell.engine.modelId };
    }
    try {
        const picked = pickedImageEngine('text-to-image');
        if (picked) return { providerId: picked.providerId, modelId: picked.modelId };
    } catch { /* no Model menu state (server/tests) — Bridge decides below */ }
    return null;
}

function noteFor(mode: BiblePictureMode, note?: string, who?: string): string | undefined {
    const parts: string[] = [];
    // The Bible's portrait recipe says "one person" — say plainly what this card really is,
    // so a pigeon, a dog or a robot is drawn as itself, not as a person.
    if (who) parts.push(who);
    if (mode === 'change' && note?.trim()) parts.push(note.trim());
    if (mode === 'surprise') parts.push('Surprise me: a bold, clearly different interpretation of this same card — new angle, light and staging — keeping who or what it is.');
    return parts.length ? parts.join(' ') : undefined;
}

export async function makeBibleCardPicture(cardId: string, mode: BiblePictureMode = 'generate', note?: string, engine?: string, target?: PictureTier): Promise<BiblePictureResult> {
    const e = useProjectStore.getState().project?.bibleEntities.find((x) => x.id === cardId);
    const warn = e ? bibleActions.noLookYet(e) : null;
    if (warn) bell(warn, 'warning', undefined, 'Story Bible');
    const r = await makeCardPicture(cardId, mode, note, engine, target);
    return warn ? { ...r, message: `${warn} ${r.message}` } : r;
}

async function makeCardPicture(cardId: string, mode: BiblePictureMode, note?: string, engine?: string, target?: PictureTier): Promise<BiblePictureResult> {
    const p = useProjectStore.getState().project;
    if (!p) return { ok: false, message: 'No project is open.' };
    const entity = p.bibleEntities.find((e) => e.id === cardId);
    if (!entity) return { ok: false, message: `There's no Bible card with that id.` };
    const kind: CardKind | null = entity.type === 'character' ? 'character' : entity.type === 'location' ? 'location' : entity.type === 'object' ? 'object' : null;
    if (!kind) return { ok: false, message: `"${entity.name}" isn't a character, location or prop card.` };
    if (mode === 'change' && !note?.trim()) return { ok: false, message: 'Tell me what to change.' };
    // Step 4b: the card wins — words that contradict a filled card field stop here, before any spend (the route checks again).
    if (kind === 'character') {
        const w = bibleActions.entryWords(entity);
        const clash = contradictsCard({ name: entity.name, age: entity.age, gender: entity.gender, look: w.look, wardrobe: w.wardrobe }, note);
        if (clash) return { ok: false, message: clash, kind, name: entity.name };
    }

    // Location first: a prop that lives in a place waits for that place's picture, then is made on it.
    const home = kind === 'object' && entity.homeLocationId ? p.bibleEntities.find((e) => e.id === entity.homeLocationId) : undefined;
    if (home && !(home.media?.imageRef || home.imageUrl)) {
        return { ok: false, message: `Make ${home.name}'s picture first — ${entity.name} sits on its surfaces.` };
    }

    // BRIDGE-S3: prov is only an EXPLICIT Model-menu pick now — null means "let the
    // Bridge decide." Only block here when NO key at all can run text-to-image; the
    // message comes from missingKeyMessage (the manifests), never a hand-written list.
    let prov: ReturnType<typeof bibleImageProvider>;
    try { prov = bibleImageProvider(engine); } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) }; }
    if (!prov) {
        const { buildKeyBag } = await import('@/lib/ai/key-bag');
        const { canRun, missingKeyMessage } = await import('@/lib/studio-bridge/key-access');
        const bag = buildKeyBag(getProviderConfig() as unknown as Record<string, string | undefined>);
        if (!canRun('text-to-image', bag)) {
            return { ok: false, message: missingKeyMessage('text-to-image', bag) };
        }
    }

    const bibles = bibleEntitiesToProductionBibles(p.bibleEntities);
    // One Story Bible: the entry's own look + wardrobe (the same words Characters & Places and the Story Bible show).
    const words = bibleActions.entryWords(entity);
    const looksLike = [words.look, words.wardrobe ? `wearing ${words.wardrobe}` : ''].filter((x) => x && String(x).trim()).join(', ');
    const who = kind === 'character' && looksLike ? `This is ${entity.name}: ${looksLike}. Draw exactly that.` : undefined;
    // Maya test hole #9: an 'if it is an animal or a creature…' clause here made the model draw people AS animals
    // (Sal a badger, Deke a bear) or refuse ('which animal?'). The card's own words already say what it is.
    let settingImageUrl: string | undefined;
    if (home) {
        try {
            const { getMedia } = await import('@/lib/media-store');
            const blob = home.media?.imageRef ? await getMedia(home.media.imageRef) : null;
            if (blob) settingImageUrl = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(blob); });
            else if (home.imageUrl && !home.imageUrl.startsWith('blob:')) settingImageUrl = home.imageUrl;
        } catch { /* reported just below */ }
        if (!settingImageUrl) return { ok: false, message: `Couldn't read ${home.name}'s picture to place ${entity.name} in it — redo ${home.name}'s picture and try again.` };
    }
    const body = {
        characters: kind === 'character' ? bibles.characters.filter((c) => c.id === cardId) : [],
        locations: kind === 'location' ? bibles.locations.filter((l) => l.id === cardId) : [],
        objects: kind === 'object' ? bibles.objects.filter((o) => o.id === cardId).map((o) => (home ? { ...o, settingName: home.name, settingImageUrl } : o)) : [],
        worldContext: p.name,
        visualStyle: p.visualStyle ?? DEFAULT_VISUAL_STYLE,
        // Only set when the director explicitly picked an engine in the Model menu —
        // omitted otherwise so the Bridge's own priority (by whichever key is held)
        // decides, instead of this call hand-picking one (BRIDGE-S3).
        ...(prov ? { providerId: prov.providerId, modelId: prov.modelId } : {}),
        providerKeys: getProviderConfig(),
        userNote: noteFor(mode, note, who),
        // AD-FIX H3 (KR4-11): a size the director asked (makeBiblePicture `size`) — the same send the pay card sized
        ...(target ? { resolution: target } : {}),
    };
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    // Honest job progress: the same Bible job row the card's Generate reports (one list, by entry id).
    const jobs = await import('@/stores/job-status-store');
    const jobId = `bible:${cardId}`;
    jobs.startJob({ id: jobId, kind: 'picture', engine: prov?.modelId ?? 'the picture engine', what: `${entity.name}'s picture`,
        target: { kind: 'bible-entry', id: cardId, page: 'bible' }, estimate: { channel: 'image', ...(prov?.modelId ? { model: prov.modelId } : {}) } });
    const res = await fetch('/api/bible-auto-roll', { method: 'POST', headers: await getAuthHeaders(), body: JSON.stringify(body) }).catch((e: unknown) => {
        jobs.failJob(jobId, e instanceof Error ? e.message : String(e), 'unknown');
        throw e;
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({} as Record<string, string>));
        const why = `The picture for "${entity.name}" didn't come back: ${err.error || err.message || `HTTP ${res.status}`}`;
        jobs.failJob(jobId, why, 'unknown');
        return { ok: false, message: why };
    }
    const data = await res.json();
    jobs.finishJob(jobId); // the card shows the picture from here (its own save + check follow, loud on failure)
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch { /* usage is bookkeeping only */ }
    const list = (data[kind === 'object' ? 'objects' : `${kind}s`] || []) as { id: string; imageUrl: string | null; error?: string }[];
    const hit = list.find((r) => r.id === cardId);
    if (!hit?.imageUrl) return { ok: false, message: `The picture for "${entity.name}" didn't come back${hit?.error ? `: ${hit.error}` : '.'}` };

    // Same as the Bible's Generate: show it on the card, then save it for good (Bin + takes).
    if (kind === 'character') bibleActions.updateCharacter(cardId, { imageUrl: hit.imageUrl });
    else if (kind === 'location') bibleActions.updateLocation(cardId, { imageUrl: hit.imageUrl });
    else bibleActions.updateObject(cardId, { imageUrl: hit.imageUrl });
    const saved = await persistBibleImage(kind, cardId, hit.imageUrl, { tool: ({ generate: 'Generate', redo: 'Redo', change: 'Change', surprise: 'Surprise' } as const)[mode] }); // the version's tag (BIBLE CARD VERSIONS)
    if (!saved) return { ok: false, message: `Made the picture for "${entity.name}" but it couldn't be saved to the Bin.`, imageUrl: hit.imageUrl, kind, name: entity.name };
    const verb = mode === 'generate' ? 'Made' : mode === 'redo' ? 'Redid' : mode === 'change' ? 'Changed' : 'Made a surprise take of';
    // The AD's eye looks at what came back BEFORE anyone says "made" (Maya test #10/#11: a badger was reported
    // "Made"). Same function for the button and the AD, so both get the verdict. A mismatch is NOT a success.
    const savedRef = useProjectStore.getState().project?.bibleEntities.find((e) => e.id === cardId)?.media?.imageRef;
    let look: string;
    try {
        const { checkPictureAgainstCard, autoLine } = await import('@/lib/assistant-director/ad-continuity');
        const v = await checkPictureAgainstCard(entity, savedRef, hit.imageUrl, { auto: true });
        if (v.ok && v.issues.length > 0) {
            return { ok: false, message: `${verb} the picture for "${entity.name}", but the continuity check says it does NOT match the Story Bible entry: ${v.issues.map((i) => i.what).join(' ')} It is saved as a take — redo it or change the entry.`, imageUrl: hit.imageUrl, kind, name: entity.name };
        }
        look = autoLine(v) ? ` ${autoLine(v)}` : '';
    } catch (e) { look = ` (The continuity check against the Story Bible entry didn't run: ${e instanceof Error ? e.message : 'unknown error'}.)`; }
    return { ok: true, message: `${verb} the picture for "${entity.name}".${look}`, imageUrl: hit.imageUrl, kind, name: entity.name };
}
