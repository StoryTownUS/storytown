/* ═══════════════════════════════════════════════════════════════
   Finish — Audio Mixer (Web Audio API)
   
   Per-clip audio mixing with 3 independent gain nodes:
     - Dialogue (voiceover / ADR)
     - Ambient (SFX / foley)
     - Music (score)
   
   Each clip's gain values come from FinishClipData.
   Gains update instantly when the user drags a slider.
   
   Audio Graph:
     dialogue.src → MediaElementSource → GainNode → Destination
     ambient.src  → MediaElementSource → GainNode → Destination
     music.src    → MediaElementSource → GainNode → Destination
   ═══════════════════════════════════════════════════════════════ */

import type { FinishClipData } from './sequence-engine';

interface AudioChannel {
    element: HTMLAudioElement;
    source: MediaElementAudioSourceNode;
    gain: GainNode;
}

export interface AudioMixerState {
    isActive: boolean;
    currentShotId: string | null;
}

/**
 * Create a per-clip audio mixer using the Web Audio API.
 * 
 * Usage:
 *   const mixer = createAudioMixer();
 *   mixer.loadClip(clip);
 *   mixer.setGain('dialogue', 0.8);
 *   mixer.syncToVideo(videoElement);
 *   mixer.destroy();
 */
export function createAudioMixer() {
    let ctx: AudioContext | null = null;
    let channels: Record<'dialogue' | 'ambient' | 'music', AudioChannel | null> = {
        dialogue: null,
        ambient: null,
        music: null,
    };
    let currentShotId: string | null = null;
    let syncRafId: number | null = null;

    function getContext(): AudioContext {
        if (!ctx) {
            ctx = new AudioContext();
        }
        // Resume if suspended (autoplay policy)
        if (ctx.state === 'suspended') {
            ctx.resume();
        }
        return ctx;
    }

    function createChannel(src: string, gain: number): AudioChannel {
        const audioCtx = getContext();
        const element = document.createElement('audio');
        element.src = src;
        element.preload = 'auto';
        element.crossOrigin = 'anonymous';

        const source = audioCtx.createMediaElementSource(element);
        const gainNode = audioCtx.createGain();
        gainNode.gain.value = gain;

        source.connect(gainNode);
        gainNode.connect(audioCtx.destination);

        return { element, source, gain: gainNode };
    }

    function destroyChannel(ch: AudioChannel) {
        ch.element.pause();
        ch.element.removeAttribute('src');
        ch.element.load();
        try {
            ch.source.disconnect();
            ch.gain.disconnect();
        } catch {
            // May already be disconnected
        }
    }

    function clearChannels() {
        for (const key of ['dialogue', 'ambient', 'music'] as const) {
            const ch = channels[key];
            if (ch) {
                destroyChannel(ch);
                channels[key] = null;
            }
        }
    }

    /**
     * Load audio channels for a clip.
     * Call this when the active clip changes.
     */
    function loadClip(clip: FinishClipData) {
        clearChannels();
        currentShotId = clip.shotId;

        if (clip.dialogueSrc) {
            channels.dialogue = createChannel(clip.dialogueSrc, clip.dialogueGain);
        }
        if (clip.ambientSrc) {
            channels.ambient = createChannel(clip.ambientSrc, clip.ambientGain);
        }
        if (clip.musicSrc) {
            channels.music = createChannel(clip.musicSrc, clip.musicGain);
        }
    }

    /**
     * Set the gain for a specific channel.
     * Value is 0–1 (normalized from the 0–100 stored in FinishMeta).
     */
    function setGain(channel: 'dialogue' | 'ambient' | 'music', value: number) {
        const ch = channels[channel];
        if (ch) {
            ch.gain.gain.setValueAtTime(
                Math.max(0, Math.min(1, value)),
                getContext().currentTime,
            );
        }
    }

    /**
     * Sync all audio channels to a video element's playback state.
     * Call this per-frame during playback via rAF.
     */
    function syncToVideo(video: HTMLVideoElement) {
        if (syncRafId) cancelAnimationFrame(syncRafId);

        function sync() {
            for (const key of ['dialogue', 'ambient', 'music'] as const) {
                const ch = channels[key];
                if (!ch) continue;

                // Sync time
                if (Math.abs(ch.element.currentTime - video.currentTime) > 0.1) {
                    ch.element.currentTime = video.currentTime;
                }

                // Sync play state
                if (!video.paused && ch.element.paused) {
                    ch.element.play().catch(() => {});
                } else if (video.paused && !ch.element.paused) {
                    ch.element.pause();
                }
            }

            syncRafId = requestAnimationFrame(sync);
        }

        sync();
    }

    /**
     * Stop syncing and pause all channels.
     */
    function stopSync() {
        if (syncRafId) {
            cancelAnimationFrame(syncRafId);
            syncRafId = null;
        }
        for (const key of ['dialogue', 'ambient', 'music'] as const) {
            channels[key]?.element.pause();
        }
    }

    /**
     * Play all loaded channels.
     */
    function playAll() {
        for (const key of ['dialogue', 'ambient', 'music'] as const) {
            channels[key]?.element.play().catch(() => {});
        }
    }

    /**
     * Pause all loaded channels.
     */
    function pauseAll() {
        for (const key of ['dialogue', 'ambient', 'music'] as const) {
            channels[key]?.element.pause();
        }
    }

    /**
     * Seek all channels to a specific time.
     */
    function seekAll(time: number) {
        for (const key of ['dialogue', 'ambient', 'music'] as const) {
            const ch = channels[key];
            if (ch) ch.element.currentTime = time;
        }
    }

    function getState(): AudioMixerState {
        return {
            isActive: !!ctx,
            currentShotId,
        };
    }

    function destroy() {
        stopSync();
        clearChannels();
        if (ctx) {
            ctx.close().catch(() => {});
            ctx = null;
        }
        currentShotId = null;
    }

    return {
        loadClip,
        setGain,
        syncToVideo,
        stopSync,
        playAll,
        pauseAll,
        seekAll,
        getState,
        destroy,
    };
}

export type AudioMixer = ReturnType<typeof createAudioMixer>;
