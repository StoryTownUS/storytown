/* storyboard-cleanup (owner 2026-11-25): "Keep selected" IS the approval — Approve / Unlock are retired.
   A shot is KEPT once Keep selected ran on it (keepShotTake writes media.hiddenImageTakes, maybe empty),
   or an OLD project marked it approved (status 'approved' still loads and still counts as kept).
   The one reader every door uses — never check status === 'approved' for a shot again. */
export function isShotKept(row: { status?: string; media?: { hiddenImageTakes?: unknown } } | null | undefined): boolean {
    if (!row) return false;
    return row.status === 'approved' || Array.isArray(row.media?.hiddenImageTakes);
}
