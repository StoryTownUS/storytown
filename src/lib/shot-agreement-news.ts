/* shot-agrees-words — says it AT THE MOMENT a change breaks (or mends) a shot's agreement with its words.
   Every Coverage / Blocking / camera / technical-line change runs inside coverageStep → watchAgreement: the button shows the line on the
   Bell; the AD tool adds the same line to its result (shot-agreement-said newsMark / newsSince). One place, two doors. The comparison
   itself is shotAgreement (lib/shot-agreement). Only scenes the step really changed are looked at. */
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { appToast } from '@/hooks/use-app-toast';
import type { Project } from '@/lib/schema';
import type { noteShotAgreement } from '@/lib/app-events/host';
import { shotListNames } from '@/lib/coverage/shot-truth';
import { framingLabel } from '@/lib/coverage/lining';
import { agreementChange, moveEndWords, shotChecks, sizeWarning, type ShotCheck } from './shot-agreement';
import { readShot, type ShotRead } from './shot-read';
import { sayNews } from './shot-agreement-said';
import { isADStepOpen } from './undo/ad-step-undo';

let depth = 0;
const SAY = 4;

type Row = Project['shotRows'][number];
/** The shot's own fields readShot looks at (its scene's coverage and technical lines are compared below). */
const READ_FIELDS = ['techLineId', 'techLineIds', 'characterIds', 'castAddIds', 'castExcludeIds', 'shotFraming', 'focalLength', 'cameraSetBy', 'agreementOnPurpose'] as const satisfies readonly (keyof Row)[];
const techLinesOf = (p: Project) => new Map(p.scenes.map((s) => [s.id, s.techLines]));

/** Every shot whose camera, words, people, size or lens changed, read before and after. */
function touchedShots(before: Project, after: Project) {
    const lines = useScreenplayStore.getState().document?.lines ?? [];
    const was = new Map(before.shotRows.map((r) => [r.id, r]));
    const techWas = techLinesOf(before), techNow = techLinesOf(after);
    const covered = (r: Row) => before.coverage?.[r.sceneId] !== after.coverage?.[r.sceneId];
    const touched = (r: Row) => covered(r) || techWas.get(r.sceneId) !== techNow.get(r.sceneId)
        || READ_FIELDS.some((k) => JSON.stringify(was.get(r.id)?.[k]) !== JSON.stringify(r[k]));
    const rows = after.shotRows.filter((r) => was.has(r.id) && touched(r)).sort((a, b) => a.order - b.order);
    if (!rows.length) return [];
    const names = shotListNames(after.scenes, after.shotRows, lines);
    return rows.map((r) => ({ r, old: was.get(r.id)!, name: names.get(r.id) ?? 'This shot', covered: covered(r), a: readShot(before, r.id, lines), b: readShot(after, r.id, lines) }));
}
type Touched = ReturnType<typeof touchedShots>;

/** The lines one change earns. */
export const agreementNews = (before: Project, after: Project): string[] => newsOf(touchedShots(before, after), after);
function newsOf(touched: Touched, after: Project): string[] {
    const followed: string[] = [];
    const out = touched.flatMap(({ r, old, name, covered, a, b }) => {
        // a size the app chose follows the camera (decision 1): said; a size the director set stays, and the mismatch is said
        if (covered && r.cameraSetBy !== 'user' && r.shotFraming !== old.shotFraming && r.shotFraming === b?.measuredSize) {
            followed.push(`${name} is now ${framingLabel(r.shotFraming)}${old.shotFraming ? ` (was ${framingLabel(old.shotFraming)})` : ''}`);
        }
        const size = sizeWarning(name, r, b);
        return [
            ...agreementChange(name, a?.agreement ?? null, b?.agreement ?? null, after.bibleEntities),
            ...(size && size !== sizeWarning(name, old, a) ? [size] : []),
        ];
    });
    return [
        ...(out.length > SAY ? [...out.slice(0, SAY), `${out.length - SAY} more changes to who shots see or their size: look at the orange lines in the shot list.`] : out),
        ...(followed.length ? [`Size follows the camera: ${followed.join(', ')}.`] : []),
    ];
}

