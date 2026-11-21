'use client';
/* ═══════════════════════════════════════════════════════════════
   CinematographerPanel — v1.17 the coverage proposal for ONE scene.
   Approved mockup: .hermes/dogfood/proto-cinematographer.html

   Opened from the 🎬 on a scene in BOTH the Writer's Room shot list and
   the storyboard. Reads the scene's shots from the project (by id),
   proposes Size · Angle · Lens with src/lib/cinematographer.ts, and
   writes ONLY the ticked shots — one undoable change. Hand-set shots
   ("yours") are never pre-ticked. Nothing changes until "Use ticked".
   ═══════════════════════════════════════════════════════════════ */

import * as React from 'react';
import { createPortal } from 'react-dom';
import { useProjectStore } from '@/stores/project-store';
import { usePipelineUIStore } from '@/stores/pipeline-ui-store';
import { appToast, toast } from '@/hooks/use-app-toast';
import type { Framing, ShotRow } from '@/lib/schema';
import { proposeCoverage, setupLabel, SIZE_WORD, type CineShotIn } from '@/lib/cinematographer';
import { ALL_FRAMINGS, LINE_SIZES } from '@/lib/coverage/lining';
import './CinematographerPanel.css';

/* C15: colours and order from THE size table (lib/coverage/lining.ts). */
const MIX_COLOR = Object.fromEntries(LINE_SIZES.map((s) => [s.framing, s.color])) as Record<Framing, string>;
const ORDER: readonly Framing[] = ALL_FRAMINGS;

function MixBar({ mix }: { mix: Record<Framing, number> }) {
    const total = ORDER.reduce((a, k) => a + mix[k], 0) || 1;
    return (
        <span className="cine-mixbar" title={ORDER.filter((k) => mix[k]).map((k) => `${mix[k]} ${SIZE_WORD[k].toLowerCase()}`).join(' · ')}>
            {ORDER.map((k) => mix[k] ? <span key={k} style={{ width: `${(mix[k] / total) * 100}%`, background: MIX_COLOR[k] }} /> : null)}
        </span>
    );
}
const mixWords = (mix: Record<Framing, number>) => ORDER.filter((k) => mix[k]).map((k) => `${mix[k]} ${SIZE_WORD[k].toLowerCase()}`).join(' · ');

export interface CinematographerPanelProps {
    sceneId: string;
    /** "SC.1" — the number the page shows */
    sceneNumber: number;
    heading: string;
    /** shot labels as the page shows them (id → "1C"); falls back to order */
    labelOf?: (shotId: string, idx: number) => string;
    onClose: () => void;
}

