'use client';
/** Settings → Training (Pro, owner 2026-11-19): Training is not a stage of the film, so it lives here — not in the
 *  Visualize menu. The project's LoRAs (the SAME list as the Story Bible's LoRAs group) and the doors into the
 *  Training Studio page (/training): a LoRA entry's Train / Train more, an actor's "Train this actor" on their card. */
import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { isPersonalMode, PERSONAL_TRAINING_LINE } from '@/lib/personal-mode';
import { planFor, PLAN_READ_ERROR_LINE } from '@/lib/plans';
import { beginPageSwitch, PageWaiting } from '@/components/ui/page-loader';
import { useTrainingStore } from '@/stores/training-store';
import Fold from './Fold';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { ProjectLorasList } from '@/components/bible/ProjectLorasPanel';
import { openTrainKindMenu } from '@/components/bible/TrainKindHost';

const desc = { marginTop: 0, marginBottom: 12, fontSize: 12.5, color: 'var(--muted-foreground, #8b909a)' } as const;
export const TRAINING_DOORS_LINE = 'Train a LoRA for this project. Actors train from their card in the Story Bible.';

export default function TrainingTab() {
    const { tier, proStorageGb, planKnown, tierError } = useAuth();
    const paid = planFor(tier, proStorageGb).trainingStudio;
    const target = useTrainingStore((s) => s.target);
    // plan not read yet = the window waits (horse in the content area), never "Pro" as if it were Free
    if (!isPersonalMode() && !planKnown) return <PageWaiting label="Training" line="Reading your plan…" />;
    const backHref = target ? `/training?entity=${encodeURIComponent(target.entityId)}&kind=${target.kind}` : '';
    return (
        // a door out of the window (Train, Train more, the studio) closes Settings so the page is seen
        <div data-testid="training-settings" onClickCapture={(e) => { if ((e.target as HTMLElement).closest('a')) usePipelineUIStore.getState().setShowSettings(false); }}>
            <div className="stw-ov">
                <span><span className="stw-dot" /><strong>Training</strong> · {isPersonalMode() ? PERSONAL_TRAINING_LINE : paid ? 'your own cloud GPU' : tierError ? `${PLAN_READ_ERROR_LINE}.` : 'Pro'}</span>
                {target && <span>Last opened: {target.name}</span>}
            </div>
            <Fold name="This project's LoRAs" defaultOpen>
                <p style={desc}>{TRAINING_DOORS_LINE}</p>
                {/* "+ New LoRA" = a door out too: Settings closes, the menu opens on the page (owner 2026-11-20: it hid behind) */}
                <ProjectLorasList onAdd={() => { usePipelineUIStore.getState().setShowSettings(false); openTrainKindMenu(); }} />
            </Fold>
            {paid && target && (
                <p style={desc}><Link className="st-btn" href={backHref} onClick={() => beginPageSwitch(backHref)}>Back to the Training Studio · {target.name}</Link></p>
            )}
            {/* Credits (owner 2026-11-19) — the ONE public list is src/lib/credits.ts (/credits); dev notes docs/training/REFERENCES.md */}
            <p style={{ ...desc, marginTop: 16, marginBottom: 0 }} data-testid="training-credits">
                Training runs Lightricks’ LTX Trainer. Studio ideas from Ostris AI Toolkit.{' '}
                <a href="https://github.com/Lightricks/LTX-2/tree/main/packages/ltx-trainer" target="_blank" rel="noreferrer">LTX Trainer</a>{' · '}
                <a href="https://github.com/ostris/ai-toolkit" target="_blank" rel="noreferrer">AI Toolkit</a>{' · '}
                <a href="/credits" target="_blank" rel="noreferrer">All credits</a>
            </p>
        </div>
    );
}
