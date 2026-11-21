/* ═══════════════════════════════════════════════════════════════
   FilmCheckPanel — shows the AI shootability findings.
   Slides in from the right; solid/opaque (no glass). Each finding =
   the quoted line + why it's unshootable + a shootable rewrite the
   writer can read. Linter: display only, never edits the script.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState } from 'react';
import type { FilmCheckFinding } from '@/app/api/film-spell-check/route';
import type { FilmCheckStatus } from '@/hooks/screenplay/use-film-spell-check';

/** One finding card. Shows quote → reason → shootable suggestion with a
 *  copy-to-clipboard icon (the simple path: copy, then paste in the script)
 *  plus an optional one-click Accept that applies it directly. */
function FindingCard({
    f,
    index,
    onJumpTo,
    onAccept,
    onLeave,
    notInScript,
}: {
    f: FilmCheckFinding;
    index: number;
    onJumpTo?: (quote: string) => void;
    onAccept?: (quote: string, suggestion: string, index: number) => void;
    onLeave?: (index: number) => void;
    notInScript?: boolean;
}) {
    const [copied, setCopied] = useState(false);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(f.suggestion);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            // Clipboard blocked — fall back to a select-all prompt is overkill;
            // just flag it briefly so the click isn't a silent no-op.
            setCopied(false);
        }
    };

    return (
        <li className={`fcp-item fcp-item--${f.severity}`}>
            <button
                className="fcp-quote"
                onClick={() => onJumpTo?.(f.quote)}
                title="Jump to this line in the script"
            >
                “{f.quote}”
            </button>
            {notInScript && <div className="fcp-reason fcp-reason--gone">These words aren&rsquo;t in the script any more (you may have rewritten them). Leave it to clear this note.</div>}
            {f.reason && <div className="fcp-reason">{f.reason}</div>}
            {f.suggestion && (
                <div className="fcp-suggestion">
                    <span className="fcp-suggestion-label">Shootable:</span> {f.suggestion}
                    <button
                        className="fcp-copy"
                        onClick={copy}
                        title="Copy this line to paste into your script"
                        aria-label="Copy shootable line"
                    >
                        {copied ? '✓ Copied' : '⧉ Copy'}
                    </button>
                </div>
            )}
            {(onLeave || (f.suggestion && onAccept && !notInScript)) && (
                <div className="fcp-actions">
                    {f.suggestion && onAccept && !notInScript && (
                        <button
                            className="fcp-accept"
                            onClick={() => onAccept(f.quote, f.suggestion, index)}
                            title="Replace the flagged line with this shootable version"
                        >
                            ✓ Accept fix
                        </button>
                    )}
                    {onLeave && (
                        <button className="fcp-btn" onClick={() => onLeave(index)} title="Keep my words — don't flag this again">
                            Leave it
                        </button>
                    )}
                </div>
            )}
        </li>
    );
}

export default function FilmCheckPanel({
    open,
    status,
    findings,
    error,
    hasRun,
    truncated,
    onClose,
    onRerun,
    onJumpTo,
    onAccept,
    onLeave,
    unplaced,
}: {
    open: boolean;
    status: FilmCheckStatus;
    findings: FilmCheckFinding[];
    error: string | null;
    hasRun: boolean;
    truncated?: boolean;
    onClose: () => void;
    onRerun: () => void;
    /** Ask the editor to scroll to + select the quoted text. */
    onJumpTo?: (quote: string) => void;
    /** Apply the AI's suggestion into the script, replacing the quoted line. */
    onAccept?: (quote: string, suggestion: string, index: number) => void;
    /** "Leave it": keep the writer's words, never flag them again. */
    onLeave?: (index: number) => void;
    /** findings whose words are no longer in the script (no mark to show) */
    unplaced?: number[];
}) {
    if (!open) return null;

    return (
        <div className="fcp-panel" role="complementary" aria-label="Film Spell-Check results">
            <div className="fcp-head">
                <span className="fcp-title">Film Spell-Check</span>
                <div className="fcp-head-actions">
                    <button
                        className="fcp-btn"
                        onClick={onRerun}
                        disabled={status === 'running'}
                        title="Run the AI shootability check again"
                    >
                        {status === 'running' ? 'Checking…' : 'Re-run'}
                    </button>
                    <button className="fcp-close" onClick={onClose} aria-label="Close">✕</button>
                </div>
            </div>

            <div className="fcp-body">
                {truncated && (
                    <div className="fcp-truncated" role="status">
                        ⚠ Long script — only the first ~25 pages were checked this pass.
                        Pages beyond that aren't checked yet (section-by-section checking is coming).
                    </div>
                )}
                {status === 'running' && (
                    <div className="fcp-state">
                        <span className="fcp-spinner" aria-hidden />
                        Reading the script for un-shootable lines…
                    </div>
                )}

                {status === 'error' && (
                    <div className="fcp-state fcp-state--error">
                        {error || 'Film Spell-Check failed.'}
                    </div>
                )}

                {status !== 'running' && status !== 'error' && hasRun && findings.length === 0 && (
                    <div className="fcp-state fcp-state--ok">
                        Nothing un-shootable found. Every line reads as something a camera can capture.
                    </div>
                )}

                {findings.length > 0 && (
                    <>
                        <div className="fcp-count">
                            {findings.length} line{findings.length !== 1 ? 's' : ''} a camera can't shoot as written
                        </div>
                        <ul className="fcp-list">
                            {findings.map((f, i) => (
                                <FindingCard
                                    key={i}
                                    f={f}
                                    index={i}
                                    onJumpTo={onJumpTo}
                                    onAccept={onAccept}
                                    onLeave={onLeave}
                                    notInScript={unplaced?.includes(i)}
                                />
                            ))}
                        </ul>
                        <div className="fcp-foot-note">
                            The marked words in your script open the same notes. Nothing changes until you Accept.
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}
