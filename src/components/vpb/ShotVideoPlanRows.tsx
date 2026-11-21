'use client';
/* S25 — "Start from: First frame · Ingredients" + the compact Uses / Skips rows for a shot that makes a Storyboard
   shot. VIDEO-J2 (owner 2026-11-17): the two are LOCKED TOOLS — the plan (lib/shot-video-plan) decides what is sent;
   the SAME plan the runner sends and the AD reads (ltx/shot-video-plan-now). VIDEO-J3 (owner 2026-11-17): in the panel
   the two tools are TABS at the top of the shot's settings, each showing ONLY what belongs to it — First frame: the
   storyboard picture; Ingredients: the Bible pictures. No tab picked → one plain line, nothing else. A tab is always
   clickable (it is the director's tool choice); picking one only stores `startFrom` — never the engine. Each skip's
   reason is the hover tip on its words (the panel's help rule). */
import React, { useMemo } from 'react';
import type { Segment } from '@/lib/segments';
import { useProjectStore } from '@/stores/project-store';
import { useSegments } from '@/stores/segment-store';
import { toolUsesWords, START_FROM_WORDS, type PlanItem, type ShotVideoPlan, type StartFrom } from '@/lib/shot-video-plan';
import { useThumbUrl } from '@/hooks/use-media-url';
import { useShapeOfKey } from '@/lib/media-shape';
import { segmentVideoPlan } from './ltx/shot-video-plan-now';
import { CardMedia } from './card/CardMedia';

/** The live plan for this shot on `pick` (null = not a Storyboard shot's package). Re-reads on any project change
 *  (a new picture, a line read, a Bible picture) and on the shot's own fields. */
