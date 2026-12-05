'use client';
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader-store';
/**
 * /training — the Training Studio (Pro). Two doors: a character's "Train this actor" (?entity=<id>&kind=actor) and a project
 * LoRA entry's Train / Train more (Story Bible → LoRAs or Settings → Training: ?entity=<id>&kind=<what it learns>).
 * Three stages: Setup · Training · Result. Every button calls a training-store action — the SAME ones the AD's
 * training tools call (one action, two doors). Map: src/components/training/MAP.md.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { isPersonalMode, PERSONAL_TRAINING_LINE } from '@/lib/personal-mode';
import { planFor, PLAN_READ_ERROR_LINE } from '@/lib/plans';
import { useProjectStore } from '@/stores/project-store';
import { useTrainingStore, type TrainTarget } from '@/stores/training-store';
import { loraKindWords, trainTargetOf } from '@/lib/project-lora';
import { SetupStage } from './SetupStage';
import { HeadSlot, TrainingStage } from './TrainingStage';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
import { ResultStage } from './ResultStage';
import { PageReadySignal, PageWaiting } from '@/components/ui/page-loader';

type Stage = 'setup' | 'training' | 'result';
const STAGES: [Stage, string][] = [['setup', '1 Setup'], ['training', '2 Training'], ['result', '3 Result']];
const KIND_WORDS: Record<TrainTarget['kind'], string> = { actor: 'Actor', look: 'Film look', performance: 'Performance', music: 'Music → picture' };

/** The two doors in, said wherever the studio has no target (owner 2026-11-19). */
export const NO_TARGET_LINE = 'Open the Training Studio from a project LoRA (Story Bible → LoRAs, or Settings → Training: Train) or from a character (open the character in the Story Bible, then "Train this actor").';

