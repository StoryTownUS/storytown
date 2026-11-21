'use client';

/* ═══════════════════════════════════════════════════════════════
   Story Bible → a LOCATION's "Build 3D set" line (t_b58d8805). One plain line under the main picture:

     never built   [Build 3D set]  · Sends: Main picture + description   (t_be48654d: Main picture only)
     building      Building 3D set… (about 6 minutes — you can keep working)
     ready         3D set ready · Open in Marble · [Rebuild]   (Rebuild asks first: it costs credits)
     failed        3D set failed: <why>  [Build 3D set]        (red, and the bell)

   The button calls the SAME buildLocationSet as the AD's buildLocationSet3D (components/coverage/
   location-set-actions.ts). On mount it resumes any saved build (same job → no second charge).
   Cost is shown only in Settings → Usage.
   ═══════════════════════════════════════════════════════════════ */

import { useEffect, useMemo, useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { Button } from '@/components/ui/button';
import { askConfirm } from '@/components/ui/confirm-host';
import { appToast } from '@/hooks/use-app-toast';
import { buildLocationSet, readLocationSet, resumeLocationSetBuilds, type LocationSetView } from '@/components/coverage/location-set-actions';

export interface LocationSetLineProps {
    view: LocationSetView;
    error?: string | null;
    /** Pressed while the start request is in flight. */
    starting?: boolean;
    onBuild: () => void;
    onRebuild: () => void;
}

/** The plain view (no store). */
export function LocationSetLineView({ view, error, starting, onBuild, onRebuild }: LocationSetLineProps) {
    const set = view.set;
    const building = set?.status === 'building' || starting;
    const failed = set?.status === 'failed';
    return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs" data-location-set={view.locationId} data-set-status={set?.status ?? 'none'}>
            {set?.status === 'ready' ? (
                <>
                    <span>3D set ready</span>
                    {set.worldUrl && <>· <a href={set.worldUrl} target="_blank" rel="noreferrer" className="underline" data-set-open="">Open in Marble</a></>}
                    <Button size="sm" variant="ghost" className="h-5 px-1 text-[11px]" data-set-rebuild="" onClick={onRebuild}>Rebuild</Button>
                </>
            ) : building ? (
                <span className="text-muted-foreground" data-set-building="">{starting && set?.status !== 'building' ? 'Starting 3D set…' : view.status}</span>
            ) : (
                <>
                    <Button size="sm" variant="secondary" className="h-6 px-2 text-[11px]" data-set-build=""
                        disabled={!view.sends} onClick={onBuild} title={view.missing}>Build 3D set</Button>{' '}
                    <span className="text-muted-foreground" data-set-sends="">{view.sends ? `· ${view.sends}` : view.missing}</span>
                </>
            )}
            {failed && <div className="w-full text-destructive" role="alert" data-set-failed="">{view.status}</div>}
            {error && !failed && <div className="w-full text-destructive" role="alert">{error}</div>}
        </div>
    );
}

export default function LocationSetLine({ locationId }: { locationId: string }) {
    const entities = useProjectStore((s) => s.project?.bibleEntities);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const view = useMemo(() => (entities ?? []).some((e) => e.id === locationId && e.type === 'location') ? readLocationSet(locationId) : null, [entities, locationId]);
    const [error, setError] = useState<string | null>(null);
    const [starting, setStarting] = useState(false);
    // After a reload: pick up any saved build (free — same job).
    useEffect(() => { resumeLocationSetBuilds(); }, [locationId]);
    if (!view) return null;

    const go = (rebuild: boolean) => {
        if (starting) return;
        setStarting(true);
        buildLocationSet({ locationId, rebuild }).then(() => setError(null), (err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            setError(msg);
            appToast.error('3D set did not start.', msg, 'Story Bible');
        }).finally(() => setStarting(false));
    };
    return (
        <LocationSetLineView view={view} error={error} starting={starting}
            onBuild={() => go(false)}
            onRebuild={() => {
                void askConfirm({ title: 'Rebuild the 3D set?', message: `This makes a new 3D set of ${view.name} and uses World Labs credits. The current one stays in the Bin.`, okLabel: 'Rebuild' })
                    .then((yes) => { if (yes) go(true); });
            }} />
    );
}

/** t_9d12e52e: where the line lives in the Bible — right under a LOCATION's Main picture (Looks timeline).
 *  Characters / props get nothing. Same LocationSetLine, wrapped to the 150px Main card width (never overflows). */
export function MainPictureSetLine({ type, entityId }: { type: 'character' | 'location' | 'prop'; entityId: string }) {
    if (type !== 'location') return null;
    return (
        <div className="mt-1 w-full min-w-0 [overflow-wrap:anywhere]" data-main-set-line={entityId}>
            <LocationSetLine locationId={entityId} />
        </div>
    );
}