export function useShotVideoPlan(seg: Segment | undefined, pick: string | undefined): ShotVideoPlan | null {
    const project = useProjectStore((s) => s.project);
    return useMemo(() => (seg ? segmentVideoPlan(seg, pick) : null), [seg, pick, project]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** VIDEO-J3: where the shot's tab stands — no tool picked; a tool picked the shot's engine can't do (pick a model);
 *  or ready (the engine has the tool → its settings show). */
export type StartTabState = 'unpicked' | 'pick-model' | 'ready';
export function startTabState(plan: ShotVideoPlan): StartTabState {
    if (!plan.startFrom) return 'unpicked';
    return plan.tools.find((t) => t.v === plan.startFrom)?.endpoint ? 'ready' : 'pick-model';
}

/** VIDEO-J3: the engine menu under a tab lists ONLY engines with that tool (the menu's own Start from tags =
 *  studio-bridge `startModesOf`). Empty groups drop out. */
export function groupsForTool<G extends { rows: ReadonlyArray<{ tags?: string[] }> }>(groups: readonly G[], tool: StartFrom): G[] {
    const word = START_FROM_WORDS[tool];
    return groups.map((g) => ({ ...g, rows: g.rows.filter((r) => r.tags?.includes(word)) })).filter((g) => g.rows.length > 0);
}

const BIBLE_KINDS: ReadonlySet<PlanItem['kind']> = new Set(['person', 'location', 'set', 'prop']);
const TOOLS: StartFrom[] = ['first-frame', 'ingredients'];

/** One picture from the vault by its key (display-only thumb) in THE one frame (CardMedia: real shape, never cropped).
 *  VIDEO-J4 (owner 2026-11-18): every Bible thumb is ONE even box (`sf-thumb__pic`: same height, picture contained),
 *  its name under it in the panel's body text, wrapping (never an ellipsis), the full name as the tooltip. The big
 *  (First frame) thumb says its REAL pixel size under it ("1584×672", from the media record). */
function KeyThumb({ k, name, big }: { k: string; name?: string; big?: boolean }) {
    const url = useThumbUrl(k);
    const px = useShapeOfKey(big ? k : null);
    return (
        <span className={`sf-thumb${big ? ' sf-thumb--big' : ''}`} data-thumb-key={k} title={name}>
            <CardMedia kind="image" src={url} shapeKey={k} alt={name ?? ''} className="sf-thumb__pic" />
            {name && <span className="sf-thumb__name">{name}</span>}
            {px && <span className="sf-thumb__px" data-thumb-px="">{px.replace(' / ', '×')}</span>}
        </span>
    );
}

/** The Start from tabs + what belongs to the picked tool. `model` = the panel's Model row (drawn under the tab's
 *  pictures; SegmentSettings passes it filtered by the tab). The engine's settings follow in SegmentSettings, only
 *  when `startTabState` = ready. */
export function ShotVideoPlanRows({ seg, plan, model }: { seg: Pick<Segment, 'id'>; plan: ShotVideoPlan; model?: React.ReactNode }) {
    const update = useSegments((s) => s.update);
    const state = startTabState(plan);
    const tool = plan.startFrom;
    const all = [...plan.uses, ...plan.skips];
    const firstKey = all.find((i) => i.kind === 'first-frame')?.key;
    const bible = plan.uses.filter((i) => BIBLE_KINDS.has(i.kind) && i.key);
    return (
        <div data-testid="shot-video-plan" data-start-tab={tool ?? ''}>
            <div className="sf-tabs" role="tablist" aria-label="Start from">
                {TOOLS.map((v) => (
                    <button key={v} type="button" role="tab" data-v={v} aria-selected={tool === v} className={tool === v ? 'is-on' : ''}
                        onClick={() => { if (tool !== v) update(seg.id, { startFrom: v }); }}>{START_FROM_WORDS[v]}</button>
                ))}
            </div>
            {state === 'unpicked' ? <div className="sf-line" data-start-unpicked="">Pick First frame or Ingredients to make this shot</div> : <>
                {tool === 'first-frame' && (firstKey
                    ? <div className="sf-pics" data-start-pictures="first-frame"><KeyThumb k={firstKey} big /></div>
                    : <div className="sf-line" data-start-no-picture="">No storyboard picture yet — make one first</div>)}
                {tool === 'ingredients' && (bible.length
                    ? <div className="sf-pics" data-start-pictures="ingredients">{bible.map((i) => <KeyThumb key={`${i.kind}:${i.id ?? i.key}`} k={i.key!} name={i.name ?? i.label} />)}</div>
                    : <div className="sf-line" data-start-no-picture="">No Story Bible pictures for this shot yet</div>)}
                {model}
                {state === 'pick-model'
                    ? <div className="sf-line" role="alert" data-start-pick-model="">Pick a model for {START_FROM_WORDS[tool!]}</div>
                    : <PlanLines plan={tool === 'first-frame' && !firstKey ? { ...plan, stop: undefined } : plan} />}
            </>}
        </div>
    );
}

/** Uses / Skips / the stop, plain words. Also the card back's read-only summary. */
export function PlanLines({ plan, compact }: { plan: ShotVideoPlan; compact?: boolean }) {
    return (
        <>
            <div className={compact ? 'segment-card__note' : 'dv-row'} data-plan-uses="">
                {compact ? 'Uses: ' : <span className="dv-row__k">Uses</span>}
                <span className={compact ? undefined : 'dv-row__v'}>{toolUsesWords(plan)}</span>
            </div>
            {plan.skips.length > 0 && (
                <div className={compact ? 'segment-card__note' : 'dv-row'} data-plan-skips="">
                    {compact ? 'Skips: ' : <span className="dv-row__k">Skips</span>}
                    <span className={compact ? undefined : 'dv-row__v'}>
                        {plan.skips.map((s, i) => (
                            <span key={`${s.kind}:${s.id ?? i}`} className="dv-tip" data-tip={s.why} title={s.why}>{s.label}{i < plan.skips.length - 1 ? ', ' : ''}</span>
                        ))}
                    </span>
                </div>
            )}
            {plan.stop && <div className="segment-card__note" role="alert" data-plan-stop="">{plan.stop.message}</div>}
        </>
    );
}
