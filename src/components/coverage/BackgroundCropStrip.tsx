'use client';
import Link from 'next/link';
import { beginPageSwitch } from '@/components/ui/page-loader-store';

/* ═══════════════════════════════════════════════════════════════
   t_fecded87 → t_673ac818 — the shot card's "Background" line: "3D set view (35mm)", the picture made from the
   location's 3D set (thumbnail of exactly that image), and the "Make background view" button (was "Crop background" — it renders the 3D set, it crops no picture). The AD's
   makeShotBackgroundCrop calls the SAME makeShotBackgroundCrop. First + last frame when the camera moves.
   No 3D set → loud one line + the SAME "Build 3D set" line as the Story Bible's location page.
   ═══════════════════════════════════════════════════════════════ */

import { useState } from 'react';
import { useMediaUrl } from '@/hooks/use-media-url';
import { appToast } from '@/hooks/use-app-toast';
import { bibleWarningLine, type CropFrame } from '@/lib/coverage/background-crop';
import LocationSetLine from '@/components/bible/LocationSetLine';
import { SOFT_VIEW_WORDS } from '@/lib/set3d/sharp-zone';
import type { ShotBackgroundCropView } from './background-crop-actions';

/** bibleWarningLine's words when the location has no 3D set (the Build 3D set line shows under it). */
const NO_SET_LINE = 'No 3D set yet';

export interface BackgroundCropViews {
    start: ShotBackgroundCropView;
    /** Only when the camera moves (the last frame sees a different slice). */
    end: ShotBackgroundCropView | null;
}

function Thumb({ mediaKey }: { mediaKey: string }) {
    const url = useMediaUrl(mediaKey);
    return url
        ? <img src={url} alt="" className="block h-9 w-[54px] rounded-sm object-cover" data-bg-crop-thumb={mediaKey} />
        : <span className="inline-block h-9 w-[54px] rounded-sm bg-current/10" data-bg-crop-thumb={mediaKey} />;
}

export function BackgroundCropRow({ frameName, view, onMake }: { frameName: string | null; view: ShotBackgroundCropView; onMake?: (frame: CropFrame) => Promise<unknown> }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const missing = view.crop.missing;
    const warning = bibleWarningLine(view.crop);
    const make = async () => {
        if (!onMake) return;
        setBusy(true);
        try {
            const made = await onMake(view.crop.frame) as { cleanNote?: string } | undefined;
            setError(null);
            // t_7cb3e3af: the clean pass failed → the raw view is used; say so loudly (the row keeps the line too)
            if (made && typeof made === 'object' && made.cleanNote) appToast.warning(made.cleanNote, 'Coverage');
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            setError(msg);
            appToast.error('Could not make the background view.', msg, 'Coverage');
        } finally { setBusy(false); }
    };
    return (
        <div className="flex items-center gap-1.5" data-bg-crop={view.crop.frame} data-bg-crop-words={view.words}>
            {view.made && <Thumb mediaKey={view.made.mediaKey} />}
            <span className="min-w-0 flex-1">
                {frameName && <span className="opacity-60">{frameName}: </span>}
                {view.words}
                {/* t_d80c22d5: ONE line + "Bible ▸" (the full reason on hover) */}
                {warning && (
                    <span className="block truncate text-amber-500" data-bg-crop-missing="" title={missing.join(' ')}>
                        {warning} — <Link href="/bible" className="underline hover:opacity-100" data-bg-crop-bible="" onClick={() => beginPageSwitch('/bible')}>Bible ▸</Link>
                    </span>
                )}
                {/* t_673ac818: no 3D set → the SAME "Build 3D set" line as the Bible's (buildLocationSet = the AD's door) */}
                {warning === NO_SET_LINE && view.crop.locationId && (
                    <span className="block" data-bg-crop-build-set=""><LocationSetLine locationId={view.crop.locationId} /></span>
                )}
                {/* t_6b49b1b5: a plain note, not an error (no orange — orange = override) */}
                {view.sharp === 'soft' && <span className="block opacity-70" data-bg-soft="">{SOFT_VIEW_WORDS}</span>}
                {!warning && missing.length > 0 && <span className="block text-amber-500" data-bg-crop-missing="">{missing.join(' ')}</span>}
                {view.cleanNote && <span className="block text-amber-500" data-bg-clean-failed="">{view.cleanNote}</span>}
                {error && <span className="block text-red-500">{error}</span>}
            </span>
            {missing.length === 0 && !view.made && onMake && (
                <button type="button" className="shrink-0 underline opacity-80 hover:opacity-100" disabled={busy} onClick={() => { void make(); }}
                    data-bg-crop-make={view.crop.frame}>{busy ? 'Making…' : 'Make background view'}</button>
            )}
        </div>
    );
}

/** The card's Background section (both frames when the camera moves). */
export default function BackgroundCropStrip({ views, error, onMake }: { views: BackgroundCropViews | null; error?: string | null; onMake?: (frame: CropFrame) => Promise<unknown> }) {
    if (error) return <div className="camera-card-sum text-red-500" data-bg-crop-error="">Background: {error}</div>;
    if (!views) return null;
    return (
        <div className="camera-card-sum" data-bg-crop-strip="">
            <div className="opacity-60">Background</div>
            <BackgroundCropRow frameName={views.end ? 'First frame' : null} view={views.start} onMake={onMake} />
            {views.end && <BackgroundCropRow frameName="Last frame" view={views.end} onMake={onMake} />}
        </div>
    );
}
