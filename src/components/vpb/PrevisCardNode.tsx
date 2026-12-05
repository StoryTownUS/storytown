'use client';
/* previs-4-card (owner GO + autopilot 2026-11-30) — THE PREVIS CARD on the Muybridge canvas (previs-card.ts). Saves ONLY
   { shotRowId } (its BIRTH shot); everything shown is read live from that shot's printed takes:
     the picked take playing (muted loop, CardMedia) · "Previs 1A · take 3" · the take pick (same as the storyboard card's,
     pickPrevisTake — never deletes) · Previs / Motion guide switch (display only) · "Print again" (opens the 3D room at the
     birth shot — seeShotInRoom) · the quiet "Blocking changed since take 3 — Print to update" (previsStatusOf).
   One out point (`previs-out`) → a shot's Movement. Wired into another shot it keeps its birth name. */

import { memo, useEffect, useMemo, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { StCard, StCardHead } from './card/StCard';
import { CardMedia } from './card/CardMedia';
import { withLightBox } from './card/light-box';
import { StSelect } from '@/components/ui/select';
import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { resolveMediaUrl } from '@/lib/media-url-cache';
import { pickedPrevisTake, previsTakeName } from '@/lib/set3d/previs-print';
import { previsCardLine } from '@/lib/bin-previs';
import { getCanvasCardDoors } from './ltx/muybridge-handle';
import { PREVIS_NODE_TYPE, PREVIS_OUT, previsCardGone, shotMovement, type PrevisCardData } from './previs-card';
import { useSegmentWired } from '@/stores/segment-wired-store';
import { useSegments, segmentById } from '@/stores/segment-store';
import { useOutputAspect } from '@/stores/output-aspect-store';
import { effectivePick } from './ltx/segment-provider-pick';
import './previs-card.css';

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
// ponytail: the Coverage actions load on first use — a static import closes an import cycle through the shot card
// (SegmentCard → this file → coverage → … → the canvas registry), which left this card unregistered.
const printActions = () => import('@/components/coverage/previs-print-actions');

const PrevisCardNode = memo(function PrevisCardNode({ id, data, selected }: NodeProps) {
    const d = data as unknown as PrevisCardData;
    const row = useProjectStore((s) => (d.shotRowId ? s.project?.shotRows.find((r) => r.id === d.shotRowId) : undefined));
    const coverage = useProjectStore((s) => (row ? s.project?.coverage?.[row.sceneId] : undefined));
    const gone = useProjectStore((s) => previsCardGone(s.project, d.shotRowId));
    const take = pickedPrevisTake(row);
    const [part, setPart] = useState<'previs' | 'guide'>('previs');
    const key = take ? (part === 'previs' ? take.previsKey : take.guideKey) : null;
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        setUrl(null);
        if (key) void resolveMediaUrl(key).then((u) => { if (live) setUrl(u ?? null); });   // display only — never saved
        return () => { live = false; };
    }, [key]);
    // The quiet hint: the room's own read (re-read when the Blocking or the take changes).
    const [changed, setChanged] = useState<string | null>(null);
    useEffect(() => {
        let live = true;
        if (!take || !coverage) { setChanged(null); return; }
        // can't be printed now → null (Print again says why); a module that won't load is said loudly
        void printActions().then((m) => { if (live) setChanged(m.previsStatusOf(take.sceneId, take.lineId)?.changed ?? null); },
            (x) => appToast.error('The previs card could not check its Blocking.', errText(x), 'Previs'));
        return () => { live = false; };
    }, [take, coverage]);

    const pick = async (n: number) => {
        try { appToast.success((await printActions()).pickPrevisTake(d.shotRowId!, n)); }
        catch (x) { appToast.error('The previs take was not picked.', errText(x), 'Previs'); }
    };
    const printAgain = async () => {
        try { appToast.info(`${(await import('@/components/coverage/blocking-3d-actions')).seeShotInRoom(d.shotRowId!).words} Press Print when you are happy with it.`); }
        catch (x) { appToast.error('The 3D room did not open.', errText(x), 'Previs'); }
    };
    const remove = () => { const r = getCanvasCardDoors()?.remove(id); if (r && !r.ok) appToast.error('Couldn\'t remove the card', r.error, 'muybridge'); };
    const name = take ? previsTakeName(take.shotName, take.n) : 'Previs';
    const takes = row?.previsTakes ?? [];

    return (
        <StCard kind={PREVIS_NODE_TYPE} selected={selected} className="previs-card" data-previs-card={d.shotRowId ?? ''}
            head={(
                <StCardHead mark={<span className="previs-card__mark">{name}</span>}>
                    <button type="button" className="muybridge-node-delete-btn nodrag" title="Remove from canvas — the takes stay on the shot and in the Bin" onClick={remove}>✕</button>
                </StCardHead>
            )}
            media={(
                <CardMedia kind="video" src={url} live shapeKey={key} asked={take ? `${take.width} / ${take.height}` : '16 / 9'}
                    empty={<div className="previs-card__empty">{gone ?? 'Loading the take…'}</div>} />
            )}>
            <div className="previs-card__body nodrag">
                {take && <div className="previs-card__line" data-previs-line="">{previsCardLine(take)}</div>}
                {take && (
                    <div className="previs-card__row">
                        {takes.length > 1 && (
                            <StSelect variant="text" value={take.n} onChange={(e) => void pick(Number(e.target.value))} aria-label="Previs take" data-previs-take-pick="">
                                {[...takes].sort((a, b) => b.n - a.n).map((t) => <option key={t.n} value={t.n}>take {t.n}</option>)}
                            </StSelect>
                        )}
                        <span className="previs-card__switch" role="group" aria-label="Previs or Motion guide">
                            <button type="button" className={part === 'previs' ? 'is-on' : ''} aria-pressed={part === 'previs'} onClick={() => setPart('previs')}>Previs</button>
                            <button type="button" className={part === 'guide' ? 'is-on' : ''} aria-pressed={part === 'guide'} onClick={() => setPart('guide')}>Motion guide</button>
                        </span>
                    </div>
                )}
                {changed && <div className="previs-card__hint" data-previs-changed="">{changed}</div>}
                {gone && take === undefined && row && <div className="previs-card__hint">{gone}</div>}
                {row && <button type="button" className="tool-card__btn" onClick={() => void printAgain()} data-previs-print-again="">Print again</button>}
            </div>
            <Handle type="source" position={Position.Right} id={PREVIS_OUT} className="tool-card__port previs-card__port"
                title={`${name}: wire into a shot — it becomes that shot's Movement (keeps this name).`} />
        </StCard>
    );
});

