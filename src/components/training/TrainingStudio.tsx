'use client';
/**
 * /training — the Training Studio (Pro). Two doors: a character's "Train this actor" (?entity=<id>&kind=actor) and a project
 * LoRA entry's Train / Train more (Story Bible → LoRAs or Settings → Training: ?entity=<id>&kind=<what it learns>).
 * Three stages: Setup · Training · Result. Every button calls a training-store action — the SAME ones the AD's
 * training tools call (one action, two doors). Map: src/components/training/MAP.md.
 */
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { planFor } from '@/lib/plans';
import { useProjectStore } from '@/stores/project-store';
import { useTrainingStore, type TrainTarget } from '@/stores/training-store';
import { loraKindWords, trainTargetOf } from '@/lib/project-lora';
import { SetupStage } from './SetupStage';
import { TrainingStage } from './TrainingStage';
import { ResultStage } from './ResultStage';

type Stage = 'setup' | 'training' | 'result';
const STAGES: [Stage, string][] = [['setup', '1 Setup'], ['training', '2 Training'], ['result', '3 Result']];
const KIND_WORDS: Record<TrainTarget['kind'], string> = { actor: 'Actor', look: 'Film look', performance: 'Performance', music: 'Music → picture' };

/** The two doors in, said wherever the studio has no target (owner 2026-11-19). */
export const NO_TARGET_LINE = 'Open the Training Studio from a project LoRA (Story Bible → LoRAs, or Settings → Training: Train) or from a character (open the character in the Story Bible, then "Train this actor").';

export default function TrainingStudio() {
  const { tier, proStorageGb } = useAuth();
  const paid = planFor(tier, proStorageGb).trainingStudio;
  const params = useSearchParams();
  const entities = useProjectStore((s) => s.project?.bibleEntities);
  const target = useTrainingStore((s) => s.target);
  const setTarget = useTrainingStore((s) => s.setTarget);
  const job = useTrainingStore((s) => s.job);
  const [stage, setStage] = useState<Stage>(job ? 'training' : 'setup');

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

  if (!paid) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }}>
          <div className="trs-row"><h1>Training Studio</h1><span className="trs-hint trs-gold" style={{ border: '1px solid', padding: '2px 6px', borderRadius: 3, color: 'var(--trs-gold)' }}>PRO</span></div>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>Train your actors and film looks on your own cloud GPU. The Training Studio is part of the Pro plan — open Settings → Plan to upgrade.</p>
        </div>
      </main>
    );
  }
  const named = entityId ? entities?.find((x) => x.id === entityId) : undefined;
  if (!target || (entityId && !named)) {
    return (
      <main className="trs">
        <div className="trs-panel trs-col" style={{ maxWidth: 560, margin: '48px auto' }}>
          <h1>Training Studio</h1>
          <p style={{ margin: 0, color: 'var(--trs-dim)' }}>
            {entityId ? 'That Story Bible entry is not in the open project.' : NO_TARGET_LINE}
          </p>
          <a href="/bible">Go to the Story Bible</a>
          <button type="button" className="trs-btn" onClick={() => void import('@/components/assistant-director/ADPersonaMenu').then((m) => m.openSettingsOn('training'))}>Open Settings → Training</button>
        </div>
      </main>
    );
  }

  const learns = target.entityId === entryId ? kindWords : KIND_WORDS[target.kind];
  return (
    <main className={`trs ${stage === 'setup' ? 'trs--fill' : ''}`}>
      <div className="trs-hint" style={{ marginBottom: 8 }}><a href="/bible">Story Bible</a> › {target.name} › Train</div>
      <div className="trs-row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 16, gap: 16 }}>
        <div>
          <div className="trs-row"><h1>Training Studio</h1><span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.05em', color: 'var(--trs-gold)', border: '1px solid var(--trs-gold)', padding: '2px 6px', borderRadius: 3 }}>PRO</span></div>
          <p style={{ margin: '4px 0 0', color: 'var(--trs-dim)' }}>
            Training <strong style={{ color: 'var(--trs-chartx)' }}>{target.name}</strong> · {learns} · the result attaches to this Story Bible entry · saved automatically
          </p>
        </div>
        <div role="tablist" aria-label="Stage" className="trs-tabs">
          {STAGES.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={stage === id} onClick={() => setStage(id)}
              className={`trs-btn ${stage === id ? '' : ''}`} style={stage === id ? { background: 'var(--trs-bar)' } : { border: '1px solid transparent', background: 'transparent', color: 'var(--trs-dim)' }}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {stage === 'setup' && <SetupStage kindWords={learns} onStarted={() => setStage('training')} />}
      {stage === 'training' && <TrainingStage onDone={() => setStage('result')} />}
      {stage === 'result' && <ResultStage />}
    </main>
  );
}
