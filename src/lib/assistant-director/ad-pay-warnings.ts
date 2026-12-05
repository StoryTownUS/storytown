/* Shot plan Step 9 (decision 3): the AD's pay cards say the shot's open warnings in the SAME words the buttons ask with
   (shot-findings-now findingsCard), and Go ahead on that card is the acceptance. Also the AD's door to the Check button.
   Kept out of the tool files so their tools stay where the run map's code list says they are. */
import type { ADToolResult } from './ad-types';

const now = () => import('@/components/coverage/shot-findings-now');

/** The linked Storyboard shot's warnings for the card being built, by the call's shot (filled by the async check, read by the sync ask). */
const warns = new Map<string, string | undefined>();
const key = (args: Record<string, unknown>) => [args.segmentId, args.pictureShotId].map((v) => (typeof v === 'string' ? v.trim() : '')).find(Boolean) ?? '';
export const videoWarn = (args: Record<string, unknown>): string | undefined => (key(args) ? warns.get(key(args)) : undefined);

/** The Storyboard shot this call makes: the existing Muybridge shot's own link (`rowId` when the caller has it), else the
 *  Storyboard shot a new one is linked to (its id or its code). One answer, whoever asks. */
async function rowOfCall(args: Record<string, unknown>, rowId?: string): Promise<string | undefined> {
    if (rowId) return rowId;
    const id = typeof args.segmentId === 'string' ? args.segmentId.trim() : '';
    const project = (await import('@/stores/project-store')).useProjectStore.getState().project;
    if (!id) return (await import('./ad-muybridge-tools')).storyboardRowOf(key(args), project)?.id;
    const [{ useSegments }, { segmentShotRowId }] = await Promise.all([import('@/stores/segment-store'), import('@/components/vpb/ltx/shot-video-plan-now')]);
    const seg = useSegments.getState().segments.find((x) => x.id === id);
    return seg ? segmentShotRowId(seg, project?.shotRows ?? []) : undefined;
}

/** Finds them (a new shot linked to a Storyboard shot, or `rowId` of an existing one). */
export async function noteVideoWarn(args: Record<string, unknown>, rowId?: string): Promise<string> {
    const k = key(args), id = k ? await rowOfCall(args, rowId) : undefined;
    const warn = id ? (await now()).findingsCard([id], 'video')?.message : undefined;
    warns.set(k, warn);
    return warn ? ` ${warn}` : '';
}

/** The AD tools that make a shot's video. */
const SHOT_VIDEO: ReadonlySet<string> = new Set(['generateVideo', 'makeSegment']);
/** A card built without the tool's own question (a big job, a job over the spending limit) says the warnings too. */
export function withVideoWarn(tool: string, args: Record<string, unknown>, q: string): string {
    const w = SHOT_VIDEO.has(tool) ? videoWarn(args) : undefined;
    return !w || q.includes(w) ? q : `${w} ${q.replace(/\bgo ahead\b(?! anyway)/i, '$& anyway')}`;
}

/** Words that mention a shot without asking for ITS video ("after shot 1A", "the picture for 1A"), and sizes ("4K"). */
const ONLY_MENTIONED = [
    /\b(?:after|before|like|between|behind|than|next to|match(?:es|ing)?)\s+(?:the\s+)?(?:storyboard\s+)?(?:shot\s+)?\d+[a-z]+\b/gi,
    /(?<!from (?:the|its) )\b(?:pictures?|images?|stills?)\s+(?:for|of)\s+(?:the\s+)?(?:storyboard\s+)?(?:shot\s+)?\d+[a-z]+\b/gi,
    /(?<!shot )\b[248]k\b/gi,
];
/** Live 2026-12-03: "Make the video for shot 1J" came as a call with only a description = a loose new shot that makes
 *  nothing on the Storyboard, so nothing could be checked. A call that names no shot, when the director's words name ONE
 *  Storyboard shot, gets that shot's code as its `segmentId`: the executor's lookup then finds its Muybridge shot, asks
 *  which, or says it is not on the board. Several named = the question. The words the AD made up are dropped: the shot's
 *  own words are used. A director who asks for a new shot gets a new shot.
 *  ponytail: reads words, not meaning; a wrong pick still shows on the card ("For Shot 1A") before anything is paid. */
