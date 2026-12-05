/* ═══════════════════════════════════════════════════════════════
   blocking-3d-fix / -polish (owner 2026-11-29: "identify the characters WITHOUT names, by colour") — THE one colour
   of a person on the Blocking diagram / floor plan (2D) AND in the 3D set (Shot mode stand-ins). PURE.
     PERSON_PALETTE        the Okabe–Ito colour-blind-safe set (Okabe & Ito 2008, https://jfly.uni-koeln.de/color/ ,
                           values copied verbatim; its black swapped for Paul Tol's olive #999933,
                           https://personal.sron.nl/~pault/ — black can't be seen on the dark diagram). ORDER = pick
                           order: the first 5 are the most different hues; yellow / blue (look like orange / sky blue)
                           come after
     personColours(ids, saved)   id → colour for ONE scene. A saved Bible `markColour` wins (stable for the whole
                           project); an unsaved person gets pickHue (what keepPersonColours then saves). Two people in
                           the scene never share a colour or a look-alike pair ({sky blue, blue}, {orange, yellow})
                           while another hue is free — then the later id (sorted) gets that free hue for this scene
     savedColoursOf(bible) the Bible's saved marks (id → markColour)
     newMarkColours(ids, saved)  the colours to SAVE for the scene's people who have none yet
     personColourOf(cov, id, bible)   a person's colour in a scene (2D diagram + 3D stand-in read this one function)
   Cameras are NEVER from this palette (blocking-figures CAMERA_* = neutral slate).
   ═══════════════════════════════════════════════════════════════ */

import type { SceneCoverage } from './model';

// orange, sky blue, bluish green, vermillion, reddish purple, then yellow, blue, olive
export const PERSON_PALETTE = ['#E69F00', '#56B4E9', '#009E73', '#D55E00', '#CC79A7', '#F0E442', '#0072B2', '#999933'] as const;

/** Hues that read as the same on a small mark. */
const LOOK_ALIKE: Record<string, string> = { '#56B4E9': '#0072B2', '#0072B2': '#56B4E9', '#E69F00': '#F0E442', '#F0E442': '#E69F00' };

type Saved = Readonly<Record<string, string | undefined>>;

const clash = (c: string, taken: ReadonlySet<string>) => taken.has(c) || (!!LOOK_ALIKE[c] && taken.has(LOOK_ALIKE[c]));

/** The hue for a new person: free in the scene and no look-alike of a taken one (else just free, else any), the least
 *  used in the whole project, ties → palette order. */
function pickHue(taken: ReadonlySet<string>, use: ReadonlyMap<string, number>): string {
    const pool = [PERSON_PALETTE.filter((c) => !clash(c, taken)), PERSON_PALETTE.filter((c) => !taken.has(c)), [...PERSON_PALETTE]].find((p) => p.length)!;
    return pool.reduce((best, c) => ((use.get(c) ?? 0) < (use.get(best) ?? 0) ? c : best));
}

function useOf(saved: Saved): Map<string, number> {
    const use = new Map<string, number>();
    for (const c of Object.values(saved)) if (c) use.set(c, (use.get(c) ?? 0) + 1);
    return use;
}

/** id → colour for one scene's people (see header). Same answer whatever the ids' order. */
export function personColours(ids: readonly string[], saved: Saved = {}): Map<string, string> {
    const sorted = [...new Set(ids)].sort();
    const use = useOf(saved);
    const out = new Map<string, string>(), taken = new Set<string>();
    const put = (id: string, c: string) => { out.set(id, c); taken.add(c); };
    // saved marks first (they are the person's colour everywhere); a clash with an earlier one → a free hue here
    for (const id of sorted) { const c = saved[id]; if (c) put(id, clash(c, taken) && PERSON_PALETTE.some((x) => !clash(x, taken)) ? pickHue(taken, use) : c); }
    for (const id of sorted) if (!saved[id]) { const c = pickHue(taken, use); put(id, c); use.set(c, (use.get(c) ?? 0) + 1); }
    return out;
}

/** The scene's people with no saved mark yet → the colour to save (= what personColours shows them now). */
export function newMarkColours(ids: readonly string[], saved: Saved): Map<string, string> {
    const all = personColours(ids, saved);
    return new Map([...all].filter(([id]) => !saved[id]));
}

export function savedColoursOf(bible: readonly { id: string; markColour?: string }[] | undefined): Record<string, string> {
    const out: Record<string, string> = {};
    for (const e of bible ?? []) if (e.markColour) out[e.id] = e.markColour;
    return out;
}

/** A person's colour in a scene (2D diagram + 3D stand-in read this one function). */
export function personColourOf(cov: Pick<SceneCoverage, 'actorPositions'>, id: string, bible?: readonly { id: string; markColour?: string }[]): string {
    return personColours([...Object.keys(cov.actorPositions ?? {}), id], savedColoursOf(bible)).get(id)!;
}
