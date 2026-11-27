'use client';
/* BiblePictureVersions — BIBLE CARD VERSIONS (owner 2026-11-26) on the open Story Bible card, under its main picture (every kind, once):
   the image tool's OWN versions strip (image-editor/VersionsStrip) with the card's picture versions, and one quiet line
   "Used in 6 shots — 4 on this version, 2 on an older one (1A, 2C)". A click on an older version = bible-media
   setBibleCardVersion (the SAME function as the AD's setBiblePictureVersion). A shot label opens that shot's picture in the
   Bin's Quick Look (bin-quicklook-handle — the Bin's own open door). Logic: lib/bible-versions. */
import React, { useEffect, useMemo, useState } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { versionsOf, currentVersionOf, usedIn, usedInLine, type PictureVersion, type UsedIn } from '@/lib/bible-versions';
import { setBibleCardVersion } from '@/lib/bible-media';
import { VersionsStrip } from '@/components/image-editor/VersionsStrip';
import { appToast } from '@/hooks/use-app-toast';

export interface BiblePictureVersionsViewProps {
    versions: PictureVersion[];
    /** mediaKey → a url that shows it (a version that didn't load is absent). */
    urls: Record<string, string>;
    currentKey: string | undefined;
    used: UsedIn;
    onPick: (v: number) => void;
    onOpenShot: (shotId: string) => void;
}

/** Store-free (tests render it). */
export function BiblePictureVersionsView({ versions, urls, currentKey, used, onPick, onOpenShot }: BiblePictureVersionsViewProps) {
    const shown = versions.filter((x) => urls[x.mediaKey]);
    const tool = Object.fromEntries(shown.map((x) => [urls[x.mediaKey], `v${x.v}${x.tool ? ` · ${x.tool}` : ''}`]));
    const line = usedInLine(used);
    const older = used.onOlder.map((x) => x.label).join(', ');
    const at = older ? line.indexOf(`(${older})`) : -1;
    return (
        <div className="bdp-versions">
            <VersionsStrip
                variants={shown.map((x) => urls[x.mediaKey])}
                currentUrl={currentKey ? urls[currentKey] : null}
                versionTool={tool}
                recipeLines={{}}
                onPick={(u) => { const hit = shown.find((x) => urls[x.mediaKey] === u); if (hit) onPick(hit.v); }}
            />
            {shown.length < versions.length && (
                <div className="iel-vstrip-missing" role="alert">{versions.length - shown.length} of {versions.length} versions didn&apos;t load (picture missing in this browser and the cloud)</div>
            )}
            <div className="bdp-usedin">
                {at < 0 ? line : (<>
                    {line.slice(0, at)}(
                    {used.onOlder.map((x, i) => (
                        <React.Fragment key={x.id}>{i ? ', ' : ''}<button type="button" className="bdp-usedin-shot" title={`Open shot ${x.label} (made with v${x.version})`} onClick={() => onOpenShot(x.id)}>{x.label}</button></React.Fragment>
                    ))})
                    {line.slice(at + older.length + 2)}
                </>)}
            </div>
        </div>
    );
}

/** The shot's current picture in the Bin's Quick Look (the Bin's own door). Loud when it can't. */
async function openShot(shotId: string): Promise<void> {
    try {
        const ref = useProjectStore.getState().project?.shotRows.find((s) => s.id === shotId)?.media?.imageRef;
        const { readBinAssets } = await import('@/lib/bin-store');
        const asset = ref ? readBinAssets().find((a) => a.mediaKey === ref) : undefined;
        if (!asset) throw new Error("that shot's picture is not in the Bin");
        const { openBinQuickLook } = await import('@/components/vpb/bin-quicklook-handle');
        openBinQuickLook(asset.id);
    } catch (e) {
        appToast.error("Couldn't open that shot", e instanceof Error ? e.message : String(e), 'Story Bible');
    }
}

export default function BiblePictureVersions({ entityId }: { entityId: string }) {
    const project = useProjectStore((s) => s.project);
    const entity = project?.bibleEntities.find((e) => e.id === entityId);
    const versions = useMemo(() => (entity ? versionsOf(entity) : []), [entity]);
    const used = useMemo(() => (project ? usedIn(project, entityId) : { total: 0, onCurrent: [], onOlder: [], notRecorded: [] }), [project, entityId]);
    const [urls, setUrls] = useState<Record<string, string>>({});
    const keys = versions.map((x) => x.mediaKey).join('|');
    useEffect(() => {
        let alive = true;
        (async () => {
            const { resolveMediaUrl } = await import('@/lib/media-url-cache');
            const pairs = await Promise.all(keys.split('|').filter(Boolean).map(async (k) => [k, await resolveMediaUrl(k).catch(() => null)] as const));
            if (alive) setUrls(Object.fromEntries(pairs.filter((p): p is readonly [string, string] => !!p[1])));
        })();
        return () => { alive = false; };
    }, [keys]);
    if (!entity || !versions.length) return null;
    return (
        <BiblePictureVersionsView
            versions={versions} urls={urls} currentKey={currentVersionOf(entity)?.mediaKey} used={used}
            onPick={(v) => { void setBibleCardVersion(entityId, v).then((r) => { if (!r.ok) appToast.error("Couldn't change the card's picture", r.message, 'Story Bible'); }); }}
            onOpenShot={(id) => { void openShot(id); }}
        />
    );
}
