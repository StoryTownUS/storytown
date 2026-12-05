/* ─── previs-3-print (owner GO + autopilot 2026-11-30): the AD's doors to PRINT a previs take and list a shot's takes.
   ONE ACTION, TWO DOORS — printShotPrevis is THE function the room's Print button calls
   (components/coverage/previs-print-actions). Honest: it waits up to PRINT_AD_WAIT_MS for the take to be SAVED and
   then says what landed (read back from the shot row + the media vault); a longer print is reported as "printing take N"
   (the job chip shows its frames) — never "done" before the file exists. A failure returns the print's own words.
   CONFIRMS (ad-change-check) reads the shot row / the job list again. Free: drawn in this browser, nothing leaves it. */
import type { ADTool, ADToolResult } from './ad-types';

const ok = (message: string, data?: unknown): ADToolResult => ({ ok: true, message, data });
const fail = (message: string): ADToolResult => ({ ok: false, message });
const guard = (fn: (args: Record<string, unknown>) => Promise<ADToolResult>) => async (args: Record<string, unknown>) => {
    try { return await fn(args); } catch (err) { return fail(err instanceof Error ? err.message : String(err)); }
};
const SHOT = { id: 'shot', type: 'string', required: true, description: 'The shot: its storyboard name ("1A") or its id.' } as const;
/** How long the AD waits for a print to be saved before it reports "still printing". */
export const PRINT_AD_WAIT_MS = 90_000;

export const printShotPrevis: ADTool = {
    key: 'printShotPrevis',
    area: 'coverage',
    label: 'Print a previs take of a shot (an MP4 of its Play in the 3D room)',
    description: 'PRINT a take of one shot\'s previs — the same as the Print button in the 3D room\'s Shot mode: the shot\'s Play (camera move + everyone\'s steps) '
        + 'recorded frame by frame in the background as an MP4 at the project\'s shape, plus its Motion guide (depth). Saved ON the shot as "Previs 1A · take N" (newest = picked; '
        + 'older takes are kept) and in the Bin. One print at a time (a second one waits in line). Only when the director asks to print / record / make the previs — '
        + 'never on its own after an edit. Free (drawn in this browser). Needs what seeShotInRoom needs.',
    classification: 'reversible',
    params: [SHOT],
    run: guard(async (args) => {
        const A = await import('@/components/coverage/previs-print-actions');
        const r = A.printShotPrevis(String(args.shot ?? ''));
        const base = { shotId: r.shotId, sceneId: r.sceneId, lineId: r.lineId, n: r.n, name: r.name };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const later = new Promise<'later'>((res) => { timer = setTimeout(() => res('later'), PRINT_AD_WAIT_MS); });
        try {
            const got = await Promise.race([r.done, later]);
            if (got === 'later') return ok(`${r.words} It is still printing — the job chip shows its frames; listPrevisTakes says when take ${r.n} is saved.`, { ...base, saved: false });
            const { previsCardLine } = await import('@/lib/bin-previs');
            return ok(`${r.name} is printed and saved on the shot (picked) and in the Bin — ${previsCardLine(got)}, Previs + Motion guide.`, { ...base, saved: true });
        } catch (err) {
            return fail(`${r.name} did not print: ${err instanceof Error ? err.message : String(err)} Nothing was saved.`);
        } finally { clearTimeout(timer); }
    }),
};

export const listPrevisTakes: ADTool = {
    key: 'listPrevisTakes',
    area: 'coverage',
    label: 'List a shot\'s printed previs takes',
    description: 'The printed previs takes of one shot ("Previs 1A · take 2"), each with its length, pixels and frame rate, and which one is picked. Changes nothing.',
    classification: 'reversible',
    params: [SHOT],
    run: guard(async (args) => {
        const { listPrevisTakes: list } = await import('@/components/coverage/previs-print-actions');
        const out = list(String(args.shot ?? ''));
        return ok(out.words, { shotId: out.shotId, takes: out.takes.map((t) => t.n), picked: out.picked });
    }),
};

