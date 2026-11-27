/* ═══════════════════════════════════════════════════════════════
   cell-truth — THE ONE answer for every GRID cell (GRID-HONEST, owner 2026-11-07:
   "what we see on the grid is what we have in the app").

   `cellTruth(facts, ctx)` decides, for one door's offer of one model, in THIS browser NOW:
     usable · status (proven | not-tested | not-connected | needs-key | needs-gpu | closed)
     · closesOn · priceLabel · label (the cell's words) · reason (the full sentence).
   The Models page, the AD's listModels, the model menus and the run gate before route()
   ALL ask this function. Nothing else may decide "can this cell run" or word its price.

   PURE + CLIENT-SAFE: no registry, no GRID value. The facts that need the registry (price
   through the Bridge price door, proof on file, wired, GPU door) are read once by
   `cellFacts()` in cell-facts.ts (server / lazy import) and shipped as plain data; the page
   then calls cellTruth in the browser with ITS key bag + the live GPU answer.

   ctx.keyBag = the key FIELDS this browser holds ('falKey', 'openrouterKey' …) — presence only,
   never values. Keys follow the browser (localStorage), so the words say "in this browser".
   ctx.gpuReachable = the existing ComfyUI health check (comfyReachableAt) answered NOW.
   ═══════════════════════════════════════════════════════════════ */

export type CellStatus = 'proven' | 'not-tested' | 'not-connected' | 'needs-key' | 'needs-gpu' | 'closed';
export type PriceUnit = 's' | 'picture' | 'run' | '1k chars';

/** Everything cellTruth needs to know about one GRID cell — plain data (JSON-safe). */
export interface CellFacts {
    manifestId: string;
    /** The exact model id this door sends (GRID cell `doorModelId`). */
    modelId: string;
    /** The door's plain name ('fal.ai', 'OpenRouter', 'Google' …). */
    doorName: string;
    /** The key FIELD that opens this door ('falKey', 'comfyUrl' …); '' = the app does not know which key. */
    keyField: string;
    /** Runs on the director's own / rented GPU machine (ComfyUI), not an API key. */
    gpu: boolean;
    /** The app has a wire for it (a live manifest / workflow). */
    wired: boolean;
    /** proofs.ts holds a real run for THIS model id on THIS door (manifestId + modelId). */
    proven: boolean;
    /** Maker-announced closing date, YYYY-MM-DD. */
    closesOn: string | null;
    /** Price from the Bridge price door (cell-facts `cellPrice`), per `priceUnit`. null = no honest number. */
    price: number | null;
    priceUnit: PriceUnit;
    /** The price is the door's LISTED price for the model, not an exact per-size estimate. */
    priceListed: boolean;
    /** H-RUN-93: the maker publishes no price ("price not published by Hedra", manifest model `priceNote`) — said
     *  instead of "no price yet", which reads as "we haven't looked". */
    priceNote?: string;
}

export interface TruthContext {
    /** Key fields held in THIS browser (presence only). */
    keyBag: ReadonlySet<string>;
    /** The ComfyUI health check answered just now. */
    gpuReachable: boolean;
    /** The GPU's Fidelity (DFR) door, asked through the gate (dfr-engine dfrDoorBlocked): null = takes a job now,
     *  a string = why not (old pod / profile render / busy), absent = not asked → the DFR row stays grayed. */
    dfrBlocked?: string | null;
    /** YYYY-MM-DD. */
    today: string;
}

export interface CellTruth {
    /** This browser can run it now. Menus offer exactly these; the run gate allows exactly these. */
    usable: boolean;
    status: CellStatus;
    /** A real run is on file (shown even when the cell is not usable here: "proven · add your fal key to use"). */
    proven: boolean;
    closesOn?: string;
    priceLabel: string;
    /** The cell's short words ("proven", "proven · add your fal key to use", "GPU not connected" …). */
    label: string;
    /** The full plain sentence — what the AD and the run gate say when it can't run. */
    reason: string;
    /** GRAYED-MENUS lock (owner 2026-11-11): what unlocks a cell this browser can't run ("add a fal.ai key",
     *  "connect your GPU") — every menu shows the cell grayed with these words, never hides it. Absent = usable. */
    unlock?: string;
}

