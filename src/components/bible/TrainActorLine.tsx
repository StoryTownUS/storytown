'use client';
/** "Train this actor" — the Training Studio's door on a CHARACTER's Main picture (owner 2026-11-12). Pro only:
 *  on Free it says so (the page itself also refuses). Mirrors MainPictureSetLine (locations get the 3D set line). */
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader';
import { LoadingLine } from '@/components/ui/loading-line';
import { useAuth } from '@/lib/auth';
import { planFor, PLAN_READ_ERROR_LINE } from '@/lib/plans';
import { useTrainingStore } from '@/stores/training-store';

export function TrainActorLine({ type, entityId }: { type: 'character' | 'location' | 'prop'; entityId: string }) {
  const { tier, proStorageGb, planKnown, tierError } = useAuth();
  const kept = useTrainingStore((s) => s.kept[entityId]);
  if (type !== 'character') return null;
  const paid = planFor(tier, proStorageGb).trainingStudio;
  const last = kept?.at(-1);
  const href = `/training?entity=${encodeURIComponent(entityId)}&kind=actor`;
  return (
    <div className="mt-1 w-full min-w-0 [overflow-wrap:anywhere]" data-train-actor-line={entityId}>
      {!planKnown ? (
        <LoadingLine text="Reading your plan…" />
      ) : paid ? (
        <Link href={href} onClick={() => beginPageSwitch(href)} className="st-btn" style={{ borderColor: 'var(--st-character)', color: 'var(--st-character)' }}>
          Train this actor
        </Link>
      ) : tierError ? (
        <span role="alert" style={{ fontSize: 11, color: 'var(--destructive, #ef4444)' }}>{PLAN_READ_ERROR_LINE}.</span>
      ) : (
        <span className="st-btn" title="The Training Studio is part of the Pro plan — Settings → Plan" style={{ opacity: 0.55, cursor: 'not-allowed' }}>Train this actor · Pro</span>
      )}
      {last && <div style={{ fontSize: 10.5, opacity: 0.6, marginTop: 4 }}>Trained: {last.name}</div>}
    </div>
  );
}
