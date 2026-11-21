/* ═══════════════════════════════════════════════════════════════
   payCardLine — THE one line every pay card shows (H-RUN-95, owner 2026-11-11):
     "Engine · Provider · length · W×H"   e.g. "LTX 2.5 Fast · fal.ai · 6 s · 1280×720"
   NO-PRICES lock (owner 2026-11-11, "otherwise the whole application looks like a store"): the card carries NO price.
   The price is still computed exactly by the deciders (Usage records it); only the AD's answer to "how much?"
   (lookUpPrice → `pricedCardLine`) and Settings → Usage say it.
   The three deciders (pictureCell / videoCell / soundCell) build their card words with it; ad-job-quote's
   `quoteLine` (the AD pay card + lookUpPrice) is this too. Pure — no imports.
   Parts left out only when they do not exist for the job (a picture has no length; a voice is billed on
   characters, said in place of a size). A size that is not known says so — never a "720p" label alone.
   ═══════════════════════════════════════════════════════════════ */

export interface PayCardParts {
    /** "LTX 2.5 Fast · fal.ai" — the decider's engine · provider words. */
    engine?: string;
    /** Billed length in seconds (video / lip-sync / music / SFX); absent for a picture or a voice. */
    seconds?: number | null;
    /** Real pixels "1280×720"; null = not measured (said so); undefined = the job has no picture size. */
    sizeText?: string | null;
    /** What a non-pixel job bills on, said in place of the size ("312 characters"). */
    amount?: string;
    /** USD of this exact send; null = no money price (`priceNote` says why). */
    usd: number | null;
    /** "price not published by Hedra", "your GPU time" — said in place of a price. */
    priceNote?: string;
    /** Plain lines said BEFORE the run (a size/length the engine can't make exactly). */
    notes?: readonly string[];
}

/** "$0.54"; a sub-cent price keeps its real digits ("$0.0034"), never "$0.00". */
export function cardUsd(n: number): string {
    if (!Number.isFinite(n)) return '$?';
    return n > 0 && n < 0.01 ? `$${n.toFixed(4)}` : `$${n.toFixed(2)}`;
}

function lineParts(p: PayCardParts): string[] {
    const parts: string[] = [];
    if (p.engine) parts.push(p.engine);
    if (p.seconds != null && Number.isFinite(p.seconds)) parts.push(`${+Number(p.seconds).toFixed(2)} s`);
    if (p.amount) parts.push(p.amount);
    if (p.sizeText !== undefined) parts.push(p.sizeText ?? 'exact size shown after the first take');
    return parts;
}
const withNotes = (parts: string[], p: PayCardParts): string => {
    const notes = (p.notes ?? []).filter(Boolean);
    return parts.join(' · ') + (notes.length ? ` (${notes.map((n) => n.replace(/\.$/, '')).join('; ')})` : '');
};

/** Engine · Provider · length · W×H (+ the notes in brackets) — the card. No price (NO-PRICES lock). */
export function payCardLine(p: PayCardParts): string {
    return withNotes(lineParts(p), p);
}

/** The card's line + the decider's price — ONLY for the AD's answer when the director asks "how much?". */
export function pricedCardLine(p: PayCardParts): string {
    return withNotes([...lineParts(p), p.usd == null ? (p.priceNote ?? 'no price yet') : cardUsd(p.usd)], p);
}
