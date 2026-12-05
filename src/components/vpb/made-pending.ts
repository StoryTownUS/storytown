import { create } from 'zustand';
import type { GeneratedImage } from '@/lib/imageTypes';
import type { TakeModelRecord } from '@/lib/shot-take-model';
import type { EntityVersionRef } from '@/lib/bible-versions';
import type { PictureMadeFrom } from '@/lib/schema';
import { ResultDownloadError } from '@/lib/ai/comfyui-client';

/** A storyboard picture that was made (paid for) and is on its way to the shot. Found by shot id, never by place. */
export interface MadePicture {
    projectId: string | undefined;
    image: GeneratedImage;
    /** shapes-menu: what was asked of the engine, and the exact shape to trim to (when the engine lacks it). */
    fitSize?: { send: { aspectRatio: string }; trimTo?: string };
    takeModel?: TakeModelRecord;
    madeWith?: EntityVersionRef[];
    /** Shot plan Step 9: the shot as it was at make time (absent: an orbit, a typed prompt — not made from the shot). */
    madeFrom?: PictureMadeFrom;
    /** Word before "Take A" on the Bin label. */
    takeWord?: string;
}
export interface MadeVideo {
    projectId: string | undefined;
    data: { videoUrl: string; provider?: string; durationSeconds?: number };
    durationSeconds: number;
}
interface Pending<T> { made: T; error: string }

/** Made but not landed, this session only (memory: a maker's link is never a saved value). "Try again" lands
 *  it without a second paid call; it leaves when it lands, when its link is dead, or "Make a new one instead". */
export const useMadePending = create<{
    pictures: Record<string, Pending<MadePicture>>;
    videos: Record<string, Pending<MadeVideo>>;
}>(() => ({ pictures: {}, videos: {} }));

type Kind = 'pictures' | 'videos';
export function dropPending(kind: Kind, rowId: string): void {
    useMadePending.setState((s) => {
        const left = { ...s[kind] };
        delete left[rowId];
        return { [kind]: left };
    });
}

/** Keep (or, when its link is dead, let go of) a made result that didn't land. Returns the plain sentence to show. */
export function keepPending(kind: 'pictures', rowId: string, made: MadePicture, err: unknown, downloaded: boolean): string;
export function keepPending(kind: 'videos', rowId: string, made: MadeVideo, err: unknown, downloaded: boolean): string;
export function keepPending(kind: Kind, rowId: string, made: MadePicture | MadeVideo, err: unknown, downloaded: boolean): string {
    const thing = kind === 'pictures' ? 'picture' : 'clip';
    const reason = (err instanceof Error ? err.message : String(err)).replace(/\.$/, '');
    if (err instanceof ResultDownloadError && err.gone) {
        dropPending(kind, rowId);
        return `The ${thing} was made but couldn't be downloaded: ${reason}. Its link no longer works, so trying again makes a new ${thing}.`;
    }
    const error = downloaded
        ? `The ${thing} was made but couldn't be saved: ${reason}. Try again saves it again without making a new one.`
        : `The ${thing} was made but couldn't be downloaded: ${reason}. Try again downloads it again without making a new one.`;
    useMadePending.setState((s) => ({ [kind]: { ...s[kind], [rowId]: { made, error } } }));
    return error;
}
