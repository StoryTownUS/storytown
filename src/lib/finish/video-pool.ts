/* ═══════════════════════════════════════════════════════════════
   Finish — Video Pool
   
   Manages a pool of 3 <video> elements for gapless playback:
     - prev:    just finished (paused, available for reuse)
     - current: actively playing
     - next:    preloaded + seeked to trimIn, ready to swap
   
   On clip boundary:
     1. prev.pause() + clear src
     2. prev ← current
     3. current ← next → play()
     4. next = preload clips[i+2]
   
   Result: gapless transitions — next video is already loaded
   and seeked to its trim-in point.
   ═══════════════════════════════════════════════════════════════ */

import type { FinishClipData } from './sequence-engine';

export interface VideoPoolState {
    currentIndex: number;
    isPlaying: boolean;
    currentTime: number;     // global sequence time (seconds)
}

export interface VideoPoolCallbacks {
    onTimeUpdate: (globalTime: number) => void;
    onClipChange: (clipIndex: number) => void;
    onEnded: () => void;
    onError: (error: string) => void;
}

/**
 * Create and manage a pool of 3 <video> elements for gapless sequence playback.
 * 
 * Usage:
 *   const pool = createVideoPool(container, callbacks);
 *   pool.loadSequence(clips);
 *   pool.play();
 *   // later:
 *   pool.seekToClip(3);
 *   pool.destroy();
 */
