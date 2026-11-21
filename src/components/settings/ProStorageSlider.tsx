'use client';

/* Pro storage slider (Job 53) — "Pro, and next to it you select how much space you need."
 * Three stops from `PRO_STORAGE_STOPS` (lib/plans.ts, the ONE source): plain numbers under a
 * thin track (house range style, globals.css + .stw-stops). Controlled: the parent owns `gb`.
 * The labels under the track are buttons too, so a stop is one click away. */

import { PRO_STORAGE_STOPS, bestValueGb, proStorageStop, proStopLabel, yearlySavingPercent } from '@/lib/plans';

export default function ProStorageSlider({ gb, onChange, currentGb = null, showSave = false }: {
    gb: number;
    /** Yearly picked → each stop shows its own "Save X%" (owner 2026-11-02). */
    showSave?: boolean;
    onChange: (gb: number) => void;
    /** The user's own stop (Pro users) — named in the header when the slider sits on it. */
    currentGb?: number | null;
}) {
    const stop = proStorageStop(gb);
    const idx = PRO_STORAGE_STOPS.indexOf(stop);
    const label = proStopLabel(stop);
    const best = bestValueGb();

    return (
        <div className="stw-stops stw-stops--big" data-testid="plan-storage"
            style={{ ['--pct' as string]: `${(idx / (PRO_STORAGE_STOPS.length - 1)) * 100}%` }}>
            <div className="stw-stops-hd">
                <span>Cloud storage</span>
                <span>
                    <b data-testid="plan-storage-value">{label}</b>
                    {currentGb != null && stop.gb === currentGb && <span data-testid="plan-storage-yours"> · Your plan</span>}
                </span>
            </div>
            <input
                type="range"
                min={0}
                max={PRO_STORAGE_STOPS.length - 1}
                step={1}
                value={idx}
                onChange={e => onChange(PRO_STORAGE_STOPS[Number(e.target.value)]?.gb ?? stop.gb)}
                aria-label="Pro cloud storage"
                aria-valuetext={label}
                data-testid="plan-storage-slider"
            />
            <div className="stw-stops-tk">
                {PRO_STORAGE_STOPS.map(s => (
                    <button
                        key={s.gb}
                        type="button"
                        className={s.gb === stop.gb ? 'on' : undefined}
                        aria-pressed={s.gb === stop.gb}
                        onClick={() => onChange(s.gb)}
                        data-testid={`plan-storage-stop-${s.gb}`}
                    >
                        {proStopLabel(s)}
                        {showSave && <span className={`stw-stop-save${s.gb === best ? ' top' : ''}`} data-testid={`plan-stop-save-${s.gb}`}>Save {yearlySavingPercent(s.gb)}%</span>}
                        {s.gb === best && <span className="stw-best" data-testid="plan-best-value">Best value</span>}
                    </button>
                ))}
            </div>
        </div>
    );
}
