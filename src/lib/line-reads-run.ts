/* ═══════════════════════════════════════════════════════════════
   LINE READS — the ACTIONS (S24, owner 2026-11-16). One action, two doors: the Story Bible card / Coverage buttons
   AND the AD tools (ad-voice-tools.ts) call THESE functions.
     pickCharacterVoice(entityId, voiceId)   keep a house voice on the character card (free)
     previewVoice(entityId, voiceId?)        paid: a short sample of their own line → a take on the card
     makeLineRead(techLineId)                paid: the line in the speaker's card voice → a take on the line
     makeSceneReads(sceneId)                 paid: every dialogue line of the scene, ONE ask with the total, one after another
     pickLineRead(readId)                    the director's pick = the selected read of its line (free)
   Paid calls: the grid's cell (soundCell, HOUSE_VOICE_CELL = Eleven v3 via fal); the confirm BEFORE the run says its card
   line — engine · provider · characters, NO price (NO-PRICES lock; Usage records the real cost, lookUpPrice says it)
   (`ask`, the buttons pass askConfirm; the AD's own gate already asked → no `ask`). The run = /api/route-voice
   (the Studio Bridge route(), BYOK key bag incl. guest pass) pinned to that cell; the Usage row = recordUsageFromResponse.
   The audio is saved with putMediaToBin under a MediaKey (never a blob: URL). A failure = a red Bell line + throw.
   ═══════════════════════════════════════════════════════════════ */

import type { LineRead, VoiceTake } from '@/lib/schema';
import { MediaKey } from '@/lib/schema';
import { useProjectStore } from '@/stores/project-store';
import { HOUSE_VOICE_CELL, houseVoice } from '@/lib/house-voices';
import { lineReadPlan, previewWords, readsOfLine, voiceOf, findTechLine, lineName } from '@/lib/line-reads';

export type Ask = (q: { title: string; message: string; okLabel: string }) => Promise<boolean>;

const st = () => useProjectStore.getState();
const proj = () => {
    const p = st().project;
    if (!p) throw new Error('No project is open.');
    return p;
};
const takeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

async function bellError(title: string, detail: string) {
    try { (await import('@/hooks/use-app-toast')).appToast.error(title, detail, 'Line reads'); } catch (e) { console.error('[line-reads]', title, detail, e); }
}

/* ── transport (tests swap it for the REAL route handler with only route() mocked) ── */
type VoicePost = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
let voicePost: VoicePost = async (body) => {
    const { getAuthHeaders } = await import('@/lib/getAuthHeaders');
    const { getProviderConfig } = await import('@/lib/providerStore');
    const res = await fetch('/api/route-voice', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(await getAuthHeaders()) }, body: JSON.stringify({ ...body, providerKeys: getProviderConfig() }) });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (!res.ok) return { ...data, error: data.error || `The voice engine answered HTTP ${res.status}.` };
    return data;
};
export function _setVoicePostForTests(fn: VoicePost | null) { voicePost = fn ?? voicePost; }
type Truth = () => Promise<import('@/lib/studio-bridge/cell-truth').TruthContext>;
// KR-8: the house voice is a fal engine — its price check never asks the GPU (no ComfyUI probe per line).
let truthNow: Truth = async () => (await import('@/lib/studio-bridge/browser-truth')).browserTruthContextNow(undefined, { gpu: false });
export function _setTruthForTests(fn: Truth) { truthNow = fn; }

/** The grid's price + engine words + card line (no price) for speaking `words` (Eleven v3 via fal). Throws the grid's refusal (no key…). */
export async function quoteSpeech(words: string): Promise<{ usd: number | null; engine: string; quote: string; amount: string }> {
    const { soundCell } = await import('@/lib/studio-bridge/sound-cell');
    const cell = soundCell('voice', HOUSE_VOICE_CELL, { characters: words.length }, await truthNow());
    if ('error' in cell) throw new Error(cell.error);
    return { usd: cell.usd, engine: cell.words, quote: cell.quote, amount: cell.amountWords };
}

