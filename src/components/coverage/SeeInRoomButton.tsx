'use client';

/* blocking-3d (owner 2026-11-29): Blocking's "See it in the room" — plain text (the Show: row's look), on the diagram's
   toolbar AND the camera's right-click card. ONE door: blocking-3d-actions seeShotInRoom (the AD's seeShotInRoom too).
   Disabled with the plain reason (seeInRoomBlocker) when there is no ready 3D set or the plan is not the set's room;
   then "Read the room" runs readRoomFromSet's ask (replace-asks readRoomAsking — the Floor plan's own button). */

import { useProjectStore } from '@/stores/project-store';
import { appToast } from '@/hooks/use-app-toast';
import { seeInRoomBlocker, seeShotInRoom } from './blocking-3d-actions';
import { readRoomAsking } from './replace-asks';

export default function SeeInRoomButton({ sceneId, shotId }: { sceneId: string; shotId: string | null }) {
    useProjectStore((s) => s.project); // re-check on every project change (set built, room read)
    const block = shotId ? seeInRoomBlocker(sceneId) : { words: 'Pick a shot that has a camera first.', readRoom: false };
    const open = () => {
        if (block) { appToast.warning(block.words, 'Coverage'); return; } // the reason, said (a disabled button hides its title)
        if (!shotId) return;
        try { seeShotInRoom(shotId); } catch (err) { appToast.error('Could not show the shot in the room.', err instanceof Error ? err.message : String(err), 'Coverage'); }
    };
    return (
        <span className="inline-flex min-w-0 items-center gap-1" data-see-in-room="">
            <button type="button" className={`inline p-0 ${block ? 'cursor-default opacity-50' : 'text-foreground hover:underline'}`}
                title={block?.words ?? 'Stand at this shot\'s camera inside the location\'s 3D set'}
                aria-disabled={!!block} onClick={open} data-see-in-room-open="" data-blocked={block ? block.words : undefined}>
                See it in the room
            </button>
            {block?.readRoom && (
                <button type="button" className="inline p-0 text-foreground hover:underline" data-see-in-room-read=""
                    title={block.words} onClick={() => { void readRoomAsking(sceneId, 'Coverage'); }}>
                    Read the room
                </button>
            )}
        </span>
    );
}