import { DFR_MODEL_ID } from '@/lib/dfr-engine';

/* ─── Words (the ONE copy; page, AD and menus import these) ─── */

export const KEY_HELD = 'key in this browser';
export const KEY_MISSING = 'no key in this browser';
export const KEY_TOOLTIP = 'Keys stay in each browser — Settings → Keys';
export const GPU_CONNECTED = 'GPU connected';
export const GPU_NOT_CONNECTED = 'GPU not connected';
/** A GPU row whose recipe is not live (archived only) — grayed with this word, never a crash at run time. */
export const GPU_NEEDS_RECIPE = 'needs the GPU recipe';
export const GPU_PRICE_LABEL = 'your GPU time';
/** The DFR row's short word when the GPU answers but its Fidelity door doesn't take a job (the why = `unlock`/`reason`). */
export const DFR_NOT_READY = 'door not ready';
export const GPU_GROUP = 'Your GPU (ComfyUI)';
export const NO_PRICE_LABEL = 'no price yet';

/** KeyName (capability-map: 'fal') → key field ('falKey'). GRID cells carry either form. */
const KEYNAME_TO_FIELD: Record<string, string> = {
    fal: 'falKey', google: 'googleKey', ltx: 'ltxDirectKey', runway: 'runwayKey', kling: 'klingKey', luma: 'lumaKey',
    openrouter: 'openrouterKey', replicate: 'replicateKey', elevenlabs: 'elevenlabsKey', openai: 'openaiKey',
    comfyui: 'comfyUrl', hedra: 'hedraKey', synclabs: 'syncLabsKey', higgsfield: 'higgsfieldKey', bfl: 'bflKey',
    stability: 'stabilityKey', minimax: 'minimaxKey', suno: 'sunoKey',
};
export const keyFieldOf = (f: string): string => KEYNAME_TO_FIELD[f] ?? f;
/** A set of KeyNames ('fal', 'comfyui') or fields → the key-field set ctx.keyBag wants. */
export const keyFieldSet = (names: Iterable<string>): ReadonlySet<string> => new Set([...names].map(keyFieldOf));

/** 'fal.ai' → 'fal' (the word on the Keys page). */
export const doorWord = (doorName: string): string => (doorName === 'fal.ai' ? 'fal' : doorName);

/** $ with enough digits to tell cheap models apart: 0.045 → $0.045, 0.3 → $0.30. Never "Free". */
export function usd(v: number): string {
    if (v < 0.01) return `$${+v.toPrecision(2)}`;
    if (v < 0.1) return `$${+v.toFixed(3)}`;
    return `$${v.toFixed(2)}`;
}
const UNIT_WORD: Record<PriceUnit, string> = { s: '/s', picture: '/picture', run: '/run', '1k chars': '/1k characters' };

/** The ONE price label for a cell. GPU = "your GPU time"; no number (or a $0 on a paid door) = "no price yet". */
export function priceLabelOf(f: Pick<CellFacts, 'gpu' | 'price' | 'priceUnit' | 'priceListed' | 'priceNote'>): string {
    if (f.gpu) return GPU_PRICE_LABEL;
    if (f.price == null || !Number.isFinite(f.price) || f.price <= 0) return f.priceNote?.replace(/\s*\([^)]*\)$/, '') ?? NO_PRICE_LABEL;
    return `${usd(f.price)}${UNIT_WORD[f.priceUnit]}${f.priceListed ? ' listed' : ''}`;
}