export function createVideoPool(
    container: HTMLElement,
    callbacks: VideoPoolCallbacks,
) {
    // Create 3 video elements
    const videos = Array.from({ length: 3 }, (_, i) => {
        const v = document.createElement('video');
        v.className = 'finish-video-pool__element';
        v.playsInline = true;
        v.preload = 'auto';
        v.muted = false;
        // Only the current (index 1) is visible
        v.style.position = 'absolute';
        v.style.inset = '0';
        v.style.width = '100%';
        v.style.height = '100%';
        v.style.objectFit = 'contain';
        v.style.opacity = i === 1 ? '1' : '0';
        v.style.pointerEvents = 'none';
        container.appendChild(v);
        return v;
    });

    let clips: FinishClipData[] = [];
    let state: VideoPoolState = { currentIndex: 0, isPlaying: false, currentTime: 0 };
    let rafId: number | null = null;

    // Roles: videos[0] = prev, videos[1] = current, videos[2] = next
    let prevIdx = 0;
    let currIdx = 1;
    let nextIdx = 2;

    /* ─── Internal Helpers ─── */

    function setVisible(videoIdx: number) {
        videos.forEach((v, i) => {
            v.style.opacity = i === videoIdx ? '1' : '0';
        });
    }

    function loadClipIntoVideo(videoIdx: number, clipIdx: number) {
        if (clipIdx < 0 || clipIdx >= clips.length) {
            videos[videoIdx].removeAttribute('src');
            videos[videoIdx].load();
            return;
        }
        const clip = clips[clipIdx];
        const v = videos[videoIdx];
        
        if (v.src !== clip.videoSrc) {
            v.src = clip.videoSrc;
            v.load();
        }
        
        // Seek to trim-in once loadable
        const seekHandler = () => {
            v.currentTime = clip.trimIn;
            v.removeEventListener('loadeddata', seekHandler);
        };
        if (v.readyState >= 2) {
            v.currentTime = clip.trimIn;
        } else {
            v.addEventListener('loadeddata', seekHandler);
        }
    }

    function updateGlobalTime() {
        if (!state.isPlaying || clips.length === 0) return;
        
        const currentClip = clips[state.currentIndex];
        if (!currentClip) return;

        const v = videos[currIdx];
        const localTime = v.currentTime - currentClip.trimIn;
        state.currentTime = currentClip.globalStart + Math.max(0, localTime);
        
        callbacks.onTimeUpdate(state.currentTime);

        // Check if we've reached the trim-out point
        if (v.currentTime >= currentClip.trimOut - 0.05) {
            advanceToNext();
            return;
        }

        rafId = requestAnimationFrame(updateGlobalTime);
    }

    function advanceToNext() {
        const nextClipIdx = state.currentIndex + 1;
        
        if (nextClipIdx >= clips.length) {
            // End of sequence
            pause();
            state.currentTime = clips.length > 0 
                ? clips[clips.length - 1].globalStart + clips[clips.length - 1].effectiveDuration
                : 0;
            callbacks.onTimeUpdate(state.currentTime);
            callbacks.onEnded();
            return;
        }

        // Rotate the pool
        videos[prevIdx].pause();
        
        const oldPrev = prevIdx;
        prevIdx = currIdx;
        currIdx = nextIdx;
        nextIdx = oldPrev;

        state.currentIndex = nextClipIdx;

        // Show new current
        setVisible(currIdx);
        videos[currIdx].play().catch((e) => {
            callbacks.onError(`Playback failed: ${e.message}`);
        });

        // Preload next+1
        loadClipIntoVideo(nextIdx, nextClipIdx + 1);
        
        callbacks.onClipChange(nextClipIdx);
        
        // Continue time tracking
        rafId = requestAnimationFrame(updateGlobalTime);
    }

    /* ─── Public API ─── */

    function loadSequence(newClips: FinishClipData[]) {
        clips = newClips;
        state = { currentIndex: 0, isPlaying: false, currentTime: 0 };

        if (clips.length === 0) return;

        // Load first 2 clips
        loadClipIntoVideo(currIdx, 0);
        loadClipIntoVideo(nextIdx, 1);
        setVisible(currIdx);
    }

    function play() {
        if (clips.length === 0) return;
        
        state.isPlaying = true;
        const v = videos[currIdx];
        v.play().catch((e) => {
            callbacks.onError(`Playback failed: ${e.message}`);
        });
        
        rafId = requestAnimationFrame(updateGlobalTime);
    }

    function pause() {
        state.isPlaying = false;
        videos[currIdx].pause();
        if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
    }

    function togglePlayPause() {
        if (state.isPlaying) {
            pause();
        } else {
            play();
        }
        return state.isPlaying;
    }

    function seekToTime(globalTime: number) {
        if (clips.length === 0) return;

        const wasPlaying = state.isPlaying;
        if (wasPlaying) pause();

        // Find the clip at this time
        const t = Math.max(0, Math.min(globalTime, getSequenceDuration()));
        let targetIdx = 0;
        
        for (let i = 0; i < clips.length; i++) {
            const clipEnd = clips[i].globalStart + clips[i].effectiveDuration;
            if (t < clipEnd || i === clips.length - 1) {
                targetIdx = i;
                break;
            }
        }

        state.currentIndex = targetIdx;
        state.currentTime = t;

        const clip = clips[targetIdx];
        const localTime = t - clip.globalStart;
        
        loadClipIntoVideo(currIdx, targetIdx);
        loadClipIntoVideo(nextIdx, targetIdx + 1);
        
        const v = videos[currIdx];
        const seekToVideoTime = clip.trimIn + localTime;
        
        if (v.readyState >= 2) {
            v.currentTime = seekToVideoTime;
        } else {
            v.addEventListener('loadeddata', () => {
                v.currentTime = seekToVideoTime;
            }, { once: true });
        }
        
        setVisible(currIdx);
        callbacks.onTimeUpdate(t);
        callbacks.onClipChange(targetIdx);

        if (wasPlaying) play();
    }

    function seekToClip(clipIndex: number) {
        if (clipIndex < 0 || clipIndex >= clips.length) return;
        seekToTime(clips[clipIndex].globalStart);
    }

    function getSequenceDuration(): number {
        if (clips.length === 0) return 0;
        const last = clips[clips.length - 1];
        return last.globalStart + last.effectiveDuration;
    }

    function getCurrentVideoElement(): HTMLVideoElement {
        return videos[currIdx];
    }

    function getState(): VideoPoolState {
        return { ...state };
    }

    function destroy() {
        pause();
        videos.forEach((v) => {
            v.pause();
            v.removeAttribute('src');
            v.load();
            v.remove();
        });
    }

    return {
        loadSequence,
        play,
        pause,
        togglePlayPause,
        seekToTime,
        seekToClip,
        getSequenceDuration,
        getCurrentVideoElement,
        getState,
        destroy,
    };
}

export type VideoPool = ReturnType<typeof createVideoPool>;
