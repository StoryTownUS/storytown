'use client';

/* ═══════════════════════════════════════════════════════════════
   STEP 2b — THE script bottom bar, ONE component for Write and Coverage:
     model picker · Breakdown on/off (+ count, lost) · Film Check · StatusBar ("N of M" · scene · … · Saved · zoom)
   Write passes its page count / scene / Tab–Enter hints; Coverage passes its scene picker (sceneSlot) and its tools
   (center: Cover this scene · Rebuild shot list; no ↶ ↷, Saved or zoom — owner 2026-12-04). No store reads here: the page hands in values
   and handlers (the Breakdown switch is the editor-prefs store's, flipped by the page).
   ═══════════════════════════════════════════════════════════════ */

import BrainPicker from '@/components/settings/BrainPicker';
import StatusBar, { type StatusBarProps } from '@/components/screenplay/StatusBar';
import type { UseFilmSpellCheck } from '@/hooks/screenplay/use-film-spell-check';
import '@/styles/brain-picker.css';

type FilmCheckState = Pick<UseFilmSpellCheck, 'status' | 'hasRun' | 'findings'>;

/** The Film Check button's words (one place for both pages). */
export function filmCheckLabel(fc: FilmCheckState): string {
    if (fc.status === 'running') return 'Film Check…';
    if (fc.status === 'error') return 'Film Check failed · retry';
    if (!fc.hasRun) return 'Film Check';
    return fc.findings.length > 0 ? `${fc.findings.length} unshootable` : 'Film Check ✓';
}

interface Props {
    breakdown: { on: boolean; count: number; lost: number; onToggle: () => void };
    /** Coverage only: "Script | Shot lines" — what the left column shows. `only` = why there is nothing to switch to. */
    scriptView?: { on: boolean; only?: string; onToggle: () => void };
    filmCheck: FilmCheckState & { onClick: () => void };
    status: StatusBarProps;
}

export default function ScriptBottomBar({ breakdown, scriptView, filmCheck, status }: Props) {
    return (
        <div className="spe-statusbar-row" data-script-bottom-bar="">
            <BrainPicker compact />
            {/* v1.10 Breakdown switch: marks + story days stay saved; this only shows/hides them. */}
            <button
                type="button"
                className={`spe-breakdown-toggle${breakdown.on ? ' is-on' : ''}${breakdown.lost ? ' has-lost' : ''}`}
                onClick={breakdown.onToggle}
                title={breakdown.on ? 'Hide breakdown marks in the script' : 'Show breakdown marks in the script'}
                aria-pressed={breakdown.on}
            >
                Breakdown {breakdown.on ? 'on' : 'off'}
                {breakdown.count > 0 && <span className="spe-breakdown-count">{breakdown.count}</span>}
                {breakdown.lost > 0 && <span className="spe-breakdown-lost">{breakdown.lost} lost</span>}
            </button>
            {scriptView && (
                <button
                    type="button"
                    className={`spe-breakdown-toggle disabled:opacity-50${scriptView.on ? ' is-on' : ''}`}
                    onClick={scriptView.onToggle}
                    disabled={!!scriptView.only}
                    title={scriptView.only ?? (scriptView.on ? 'Show the shot lines' : 'Show the screenplay as written (read only)')}
                    aria-pressed={scriptView.on}
                    data-script-view-toggle=""
                >
                    {scriptView.on ? 'Script' : 'Shot lines'}
                </button>
            )}
            {/* Film Spell-Check: ALWAYS visible next to the model picker (the owner 2026-10-09).
                Before any check it reads "Film Check" and one click runs the AI pass over the whole
                script; after that it shows the count and opens the findings panel. */}
            <button
                type="button"
                className={`spe-filmcheck-indicator${filmCheck.status === 'error' ? ' is-error' : ''}${filmCheck.findings.length > 0 ? ' has-findings' : ''}${!filmCheck.hasRun && filmCheck.status !== 'running' ? ' is-idle' : ''}`}
                onClick={filmCheck.onClick}
                title="Film Spell-Check — find what a camera can't shoot"
            >
                {filmCheckLabel(filmCheck)}
            </button>
            <StatusBar {...status} />
        </div>
    );
}