export default function TrainingStudio() {
  const { tier, proStorageGb, planKnown, tierError } = useAuth();
  const paid = planFor(tier, proStorageGb).trainingStudio;
  const projectLoaded = useProjectStore((s) => s.isHydrated);
  const params = useSearchParams();
  const entities = useProjectStore((s) => s.project?.bibleEntities);
  const target = useTrainingStore((s) => s.target);
  const setTarget = useTrainingStore((s) => s.setTarget);
  const job = useTrainingStore((s) => s.job);
  const [stage, setStage] = useState<Stage>(job ? 'training' : 'setup');
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null); // the header's right half (previews heading)

  const entityId = params.get('entity');
  const asked = (params.get('kind') as TrainTarget['kind']) || 'actor';
  const entry = entityId ? entities?.find((x) => x.id === entityId) : undefined; // identity by id, never position
  // a project LoRA trains what its entry's kind saved ("What do you want to train?" — never asked again here);
  // a character's "Train this actor" = Subject + a real person + their voice
  const lora = entry?.type === 'lora' ? entry.lora : undefined;
  const { kind, person, voice, trigger } = entry ? trainTargetOf(entry, asked) : { kind: asked, person: false, voice: undefined, trigger: undefined };
  const kindWords = lora ? loraKindWords(lora) : KIND_WORDS[kind];
  const entryId = entry?.id, entryName = entry?.name;
  useEffect(() => {
    if (entryId && entryName) setTarget({ kind, entityId: entryId, name: entryName, person, voice, trigger });
  }, [entryId, entryName, kind, person, voice, trigger, setTarget]);

  // the plan read's technical detail goes to the console only — the director sees PLAN_READ_ERROR_LINE
  useEffect(() => { if (tierError) console.error('[training] the plan read failed:', tierError); }, [tierError]);

  // Slow internet (owner 2026-11-29): until the plan AND the project have been read, WAIT (horse) — never the
  // "part of the Pro plan" line or "not in the open project" before the read answered.
  if (!isPersonalMode() && !planKnown) return <PageWaiting label="Training Studio" />;
  if (tierError && !paid) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }} role="alert">
          <h1>Training Studio</h1>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>{PLAN_READ_ERROR_LINE}</p>
        </div>
        <PageReadySignal pageKey="/training" />
      </main>
    );
  }
  if (!paid) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }}>
          <div className="trs-row"><h1>Training Studio</h1><span className="trs-hint trs-gold" style={{ border: '1px solid', padding: '2px 6px', borderRadius: 3, color: 'var(--trs-gold)' }}>PRO</span></div>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>Train your actors and film looks on your own cloud GPU. The Training Studio is part of the Pro plan — open Settings → Plan to upgrade.</p>
        </div>
        <PageReadySignal pageKey="/training" />
      </main>
    );
  }
  if (isPersonalMode()) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }} data-testid="training-personal">
          <h1>Training Studio</h1>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>{PERSONAL_TRAINING_LINE}</p>
        </div>
        <PageReadySignal pageKey="/training" />
      </main>
    );
  }
  const named = entityId ? entities?.find((x) => x.id === entityId) : undefined;
  if (!projectLoaded) return <PageWaiting label="Training Studio" />;
  // The entry is there but the target effect hasn't run yet (one commit): wait, don't say "no target".
  if (named?.name && target?.entityId !== named.id) return <PageWaiting label="Training Studio" />;
  if (!target || (entityId && !named)) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }}>
          <h1>Training Studio</h1>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>
            {entityId ? 'That Story Bible entry is not in the open project.' : NO_TARGET_LINE}
          </p>
          <Link href="/bible" onClick={() => beginPageSwitch('/bible')}>Go to the Story Bible</Link>
          <button type="button" className="trs-btn" onClick={() => void import('@/components/assistant-director/ADPersonaMenu').then((m) => m.openSettingsOn('training'))}>Open Settings → Training</button>
        </div>
        <PageReadySignal pageKey="/training" />
      </main>
    );
  }

  const learns = target.entityId === entryId ? kindWords : KIND_WORDS[target.kind];
  return (
    <main className="trs trs--fill">
      {/* Header (owner 2026-11-21): the same two columns as the page below — left: the stage tabs + "Training STUDIO";
          right: the previews heading + S / M / L (drawn there by PreviewPanels), level with the tabs. What is being
          trained shows when you hover the title (it is also in Setup's settings). */}
      <div className={`trs-head ${stage === 'setup' ? '' : 'trs-head--2col'}`}>
        <div className="trs-row" style={{ alignItems: 'center', gap: 16, flexWrap: 'nowrap' }}>
          <div role="tablist" aria-label="Stage" className="trs-tabs">
            {STAGES.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={stage === id} onClick={() => setStage(id)}
                className="trs-btn" style={stage === id ? { background: 'var(--trs-bar)' } : { border: '1px solid transparent', background: 'transparent', color: 'var(--trs-dim)' }}>
                {label}
              </button>
            ))}
          </div>
          <HoverCard openDelay={150}>
            <HoverCardTrigger asChild>
              <div className="trs-row" tabIndex={0} style={{ cursor: 'default', gap: 8, flexWrap: 'nowrap' }} data-testid="training-title">
                <h1>Training</h1>
                <span className="trs-badge">STUDIO</span>
              </div>
            </HoverCardTrigger>
            <HoverCardContent align="start" sideOffset={8} className="train-menu-window trs-hovercard">
              <div className="trs-hovercard-k">Training</div>
              <div className="trs-hovercard-v">{target.name}</div>
              <div className="trs-hovercard-k">Learns</div>
              <div className="trs-hovercard-v">{learns}</div>
              <div className="trs-hovercard-k">Result</div>
              <div className="trs-hovercard-v">Added to {target.name} in your Story Bible · saved automatically</div>
            </HoverCardContent>
          </HoverCard>
        </div>
        <div ref={setHeadSlot} style={{ minWidth: 0 }} />
      </div>
      <HeadSlot.Provider value={stage === 'setup' ? null : headSlot}>
      {stage === 'setup' && <SetupStage kindWords={learns} onStarted={() => setStage('training')} />}
      {stage === 'training' && <TrainingStage onDone={() => setStage('result')} />}
      {stage === 'result' && <ResultStage />}
      </HeadSlot.Provider>
      <PageReadySignal pageKey="/training" />
    </main>
  );
}