/** ONE paid speech: route() via /api/route-voice → the audio saved to the vault. Throws plain words. */
async function speak(words: string, voiceId: string, mediaKey: string, label: string, entityId: string): Promise<Omit<VoiceTake, 'id' | 'voiceId' | 'words' | 'createdAt'>> {
    const { soundCell, assertRanSoundCell } = await import('@/lib/studio-bridge/sound-cell');
    const cell = soundCell('voice', HOUSE_VOICE_CELL, { characters: words.length }, await truthNow());
    if ('error' in cell) throw new Error(cell.error);
    const data = await voicePost({ capability: 'text-to-speech', text: words, voiceId, task: 'line-read', cellId: cell.cellId });
    try { (await import('@/lib/fetchAI')).recordUsageFromResponse(data); } catch (e) { console.warn('[line-reads] usage row not recorded', e); }
    if (data.error || typeof data.audioUrl !== 'string' || !data.audioUrl) throw new Error(String(data.error || `${cell.words} sent no sound back.`));
    assertRanSoundCell(cell, data);
    const raw = data.audioUrl;
    const res = await fetch(raw.startsWith('http') ? `/api/proxy-media?url=${encodeURIComponent(raw)}` : raw);
    if (!res.ok) throw new Error(`The read was made (and paid for) but could not be downloaded (HTTP ${res.status}).`);
    const blob = await res.blob();
    const { putMediaToBin } = await import('@/lib/bin-media');
    await putMediaToBin(blob, { mediaKey, type: 'audio', label, entityId, tags: ['line-read'] });
    let seconds: number | undefined = typeof data.durationSec === 'number' ? data.durationSec : undefined;
    if (typeof AudioContext !== 'undefined') {
        try { const ctx = new AudioContext(); try { seconds = (await ctx.decodeAudioData(await blob.arrayBuffer())).duration; } finally { void ctx.close(); } }
        catch (e) { console.warn('[line-reads] could not measure the read; keeping the engine\'s length', e); }
    }
    return { mediaKey, engine: cell.words, usd: cell.usd, ...(seconds != null ? { seconds } : {}) };
}

/* ── the voice on the card ── */

/** Keep a house voice on the character card (by id). Returns the voice name. */
export function pickCharacterVoice(entityId: string, voice: string): string {
    const e = proj().bibleEntities.find((x) => x.id === entityId);
    if (!e) throw new Error('That character is no longer in the Story Bible.');
    if (e.type !== 'character') throw new Error(`${e.name} is not a character — only a character gets a voice.`);
    const id = houseVoice(voice);
    if (!id) throw new Error(`"${voice}" is not one of the house voices.`);
    st().updateBibleEntity(entityId, { voice: { ...(e.voice ?? {}), id } });
    return id;
}

/** Paid: a short sample of the voice saying one of the character's own lines → kept on the card as a take. */
export async function previewVoice(entityId: string, voice?: string, ask?: Ask): Promise<VoiceTake | null> {
    const p = proj();
    const e = p.bibleEntities.find((x) => x.id === entityId);
    if (!e) throw new Error('That character is no longer in the Story Bible.');
    const voiceId = houseVoice(voice ?? voiceOf(e)) ?? null;
    if (!voiceId) throw new Error(`Pick a voice for ${e.name}.`);
    const { words, own } = previewWords(p, entityId);
    try {
        const q = await quoteSpeech(words);
        if (ask && !(await ask({ title: `Preview ${voiceId} for ${e.name}?`, okLabel: 'Make it',
            message: `${q.engine} says "${words}"${own ? '' : ` (${e.name} has no line yet)`}. ${q.quote}. The sample is kept on the card.` }))) return null;
        const id = takeId();
        const made = await speak(words, voiceId, MediaKey.voicePreview(p.id, entityId, id), `${e.name} — voice ${voiceId}`, entityId);
        const take: VoiceTake = { id, voiceId, words, createdAt: Date.now(), ...made };
        const now = proj().bibleEntities.find((x) => x.id === entityId);
        if (!now) throw new Error(`The sample was made but ${e.name} is gone from the Story Bible.`);
        st().updateBibleEntity(entityId, { voice: { id: now.voice?.id ?? '', ...now.voice, previews: [...(now.voice?.previews ?? []), take] } });
        return take;
    } catch (err) {
        const m = err instanceof Error ? err.message : String(err);
        await bellError(`The voice sample for ${e.name} was not made`, m);
        throw err;
    }
}

