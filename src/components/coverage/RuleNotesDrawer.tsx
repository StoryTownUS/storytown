/* ═══════════════════════════════════════════════════════════════
   Coverage C7: the rule notes drawer + the Film Rules cards (plan §11b E/F).

   ONE drawer, two views, same slide-in shape as Film Check's (FilmCheckPanel — reuses
   its .fcp-* look from film-spell-check.css; docked top-right of the Coverage page):
     notes   each finding: rule title · the plain warning · the setups it names ·
             "Learn this rule" · "On purpose" (one click; then greyed, "on purpose", Undo,
             optional "why")
     rules   the Film Rules cards, grouped: sentence · why · how to break it.
             Open to everyone (Simple and Advanced). Text only — no diagrams yet.

   Every word comes from src/lib/coverage/film-rules.ts (via the finding / FILM_RULES).
   Props only — the page passes the check and the action callbacks (coverage-actions).
   ═══════════════════════════════════════════════════════════════ */

'use client';

import React, { useState } from 'react';
import { FILM_RULE_GROUPS, filmRule, filmRulesIn, isCastRuleId, type FilmRule } from '@/lib/coverage';
import type { CoverageCheck } from './coverage-actions';
import '@/styles/film-spell-check.css';

export type DrawerView = { kind: 'notes' } | { kind: 'rules'; focus?: string };

interface Props {
    view: DrawerView;
    check: CoverageCheck | null;
    /** Why the check could not run (shown loud, never "no problems"). */
    checkError?: string | null;
    onView: (v: DrawerView) => void;
    onClose: () => void;
    onMark: (ruleId: string, setupIds: string[], reason?: string) => void;
    onUndo: (breakId: string) => void;
    /** t_15ae9f00: "Add Maya to the cast" (the page passes coverage-actions addToSceneCast). Omit = no fix button. */
    onFixCast?: (characterId: string) => void;
    /** shot-agrees-words: "Change it to moonlight" (blocking-actions swapLight — the AD's swapCoverageLight). */
    onFixLight?: (lightId: string) => void;
    /** C13: shown inside the side panel's tab (no dock, no head, no close). */
    embedded?: boolean;
}

/** Docked under the Coverage header, right side (Film Check's panel sits bottom-left in Write). */
const DOCK: React.CSSProperties = { left: 'auto', right: 12, top: 48, bottom: 'auto', maxHeight: '70vh', width: 420 };

export function RuleCard({ rule, focused }: { rule: FilmRule; focused?: boolean }) {
    return (
        <li className="fcp-item fcp-item--info" data-film-rule={rule.id} data-focused={focused ? '' : undefined}
            style={focused ? { borderLeftColor: '#f59e0b' } : undefined}>
            <div className="fcp-suggestion"><span className="fcp-suggestion-label">{rule.title}</span></div>
            <div className="fcp-reason" style={{ color: '#f0f0f2' }}>{rule.rule}</div>
            <div className="fcp-reason"><b>Why:</b> {rule.why}</div>
            <div className="fcp-reason"><b>Breaking it on purpose:</b> {rule.breakIt}</div>
            {!rule.checked && <div className="fcp-foot-note" style={{ marginTop: 4 }}>Coverage does not check this one — it guides &ldquo;Cover this scene&rdquo;.</div>}
        </li>
    );
}

export function FilmRulesList({ focus }: { focus?: string }) {
    return (
        <>
            {FILM_RULE_GROUPS.map((g) => {
                const rules = filmRulesIn(g.id);
                if (!rules.length) return null;
                return (
                    <section key={g.id} style={{ marginBottom: 14 }}>
                        <div className="fcp-count">{g.title}</div>
                        <ul className="fcp-list">{rules.map((r) => <RuleCard key={r.id} rule={r} focused={r.id === focus} />)}</ul>
                    </section>
                );
            })}
            <div className="fcp-foot-note">Text only for now — the little floor-plan pictures for each rule come later.</div>
        </>
    );
}

