'use client';

/* ═══════════════════════════════════════════════════════════════
   Coverage C15 §6 — the camera card (mockup ~/StoryTown/mockups/shot-camera-card.png).
   Opens right under the clicked shot in the shot list (Write's AND Coverage's — ONE component, used by
   components/ShotListPanel.tsx) AND the blocking diagram's right-click menu (C16). C16 (owner, 2026-10-27): each
   setting is ONE short word with a small pull-down — the C15 "every value at once" rows were rejected. t_0f8c7b74:
   no Simple/Advanced any more — every row always shows. "Reads as:" in plain words (or the caller's footer,
   e.g. "Model gets:"). Esc closes; Ctrl+Z undoes (each pick = one coverage-undo step).
   Saves through setShotCamera (camera-actions.ts) — the SAME function the AD tool calls.
   ═══════════════════════════════════════════════════════════════ */

import React, { useEffect, useRef, useState } from 'react';
import type { ShotRow } from '@/lib/schema';
import { cameraRows, chosenValue, readsAs, rowChoices, seesLine, type CameraRowId } from '@/lib/coverage/camera-card';
import { lensName } from '@/lib/coverage/lens';
import { sizeLine, lensSizeLine } from '@/lib/coverage/shot-size';
import type { MoveTerm } from '@/lib/coverage/move-terms';
import { setShotCamera } from './camera-actions';
import { appToast } from '@/hooks/use-app-toast';

import { StSelect } from '@/components/ui/select';
interface Props {
    shot: ShotRow;
    onClose: () => void;
    /** Tests: replace the save (default = setShotCamera). */
    onPick?: (row: CameraRowId, value: string) => void;
    /** C16: extra rows after the camera's own (the diagram's Path shape). */
    extra?: React.ReactNode;
    /** C16: replaces "Reads as:" (the diagram menu's "Model gets:"). */
    footer?: React.ReactNode;
    /** C16c (Coverage): the crew's move word saved on this shot's camera move ("Dolly left"). */
    moveTerm?: MoveTerm | null;
    /** t_4dcfdfab: who the camera sees (names of the people inside its cone, centre first) — ONE read-only line
     *  under Size, never a picker (the dots on the plan decide). Absent = no scene (Write) → no line. */
    sees?: readonly string[] | null;
    /** t_bf38c5aa: the size worked out from lens + distance ("Medium · 3.2 m from Cymbal Players"); absent/null =
     *  can't work it out (Write, or nobody/camera not placed) → the saved size. */
    size?: string | null;
}

export default function CameraCard({ shot, onClose, onPick, extra, footer, moveTerm, sees, size }: Props) {
    const ref = useRef<HTMLDivElement>(null);
    const [error, setError] = useState<string | null>(null);

    // Esc closes; a press outside the card closes (never changes anything).
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
        const onDown = (e: MouseEvent) => {
            const t = e.target as Element | null;
            if (t?.closest?.(`[data-camera-card-trigger="${CSS.escape(shot.id)}"]`)) return; // THIS shot's tag toggles the card; another shot's tag moves it there
            if (ref.current && !ref.current.contains(t as Node)) onClose();
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('mousedown', onDown);
        return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown); };
    }, [onClose]);

    const pick = (row: CameraRowId, value: string) => {
        try {
            if (onPick) onPick(row, value);
            else setShotCamera(shot.id, { [row]: value });
            setError(null);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setError(msg);
            appToast.error('Could not change the camera.', msg, 'Shot list');
        }
    };

    // t_0f8c7b74: no Simple/Advanced — every row always shows. t_bf38c5aa: no Size menu — the size comes from the
    // lens + the camera's distance; ONE read-only "Size:" line under Lens.
    const rows = cameraRows('advanced').filter((r) => r.id !== 'size');
    const view = moveTerm ? { ...shot, moveTerm } : shot;
    return (
        <div ref={ref} className="camera-card camera-card--menu" data-camera-card={shot.id} data-variant="menu"
            onClick={(e) => e.stopPropagation()} onMouseEnter={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}>
            {rows.map((r) => {
                const on = chosenValue(view, r.id, 'advanced');
                return (
                    <React.Fragment key={r.id}>
                        <label className="camera-card-row" data-camera-row={r.id}>
                            <span className="camera-card-key">{r.label}</span>
                            <span className="camera-card-val">
                                <StSelect variant="text" aria-label={r.label} value={on ?? ''}
                                    onChange={(e) => { const v = e.currentTarget.value; if (v && v !== on) pick(r.id, v); }}>
                                    {/* t_d80c22d5: no lens saved = the 50mm the cone and the words already use */}
                                    {on === null && <option value="">{r.id === 'lens' ? lensName('none') : '—'}</option>}
                                    {rowChoices(r, view).map((c) => <option key={c.value} value={c.value}>{c.label}{r.unit ? ` ${r.unit}` : ''}</option>)}
                                </StSelect>
                                <span className="camera-card-caret" aria-hidden="true">▾</span>
                            </span>
                        </label>
                        {r.id === 'lens' && <div className="camera-card-sum" data-camera-size="">{sizeLine(size, shot.shotFraming)}</div>}
                        {r.id === 'lens' && lensSizeLine(size, shot.shotFraming) && <div className="camera-card-sum" data-camera-lens-size="" style={{ fontSize: '0.85em', opacity: 0.75 }}>{lensSizeLine(size, shot.shotFraming)}</div>}
                        {/* t_4dcfdfab: "Sees:" — read-only, from the dots in the cone */}
                        {r.id === 'lens' && sees && <div className="camera-card-sum" data-camera-sees="">{seesLine(sees)}</div>}
                    </React.Fragment>
                );
            })}
            {extra}
            {footer ?? <div className="camera-card-sum">Reads as: <b>{readsAs(view)}</b></div>}
            {error && <div className="camera-card-error" role="alert">{error}</div>}
        </div>
    );
}
