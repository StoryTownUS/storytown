/* ═══════════════════════════════════════════════════════════════
   Coverage — the ready-made LIGHTS (owner 2026-10-29: "two kinds of light source, natural and lamps,
   with different qualities (harsh…). Predetermined, pre-designed by us, the same way we predetermined
   the floor plans."). The light twin of room-library.ts: DATA, designed by us, never invented by the AI
   or free-typed by the user. Blocking → Lights → "+ Light" and the AD (addLibraryLight) pick from here.

     LIGHT_SHELVES       the two shelves: Natural · Lamps
     LIGHT_LIBRARY       every preset: name, shelf, kind, SPREAD, warmth, quality, above, default aim, picture words
     lightPreset(id)     one preset by id (loud when it is not in the library)
     findLightPreset(w)  a preset from words ("a table lamp", "harsh noon sun", "the candles")
     spreadOfLight(l)    how a saved light spreads (its preset, else its kind, else its name)
     bankOfLight(l)      a stage BANK (many lamps on one bar: wash front / top, backlight, coloured wash), or null
     bankShape(plan, l)  the bar's lamps + its ONE wide beam on the plan (diagram + words use the same shape)

   Blocking v2 (b), owner 2026-10-29: "not all lights direct the light in one direction. some light all around
   or down." → `spread`: around · down · beam · outside. Only a beam has an aim the user turns.

   Placing one (spot, aim, window) = light-apply.ts. The words the model gets = dance.ts lightWords, which
   names the preset by its `words`. Those sentences are UNPROVEN (internal/model-dictionary.md) until a
   render test proves them. PURE data + lookups: no AI, no network, no randomness.
   ═══════════════════════════════════════════════════════════════ */

import type { FloorPlan, LightKind, Point, RoomLight } from './types';

export type LightShelfId = 'natural' | 'lamp';
export type LightQuality = NonNullable<RoomLight['quality']>;
export type LightWarmth = NonNullable<RoomLight['warmth']>;

/** around = glows all round (table lamp, candle) · down = a pool of light below (pendant, street lamp) ·
 *  beam = aimed one way (desk lamp, spot: the ONLY spread whose aim the user turns) · outside = sun, moon,
 *  sky: stands on a ring outside the walls and shines at the middle of the room. */
export type LightSpread = 'around' | 'down' | 'beam' | 'outside';
export const LIGHT_SPREADS: readonly LightSpread[] = ['around', 'down', 'beam', 'outside'];
/** What the director sees for each spread (cards, menus). */
export const SPREAD_LABEL: Readonly<Record<LightSpread, string>> = {
    around: 'Glows all around', down: 'Shines down', beam: 'Beam (aimed)', outside: 'From outside',
};

export interface LightPreset {
    /** Saved on the light (`RoomLight.preset`). Never renamed — old saves look it up by this id. */
    id: string;
    /** What the director sees and what the light is called on the plan ("table lamp"). */
    name: string;
    shelf: LightShelfId;
    /** The room shelf's kind (sun / moon come in from outside). */
    kind: LightKind;
    /** How it spreads its light (Blocking v2 b). */
    spread: LightSpread;
    /** It flickers (candle, fire, TV, lightning). */
    flicker?: true;
    warmth: LightWarmth;
    /** hard (harsh, crisp shadows) · soft · diffused (shadowless, flat). */
    quality: LightQuality;
    /** Hung or standing high: the shot says "from above". */
    above: boolean;
    /** Default aim: 'down' = straight down where it hangs; 'toward' = toward what it stands by (else the
     *  middle of the room). A natural light indoors always shines in through its window. */
    aim: 'down' | 'toward';
    /** Natural light: 'window' = only ever through a window (indoors); 'window-or-outdoors' = indoors through
     *  a window, outdoors on its own. Lamps: absent. */
    via?: 'window' | 'window-or-outdoors';
    /** Outdoors, a LOW natural light comes from this side of the plan (a setting sun from the West). */
    outdoorSide?: 'North' | 'East' | 'South' | 'West';
    /** Only ever indoors (a skylight). */
    indoorsOnly?: true;
    /** The picture words that NAME it (lightWords): quality + colour + what it is. */
    words: string;
    /** `words` is a mass noun ("candlelight", "sunlight") or already has its article ("the glow of …"):
     *  no "a" in front, never plural. */
    mass?: boolean;
    /** `words` names several lamps ("car headlights"): no "a" in front. */
    plural?: boolean;
    /** Other words a director or the AD uses for it ("golden hour", "candles"). No alias in two presets (tested). */
    aliases: readonly string[];
    /** t_d970551b: a stage BANK — many lamps on one bar, ONE light on the plan (one dot, one aim, one on/off, one
     *  warmth). Its spread is 'beam' (the user turns the aim); the bar is `bankWidthM` wide across the aim.
     *  from: front = front-of-house bar, angled down onto the stage · top = a grid straight overhead · back = behind
     *  the players (rim light, beams in the haze). `coloured` = its warmth names a gel colour (amber / blue). */
    bank?: { from: 'front' | 'top' | 'back'; lamps: number; rows?: 2; coloured?: true };
}

