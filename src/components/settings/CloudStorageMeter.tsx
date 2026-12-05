'use client';

/* Cloud storage — Settings → Usage, a collapsed section (Job 48).
 * Header line: "200 MB of 500 MB · 40% full" — quota = the user's PLAN (planFor(tier), lib/plans.ts),
 * never a hardcoded number. Also shown on the Plan tab. Open it: the bar + one line per project
 * with "Free up" (deletes the CLOUD copies server-side via media-cloud deleteCloudProject,
 * so freeing space actually frees space).
 * Data comes from the media_usage() RPC (supabase/migrations/004_media_usage.sql). */

import { useCallback, useEffect, useState } from 'react';
import Fold from '@/components/settings/Fold';
import { useAuth } from '@/lib/auth';
import { planFor, formatBytes as fmt, storageLine } from '@/lib/plans';
import { isPersonalMode } from '@/lib/personal-mode';
import { LoadingLine } from '@/components/ui/loading-line';

interface UsageRow {
    project_id: string;
    title: string | null; // null = orphaned: project deleted, files left behind
    files: number;
    bytes: number;
}

/** Personal mode: no cloud storage, so no meter (everything is on this computer). */
export default function CloudStorageMeter(props: { testId?: string }) {
    return isPersonalMode() ? null : <CloudMeter {...props} />;
}

function CloudMeter({ testId = 'usage-cloud-storage' }: { testId?: string }) {
    const { tier, proStorageGb, planKnown } = useAuth();
    const plan = planFor(tier, proStorageGb); // Pro: "of 10 GB / 50 GB / 100 GB" follows the stop (Job 53)
    const [rows, setRows] = useState<UsageRow[] | null>(null);
    const [readError, setReadError] = useState<string | null>(null);
    const [purgeError, setPurgeError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null); // project_id being purged

    const load = useCallback(async () => {
        try {
            const { getSupabase } = await import('@/lib/supabase');
            const { data, error } = await getSupabase().rpc('media_usage');
            if (error) throw error;
            setRows((data ?? []) as UsageRow[]);
            setReadError(null);
        } catch (err) {
            // Signed out / RPC missing: say so on the line instead of a silent blank.
            setRows(null);
            setReadError(err instanceof Error ? err.message : String(err));
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const purge = useCallback(async (row: UsageRow) => {
        const label = row.title ?? 'an orphaned (already deleted) project';
        const { confirmModal } = await import('@/components/ConfirmModal');
        const ok = await confirmModal({
            title: `Free up ${fmt(Number(row.bytes))} of cloud storage?`,
            message:
                `This only deletes the cloud copies of media for "${label}" (${row.files} files). ` +
                `Your project — screenplay, shots, structure — stays exactly as it is, ` +
                `and media cached on this device keeps working.\n\n` +
                `You just lose the cloud backup of these files.`,
            confirmLabel: 'Free up',
            danger: true,
        });
        if (!ok) return;
        setBusy(row.project_id);
        setPurgeError(null);
        try {
            const [{ getUserId }, { deleteCloudProject, invalidateMediaQuota, drainUploadQueue }] = await Promise.all([
                import('@/lib/user-storage'),
                import('@/lib/media-cloud'),
            ]);
            await deleteCloudProject(getUserId(), row.project_id);
            // Job 51: space freed → files refused for being over quota upload now (they waited in the queue).
            invalidateMediaQuota();
            void drainUploadQueue();
            await load();
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error('[Cloud storage] Free up failed:', row.project_id, err);
            setPurgeError(`Couldn't free up "${label}": ${msg}`);
        } finally {
            setBusy(null);
        }
    }, [load]);

    const total = (rows ?? []).reduce((s, r) => s + Number(r.bytes), 0);
    const line = storageLine(total, plan, (rows ?? []).length > 0);
    const { pct, over } = line;
    // the quota ("of 10 GB") is the PLAN's: until the plan is read, the number waits too (never Free's quota)
    const meta = rows === null
        ? (readError ? "Couldn't read (signed in?)" : <LoadingLine />)
        : planKnown ? line.text : <LoadingLine text={fmt(total)} />;

    return (
        <Fold name="Cloud storage" meta={meta} testId={testId}>
            {rows === null && readError && <p className="stw-err">Cloud storage couldn&apos;t be read: {readError}</p>}
            {rows && rows.length > 0 && (
                <>
                    <div className={`stw-bar${over ? ' over' : ''}`}><i style={{ width: `${pct}%` }} /></div>
                    {rows.map(r => (
                        <div key={r.project_id || '(root)'} className="stw-row">
                            <span style={{ opacity: r.title ? 1 : 0.6 }}>
                                {r.title ?? (r.project_id ? `Orphaned files (${r.project_id.slice(0, 8)}…)` : 'Loose files')}
                            </span>
                            <span>{fmt(Number(r.bytes))}</span>
                            <span>
                                {r.project_id && (
                                    <button type="button" className="stw-link" onClick={() => purge(r)} disabled={busy !== null}>
                                        {busy === r.project_id ? 'Deleting…' : 'Free up'}
                                    </button>
                                )}
                            </span>
                        </div>
                    ))}
                </>
            )}
            {rows && plan.cloudProjects !== Infinity && rows.filter(r => r.title).length > plan.cloudProjects && (
                <p className="stw-note">
                    {plan.name} keeps {plan.cloudProjects} project{plan.cloudProjects === 1 ? '' : 's'} in the cloud at a time — you have {rows.filter(r => r.title).length}.
                    Free some up here, or keep it on this computer.
                </p>
            )}
            {purgeError && <p className="stw-err">{purgeError}</p>}
        </Fold>
    );
}
