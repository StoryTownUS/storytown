/* shot-agrees-words — the ONE orange line under a shot (Storyboard card + shot row): "The words name LEO; the camera
   also sees WITCH." with its offers, the size the director set when the camera measures another (sizeWarning), and (dim) what a move
   ends on. It prints readShot's agreement, the same the AD reads back. Which offers = shot-agreement shotFixes; each button calls the
   shot-row-actions function its AD door calls: "Split into a new shot" / "Split at the move" (AD duplicateShot), "Reframe to hold
   everyone" / "Aim at …" (AD aimCoverageCamera), "On purpose" / "Undo" (AD markCoverageRuleOnPurpose / undoCoverageRuleOnPurpose);
   "Show me" = this shot in Blocking. Nothing to say = nothing drawn. */
import React from 'react';
import Link from 'next/link';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { appToast } from '@/hooks/use-app-toast';
import { useSegments } from '@/stores/segment-store';
import type { ShotFinding } from '@/lib/shot-on-purpose';
import { agreementWarning, moveEndWords, peopleWords, shotFindings, shotFixes, sizeWarning, type ShotOutside } from '@/lib/shot-agreement';
import { notPlacedWords } from '@/lib/shot-picture-agreement';
import { readShot } from '@/lib/shot-read';
import { rowWords } from '@/lib/shot-bible-context';
import { beginPageSwitch } from '@/components/ui/page-loader-store';
import { coverageHrefForShot } from './coverage-links';

export const AGREEMENT_COLOR = '#f08a3c';

const ORANGE = { display: 'block', fontSize: 10, marginTop: 2, color: AGREEMENT_COLOR, opacity: 1 } as const;
const MARKED: Record<ShotFinding, string> = { 'first-frame': ': who is in the first frame', size: ': the size', picture: ': the older picture', previs: ': picture and previs', lengths: ': the lengths' };

type Actions = typeof import('./shot-row-actions');
const NONE = { split: false, reframe: false, aimAt: [] as string[], atTheMove: false };

/** One offer: runs its action, says its words, or says loudly why not. */
function Offer({ mark, label, title, failed, run }: { mark: string; label: string; title: string; failed: string; run: (m: Actions) => { words: string } }) {
    const click = (e: React.MouseEvent) => {
        e.stopPropagation();
        import('./shot-row-actions')
            .then((m) => appToast.success(run(m).words, undefined, 'Coverage'))
            .catch((x: unknown) => appToast.error(failed, x instanceof Error ? x.message : String(x), 'Coverage'));
    };
    return <button type="button" className="vpb-desc-tab-link nodrag" data-shot-offer={mark} style={{ color: 'inherit', textDecoration: 'underline' }} title={title} onClick={click}>{label}</button>;
}