function dayWords(iso: string): string {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/* ─── THE rule ─── */

export function cellTruth(f: CellFacts, ctx: TruthContext): CellTruth {
    const priceLabel = priceLabelOf(f);
    const closesOn = f.closesOn ?? undefined;
    const door = doorWord(f.doorName);
    const proof = f.proven ? 'proven' : 'not tested yet';
    const unlockOf = (status: CellStatus): string | undefined =>
        status === 'needs-key' ? (f.keyField ? `add ${/^(?:[AEIOU]|LTX\b)/i.test(f.doorName) ? 'an' : 'a'} ${f.doorName} key` : 'not open to keys yet')
            : status === 'needs-gpu' ? 'connect your GPU'
                : status === 'not-connected' ? (f.gpu ? GPU_NEEDS_RECIPE : 'not connected in StoryTown yet')
                    : status === 'closed' ? 'closed by the maker' : undefined;
    const out = (status: CellStatus, label: string, reason: string): CellTruth => {
        const unlock = unlockOf(status);
        return {
            usable: status === 'proven' || status === 'not-tested',
            status, proven: f.proven, ...(closesOn ? { closesOn } : {}), priceLabel, label, reason, ...(unlock ? { unlock } : {}),
        };
    };

    if (f.closesOn && f.closesOn <= ctx.today) {
        return out('closed', `closed ${dayWords(f.closesOn)}`, `The maker closed this model on ${door} on ${dayWords(f.closesOn)}. It can't run any more; pick another model.`);
    }
    if (!f.wired) {
        if (f.gpu) return out('not-connected', GPU_NEEDS_RECIPE, 'StoryTown has no live GPU recipe for this model yet (only an archived one) — it runs once the recipe ships.');
        return out('not-connected', 'not connected yet', `StoryTown has no connection to this model on ${door} yet.`);
    }
    if (f.gpu) {
        if (!ctx.gpuReachable) {
            return out('needs-gpu', `${f.proven ? 'proven · ' : ''}${GPU_NOT_CONNECTED}`,
                'Your GPU (ComfyUI) is not answering right now. Start the GPU machine, or check its address in Settings → Keys.');
        }
        // DFR: the GPU answering is not enough — its gate's Fidelity door must take a job (a real gate call, never assumed).
        if (f.modelId === DFR_MODEL_ID && ctx.dfrBlocked !== null) {
            const why = ctx.dfrBlocked ?? 'StoryTown has not asked your GPU\u2019s Fidelity (DFR) door yet';
            return { ...out('needs-gpu', DFR_NOT_READY, `Fidelity (DFR) can't run: ${why}.`), unlock: why };
        }
    } else if (!f.keyField) {
        return out('needs-key', `${f.proven ? 'proven · ' : ''}the app does not know which key opens this door`,
            `The app does not know which key opens ${door} for this model yet.`);
    } else if (!ctx.keyBag.has(f.keyField)) {
        return out('needs-key', `${f.proven ? 'proven · ' : ''}add your ${door} key to use`,
            `There is no ${door} key in this browser. ${KEY_TOOLTIP}.`);
    }
    const tail = closesOn ? ` (the maker closes it on ${dayWords(closesOn)})` : '';
    return out(f.proven ? 'proven' : 'not-tested', proof, `Ready: ${proof} on ${f.gpu ? 'your GPU' : door}${tail}.`);
}

/** The best truth among several cells a page column folds together (usable first, then proven). */
export function bestTruth(facts: readonly CellFacts[], ctx: TruthContext): CellTruth | null {
    const rank = (t: CellTruth) => (t.usable ? 0 : 2) + (t.proven ? 0 : 1);
    let best: CellTruth | null = null;
    for (const f of facts) {
        const t = cellTruth(f, ctx);
        if (!best || rank(t) < rank(best)) best = t;
    }
    return best;
}

/** Column header word for a door: key held in this browser / not; the GPU column: connected now / not. */
export function doorHeaderWord(gpu: boolean, keyField: string, ctx: Pick<TruthContext, 'keyBag' | 'gpuReachable'>): string {
    if (gpu) return ctx.gpuReachable ? GPU_CONNECTED : GPU_NOT_CONNECTED;
    return ctx.keyBag.has(keyField) ? KEY_HELD : KEY_MISSING;
}
