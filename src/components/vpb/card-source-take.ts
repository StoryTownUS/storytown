/* card-source-take — the take a shot-wired Change it card SENDS (take-no-switch, owner 2026-12-10). Identity by id: the card
   records the take it was wired on (`data.sourceTake` = { segmentId, key: the take's vault key }) and keeps sending THAT
   take, never "whatever the shot shows now" (live: each result became the shown take → the next run sent 1152×704 →
   the fit saw "same shape"). No record yet (or the card now hangs on another shot) → the shown take, to be recorded.
   Pure: `rec` = the clip key reader's answer (muybridge-handle ClipKeyReader). */
import { takeNumberForId } from '@/lib/ltx-gpu-tools';
import type { ClipKeyReader } from './ltx/muybridge-handle';
import type { MeasuredTake } from './ltx/source-size';

export interface CardTake { segmentId: string; key: string }
type Rec = NonNullable<ReturnType<ClipKeyReader>>;
export type CardSourcePick = { key: string; take: number | null; measured: MeasuredTake | null; record?: CardTake } | { error: string };

const isRecord = (v: unknown, segmentId: string): v is CardTake =>
    !!v && typeof v === 'object' && (v as CardTake).segmentId === segmentId && typeof (v as CardTake).key === 'string' && !!(v as CardTake).key;

/** null = the shot has no saved clip to send. */
export function cardSourceTake(rec: Rec | null | undefined, segmentId: string, recorded: unknown): CardSourcePick | null {
    if (!rec) return null;
    const takes = rec.takes ?? [];
    if (isRecord(recorded, segmentId)) {
        if (takes.length) {
            const n = takeNumberForId(takes, recorded.key);
            if (typeof n !== 'number') return { error: `The take this card was wired to: ${n.error}. Wire the shot to the card again.` };
            const row = takes.find(t => t.take === n)!;
            return { key: recorded.key, take: n, measured: row.width && row.height ? { width: row.width, height: row.height } : null };
        }
        // a clip with only its first file (no take list): the recorded key must still be that file
        const only = rec.savedMediaKey || rec.mediaKey;
        if (only !== recorded.key) return { error: 'The take this card was wired to is no longer on this clip (deleted?) — nothing was sent. Wire the shot to the card again.' };
        return { key: only, take: null, measured: rec.width && rec.height ? { width: rec.width, height: rec.height } : null };
    }
    // the shown take, by the SAME key its take row carries (so the next run finds it in the list by id)
    const active = takes.find(t => t.active);
    const key = active?.key || rec.savedMediaKey || rec.mediaKey;
    if (!key || key.startsWith('blob:')) return null;
    return { key, take: active?.take ?? null, measured: rec.width && rec.height ? { width: rec.width, height: rec.height } : null, record: { segmentId, key } };
}

/** card-source-take-2 (live 2026-12-10): THE one "wire this card to Take N" — the card's Source pick and the AD's
 *  setToolCard `take` both write `data.sourceTake` through this (one action, two doors). Before it, nothing but the first
 *  wiring wrote the record, so a card recorded on Take 15 kept sending Take 15 after the AD "wired it to Take 1". */
export function wireCardTake(rec: Rec | null | undefined, segmentId: string, take: number): { sourceTake: CardTake; take: number; measured: MeasuredTake | null } | { error: string } {
    if (!rec) return { error: 'The shot has no clip on the timeline — there is no take to wire.' };
    const takes = rec.takes ?? [];
    if (!takes.length && take === 1) { // a clip with only its first file — the SAME key cardSourceTake reads
        const only = rec.savedMediaKey || rec.mediaKey;
        if (only && !only.startsWith('blob:')) return { sourceTake: { segmentId, key: only }, take: 1, measured: rec.width && rec.height ? { width: rec.width, height: rec.height } : null };
    }
    const row = takes.find(t => t.take === take);
    if (!row) return { error: `Take ${take} is not on this shot — it has ${takes.length ? `Takes ${takes.map(t => t.take).join(', ')}` : 'only its first clip (Take 1)'}.` };
    if (!row.key || row.key.startsWith('blob:')) return { error: `Take ${take} has no saved file (it would be lost on reload) — it can't be sent.` };
    return { sourceTake: { segmentId, key: row.key }, take, measured: row.width && row.height ? { width: row.width, height: row.height } : null };
}

/** The card face / Go-ahead / AD read-back line: "Source: Take 1 · 1472 × 624" (null = no shot wired). */
export function sourceTakeWords(pick: CardSourcePick | null): string | null {
    if (!pick) return null;
    if ('error' in pick) return `Source: ${pick.error}`;
    const px = pick.measured?.width && pick.measured.height ? ` · ${pick.measured.width} × ${pick.measured.height}` : '';
    return `Source: Take ${pick.take ?? 1}${px}`;
}

/** card-source-take-2: THE send step of a shot-wired Change it card (buildOnModifierRun — the card's Make it AND the AD's
 *  makeToolCard): the wired take → its playable URL (sent to the maker) → the fit's source = THAT file's pixels, probed
 *  (what the maker really got), else the take's recorded size. null = the shot has no saved clip. */
export async function cardSendTake(rec: Rec | null | undefined, segmentId: string, recorded: unknown, d: {
    resolve(key: string): Promise<string | null | undefined>; probe(url: string): Promise<MeasuredTake>;
}): Promise<{ url: string; key: string; take: number | null; src: { w: number; h: number } | null; record?: CardTake } | { error: string } | null> {
    const pick = cardSourceTake(rec, segmentId, recorded);
    if (!pick || 'error' in pick) return pick;
    const url = await d.resolve(pick.key);
    if (!url) return { error: pick.key.startsWith('local:')
        // imported-clips-are-shots: the director's own file, linked from their drive (local-footage)
        ? `${pick.take ? `Take ${pick.take}` : 'The shot\'s clip'} is your file on your drive, and Chrome can't read it right now — give Chrome its OK again / relink it (File → Relink Offline Media…), then press Make it again. Nothing was sent.`
        : `${pick.take ? `Take ${pick.take}` : 'The shot\'s clip'} can't be read in this browser — reopen the project, then press Make it again. Nothing was sent.` };
    const ok = (t: MeasuredTake | null | undefined) => (t?.width && t.height ? { w: t.width, h: t.height } : null);
    const src = ok(await d.probe(url).catch(() => null)) ?? ok(pick.measured);
    return { url, key: pick.key, take: pick.take, src, ...(pick.record ? { record: pick.record } : {}) };
}