/** `oneLine` (the shot row): ONE warning shown, "+N more" opens the rest, names never ALL CAPS. `jump` = the row's continuity note. */
export default function ShotAgreementLine({ shotId, oneLine, jump }: { shotId: string; oneLine?: boolean; jump?: string }) {
    const [all, setAll] = React.useState(false);
    const row = useProjectStore((s) => s.project?.shotRows.find((r) => r.id === shotId));
    const shotRows = useProjectStore((s) => s.project?.shotRows);
    const scenes = useProjectStore((s) => s.project?.scenes);
    const coverage = useProjectStore((s) => s.project?.coverage);
    const bibleEntities = useProjectStore((s) => s.project?.bibleEntities);
    const lines = useScreenplayStore((s) => s.document?.lines);
    const segments = useSegments((s) => s.segments);
    const [outside, setOutside] = React.useState<{ of: ShotOutside; failed?: string }>({ of: {} });
    // Step 9: the clip lengths and the picked previs take live outside the project (read only, loaded when there is one)
    const wants = !!row && (segments.length > 0 || !!row.previsTakes?.length);
    React.useEffect(() => {
        if (!wants || !row) { setOutside({ of: {} }); return; }
        let gone = false;
        import('./shot-findings-now')
            .then((m) => { if (!gone) setOutside({ of: m.shotOutsideNow(row) }); })
            .catch((e: unknown) => { if (!gone) setOutside({ of: {}, failed: `Could not compare this shot with its previs and clips: ${e instanceof Error ? e.message : String(e)}` }); });
        return () => { gone = true; };
    }, [wants, row, segments, coverage, shotRows, lines]);
    const got = React.useMemo(() => {
        if (!row || !shotRows || !scenes || !bibleEntities || (!coverage?.[row.sceneId] && !row.previsTakes?.length && !outside.of.clips?.length)) return null;
        try {
            const read = readShot({ shotRows, scenes, bibleEntities, coverage }, shotId, lines ?? []);
            const a = read?.agreement ?? null;
            const findings = shotFindings('This shot', row, read, bibleEntities, outside.of);
            return { warning: agreementWarning(a, bibleEntities), ends: moveEndWords(a, bibleEntities), size: sizeWarning('This shot', row, read), fixes: shotFixes(read),
                open: findings.filter((f) => !f.mark), notPlaced: notPlacedWords(read, bibleEntities), marked: findings.filter((f) => f.mark) };
        } catch (e) { return { warning: `Could not compare the words with the camera: ${e instanceof Error ? e.message : String(e)}`, ends: null, size: null, fixes: NONE, open: [] as ReturnType<typeof shotFindings>, notPlaced: null, marked: [], failed: true }; }
    }, [row, shotRows, scenes, coverage, bibleEntities, lines, shotId, outside]);
    if (!row) return null;
    const say = (words: string) => (oneLine ? rowWords(words, bibleEntities ?? []) : words);
    type Line = (tail?: React.ReactNode) => React.ReactNode;
    const jumpLine: Line[] = jump ? [(tail) => <span className="shot-tl-note" data-shot-jump="" style={ORANGE}>{say(jump)}{tail}</span>] : [];
    /** `warnings` in the order they matter. The row shows the first, the first "On purpose", and "+N more". */
    const draw = (warnings: Line[], marks: Line[] = []) => {
        const shown = all || !oneLine ? [...warnings, ...marks] : [...warnings.slice(0, 1), ...marks.slice(0, 1)];
        const total = warnings.length + marks.length;
        const extra = oneLine ? total - Math.min(1, warnings.length) - Math.min(1, marks.length) : 0;
        const more = extra > 0 ? (
            <>{' '}<button type="button" className="vpb-desc-tab-link nodrag" data-shot-more="" aria-expanded={all} style={{ color: 'inherit', textDecoration: 'underline' }}
                onClick={(e) => { e.stopPropagation(); setAll(!all); }}>{all ? 'Less' : `+${extra} more`}</button></>
        ) : null;
        return shown.length ? <>{shown.map((line, n) => <React.Fragment key={n}>{line(n === 0 ? more : null)}</React.Fragment>)}</> : null;
    };
    if (!got) return draw([...(outside.failed ? [(tail: React.ReactNode) => <span className="shot-tl-note" role="status" style={ORANGE}>{outside.failed}{tail}</span>] : []), ...jumpLine]);
    const more = got.open.filter((f) => f.finding === 'picture' || f.finding === 'previs' || f.finding === 'lengths');
    const facts = [got.notPlaced, outside.failed].filter((w): w is string => !!w);
    const { fixes } = got;
    const frameOpen = got.open.some((f) => f.finding === 'first-frame');
    const onPurpose = (finding: ShotFinding) => (
        <Offer mark={`on-purpose-${finding}`} label="On purpose" failed="Could not mark it on purpose." title="I want it this way: stop warning about exactly this (Ctrl+Z undoes it)"
            run={(m) => m.markShotOnPurpose(shotId, finding, undefined, 'director', outside.of)} />
    );
    const warnings: Line[] = [
        ...(got.warning ? [(tail: React.ReactNode) => (
            <span className="shot-tl-note" data-shot-agreement={shotId} role="status" style={{ display: 'block', fontSize: 10, marginTop: 2, color: AGREEMENT_COLOR, opacity: 1 }}>
                {say(got.warning!)}
                {!('failed' in got) && (
                    <>
                        {' '}
                        {/* only a walk is off: the first frame is right, so there is nothing to split */}
                        {frameOpen && (
                            <>
                                {fixes.reframe && <><Offer mark="reframe" label="Reframe to hold everyone" failed="Could not reframe the shot." title="Place this shot's camera again so its first frame holds everyone the words name (Ctrl+Z undoes it)" run={(m) => m.reframeShotToHoldEveryone(shotId)} />{' · '}</>}
                                {fixes.split && <><Offer mark="split" label="Split into a new shot" failed="Could not split the shot." title="Keep this shot as written and add a new shot after it for what the camera sees (Ctrl+Z undoes it)" run={(m) => m.splitShotByCamera(shotId)} />{' · '}</>}
                                {fixes.aimAt.map((id) => (
                                    <React.Fragment key={id}><Offer mark={`aim-${id}`} label={`Aim at ${say(peopleWords([id], bibleEntities ?? []))}`} failed="Could not aim the camera." title="Turn this shot's camera to where they are when it starts (Ctrl+Z undoes it)" run={(m) => m.aimShotAt(shotId, id)} />{' · '}</React.Fragment>
                                ))}
                                {onPurpose('first-frame')}{' · '}
                            </>
                        )}
                        <Link href={coverageHrefForShot(row.sceneId, shotId)} className="nodrag" data-shot-show="" style={{ color: 'inherit', textDecoration: 'underline' }}
                            title="Open this shot in Blocking" onClick={(e) => { e.stopPropagation(); beginPageSwitch(coverageHrefForShot(row.sceneId, shotId)); }}>Show me</Link>
                    </>
                )}
                {tail}
            </span>
        )] : []),
        ...(got.size ? [(tail: React.ReactNode) => <span className="shot-tl-note" data-shot-size-off="" role="status" style={ORANGE}>{say(got.size!)} {onPurpose('size')}{tail}</span>] : []),
        ...more.map((f): Line => (tail) => <span className="shot-tl-note" data-shot-finding={f.finding} role="status" style={ORANGE}>{say(f.words)} {onPurpose(f.finding)}{tail}</span>),
        ...facts.map((w): Line => (tail) => <span className="shot-tl-note" data-shot-fact="" role="status" style={ORANGE}>{say(w)}{tail}</span>),
        ...jumpLine,
    ];
    const marks = got.marked.map((f): Line => (tail) => (
        <span className={`shot-tl-note${oneLine && !all ? ' shot-tl-purpose' : ''}`} data-shot-on-purpose={f.finding} style={{ fontSize: 10, marginTop: 2, ...(oneLine && !all ? {} : { display: 'block' }) }} title={say(f.words)}>
            <span>On purpose{f.mark!.by === 'AD' ? ' (AD)' : ''}{f.mark!.reason ? `: ${say(f.mark!.reason)}` : MARKED[f.finding]}</span>{' '}
            <Offer mark={`undo-${f.finding}`} label="Undo" failed="Could not undo it." title="Warn about this again" run={(m) => m.clearShotOnPurpose(shotId, f.finding, outside.of)} />
            {tail}
        </span>
    ));
    // a said camera move is a note, after everything else
    const ends: Line[] = got.ends ? [(tail) => (
            <span className="shot-tl-note" data-shot-move-ends="" style={{ display: 'block', fontSize: 10, marginTop: 2 }}>
                {say(got.ends!)}
                {fixes.atTheMove && <>{' '}<Offer mark="at-the-move" label="Split at the move" failed="Could not split the shot." title="Make this shot a still on where the move starts and add a new still after it on where it ends (Ctrl+Z undoes it)" run={(m) => m.splitShotAtMove(shotId)} /></>}
                {tail}
            </span>
    )] : [];
    return draw(oneLine ? [...warnings, ...ends] : warnings, oneLine ? marks : [...marks, ...ends]);
}
