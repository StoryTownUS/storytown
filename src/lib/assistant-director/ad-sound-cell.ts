/* ═══════════════════════════════════════════════════════════════
   adSoundCell — the AD's ONE question to the sound decider (SOUND-GRID, 2026-11-11).
   The pay card (ad-budget), lookUpPrice and the tool's run (generateVoice / generateMusic / generateSfx /
   makeSegment sound shots / lipsync) all call THIS with the call's own args, so the card's cell + price
   and the cell that runs are one answer (studio-bridge/sound-cell.ts `soundCell`). Client-side; lazy
   imports keep the headless MCP env loadable.
   ═══════════════════════════════════════════════════════════════ */
import type { SoundCellAnswer, SoundJob } from '@/lib/studio-bridge/sound-cell';

const TOOL_JOB: Record<string, SoundJob> = { generateVoice: 'voice', generateMusic: 'music', generateSfx: 'sfx', lipsync: 'lipsync' };

/** The tools' default length for a brand-new music / SFX shot (their docs say 5 s). */
export const NEW_SOUND_SHOT_SECONDS = 5;

/** The sound job this call runs, or null (not a sound call). */
export async function adSoundJob(toolKey: string, args: Record<string, unknown>): Promise<SoundJob | null> {
    if (TOOL_JOB[toolKey]) return TOOL_JOB[toolKey];
    if (toolKey !== 'makeSegment') return null;
    const { soundJobOf } = await import('@/lib/studio-bridge/sound-cell');
    const segId = String(args.segmentId ?? '').trim();
    if (segId) {
        const { useSegments } = await import('@/stores/segment-store');
        return soundJobOf(useSegments.getState().segments.find((s) => s.id === segId)?.job);
    }
    return soundJobOf(typeof args.job === 'string' ? args.job : undefined);
}

/** H-RUN-91: the words the voice run really SENDS (use-segment-runner `segmentWords`: "@Sal" → Sal's Bible name, no
 *  look added) — the card's character count is the send's, never the raw typed text's. */
async function spokenWords(text: string, links?: Parameters<typeof import('@/lib/bible-mentions').mentionWords>[1]): Promise<string> {
    const t = text.trim();
    if (!t.includes('@')) return t;
    const [{ mentionWords }, { useProjectStore }] = await Promise.all([import('@/lib/bible-mentions'), import('@/stores/project-store')]);
    return mentionWords(t, links, useProjectStore.getState().project?.bibleEntities ?? [], false);
}

/** Decide the cell for one AD sound call (null = not a sound call). Lip-sync measures the voice's real length. */
export async function adSoundCell(toolKey: string, args: Record<string, unknown>): Promise<{ job: SoundJob; answer: SoundCellAnswer } | null> {
    const job = await adSoundJob(toolKey, args);
    if (!job) return null;
    const [{ soundCell }, { browserTruthContextNow }] = await Promise.all([import('@/lib/studio-bridge/sound-cell'), import('@/lib/studio-bridge/browser-truth')]);
    const ctx = await browserTruthContextNow();
    const engine = typeof args.engine === 'string' ? args.engine : undefined;
    if (job === 'lipsync') {
        const { lipsyncInputs } = await import('./ad-media');
        const i = await lipsyncInputs(args);
        if ('error' in i) return { job, answer: { error: i.error, options: [] } };
        // H-RUN-95/96: the card says the size it makes (the source's real pixels) and a source too big to send — before the click.
        const pa = await import('@/lib/performance-actions');
        const tooBig = (await pa.tooLargeToSend(i.videoUrl, 'video')) ?? (await pa.tooLargeToSend(i.imageUrl, 'image')) ?? (await pa.tooLargeToSend(i.audioUrl, 'audio'));
        if (tooBig) return { job, answer: { error: tooBig, options: [] } };
        const source = await pa.measureSourcePixels(i.videoUrl || i.imageUrl, i.videoUrl ? 'video' : 'image');
        return { job, answer: soundCell('lipsync', engine, { seconds: i.seconds, onto: i.videoUrl ? 'video' : 'image', resolution: typeof args.resolution === 'string' ? args.resolution : '720p', ...(source ? { source } : {}) }, ctx) };
    }
    const segId = toolKey === 'makeSegment' ? String(args.segmentId ?? '').trim() : '';
    if (segId) {
        // An existing shot: the SAME inputs the shot's own Make it decides with (use-segment-runner runSound).
        const { useSegments } = await import('@/stores/segment-store');
        const seg = useSegments.getState().segments.find((s) => s.id === segId)!;
        return { job, answer: soundCell(job, seg.modelPick, job === 'voice' ? { characters: (await spokenWords(seg.prompt, seg.mentions)).length } : { seconds: seg.duration }, ctx) };
    }
    const words = await spokenWords(String(args.text ?? args.prompt ?? ''));
    const raw = args.durationSec ?? args.duration;
    const seconds = raw != null && Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : NEW_SOUND_SHOT_SECONDS;
    if (job === 'voice') {
        const clone = typeof args.referenceAudio === 'string' && !!args.referenceAudio.trim();
        const amount = { characters: words.length, clone };
        // AD-F11: an ENGINE name put in voiceId ("Eleven v4 (via fal)") is the engine (generateVoice does the same).
        const voiceId = typeof args.voiceId === 'string' ? args.voiceId.trim() : '';
        if (!engine && voiceId && !clone) {
            const asEngine = soundCell('voice', voiceId, amount, ctx);
            if (!('error' in asEngine) || !/is not a voice engine/.test(asEngine.error)) return { job, answer: asEngine };
        }
        return { job, answer: soundCell('voice', engine, amount, ctx) };
    }
    return { job, answer: soundCell(job, engine, { seconds }, ctx) };
}
