'use client';
/* TOOLS-A (2026-11-07): the small badge + menu on a timeline segment's box that shows its version
 * count and lets you switch, per the owner-approved plan (tools-on-canvas-plan-2026-11-07.md) and
 * its mockup (tools-nodes-mockup-v1.html → "Send to timeline" → the number badge).
 *
 *   - no badge at all when a segment has 0 or 1 versions (nothing has ever run a tool on it yet).
 *   - the badge shows the count (2, 3, …) once a tool result has landed.
 *   - clicking it opens a menu: every version NEWEST FIRST, a thumbnail, the current one marked,
 *     click = switch (segmentVersionsNewestFirst + setSegmentVersion — never array position).
 *   - "Put this version on a track above" (putSegmentVersionOnTrackAbove) and a disabled
 *     "Show its tool on the canvas" line (TOOLS-B wires it later).
 *
 * All the real work (store + editor wiring) lives in muybridge-handle.ts; this file is UI only.
 * Errors from a door go to the Bell — never a silent catch (house law).
 */
import React, { useEffect, useRef, useState } from 'react';
import { getMediaUrl } from '@/lib/media-store';
import { segmentVersionsNewestFirst, type Segment } from '@/lib/segments';
import { setSegmentVersion, putSegmentVersionOnTrackAbove } from './muybridge-handle';
import { bell } from '@/stores/error-log-store';

/** A version's thumbnail, from its durable MediaKey — null bytes = no image, never a broken one. */
function VersionThumb({ mediaKey }: { mediaKey: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!mediaKey || mediaKey.startsWith('blob:')) { setUrl(null); return; }
    void getMediaUrl(mediaKey).then((u) => { if (alive) setUrl(u); }).catch(() => { if (alive) setUrl(null); });
    return () => { alive = false; };
  }, [mediaKey]);
  if (!url) return <div className="h-full w-full bg-black/40" aria-hidden />;
  return <img src={url} alt="" aria-hidden draggable={false} className="h-full w-full object-cover" />;
}

export function VersionBadge({ seg }: { seg: Segment }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const count = seg.versions?.length ?? 0;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  if (count <= 1) return null; // nothing to switch between yet — no badge (plan: "> 1")
  const versions = segmentVersionsNewestFirst(seg);

  const pick = (versionId: string) => {
    const r = setSegmentVersion(seg.id, versionId);
    if (!r.ok) bell(r.error, 'warning', undefined, 'Timeline');
    setOpen(false);
  };
  const putAbove = async (versionId: string) => {
    setOpen(false);
    const r = await putSegmentVersionOnTrackAbove(seg.id, versionId);
    if (!r.ok) bell(r.error, 'warning', undefined, 'Timeline');
  };

  return (
    <div
      ref={boxRef}
      data-version-badge={seg.id}
      className="absolute top-0.5 right-0.5 pointer-events-auto"
      style={{ zIndex: 9 }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
    >
      <div className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-black/80 px-1 text-[9px] font-bold text-amber-200 border border-amber-300/60 cursor-pointer">
        {count}
      </div>
      {open && (
        <div
          data-version-menu={seg.id}
          className="absolute right-0 top-5 w-48 max-h-72 overflow-y-auto rounded border border-white/15 bg-zinc-900/95 shadow-lg text-[11px] text-zinc-100"
        >
          {versions.map((v) => {
            const isCurrent = seg.currentVersionId === v.id;
            return (
              <div key={v.id}>
                <button
                  type="button"
                  data-version-row={v.id}
                  onClick={() => pick(v.id)}
                  className={`flex w-full items-center gap-2 px-2 py-1 text-left hover:bg-white/10 ${isCurrent ? 'bg-amber-400/10' : ''}`}
                >
                  <div className="h-6 w-10 shrink-0 overflow-hidden rounded-sm border border-white/15">
                    <VersionThumb mediaKey={v.mediaKey} />
                  </div>
                  <div className="min-w-0 flex-1 truncate">
                    <span className={isCurrent ? 'font-semibold text-amber-200' : ''}>{v.name}</span>
                    {isCurrent && <span className="ml-1 opacity-70">· current</span>}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => putAbove(v.id)}
                  className="block w-full px-2 py-1 pl-10 text-left text-[10px] opacity-70 hover:bg-white/10 hover:opacity-100"
                >
                  Put this version on a track above
                </button>
              </div>
            );
          })}
          <button type="button" disabled className="block w-full px-2 py-1 pl-10 text-left text-[10px] opacity-40 cursor-not-allowed">
            Show its tool on the canvas
          </button>
        </div>
      )}
    </div>
  );
}