export const LIGHT_SHELVES: readonly { id: LightShelfId; label: string }[] = [
    { id: 'natural', label: 'Natural' },
    { id: 'lamp', label: 'Lamps' },
];

/** THE light library. Order = the order on the picker. */
export const LIGHT_LIBRARY: readonly LightPreset[] = [
    // ─── Natural: daylight and night, from outside ───
    { id: 'noon-sun', name: 'hard noon sun', shelf: 'natural', kind: 'sun', spread: 'outside', warmth: 'neutral', quality: 'hard', above: true, aim: 'down',
        via: 'window-or-outdoors', words: 'harsh noon sunlight', mass: true,
        aliases: ['hard noon sun', 'harsh noon sun', 'noon sun', 'midday sun', 'harsh sun', 'hard sun', 'noon sunlight', 'midday'] },
    { id: 'golden-sun', name: 'low golden sun', shelf: 'natural', kind: 'sun', spread: 'outside', warmth: 'warm', quality: 'hard', above: false, aim: 'toward',
        via: 'window-or-outdoors', outdoorSide: 'West', words: 'low warm golden sunlight', mass: true,
        aliases: ['low golden sun', 'golden sun', 'golden hour', 'magic hour', 'sunset', 'sunrise', 'low sun', 'golden sunlight'] },
    { id: 'overcast', name: 'overcast daylight', shelf: 'natural', kind: 'sun', spread: 'outside', warmth: 'neutral', quality: 'diffused', above: true, aim: 'down',
        via: 'window-or-outdoors', words: 'soft diffused overcast daylight', mass: true,
        aliases: ['overcast daylight', 'overcast', 'cloudy', 'cloudy day', 'grey daylight', 'gray daylight', 'soft daylight'] },
    { id: 'blue-hour', name: 'blue hour skylight', shelf: 'natural', kind: 'sun', spread: 'outside', warmth: 'cool', quality: 'soft', above: true, aim: 'down',
        via: 'window-or-outdoors', words: 'cool soft blue-hour skylight', mass: true,
        aliases: ['blue hour skylight', 'blue hour', 'blue-hour', 'dusk', 'twilight'] },
    { id: 'moonlight', name: 'moonlight', shelf: 'natural', kind: 'moon', spread: 'outside', warmth: 'cool', quality: 'soft', above: false, aim: 'toward',
        via: 'window-or-outdoors', outdoorSide: 'East', words: 'cool soft moonlight', mass: true,
        aliases: ['moonlight', 'moonlit', 'moon', 'full moon'] },
    { id: 'window-sun', name: 'sun through a window', shelf: 'natural', kind: 'sun', spread: 'outside', warmth: 'warm', quality: 'hard', above: false, aim: 'toward',
        via: 'window', words: 'warm hard sunlight', mass: true,
        aliases: ['sun through a window', 'sun through the window', 'sunlight through a window', 'sunlight through the window', 'window sun', 'window light', 'sunlight', 'sun', 'daylight'] },
    // Blocking v2 (b) — new natural lights
    { id: 'lightning', name: 'lightning', shelf: 'natural', kind: 'sun', spread: 'outside', flicker: true, warmth: 'cool', quality: 'hard', above: true, aim: 'down',
        via: 'window-or-outdoors', words: 'a cold flash of lightning', mass: true,
        aliases: ['lightning', 'lightning flash', 'lightning strike', 'thunderstorm', 'storm'] },
    { id: 'city-glow', name: 'city glow', shelf: 'natural', kind: 'streetlight', spread: 'outside', warmth: 'warm', quality: 'diffused', above: false, aim: 'toward',
        via: 'window-or-outdoors', words: 'the dim orange glow of the city at night', mass: true,
        aliases: ['city glow', 'glow of the city', 'city lights', 'city at night', 'urban glow', 'sodium glow'] },
    { id: 'skylight', name: 'skylight', shelf: 'natural', kind: 'sun', spread: 'down', warmth: 'neutral', quality: 'soft', above: true, aim: 'down',
        indoorsOnly: true, words: 'soft daylight falling from a skylight overhead', mass: true,
        aliases: ['skylight', 'roof window', 'rooflight', 'roof light', 'light well'] },
    // ─── Lamps: practicals and rigs the scene has ───
    { id: 'pendant', name: 'overhead pendant', shelf: 'lamp', kind: 'pendant', spread: 'down', warmth: 'warm', quality: 'soft', above: true, aim: 'down',
        words: 'warm soft overhead pendant lamp',
        aliases: ['overhead pendant', 'pendant lamp', 'pendant', 'hanging lamp', 'overhead lamp', 'ceiling lamp', 'ceiling light'] },
    { id: 'table-lamp', name: 'table lamp', shelf: 'lamp', kind: 'lamp', spread: 'around', warmth: 'warm', quality: 'soft', above: false, aim: 'toward',
        words: 'warm soft table lamp',
        aliases: ['table lamp', 'bedside lamp', 'lamp'] },
    { id: 'desk-lamp', name: 'desk lamp', shelf: 'lamp', kind: 'lamp', spread: 'beam', warmth: 'warm', quality: 'hard', above: false, aim: 'toward',
        words: 'warm hard desk lamp',
        aliases: ['desk lamp', 'reading lamp', 'work lamp', 'anglepoise'] },
    { id: 'fluorescent', name: 'fluorescent tube', shelf: 'lamp', kind: 'practical', spread: 'down', warmth: 'cool', quality: 'diffused', above: true, aim: 'down',
        words: 'cool diffused overhead fluorescent tube',
        aliases: ['fluorescent tube', 'fluorescent tubes', 'fluorescent light', 'fluorescents', 'fluorescent', 'strip light', 'tube light', 'office lights'] },
    { id: 'candle', name: 'candle', shelf: 'lamp', kind: 'fire', spread: 'around', flicker: true, warmth: 'warm', quality: 'soft', above: false, aim: 'toward',
        words: 'warm soft flickering candlelight', mass: true,
        aliases: ['candle', 'candles', 'candlelight', 'candlelit', 'candelabra'] },
    { id: 'firelight', name: 'firelight', shelf: 'lamp', kind: 'fire', spread: 'around', flicker: true, warmth: 'warm', quality: 'soft', above: false, aim: 'toward',
        words: 'warm soft flickering firelight', mass: true,
        aliases: ['firelight', 'fireplace', 'campfire', 'bonfire', 'hearth', 'fire'] },
    { id: 'neon-sign', name: 'neon sign', shelf: 'lamp', kind: 'neon', spread: 'around', warmth: 'neutral', quality: 'soft', above: false, aim: 'toward',
        words: 'glowing red neon sign',
        aliases: ['neon sign', 'neon light', 'neon'] },
    { id: 'street-lamp', name: 'street lamp', shelf: 'lamp', kind: 'streetlight', spread: 'down', warmth: 'warm', quality: 'hard', above: true, aim: 'down',
        words: 'hard orange street lamp',
        aliases: ['street lamp', 'streetlight', 'street light', 'lamp post', 'lamppost', 'lamp-post'] },
    { id: 'stage-spot', name: 'stage spot', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'neutral', quality: 'hard', above: true, aim: 'down',
        words: 'hard white stage spotlight',
        aliases: ['stage spot', 'stage spotlight', 'spotlight', 'follow spot', 'stage light', 'spot'] },
    // t_d970551b — stage BANKS (owner: "up high in the grid, so it's not just one, it's a bunch of them pointing in one
    // direction"). ONE light each; `words` = the short name, the sentence is built by dance.ts bankWords.
    { id: 'stage-wash-front', name: 'stage wash, front', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'neutral', quality: 'hard', above: true, aim: 'toward',
        words: 'bank of stage lights', bank: { from: 'front', lamps: 6 },
        aliases: ['stage wash front', 'front wash', 'stage wash', 'wash', 'stage lights', 'stage lighting', 'lighting rig', 'lighting grid', 'truss',
            'front of house', 'foh', 'concert lighting', 'concert lights', 'theatre lights', 'theater lights', 'theatre lighting', 'theater lighting'] },
    { id: 'stage-wash-top', name: 'stage wash, top', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'neutral', quality: 'hard', above: true, aim: 'down',
        words: 'grid of stage lights', bank: { from: 'top', lamps: 4, rows: 2 },
        aliases: ['stage wash top', 'top wash', 'top light', 'top lighting', 'overhead wash', 'overhead stage lights'] },
    { id: 'stage-backlight', name: 'stage backlight', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'neutral', quality: 'hard', above: true, aim: 'toward',
        words: 'row of stage lights', bank: { from: 'back', lamps: 6 },
        aliases: ['stage backlight', 'backlight', 'backlights', 'back light', 'back lights', 'backlighting', 'rim light', 'back wash', 'haze beams'] },
    { id: 'stage-wash-colour', name: 'coloured stage wash', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'cool', quality: 'hard', above: true, aim: 'toward',
        words: 'bank of coloured stage lights', bank: { from: 'front', lamps: 6, coloured: true },
        aliases: ['coloured stage wash', 'colored stage wash', 'coloured wash', 'colored wash', 'colour wash', 'color wash',
            'coloured stage lights', 'colored stage lights', 'coloured lights', 'colored lights', 'gel wash'] },
    // Blocking v2 (b) — new lamps (owner: "add any missing")
    { id: 'bare-bulb', name: 'bare bulb', shelf: 'lamp', kind: 'lamp', spread: 'around', warmth: 'warm', quality: 'hard', above: true, aim: 'down',
        words: 'hard warm bare light bulb',
        aliases: ['bare bulb', 'bare light bulb', 'naked bulb', 'light bulb', 'bulb', 'hanging bulb'] },
    { id: 'floor-lamp', name: 'floor lamp', shelf: 'lamp', kind: 'lamp', spread: 'around', warmth: 'warm', quality: 'soft', above: false, aim: 'toward',
        words: 'warm soft floor lamp',
        aliases: ['floor lamp', 'standing lamp', 'standard lamp', 'torchiere'] },
    { id: 'chandelier', name: 'chandelier', shelf: 'lamp', kind: 'pendant', spread: 'down', warmth: 'warm', quality: 'soft', above: true, aim: 'down',
        words: 'warm soft chandelier',
        aliases: ['chandelier', 'chandeliers', 'crystal chandelier'] },
    { id: 'downlights', name: 'downlights', shelf: 'lamp', kind: 'practical', spread: 'down', warmth: 'neutral', quality: 'soft', above: true, aim: 'down',
        words: 'soft recessed ceiling downlights', plural: true,
        aliases: ['downlights', 'downlight', 'recessed lights', 'recessed ceiling lights', 'can lights', 'pot lights'] },
    { id: 'pool-table-lamp', name: 'pool table lamp', shelf: 'lamp', kind: 'pendant', spread: 'down', warmth: 'warm', quality: 'hard', above: true, aim: 'down',
        words: 'warm hard low lamp over the table',
        aliases: ['pool table lamp', 'pool table light', 'billiard lamp', 'billiards lamp', 'card table lamp'] },
    { id: 'lantern', name: 'lantern', shelf: 'lamp', kind: 'fire', spread: 'around', flicker: true, warmth: 'warm', quality: 'soft', above: false, aim: 'toward',
        words: 'warm soft flickering lantern',
        aliases: ['lantern', 'oil lantern', 'oil lamp', 'kerosene lamp', 'camping lantern', 'hurricane lamp'] },
    { id: 'string-lights', name: 'string lights', shelf: 'lamp', kind: 'practical', spread: 'around', warmth: 'warm', quality: 'soft', above: true, aim: 'down',
        words: 'warm soft string lights', plural: true,
        aliases: ['string lights', 'fairy lights', 'festoon lights', 'christmas lights', 'party lights'] },
    { id: 'tv-glow', name: 'TV glow', shelf: 'lamp', kind: 'tv', spread: 'beam', flicker: true, warmth: 'cool', quality: 'soft', above: false, aim: 'toward',
        words: 'the flickering blue glow of a television', mass: true,
        aliases: ['tv glow', 'television glow', 'glow of the tv', 'tv light', 'television', 'tv'] },
    { id: 'screen-glow', name: 'screen glow', shelf: 'lamp', kind: 'tv', spread: 'beam', warmth: 'cool', quality: 'soft', above: false, aim: 'toward',
        words: 'the cool glow of a screen', mass: true,
        aliases: ['screen glow', 'laptop screen', 'phone screen', 'computer screen', 'monitor glow', 'laptop'] },
    { id: 'fridge-light', name: 'fridge light', shelf: 'lamp', kind: 'practical', spread: 'beam', warmth: 'cool', quality: 'soft', above: false, aim: 'toward',
        words: 'the cold light of an open fridge', mass: true,
        aliases: ['fridge light', 'open fridge', 'refrigerator light', 'fridge'] },
    { id: 'flashlight', name: 'flashlight', shelf: 'lamp', kind: 'practical', spread: 'beam', warmth: 'neutral', quality: 'hard', above: false, aim: 'toward',
        words: 'hard white flashlight',
        aliases: ['flashlight', 'torch', 'torchlight', 'flashlights', 'headlamp'] },
    { id: 'car-headlights', name: 'car headlights', shelf: 'lamp', kind: 'practical', spread: 'beam', warmth: 'neutral', quality: 'hard', above: false, aim: 'toward',
        words: 'hard white car headlights', plural: true,
        aliases: ['car headlights', 'headlights', 'headlight', 'car lights', 'high beams'] },
    { id: 'police-lights', name: 'police lights', shelf: 'lamp', kind: 'practical', spread: 'around', flicker: true, warmth: 'neutral', quality: 'hard', above: false, aim: 'toward',
        words: 'hard red and blue police lights', plural: true,
        aliases: ['police lights', 'police car lights', 'siren lights', 'red and blue lights', 'emergency lights', 'cop lights'] },
    { id: 'projector-beam', name: 'projector beam', shelf: 'lamp', kind: 'stage-light', spread: 'beam', warmth: 'neutral', quality: 'hard', above: true, aim: 'toward',
        words: 'hard white cinema projector beam',
        aliases: ['projector beam', 'projector', 'cinema projector', 'film projector', 'projector light'] },
];