/* ─── The same change, for the app record (Observability) ─── */

/** One line of the app record: a warning that came or changed ('warning') or went because the parts agree ('ok'). */
export type AgreementRecord = Pick<Parameters<typeof noteShotAgreement>[0], 'shotName' | 'check' | 'words' | 'level'>;

/** What the change did to each shot's warnings. An unchanged one earns nothing; one marked on purpose, or one that can no longer
 *  be compared (no camera, no people, no picture), is not "fixed". A5 / A6 live outside the project: recorded on the pay card only. */
export const agreementRecords = (before: Project, after: Project): AgreementRecord[] => recordsOf(touchedShots(before, after), before, after);
function recordsOf(touched: Touched, before: Project, after: Project): AgreementRecord[] {
    const list = (p: Project, row: Row, read: ShotRead | null): ShotCheck[] => {
        const ends = moveEndWords(read?.agreement ?? null, p.bibleEntities);
        return [
            ...shotChecks('It', row, read, p.bibleEntities).filter((f) => f.kind !== 'previs' && f.kind !== 'lengths'),
            ...(ends ? [{ kind: 'move-end', check: 'A2', words: ends } as const] : []),
        ];
    };
    return touched.flatMap(({ r, old, name, a, b }) => {
        const was = list(before, old, a), now = list(after, r, b);
        const comparable = (k: ShotCheck['kind']) => (k === 'picture' ? !!r.media?.imageRef && !!b?.start : k === 'size' || k === 'not-placed' ? !!b?.start?.seen.length : !!b?.agreement);
        const line = (f: ShotCheck, level: AgreementRecord['level']): AgreementRecord => ({ shotName: name, check: f.check, words: f.words, level });
        return [
            ...now.filter((f) => !f.mark && !was.some((w) => w.kind === f.kind && !w.mark && w.words === f.words)).map((f) => line(f, 'warning')),
            ...was.filter((f) => !f.mark && f.check !== 'A2' && !now.some((n) => n.kind === f.kind) && comparable(f.kind)).map((f) => line(f, 'ok')),
        ];
    });
}

/** Into the app record. A record that fails is said loud and never stops the change itself. */
export function recordAgreement(projectId: string, make: () => readonly AgreementRecord[]): void {
    const failed = (e: unknown) => {
        console.error('[shot-agreement] not recorded', e);
        appToast.error("A shot warning could not be put in the app record. Your change is kept.", e instanceof Error ? e.message : String(e), 'app-events');
    };
    try {
        const list = make();   // read now; only the sending waits
        if (!list.length) return;
        // loaded on first use: the host starts stores that need browser storage, and this file loads before it in places
        import('@/lib/app-events/host').then((h) => { for (const x of list) h.noteShotAgreement({ projectId, ...x }); }).catch(failed);
    } catch (e) { failed(e); }
}

export function watchAgreement<T>(fn: () => T): T {
    const p0 = useProjectStore.getState().project;
    if (depth > 0 || !p0) return fn();
    const before: Project = { ...p0, shotRows: p0.shotRows.map((r) => ({ ...r })), scenes: p0.scenes.map((s) => ({ ...s })), coverage: { ...p0.coverage } };
    depth++;
    let out: T;
    try { out = fn(); } finally { depth--; }
    const p1 = useProjectStore.getState().project;
    if (p1 && p1.id === p0.id) {
        const touched = touchedShots(before, p1), said = newsOf(touched, p1);
        sayNews(said);
        if (said.length && !isADStepOpen()) appToast.warning(said.join(' '), 'Coverage');
        recordAgreement(p1.id, () => recordsOf(touched, before, p1));
    }
    return out;
}