/* previs-4-card (owner GO 2026-11-30): the Previs card on the Muybridge canvas, cabled into a shot = its MOVEMENT. ONE action —
   the hand's cable drag and this door both go through THE cable writer (components/vpb/previs-card cablePrevisToShot →
   the canvas connector → planCable → writeCableRef). Read back inside (the cable on the canvas, by id) + CONFIRMS. */
export const cablePrevisToShot: ADTool = {
    key: 'cablePrevisToShot',
    area: 'coverage',
    label: 'Cable a shot\'s previs into a Muybridge shot (its Movement)',
    description: 'Put the Previs card of a storyboard shot (its printed takes, "Previs 1A · take 3") on the Muybridge canvas — or find the one '
        + 'already there — and cable it into a Muybridge shot as that shot\'s MOVEMENT: at Make the picked take\'s video rides with the shot when '
        + 'the shot\'s model reads a movement video (e.g. Seedance 2.5); a model that can\'t is greyed (kept, not sent) and the answer says why. '
        + 'The same previs can feed several shots and keeps its birth name. A lit movement changes the shot\'s send (the maker\'s video-input mode) '
        + 'and so its price — the pay card prices that real send. Free, nothing is made. '
        + 'Exactly two params, named `previs` and `shot` (NOT scene / shotId / segmentId).',
    classification: 'reversible',
    params: [
        { id: 'previs', type: 'string', required: true, description: 'Param name `previs`: the STORYBOARD shot the previs was printed from — its name ("1A") or shot row id.' },
        { id: 'shot', type: 'string', required: true, description: 'Param name `shot`: the MUYBRIDGE shot it feeds — its name or segment id (the segment id goes HERE, not in a segmentId param).' },
    ],
    run: guard(async (args) => {
        const { cablePrevisToShot: cable } = await import('@/components/vpb/previs-card');
        const r = await cable(String(args.previs ?? '').trim(), String(args.shot ?? '').trim().replace(/^segment-/, ''));
        return ok(r.message, { cardId: r.cardId, shotNodeId: `segment-${String(args.shot ?? '').trim().replace(/^segment-/, '')}`, ...(r.edgeId ? { edgeId: r.edgeId } : {}), movement: r.movement });
    }),
};

/* shot-lengths (owner 2026-12-01): THE previs length — the same setPrevisLength the 3D room's play-bar "Length" field calls
   (components/coverage/shot-length-actions). It reads the saved number back and says BOTH lengths, so the AD can only
   claim a length it really set. CONFIRMS reads the shot row again. */
export const setPrevisLength: ADTool = {
    key: 'setPrevisLength',
    area: 'coverage',
    label: 'Set how long a shot\'s previs runs',
    description: 'Set a shot\'s PREVIS length in seconds — the same as the "Length" field on the 3D room\'s play bar (any length, 20–30 s is fine). Play and Print use it. '
        + 'A Muybridge shot made from this storyboard shot FOLLOWS it until its own Duration is set (then each keeps its own: a 10 s clip on an 8 s previs is allowed — the model makes up the rest). '
        + 'Says any character step that would start at / after the new end (it would not be seen). The Muybridge clip\'s own length is setShotFormat seconds. Free.',
    classification: 'reversible',
    params: [SHOT, { id: 'seconds', type: 'number', required: true, description: 'The previs length in seconds (0.5 or more).' }],
    run: guard(async (args) => {
        const { setPrevisLength: set } = await import('@/components/coverage/shot-length-actions');
        const r = set(String(args.shot ?? ''), Number(args.seconds));
        return ok(r.words, { shotId: r.shotId, seconds: r.seconds, followed: r.followed, warnings: r.warnings });
    }),
};

export const AD_PREVIS_PRINT_TOOLS: ADTool[] = [printShotPrevis, listPrevisTakes];
/** previs-4-card — appended after AD_PREVIS_PRINT_TOOLS (cache order). */
export const AD_PREVIS_CARD_TOOLS: ADTool[] = [cablePrevisToShot];
