'use client';
/* ═══════════════════════════════════════════════════════════════
   ScreenplayRecordBanner (v1.8) — shown above the script page ONLY when the
   writer must look at something about the screenplay itself:
     1. two different versions were found → pick one (nothing saved until then)
     2. formatting was rebuilt from plain text → please check, then "Looks right"
   Renders nothing otherwise. Solid, tight corners, never covers buttons.
   ═══════════════════════════════════════════════════════════════ */

import { useScreenplayStore } from '@/stores/screenplay-store';

export default function ScreenplayRecordBanner() {
    const needsReview = useScreenplayStore((s) => s.needsReview);
    const conflict = useScreenplayStore((s) => s.migrationConflict);
    const resolveMigration = useScreenplayStore((s) => s.resolveMigration);
    const markReviewed = useScreenplayStore((s) => s.markReviewed);

    if (!conflict && !needsReview) return null;

    if (conflict) {
        const projectPreview = conflict.projectText.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join(' / ');
        return (
            <div className="sp-record-banner sp-record-banner--choice" role="alert">
                <div className="sp-record-banner__text">
                    <strong>Two versions of this screenplay were found.</strong>{' '}
                    The page shows the formatted version saved in this browser. The project&rsquo;s saved
                    text is different{projectPreview ? <> (starts: <em>{projectPreview.slice(0, 140)}</em>)</> : null}.
                    Choose one to keep — nothing is saved until you do.
                </div>
                <div className="sp-record-banner__actions">
                    <button type="button" className="st-btn" onClick={() => resolveMigration('browser')}>
                        Keep this version
                    </button>
                    <button type="button" className="st-btn" onClick={() => resolveMigration('project')}>
                        Use the project&rsquo;s text
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="sp-record-banner" role="status">
            <div className="sp-record-banner__text">
                <strong>Please check this screenplay&rsquo;s formatting.</strong>{' '}
                No formatted copy was found, so Action / Character / Dialogue were rebuilt from the text.
                Fix anything that looks wrong — your changes are saved as you go.
            </div>
            <div className="sp-record-banner__actions">
                <button type="button" className="st-btn" onClick={() => markReviewed()}>
                    Looks right
                </button>
            </div>
        </div>
    );
}