/** One preset by id; a light whose preset is not in the library (a typo, a removed preset) is a loud error. */
export function lightPreset(id: string): LightPreset {
    const p = LIGHT_LIBRARY.find((x) => x.id === id);
    if (!p) throw new Error(`"${id}" is not in the light library. Lights: ${LIGHT_LIBRARY.map((x) => x.name).join(', ')}.`);
    return p;
}

/** The preset a saved light names, or null (an old light / a ready room's light has no preset). */
export const presetOfLight = (l: Pick<RoomLight, 'preset'>): LightPreset | null =>
    (l.preset ? LIGHT_LIBRARY.find((x) => x.id === l.preset) ?? null : null);

/** A light with no preset (a ready room's light, an old save): its spread by KIND. Sun / moon come from outside;
 *  hung ones shine down; a TV is a beam (faces one way); lamps, practicals, fire and neon glow all round. */
export const SPREAD_OF_KIND: Readonly<Record<LightKind, LightSpread>> = {
    sun: 'outside', moon: 'outside', pendant: 'down', streetlight: 'down', 'stage-light': 'down',
    lamp: 'around', practical: 'around', fire: 'around', neon: 'around', tv: 'beam',
};

/** How a saved light spreads: its preset's spread, else its kind's, else 'beam' (an old named light keeps its aim —
 *  nothing it said before is taken away). */
