/* ═══════════════════════════════════════════════════════════════
   Coverage Job 17b — what Blocking shows (backlog #7: "the blocking view gets too busy to read the shots").
   The "Show:" row: Lights · People · Cameras · Pieces · Background · Labels. A word turned off only HIDES that
   layer in the diagram — the shots, the room and the picture prompt never change. The picked shot's camera is
   always drawn. The saved state (per user) is the list of HIDDEN layers (editor-prefs-store blockingHidden).
   PURE: no AI, no network, no randomness.
   ═══════════════════════════════════════════════════════════════ */

export const BLOCKING_LAYERS = ['lights', 'people', 'cameras', 'pieces', 'background', 'labels'] as const;
export type BlockingLayer = typeof BLOCKING_LAYERS[number];

/** The word the "Show:" row (and the AD) says for each layer. */
export const BLOCKING_LAYER_WORDS: Readonly<Record<BlockingLayer, string>> = {
    lights: 'Lights', people: 'People', cameras: 'Cameras', pieces: 'Pieces', background: 'Background', labels: 'Labels',
};

/** What each word hides, in plain words (the button's tooltip). */
export const BLOCKING_LAYER_HELP: Readonly<Record<BlockingLayer, string>> = {
    lights: 'the lights and their glow',
    people: 'the characters and their walks',
    cameras: 'the other shots\' cameras (the picked shot\'s camera always stays)',
    pieces: 'the room\'s pieces (tables, sofas…)',
    background: 'the background groups\' areas and walk-throughs',
    labels: 'the names of the sides, doors, windows, pieces, lights and background areas',
};

export const isBlockingLayer = (v: unknown): v is BlockingLayer => typeof v === 'string' && (BLOCKING_LAYERS as readonly string[]).includes(v);

/** "the lights", "Light", "characters", "names"… → the layer, or null. */
export function blockingLayerOf(word: unknown): BlockingLayer | null {
    const w = String(word ?? '').trim().toLowerCase().replace(/^the\s+/, '');
    if (!w) return null;
    if (isBlockingLayer(w)) return w;
    const alias: Record<string, BlockingLayer> = {
        light: 'lights', lamp: 'lights', lamps: 'lights',
        person: 'people', character: 'people', characters: 'people', actor: 'people', actors: 'people', cast: 'people',
        camera: 'cameras', piece: 'pieces', furniture: 'pieces', props: 'pieces',
        extras: 'background', 'background groups': 'background', crowd: 'background',
        label: 'labels', names: 'labels', name: 'labels', words: 'labels',
    };
    return alias[w] ?? null;
}

/** Is this layer drawn? `hidden` = the saved list of hidden layers. */
export const layerShown = (hidden: readonly string[] | undefined, layer: BlockingLayer): boolean => !(hidden ?? []).includes(layer);

/** The new hidden list after turning one layer on / off (order kept as BLOCKING_LAYERS; same input = same answer). */
export function withLayer(hidden: readonly string[] | undefined, layer: BlockingLayer, on: boolean): BlockingLayer[] {
    const set = new Set((hidden ?? []).filter(isBlockingLayer));
    if (on) set.delete(layer); else set.add(layer);
    return BLOCKING_LAYERS.filter((l) => set.has(l));
}

/** "Hidden in Blocking: Lights, Labels" / "Blocking shows everything". */
export function hiddenLayerWords(hidden: readonly string[] | undefined): string {
    const h = BLOCKING_LAYERS.filter((l) => !layerShown(hidden, l));
    return h.length ? `Hidden in Blocking: ${h.map((l) => BLOCKING_LAYER_WORDS[l]).join(', ')}` : 'Blocking shows everything';
}