function Finding({ f, labels, onLearn, onMark, onUndo, onFixCast, onFixLight }: {
    f: CoverageCheck['findings'][number];
    labels: Record<string, string>;
    onLearn: () => void;
    onMark: (reason?: string) => void;
    onUndo: () => void;
    onFixCast?: (characterId: string) => void;
    /** shot-agrees-words: "Change it to moonlight" (blocking-actions swapLight — the AD's swapCoverageLight). */
    onFixLight?: (lightId: string) => void;
}) {
    const [why, setWhy] = useState(f.reason ?? '');
    const rule = filmRule(f.ruleId);
    const setups = f.setupIds.map((id) => labels[id] ?? 'a camera');
    // t_15ae9f00 TRAP: a cast line is a fact to fix — no "On purpose" (it would hide a missing person).
    if (isCastRuleId(f.ruleId)) {
        const fixable = f.ruleId === 'cast-missing' && f.characterId && onFixCast;
        return (
            <li className="fcp-item" data-rule-finding={f.ruleId} data-character={f.characterId}>
                <div className="fcp-suggestion">
                    <span className="fcp-suggestion-label" style={{ color: f.blocks ? '#f87171' : '#fbbf24' }}>{rule.title}</span>
                    {setups.length > 0 && <span className="tabular-nums"> · {setups.join(', ')}</span>}
                </div>
                <div className="fcp-reason">{f.message}{f.blocks ? ' No picture for this scene until then.' : ''}</div>
                <div className="fcp-actions">
                    <button className="fcp-btn" onClick={onLearn}>Learn this rule</button>
                    {fixable && <button className="fcp-btn" onClick={() => onFixCast!(f.characterId!)}>{f.fix}</button>}
                </div>
            </li>
        );
    }
    return (
        <li className="fcp-item" data-rule-finding={f.ruleId} data-on-purpose={f.onPurpose ? '' : undefined}
            style={f.onPurpose ? { opacity: 0.55, borderLeftColor: 'rgba(255,255,255,0.25)' } : undefined}>
            <div className="fcp-suggestion">
                <span className="fcp-suggestion-label" style={f.onPurpose ? { color: '#e8e8ec' } : { color: '#fbbf24' }}>{rule.title}</span>
                {setups.length > 0 && <span className="tabular-nums"> · {setups.join(', ')}</span>}
                {f.onPurpose && <span className="fcp-reason"> · on purpose{f.by === 'AD' ? ' (AD)' : ''}</span>}
            </div>
            {!f.onPurpose && <div className="fcp-reason">{f.message}{f.fix && !f.lightId ? ` ${f.fix}` : ''}</div>}
            {f.onPurpose && (
                <input className="mt-1 w-full rounded border border-white/10 bg-transparent px-2 py-0.5 text-xs" placeholder="Why? (optional)"
                    value={why} onChange={(e) => setWhy(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && why.trim() !== (f.reason ?? '')) onMark(why); }}
                    onBlur={() => { if (why.trim() !== (f.reason ?? '')) onMark(why); }} />
            )}
            <div className="fcp-actions">
                <button className="fcp-btn" onClick={onLearn}>Learn this rule</button>
                {f.lightId && !f.onPurpose && onFixLight && <button className="fcp-btn" data-fix-light={f.lightId} onClick={() => onFixLight(f.lightId!)}>{f.fix}</button>}
                {f.onPurpose
                    ? <button className="fcp-btn" onClick={onUndo}>Undo</button>
                    : <button className="fcp-btn" onClick={() => onMark()} title="I broke this rule on purpose — stop warning">On purpose</button>}
            </div>
        </li>
    );
}

export default function RuleNotesDrawer({ view, check, checkError, onView, onClose, onMark, onUndo, onFixCast, onFixLight, embedded }: Props) {
    const open = check?.findings.filter((f) => !f.onPurpose).length ?? 0;
    // C13: inside the side panel's RULES / FILM RULES tab — no dock, no head (the tab says it).
    if (embedded) {
        return (
            <div className="fcp-body" style={{ maxHeight: 'none' }} role="region" aria-label={view.kind === 'notes' ? 'Rule notes' : 'Film Rules'} data-coverage-rules={view.kind}>
                {body(view, check, checkError, open, onView, onMark, onUndo, onFixCast, onFixLight)}
            </div>
        );
    }
    return (
        <div className="fcp-panel" style={DOCK} role="complementary" aria-label={view.kind === 'notes' ? 'Rule notes' : 'Film Rules'} data-coverage-rules={view.kind}>
            <div className="fcp-head">
                <span className="fcp-title">{view.kind === 'notes' ? 'Rule notes' : 'Film Rules'}</span>
                <div className="fcp-head-actions">
                    {view.kind === 'rules' && check && <button className="fcp-btn" onClick={() => onView({ kind: 'notes' })}>Rule notes</button>}
                    {view.kind === 'notes' && <button className="fcp-btn" onClick={() => onView({ kind: 'rules' })}>All film rules</button>}
                    <button className="fcp-close" onClick={onClose} aria-label="Close">✕</button>
                </div>
            </div>
            <div className="fcp-body">{body(view, check, checkError, open, onView, onMark, onUndo, onFixCast, onFixLight)}</div>
        </div>
    );
}

function body(view: DrawerView, check: CoverageCheck | null, checkError: string | null | undefined, open: number,
    onView: Props['onView'], onMark: Props['onMark'], onUndo: Props['onUndo'], onFixCast?: Props['onFixCast'], onFixLight?: Props['onFixLight']) {
    return (
            <>
                {view.kind === 'rules' && <FilmRulesList focus={view.focus} />}
                {view.kind === 'notes' && checkError && <div className="fcp-state fcp-state--error" role="alert">The rules could not be checked: {checkError}</div>}
                {view.kind === 'notes' && !checkError && !check && <div className="fcp-state">Open a scene with coverage to check its rules.</div>}
                {view.kind === 'notes' && !checkError && check && check.findings.length === 0 && (
                    <div className="fcp-state fcp-state--ok">This scene keeps the 180° line, the 30° rule and covers every script line.</div>
                )}
                {view.kind === 'notes' && !checkError && check && check.findings.length > 0 && (
                    <>
                        <div className="fcp-count">{open ? check.notes : 'Nothing open'}{check.findings.length > open ? ` · ${check.findings.length - open} on purpose` : ''}</div>
                        <ul className="fcp-list">
                            {check.findings.map((f) => (
                                <Finding key={`${f.ruleId}|${[...f.setupIds].sort().join('+')}|${f.characterId ?? ''}|${(f.lineIds ?? []).join('+')}`} f={f} labels={check.labels}
                                    onLearn={() => onView({ kind: 'rules', focus: f.ruleId })}
                                    onMark={(reason) => onMark(f.ruleId, f.setupIds, reason)}
                                    onUndo={() => f.breakId && onUndo(f.breakId)} onFixCast={onFixCast} onFixLight={onFixLight} />
                            ))}
                        </ul>
                    </>
                )}
            </>
    );
}