export function spreadOfLight(l: Pick<RoomLight, 'preset' | 'kind'>): LightSpread {
    const p = presetOfLight(l);
    if (p) return p.spread;
    return l.kind ? SPREAD_OF_KIND[l.kind] : 'beam';
}

/** The light flickers (its preset says so). */
export const lightFlickers = (l: Pick<RoomLight, 'preset'>): boolean => !!presetOfLight(l)?.flicker;

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\b(a|an|the|some)\b/g, ' ').replace(/\s+/g, ' ').trim()} `;

/** A preset from words: the id, the name, or a word the director uses for it. The LONGEST matching name wins
 *  ("sun through the window" beats "sun"); ties by library order. Nothing matches = a loud error listing the library
 *  (search before inventing: never a made-up light). */
export function findLightPreset(words: string): LightPreset {
    const w = norm(String(words ?? ''));
    if (!w.trim()) throw new Error(`Say which light from the light library: ${LIGHT_LIBRARY.map((x) => x.name).join(', ')}.`);
    const byId = LIGHT_LIBRARY.find((p) => w.trim() === p.id || w.trim() === p.id.replace(/-/g, ' '));
    if (byId) return byId;
    let best: LightPreset | null = null, bestLen = 0;
    for (const p of LIGHT_LIBRARY) {
        for (const a of [p.name, ...p.aliases]) {
            const n = norm(a);
            if (n.trim() && w.includes(n) && n.length > bestLen) { best = p; bestLen = n.length; }
        }
    }
    if (!best) throw new Error(`There is no "${String(words).trim()}" in the light library. Pick one: ${LIGHT_LIBRARY.map((x) => x.name).join(', ')}.`);
    return best;
}

/* ─── t_d970551b: a stage BANK on the plan ─── */

/** The bar's width when the room is big enough (owner: "roughly the stage / orchestra width"). */
export const BANK_WIDTH_M = 4;
/** How far each bank's beam reaches along its aim (top = the pool around the bar, straight down). */
const BANK_REACH_M: Readonly<Record<'front' | 'top' | 'back', number>> = { front: 3.5, top: 1.2, back: 2.5 };

/** The bank this light is (its preset's), or null (any other light). */
export const bankOfLight = (l: Pick<RoomLight, 'preset'>): NonNullable<LightPreset['bank']> | null => presetOfLight(l)?.bank ?? null;

/** The bar's width in this room: 4 m, or 60% of the room's narrower side when that is smaller (never under 1 m).
 *  No walls = 4 m. */
export function bankWidthM(plan: Pick<FloorPlan, 'walls'> | null | undefined): number {
    const ws = plan?.walls ?? [];
    if (!ws.length) return BANK_WIDTH_M;
    const xs = ws.flatMap((w) => [w.a.x, w.b.x]), ys = ws.flatMap((w) => [w.a.y, w.b.y]);
    const narrow = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    return Math.round(Math.max(1, Math.min(BANK_WIDTH_M, narrow * 0.6)) * 1000) / 1000;
}

export interface BankShape {
    widthM: number;
    /** Each small lamp on the bar (a top wash = two rows), plan metres. Display only — the light is ONE id. */
    lamps: Point[];
    /** The ONE wide beam (a convex polygon, plan metres) in the aim direction. */
    beam: Point[];
}

/** The bar + beam of a bank light: centred on the light's dot, across its aim; the beam widens a little as it goes
 *  (a top wash = a pool around the bar). null = not a bank. Moving the dot moves every lamp (computed from it, never
 *  saved). PURE. */
export function bankShape(plan: Pick<FloorPlan, 'walls'> | null | undefined, l: Pick<RoomLight, 'preset' | 'x' | 'y' | 'aimDeg'>): BankShape | null {
    const b = bankOfLight(l);
    if (!b) return null;
    const w = bankWidthM(plan), half = w / 2;
    const a = l.aimDeg * Math.PI / 180, u = { x: Math.cos(a), y: Math.sin(a) }, n = { x: -u.y, y: u.x };
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const at = (along: number, across: number): Point => ({ x: r3(l.x + u.x * along + n.x * across), y: r3(l.y + u.y * along + n.y * across) });
    const rows = b.rows ?? 1;
    const lamps: Point[] = [];
    for (let r = 0; r < rows; r++) {
        const along = rows === 1 ? 0 : (r - (rows - 1) / 2) * 0.5;
        for (let i = 0; i < b.lamps; i++) lamps.push(at(along, -half + (w * (i + 0.5)) / b.lamps));
    }
    const reach = BANK_REACH_M[b.from];
    const beam = b.from === 'top'
        ? [at(-reach, -half), at(-reach, half), at(reach, half), at(reach, -half)]
        : [at(0, -half), at(0, half), at(reach, half + 0.5), at(reach, -half - 0.5)];
    return { widthM: w, lamps, beam };
}

/** A point is inside a bank's beam (convex polygon; on the edge counts). */
export function inBankBeam(shape: Pick<BankShape, 'beam'>, p: Point): boolean {
    const q = shape.beam;
    let sign = 0;
    for (let i = 0; i < q.length; i++) {
        const a = q[i], b = q[(i + 1) % q.length];
        const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
        if (Math.abs(c) < 1e-9) continue;
        const s = Math.sign(c);
        if (sign && s !== sign) return false;
        sign = s;
    }
    return true;
}
