'use client';
/* ═══════════════════════════════════════════════════════════════
   The shot PROPERIES panel's own furniture (2026-10-24, t_411ec85b).

   Alejandro (v1.97, 2026-10-24) put the shot's settings behind FOUR tabs:
   Inputs / Direction / Advanced / Tools. Nothing else shows under any tab —
   the Advanced and "Delivery & timeline" folds are gone (their rows are the
   Advanced TAB now, plain rows), and the tools grid is the Tools TAB.
   This file holds ONLY the dumb pieces of the tab strip. The tool grid is
   NOT here: it's the shared CLIP_TOOLS list, rendered in SegmentSettings, so
   the take menu and the panel can never diverge.
   Everything that decides WHICH settings exist (the capability
   map, the plan hook) stays in `SegmentSettings.tsx` / `lib/capability-map`.
   No table, no list of models, no store read lives here.
   ═══════════════════════════════════════════════════════════════ */
import React from 'react';

/** The four tabs, left to right. Nothing shows under every tab but the Delete / Make it bar. */
export const PROPERTY_TABS = ['Inputs', 'Direction', 'Advanced', 'Tools'] as const;
export type PropertyTab = (typeof PROPERTY_TABS)[number];

/** The tab strip. A tab is a button with `aria-selected` — same shape the mockup uses,
 *  so a screen reader (and the test) reads it the same way. */
export function PropertyTabs({ value, onPick }: { value: PropertyTab; onPick: (t: PropertyTab) => void }) {
    return (
        <div className="seg-tabs" role="tablist" aria-label="Shot settings">
            {PROPERTY_TABS.map(t => (
                <button key={t} type="button" role="tab" id={`seg-tab-${t}`} aria-selected={value === t}
                    className={value === t ? 'is-on' : ''} onClick={() => onPick(t)}>{t}</button>
            ))}
        </div>
    );
}

/**
 * One row of the INPUTS tab — the SAME two-column grid as every settings row (owner 2026-11-13,
 * "one grid"): icon + name in the label column, the picker + the ROLE it plays for THIS model in the
 * value column. An input the chosen model can't take is GREYED and its value reads the short
 * `NOT_ON_MODEL` line — never hidden (owner rule: greyed, never hidden), never a tall empty row.
 */
export const NOT_ON_MODEL = 'Not on this model';
export function InputRow({ icon, name, role, off, why, children }: {
    icon: React.ReactNode; name: string; role: string; off?: boolean; why?: string; children?: React.ReactNode;
}) {
    return (
        <div className={`seg-asset${off ? ' is-off' : ''}`}>
            {/* The "X can't take a source video" sentence is the GREYED ROW'S HOVER OVERLAY, on its
                NAME (t_264f7b09) — never a native `title` on the whole row. */}
            <span className={`seg-asset__name${off && why ? ' dv-tip' : ''}`} data-tip={off ? why : undefined}>
                <span className="seg-asset__icon" aria-hidden="true">{icon}</span>{name}
            </span>
            <span className="seg-asset__ctl">
                {!off && children}
                <span className="seg-asset__role">{off ? NOT_ON_MODEL : role}</span>
            </span>
        </div>
    );
}

/** The one-line status note at the top of a tab body — amber when something required is
 *  missing / the model can't run this, plain when it is just information. */
export function PanelNote({ kind, children }: { kind: 'warn' | 'info'; children: React.ReactNode }) {
    return <div className={`seg-notice${kind === 'warn' ? ' is-warn' : ''}`} role="status">{children}</div>;
}

/* NO Fold (removed 2026-10-24, t_fee640cf). The Advanced and "Delivery & timeline" folds
   became the Advanced TAB as plain rows; nothing folds any more, so the component and its
   `open`/`onToggle` state were dead weight. */

/* NO ToolTile. The Tools grid is the shared `CLIP_TOOLS` video list rendered as
   `.seg-settings__tool` buttons inside SegmentSettings — ONE list, also used by the
   right-click take menu. A second tile component here was a duplicate (removed 2026-10-24). */