export async function nameTheShotAsked(tool: string, args: Record<string, unknown>): Promise<string | null> {
    if (!SHOT_VIDEO.has(tool) || ['segmentId', 'pictureShotId', 'pictureKey', 'soundClipId', 'cell'].some((p) => args[p])) return null;
    if (args.job && args.job !== 'text-to-video' && args.job !== 'image-to-video') return null;
    const [{ askedWords }, { jobTurns }, L] = await Promise.all([import('./ad-loop'), import('@/stores/ad-conversation-store'), import('./ad-lookup')]);
    const said = askedWords(jobTurns());
    if (!said || /\b(?:new|another|separate|extra|loose)\s+(?:video\s+)?(?:shot|clip|video)\b/i.test(said)) return null;
    const latest = ONLY_MENTIONED.reduce((t, re) => t.replace(re, ' '), said);
    const world = await L.liveWorld(new Set(['storyboard-shot']));
    const named = (L.candidatesOf('storyboard-shot', world) ?? []).filter((c) =>
        L.groundTarget('storyboard-shot', c, world, { latest, recent: '', recentAD: '', onScreen: [] })?.grounded === 'named');
    if (named.length > 1) return L.severalQuestion('the shot to make', named);
    if (!named.length) return null;
    for (const p of ['prompt', 'job', 'start', 'duration', 'durationSeconds', 'track', 'aspect', 'aspectRatio']) delete args[p];
    args.segmentId = named[0].plainName.replace(/^Storyboard Shot /, '');
    return null;
}
/** The words of a make card with no package plan ('' = the plain ask). */
export const warnOnlyAsk = (args: Record<string, unknown>): string => { const w = videoWarn(args); return w ? `Make this shot? ${w} Go ahead anyway?` : ''; };

/** Go ahead on the card that showed them, for the Muybridge shot about to be made. */
export async function acceptVideoWarn(segmentId: string, card: string | undefined): Promise<void> {
    const [{ useSegments }, { segmentShotRowId }, { useProjectStore }] = await Promise.all([import('@/stores/segment-store'), import('@/components/vpb/ltx/shot-video-plan-now'), import('@/stores/project-store')]);
    const seg = useSegments.getState().segments.find((s) => s.id === segmentId);
    const rowId = seg ? segmentShotRowId(seg, useProjectStore.getState().project?.shotRows ?? []) : undefined;
    if (rowId) (await now()).acceptFindings('video', rowId, card);
}

const pictureWarns = new Map<string, string | undefined>();
export async function notePictureWarn(shotId: string): Promise<void> { pictureWarns.set(shotId, (await now()).findingsCard([shotId], 'picture')?.message); }
export const pictureWarnAsk = (shotId: string): string => { const w = pictureWarns.get(shotId); return w ? ` ${w} Go ahead anyway?` : ''; };
/** Accepted for this one run; the answer takes it off again if the run never reached the maker. */
export async function acceptPictureWarn(shotId: string, card: string | undefined): Promise<() => void> {
    const n = await now();
    n.acceptFindings('picture', shotId, card);
    return () => n.dropAccepted('picture', shotId);
}

/** lookAtPicture { shot } = the Check button on a shot's picture. null = not asked. */
export async function checkAsked(args: Record<string, unknown>): Promise<ADToolResult | null> {
    const shot = typeof args.shot === 'string' ? args.shot.trim() : '';
    if (!shot) return null;
    const at = (await import('./ad-shot-picture')).resolveShotArgs({ shot });
    if ('error' in at) return { ok: false, message: at.error };
    const c = await (await import('@/lib/shot-picture-check')).checkShotPicture(at.id);
    return { ok: c.looked, message: c.message, data: { shotId: at.id, matches: c.ok } };
}