/* ── line reads ── */

/** Lines being read right now (the Coverage buttons + the AD read-back look here). REACTIVE (live 2026-11-16: a plain
 *  Set left "Reading…" up after the AD's read landed — the store re-rendered BEFORE the entry left, nothing after):
 *  every add / delete tells the subscribers (LineReadControl's useSyncExternalStore). */
const inFlight = new Set<string>();
const inFlightSubs = new Set<() => void>();
const tellInFlight = () => { for (const fn of inFlightSubs) fn(); };
export const readsInFlight = {
    has: (id: string) => inFlight.has(id),
    add: (id: string) => { inFlight.add(id); tellInFlight(); },
    delete: (id: string) => { if (inFlight.delete(id)) tellInFlight(); },
    subscribe: (fn: () => void) => { inFlightSubs.add(fn); return () => { inFlightSubs.delete(fn); }; },
};

/** Paid: one read of a dialogue tech line in its speaker's card voice → a new take on that line. A plain stop (no voice,
 *  not dialogue…) throws `LineReadStop` BEFORE any call. The first read of a line becomes its selected read. */
export class LineReadStop extends Error {
    // ponytail: no constructor parameter property — the offline MCP server runs this file with Node's type stripping
    readonly fixEntityId?: string;
    constructor(message: string, fixEntityId?: string) { super(message); this.name = 'LineReadStop'; this.fixEntityId = fixEntityId; }
}
export async function makeLineRead(techLineId: string, ask?: Ask): Promise<LineRead | null> {
    const p = proj();
    const plan = lineReadPlan(p, techLineId);
    if (!plan.ok) throw new LineReadStop(plan.stop, plan.fixEntityId);
    readsInFlight.add(techLineId);
    try {
        const q = await quoteSpeech(plan.words);
        if (ask && !(await ask({ title: `Read ${await lineWords(techLineId)} in ${plan.voiceId}'s voice — a new take?`, okLabel: 'Read it',
            message: `${q.quote}. The selected read is not replaced.` }))) return null;
        return await saveRead(techLineId, plan);
    } catch (err) {
        if (!(err instanceof LineReadStop)) await bellError(`The read of ${plan.speakerName}'s line was not made`, err instanceof Error ? err.message : String(err));
        throw err;
    } finally { readsInFlight.delete(techLineId); }
}

async function saveRead(techLineId: string, plan: Extract<ReturnType<typeof lineReadPlan>, { ok: true }>): Promise<LineRead> {
    const p = proj();
    const id = takeId();
    const n = readsOfLine(p, techLineId).length + 1;
    const made = await speak(plan.words, plan.voiceId, MediaKey.lineRead(p.id, techLineId, plan.speakerId, id), `${plan.speakerName} — read ${n}: ${plan.words.slice(0, 40)}`, plan.speakerId);
    const read: LineRead = { id, techLineId, sceneId: plan.scene.id, speakerId: plan.speakerId, voiceId: plan.voiceId, words: plan.words, lineText: plan.line.text, createdAt: Date.now(), ...made };
    const now = proj();
    const pick = now.lineReadPick?.[techLineId];
    st().restoreProjectFields({
        lineReads: [...(now.lineReads ?? []), read],
        // SELECTED rule: only a line with no selected read gets this one; a later read never replaces the pick
        ...(pick ? {} : { lineReadPick: { ...(now.lineReadPick ?? {}), [techLineId]: id } }),
    });
    if (!proj().lineReads?.some((r) => r.id === id)) throw new Error('The read was made and saved to the Bin, but it could not be put on its line.');
    return read;
}

