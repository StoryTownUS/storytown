/**
 * What is left of the old app-run look step (owner 2026-10-30). H-RT-16 (owner 2026-11-13): the app no longer
 * starts a paid Story Bible look from words — not the director's ("match", "continuity"…) and not the AD's own
 * reply. A look runs only as the AD's bibleStatus lookAtAll call for the director's ask, or automatically with
 * Settings → Assistant Director → "Automatic continuity checks" On. Guard: src/__tests__/ad-holes-d-lock.test.ts.
 */

/** Cut the AD's closing question (last paragraph or sentence ending in "?") — used when the app's own card
 *  asks the question. Keeps everything else word for word; if the whole reply is the question, keep it. */
export function dropClosingQuestion(text: string): string {
    const t = text.trim();
    if (!t.endsWith('?')) return t;
    const paras = t.split(/\n\s*\n/);
    if (paras.length > 1) return paras.slice(0, -1).join('\n\n').trim();
    const cut = t.replace(/(^|[.!]\s+)[^.!?]*\?\s*$/, '$1').trim();
    return cut || t;
}

/** A look result carries this marker, so the loop knows a look already ran since the director spoke (one look per message). */
export const LOOK_MARK = '"look":true';