export default function CinematographerPanel({ sceneId, sceneNumber, heading, labelOf, onClose }: CinematographerPanelProps) {
    const rows = useProjectStore((s) => s.project?.shotRows);
    const bible = useProjectStore((s) => s.project?.bibleEntities);
    const style = usePipelineUIStore((s) => s.preferredDirectingStyle);
    const shots: ShotRow[] = React.useMemo(
        () => (rows ?? []).filter((r) => r.sceneId === sceneId).sort((a, b) => a.order - b.order),
        [rows, sceneId],
    );
    const plan = React.useMemo(() => {
        const names = (bible ?? []).filter((e) => e.type === 'character' && !e.isGroup && e.name?.trim()).map((e) => e.name.trim().toLowerCase());
        const ins: CineShotIn[] = shots.map((r) => {
            const t = `${r.action ?? ''}`.toLowerCase();
            const count = new Set([...(r.characterIds ?? []), ...names.filter((n) => t.includes(`@${n}`) || new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(t))]).size;
            return { id: r.id, text: r.action ?? '', shotFraming: r.shotFraming, cameraAngle: r.cameraAngle, focalLength: r.focalLength, beatType: r.beatType, characterCount: count, userSet: r.cameraSetBy === 'user' };
        });
        return proposeCoverage(ins, style);
    }, [shots, bible, style]);

    const [ticked, setTicked] = React.useState<Set<string>>(() => new Set(plan.shots.filter((p) => p.ticked).map((p) => p.id)));
    React.useEffect(() => { setTicked(new Set(plan.shots.filter((p) => p.ticked).map((p) => p.id))); }, [plan]);

    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            e.preventDefault(); e.stopPropagation(); onClose();
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
    }, [onClose]);

    const apply = () => {
        const store = useProjectStore.getState();
        const before = shots.filter((r) => ticked.has(r.id)).map((r) => ({ id: r.id, shotFraming: r.shotFraming, cameraAngle: r.cameraAngle, focalLength: r.focalLength, cameraSetBy: r.cameraSetBy }));
        try {
            for (const p of plan.shots) {
                if (!ticked.has(p.id)) continue;
                store.updateShotRow(p.id, { shotFraming: p.shotFraming, cameraAngle: p.cameraAngle, focalLength: p.focalLength, cameraSetBy: 'cinematographer' });
            }
        } catch (err) {
            appToast.error('The cinematographer could not change the shots', err instanceof Error ? err.message : String(err), 'cinematographer');
            return;
        }
        onClose();
        lastUndo = () => {
            for (const b of before) useProjectStore.getState().updateShotRow(b.id, { shotFraming: b.shotFraming, cameraAngle: b.cameraAngle, focalLength: b.focalLength, cameraSetBy: b.cameraSetBy });
            appToast.success(`Sc.${sceneNumber}: camera choices put back`);
        };
        undoListeners.forEach((f) => f());
        toast.success(`Coverage applied to ${before.length} shot${before.length === 1 ? '' : 's'} in Sc.${sceneNumber}`, {
            duration: 10000,
            action: { label: 'Undo', onClick: () => { undoLastCoverage(); } },
        });
    };

    const changed = plan.shots.filter((p) => !p.same);
    const n = ticked.size;

    if (typeof document === 'undefined') return null;
    return createPortal(
        <div className="cine-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
            <div className="cine-panel" role="dialog" aria-label={`Cinematographer — Sc.${sceneNumber}`}>
                <div className="cine-hd">
                    <span className="cine-sc">SC.{sceneNumber}</span>
                    <b className="cine-heading">{heading}</b>
                    <span className="cine-style" title="Directing style (set on the shot list)">{plan.style}</span>
                    <span className="cine-sp" />
                    <span className="cine-mut">Cinematographer · free pass · {shots.length} shot{shots.length === 1 ? '' : 's'}</span>
                    <button className="cine-x" onClick={onClose} aria-label="Close">✕</button>
                </div>
                {shots.length === 0 ? (
                    <div className="cine-why">This scene has no shots yet — write it in the script first.</div>
                ) : (
                    <>
                        <div className="cine-why"><span>Plan:</span> <i>{plan.plan.charAt(0).toUpperCase() + plan.plan.slice(1)}</i></div>
                        <div className="cine-mix">
                            <span>Sizes now</span><MixBar mix={plan.mixBefore} /><span className="cine-mixw">{mixWords(plan.mixBefore) || '—'}</span>
                            <span className="cine-arrow">→</span>
                            <span>proposed</span><MixBar mix={plan.mixAfter} /><span className="cine-mixw">{mixWords(plan.mixAfter)}</span>
                        </div>
                        <div className="cine-rows">
                            {plan.shots.map((p, i) => {
                                const r = shots.find((s) => s.id === p.id)!;
                                const on = ticked.has(p.id);
                                return (
                                    <label key={p.id} className={`cine-row${p.same ? ' is-same' : ''}`}>
                                        <span className="cine-ck">
                                            <input type="checkbox" checked={on} disabled={p.same}
                                                onChange={() => setTicked((prev) => { const s = new Set(prev); if (s.has(p.id)) s.delete(p.id); else s.add(p.id); return s; })} />
                                            {p.yours && <span className="cine-yours" title="You set this shot's camera by hand">yours</span>}
                                        </span>
                                        <span className="cine-n">{labelOf ? labelOf(p.id, i) : i + 1}</span>
                                        <span className="cine-t">{r.action}</span>
                                        <span className="cine-p">
                                            {!p.same && <span className="cine-cur">{setupLabel(r)}</span>}
                                            <span className="cine-new">
                                                <span className={r.shotFraming !== p.shotFraming ? 'is-chg' : ''}>{SIZE_WORD[p.shotFraming]}</span>{' · '}
                                                <span className={(r.cameraAngle ?? 'eye-level') !== p.cameraAngle ? 'is-chg' : ''}>{setupLabel(p).split(' · ')[1]}</span>{' · '}
                                                <span className={r.focalLength !== p.focalLength ? 'is-chg' : ''}>{p.focalLength}</span>
                                            </span>
                                            <span className="cine-r">{p.reason}</span>
                                        </span>
                                    </label>
                                );
                            })}
                        </div>
                    </>
                )}
                <div className="cine-ft">
                    <button className="cine-btn go" disabled={n === 0} onClick={apply}>Use ticked ({n})</button>
                    <button className="cine-btn" disabled={!changed.length} onClick={() => setTicked(new Set(changed.map((p) => p.id)))}>Tick all</button>
                    <button className="cine-btn" onClick={onClose}>Cancel</button>
                    <span className="cine-sp" />
                    <button className="cine-btn" disabled title="Coming next: the AI reads the whole story for the why (uses your credits)">✦ Ask the DP (AI)</button>
                    <span className="cine-ai">coming · uses your credits</span>
                </div>
            </div>
        </div>,
        document.body,
    );
}

/* One-step undo for the last "Use ticked" (shared by both pages). */
let lastUndo: (() => void) | null = null;
const undoListeners = new Set<() => void>();
export function undoLastCoverage(): boolean {
    if (!lastUndo) return false;
    const f = lastUndo; lastUndo = null; f(); undoListeners.forEach((l) => l()); return true;
}
export function useCoverageUndo(): boolean {
    const [, bump] = React.useReducer((x: number) => x + 1, 0);
    React.useEffect(() => { undoListeners.add(bump); return () => { undoListeners.delete(bump); }; }, []);
    return !!lastUndo;
}
