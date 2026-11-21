/* ═══════════════════════════════════════════════════════════════
   t_7cb3e3af — the CLEAN PLATE: the words + sizes for the one image-model pass that turns a raw 3D set view
   (scan damage, gibberish signs like "ACRIES DINER") into a clean film frame of the same set.
   PURE: no network, no stores, no randomness. The call itself lives in
   components/coverage/background-crop-actions.ts (makeShotBackgroundCrop → cleanPlateWithImageModel).

   The prompt is Axon's proven rig word for word (~/StoryTown/render-tests/previz-proof/final/clean.py,
   gemini-3-pro-image-preview, 17 s: layout untouched, "ACRIES" → "ROSIE'S DINER").
   ═══════════════════════════════════════════════════════════════ */

export interface CleanPlatePromptInput {
    /** The location's Story Bible name ("INT. ROSIE'S DINER - NIGHT" → the sign reads "ROSIE'S DINER"). */
    placeName: string;
    /** Only when the Bible text states one ("1950s"); otherwise omit — never guessed. */
    period?: string | null;
}

/** "INT. ROSIE'S DINER - NIGHT" → "ROSIE'S DINER" (the words a sign would carry; no INT./EXT., no time of day). */
export function placeNameOf(bibleName: string): string {
    const raw = String(bibleName ?? '').trim();
    const name = raw
        .replace(/^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\/E\.?|INT\.|EXT\.|INT\b|EXT\b)\s*/i, '')
        .replace(/\s+[-–—]\s+[^-–—]*$/, '')
        .replace(/[.\s]+$/, '')
        .trim();
    return name || raw;
}

const NAMED_DECADES = 'twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties';

/**
 * The period, ONLY when the Bible text states one: a decade ("1950s", "'50s", "the fifties") or a year ("1962").
 * null = nothing stated → the prompt leaves the period out.
 */
export function periodOf(texts: ReadonlyArray<string | null | undefined>): string | null {
    const all = texts.filter(Boolean).join(' ');
    if (!all) return null;
    const decade = /\b(1[5-9]\d0s|20[0-9]0s)\b/.exec(all);
    if (decade) return decade[1];
    const short = /(?:^|\s)[‘'’](\d0s)\b/.exec(all);
    if (short) return `'${short[1]}`;
    const named = new RegExp(`\\bthe\\s+(${NAMED_DECADES})\\b`, 'i').exec(all);
    if (named) return `the ${named[1].toLowerCase()}`;
    const year = /\b(1[5-9]\d\d|20[0-9]\d)\b/.exec(all);
    if (year) return year[1];
    return null;
}

/** THE clean-plate prompt (clean.py's P, word for word; the period goes in only when stated). */
export function cleanPlatePrompt({ placeName, period }: CleanPlatePromptInput): string {
    const place = String(placeName ?? '').trim();
    const per = String(period ?? '').trim();
    const periodWords = per ? `this place and its period (${per})` : 'this place and its period';
    // Axon (integration): v2 rig = ~/StoryTown/render-tests/previz-proof/final/clean2.py — full clean-up + legible text.
    return `This is a rough still rendered from a 3D scan of a real film set. Re-photograph it: return the same shot as a clean, sharp, high-resolution photograph, as if taken on a cinema camera on the day.
LOCKED (never change): camera position, lens, framing and perspective; every wall, window, counter, seat, fixture and prop stays exactly where it is, same size, shape, colour and material. Do not add, remove or move anything. No people.
FIX ALL scan damage everywhere in the frame: blur and softness, smudges and smears, streaks, stretched or melted shapes, holes, floating specks, noise, warped or doubled edges, muddy textures. Give every surface crisp real detail (chrome, tile, vinyl, wood, glass), straight lines straight, clean edges, natural light falloff and shadows. Keep the light direction, colour and time of day.
TEXT: every piece of text (signs, menus, boards, labels, posters, screens) is crisp, correctly spelled, real words that fit ${periodWords}. A sign naming the place reads "${place}". Elsewhere use short plain believable words (MENU, COFFEE, PIE, OPEN, prices). Never gibberish, never invented letters. Text too small to read stays small and plausible.`;
}

/** "3:2" for 1536 × 1024 (the raw view's own shape). */
export function aspectRatioOf(w: number, h: number): string {
    const W = Math.round(w), H = Math.round(h);
    if (!(W > 0 && H > 0)) throw new Error('The 3D set view has no size.');
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    const g = gcd(W, H);
    return `${W / g}:${H / g}`;
}

export type CleanPlateResolution = '1K' | '2K' | '4K';
/** The long edge each size label gives. */
export const RESOLUTION_PX: Record<CleanPlateResolution, number> = { '1K': 1024, '2K': 2048, '4K': 4096 };

/**
 * The size to ask for: the LARGEST the model offers (its `maxRes` label, e.g. "4K"), and never one whose long
 * edge is smaller than the raw view (a 1536 × 1024 view never asks for 1K). Unknown max → the smallest size that
 * still covers the raw view.
 */
export function cleanPlateResolution(maxRes: string | null | undefined, rawW: number, rawH: number): CleanPlateResolution {
    const need = Math.max(rawW, rawH);
    const covers = (r: CleanPlateResolution) => RESOLUTION_PX[r] >= need;
    const m = String(maxRes ?? '').trim().toUpperCase();
    const offered: CleanPlateResolution | null = m.startsWith('4K') ? '4K' : m.startsWith('2K') ? '2K' : m === '1.5K' || m === '1K' ? '1K' : null;
    if (offered && covers(offered)) return offered;
    return (['1K', '2K', '4K'] as const).find(covers) ?? '4K';
}

/** The plain line when the clean pass failed (shot card, toast, AD). */
export function cleanFailedWords(reason: string): string {
    const r = String(reason ?? '').trim().replace(/[.\s]+$/, '') || 'no reason given';
    return `Clean-up didn't run: ${r}. Using the raw 3D set view.`;
}

/** Added to the picture prompt's lead when the background is a cleaned plate. */
export const KEEP_PLATE_TEXT_WORDS = 'Keep its signs and text exactly as they are.';

/** The crop words for a cleaned plate: "3D set view (35mm), cleaned". */
export function cleanedWords(words: string): string {
    return /,\s*cleaned$/.test(words) ? words : `${words}, cleaned`;
}
