/* Shot plan Step 9: a shot's open warnings RIGHT NOW (stores → lib/shot-agreement) and THE pay card that lists them.
     shotOutsideNow(row)     its Muybridge lengths + picked previs take (read only)
     openFindingsNow(id)     every open warning in plain words
     findingsCard(ids, kind) THE card words before a paid picture / video; null = nothing open, nothing asked
     acceptFindings(...)     the AD's approved ask card showed them: that IS the acceptance (used once)
     goAheadAnyway(...)      the button's ask; false = the director said no. Never a refusal of its own (decision 3). */
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { useSegments } from '@/stores/segment-store';
import { askConfirm } from '@/components/ui/confirm-host';
import type { ShotRow } from '@/lib/schema';
import { isSoundJob } from '@/lib/segments';
import { openChecks, type ShotCheck, type ShotOutside } from '@/lib/shot-agreement';
import { recordAgreement } from '@/lib/shot-agreement-news';
import { pictureAgreement } from '@/lib/shot-picture-agreement';
import { readShot } from '@/lib/shot-read';
import { segmentShotRowId } from '@/components/vpb/ltx/shot-video-plan-now';
import { previsStatusOf } from './previs-print-actions';
import { currentShotNames } from './coverage-actions';

const lines = () => useScreenplayStore.getState().document?.lines ?? [];

export function shotOutsideNow(row: ShotRow): ShotOutside {
    const p = useProjectStore.getState().project;
    const clips = useSegments.getState().segments
        .filter((s) => !isSoundJob(s.job) && segmentShotRowId(s, p?.shotRows ?? []) === row.id).map((s) => s.duration);
    let previs: ShotOutside['previs'] = null;
    if (row.previsTakes?.length && row.media?.imageRef) {
        const line = Object.entries(p?.coverage ?? {}).flatMap(([sceneId, c]) => c.lines.filter((l) => l.shotId === row.id).map((l) => ({ sceneId, lineId: l.id })))[0];
        const s = line ? previsStatusOf(line.sceneId, line.lineId) : null;
        previs = s ? { n: s.take.n, changed: !!s.changed } : null;
    }
    return { clips, previs };
}

export type PayKind = 'picture' | 'video';

/** `paying` a picture: the old picture is being replaced, so what is wrong with IT is not said. */
export const openFindingsNow = (shotId: string, paying?: PayKind): string[] => openChecksNow(shotId, paying).map((f) => f.words);
function openChecksNow(shotId: string, paying?: PayKind): ShotCheck[] {
    const p = useProjectStore.getState().project, row = p?.shotRows.find((r) => r.id === shotId);
    if (!p || !row) return [];
    return openChecks(currentShotNames().get(shotId) ?? 'This shot', row, readShot(p, shotId, lines()), p.bibleEntities, shotOutsideNow(row), paying === 'picture' ? ['picture', 'previs'] : []);
}

/** "This picture was made before the app kept this check." — the AD's read; never a warning. */
export function oldPictureNote(shotId: string): string | null {
    const p = useProjectStore.getState().project, row = p?.shotRows.find((r) => r.id === shotId);
    const a = p && row ? pictureAgreement(row, p, lines()) : null;
    return a?.state === 'old' ? a.words : null;
}

export function findingsCard(shotIds: readonly string[], kind: PayKind): { message: string; okLabel: string } | null {
    const names = currentShotNames();
    const said = shotIds.flatMap((id) => {
        const open = openFindingsNow(id, kind);
        return open.length ? [`${names.get(id) ?? 'This shot'}: ${open.join(' ')}`] : [];
    });
    return said.length ? { message: `Before you make ${shotIds.length > 1 ? `these ${kind}s` : `this ${kind}`}: ${said.join(' ')}`, okLabel: 'Go ahead anyway' } : null;
}

/** One use each: what the director's approved AD card showed, by job + shot. */
const accepted = new Map<string, string>();
const keyOf = (kind: PayKind, shotId: string) => `${kind}:${shotId}`;
export function acceptFindings(kind: PayKind, shotId: string, card: string | undefined): void {
    const c = findingsCard([shotId], kind), bare = (x: string) => x.replace(/\s+/g, ' ');
    if (c && card && bare(card).includes(bare(c.message))) accepted.set(keyOf(kind, shotId), c.message);
}
/** A run that never reached the maker keeps no acceptance behind. */
export const dropAccepted = (kind: PayKind, shotId: string): void => { accepted.delete(keyOf(kind, shotId)); };

export async function goAheadAnyway(shotIds: readonly string[], kind: PayKind): Promise<boolean> {
    const c = findingsCard(shotIds, kind);
    if (!c) return true;
    const projectId = useProjectStore.getState().project?.id, names = currentShotNames();
    const open = shotIds.flatMap((id) => openChecksNow(id, kind).map((f) => ({ shotName: names.get(id) ?? 'This shot', check: f.check, words: `went ahead with a warning: ${f.words}`, level: 'question' as const })));
    const wentAhead = () => { if (projectId) recordAgreement(projectId, () => open); return true; };
    if (shotIds.length === 1) {
        const was = accepted.get(keyOf(kind, shotIds[0]));
        dropAccepted(kind, shotIds[0]);
        if (was === c.message) return wentAhead();
    }
    return (await askConfirm({ title: 'Open warnings', message: c.message, okLabel: c.okLabel, cancelLabel: 'Cancel' })) && wentAhead();
}