/** The scene's dialogue lines that can be read now, + the ones that can't (with why), + the total price. */
export async function sceneReadsPlan(sceneId: string) {
    const p = proj();
    const sc = p.scenes.find((s) => s.id === sceneId);
    if (!sc) throw new Error('That scene is gone.');
    const dialogue = (sc.techLines ?? []).filter((t) => t.kind === 'dialogue');
    if (!dialogue.length) throw new Error(sc.techLines?.length ? 'This scene has no dialogue lines to read.' : 'This scene has no technical script yet — read the script first.');
    const plans = dialogue.map((t) => ({ t, plan: lineReadPlan(p, t.id) }));
    const ready = plans.flatMap((x) => (x.plan.ok ? [x.plan] : []));
    const stops = [...new Set(plans.flatMap((x) => (x.plan.ok ? [] : [x.plan.stop])))];
    const fix = plans.map((x) => (x.plan.ok ? undefined : x.plan.fixEntityId)).find(Boolean);
    let usd: number | null = 0, engine = '', characters = 0;
    for (const r of ready) { const q = await quoteSpeech(r.words); engine = q.engine; characters += r.words.length; usd = usd == null || q.usd == null ? null : usd + q.usd; }
    const voices = new Set(ready.map((r) => r.voiceId)).size;
    // the whole scene's card line — engine · provider · characters, no price (NO-PRICES lock)
    return { scene: sc, ready, stops, fix, usd, engine, characters, voices, quote: `${engine} · ${characters} characters` };
}

/** The scene's number on Coverage, or null (a loose scene / no screenplay). */
async function sceneNumber(sceneId: string): Promise<number | null> {
    try {
        return (await import('@/components/coverage/coverage-actions')).currentSceneScripts().find((s) => s.sceneId === sceneId)?.number ?? null;
    } catch (e) { console.warn('[line-reads] scene number not found; saying the heading', e); return null; }
}

/** "scene 1" (its number on Coverage), or its heading when it has none. */
export async function sceneWords(sc: { id: string; heading: string }): Promise<string> {
    const n = await sceneNumber(sc.id);
    return n ? `scene ${n}` : `"${sc.heading}"`;
}

/** A line as the director knows it: `Amanda's line "Josh left me." (scene 1, line 9)` — never its id. */
export async function lineWords(techLineId: string): Promise<string> {
    const p = proj();
    const at = findTechLine(p, techLineId);
    return lineName(p, techLineId, at ? await sceneNumber(at.scene.id) : null);
}

/** Paid: every readable dialogue line of the scene, ONE ask with the total, then one after another. Returns at once with
 *  `done` (never blocks the AD or the page). A line that can't be read (no voice…) is said, never silently skipped. */
export async function makeSceneReads(sceneId: string, ask?: Ask): Promise<{ lines: string[]; stops: string[]; usd: number | null; done: Promise<{ made: number; failed: string[] }> } | null> {
    const { scene, ready, stops, fix, usd, voices, quote } = await sceneReadsPlan(sceneId);
    if (!ready.length) throw new LineReadStop(stops.join(' '), fix);
    if (ask && !(await ask({ title: `Read ${ready.length} line${ready.length === 1 ? '' : 's'} of ${await sceneWords(scene)} in ${voices} voice${voices === 1 ? '' : 's'}?`, okLabel: 'Read them',
        message: `${quote}. Each in its speaker's card voice, one after another. Each read is a new take; no selected read is replaced.${stops.length ? ` Not read: ${stops.join(' ')}` : ''}` }))) return null;
    for (const r of ready) readsInFlight.add(r.line.id);
    const done = (async () => {
        const failed: string[] = [];
        let made = 0;
        for (const r of ready) {
            try { await saveRead(r.line.id, r); made++; } catch (e) { failed.push(`${r.speakerName}: ${e instanceof Error ? e.message : String(e)}`); } finally { readsInFlight.delete(r.line.id); }
        }
        if (failed.length) await bellError(`${failed.length} of ${ready.length} reads in "${scene.heading}" were not made`, failed.join(' · '));
        else { try { (await import('@/hooks/use-app-toast')).appToast.success(`${made} line read${made === 1 ? '' : 's'} made for "${scene.heading}".`); } catch { /* toast only */ } }
        return { made, failed };
    })();
    return { lines: ready.map((r) => r.line.id), stops, usd, done };
}

/** The director's pick: this read becomes its line's selected read. */
export function pickLineRead(readId: string): LineRead {
    const p = proj();
    const r = p.lineReads?.find((x) => x.id === readId);
    if (!r) throw new Error('That read is not in the project.');
    if (!findTechLine(p, r.techLineId)) throw new Error('That read\'s line is no longer in the technical script.');
    st().restoreProjectFields({ lineReadPick: { ...(p.lineReadPick ?? {}), [r.techLineId]: r.id } });
    return r;
}