/** LIGHT BOX: measured (its rows follow the takes) — the light card keeps the last full size, like the Coverage card. */
export default withLightBox(PrevisCardNode, () => null);

/** The shot card's ONE small line where a Previs cable lands: "Movement: Previs 1A · take 3 · 4.0 s · fits". Greyed (still
 *  there, cable kept, not sent) when the shot's model can't take it — the reason is the hover, like a file-open box. Another
 *  frame shape → "Print for 9:16" (a new take at that shape, the SAME print function). Read live — never stored. */
export function ShotMovementLine({ segId, pick, aspect }: { segId: string; pick: string | undefined; aspect: string }) {
    const cables = useSegmentWired((s) => s.byId[segId]?.cables);
    const rows = useProjectStore((s) => s.project?.shotRows);
    const mv = useMemo(() => (cables?.some((c) => c.kind === 'previs') ? shotMovement(segId, pick, aspect) : null), [cables, rows, segId, pick, aspect]); // eslint-disable-line react-hooks/exhaustive-deps
    if (!mv) return null;
    const m = mv.row;
    const printFor = () => {
        const ref = cables?.find((c) => c.kind === 'previs');
        if (!ref || ref.kind !== 'previs') return;
        void printActions().then((a) => {
            const r = a.printShotPrevis(ref.shotRowId, { aspect });
            appToast.info(r.words);
            r.done.catch(() => undefined); // its failure is the print's own red chip + toast (previs-print-actions)
        }).catch((x) => appToast.error(`The previs did not print for ${aspect}.`, errText(x), 'Previs'));
    };
    return (
        <div className={`shot-movement nodrag${m?.lit ? '' : ' is-greyed'}`} data-shot-movement={m?.lit ? 'lit' : 'greyed'} title={m?.why ?? mv.gone ?? undefined}>
            <span>Movement: {m ? `${m.name} · ${m.length}` : mv.gone}</span>
            {m?.printFor && <button type="button" className="shot-movement__print" onClick={(e) => { e.stopPropagation(); printFor(); }} data-print-for={m.printFor}>Print for {m.printFor}</button>}
        </div>
    );
}

/** The cable's half of "greyed like a file-open box": a Previs cable into a shot whose Movement is not sent is drawn dim
 *  (still there, not cut). Same rule as the line (shotMovement). Cheap for every other cable (nothing is read). */
export function usePrevisCableGreyed(sourceHandle: string | null | undefined, targetNodeId: string): boolean {
    const segId = sourceHandle === PREVIS_OUT && targetNodeId.startsWith('segment-') ? targetNodeId.slice('segment-'.length) : null;
    const seg = useSegments((s) => (segId ? segmentById(s.segments, segId) : undefined));
    const cables = useSegmentWired((s) => (segId ? s.byId[segId]?.cables : undefined));
    const rows = useProjectStore((s) => (segId ? s.project?.shotRows : undefined));
    const film = useOutputAspect((s) => s.aspect);
    return useMemo(() => {
        if (!segId || !seg) return false;
        const mv = shotMovement(segId, effectivePick(seg), seg.aspect || film || '16:9');
        return !!mv && !mv.row?.lit;
    }, [segId, seg, cables, rows, film]); // eslint-disable-line react-hooks/exhaustive-deps
}
