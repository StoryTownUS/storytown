'use client';

import { useState, useCallback, useMemo } from 'react';
import type { StoryScene } from '@/lib/types';
import type { ShotDisplayInput } from '@/lib/shot-display';
import { useToast } from '@/hooks/use-app-toast';
import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

interface SceneAudioLaneProps {
    scene: StoryScene;
    /** All shots in this scene — used to collect voiceover text */
    sceneShots?: ShotDisplayInput[];
    onUpdateScene: (updates: Partial<StoryScene>) => void;
    onToast?: (message: string, type: 'success' | 'info' | 'warning' | 'error') => void;
}

/** Tone hints derived from scene emotional tone */
function deriveToneHint(emotionalTone?: string): 'calm' | 'tense' | 'urgent' | 'warm' | 'neutral' {
    if (!emotionalTone) return 'neutral';
    const t = emotionalTone.toLowerCase();
    if (/tense|suspens|dread|fear|anxious/.test(t)) return 'tense';
    if (/urgent|panic|danger|crisis|alarm/.test(t)) return 'urgent';
    if (/calm|peace|serene|quiet|gentle|still/.test(t)) return 'calm';
    if (/warm|joy|hope|love|tender|nostalgic/.test(t)) return 'warm';
    return 'neutral';
}

export default function SceneAudioLane({ scene, sceneShots, onUpdateScene, onToast }: SceneAudioLaneProps) {
    const notify = useToast(onToast);
    const [generatingAmbient, setGeneratingAmbient] = useState(false);
    const [generatingSoundtrack, setGeneratingSoundtrack] = useState(false);
    const [generatingVoiceover, setGeneratingVoiceover] = useState(false);

    // Default volume levels (5 channels)
    const volumes = scene.audioVolume || {
        ambient: 40,
        soundtrack: 30,
        dialogue: 100,
        sfx: 70,
        voiceover: 85,
    };

    // ── Collect voiceover text from shots ──
    const collectedVoiceoverText = useMemo(() => {
        if (!sceneShots || sceneShots.length === 0) return '';
        return sceneShots
            .map(s => s.voiceover)
            .filter(Boolean)
            .join('\n\n');  // double line break = pause for TTS
    }, [sceneShots]);

    // ── Stale detection ──
    const isVoiceoverStale = useMemo(() => {
        if (!scene.voiceoverScript) return false; // never generated
        return collectedVoiceoverText.trim() !== scene.voiceoverScript.trim();
    }, [collectedVoiceoverText, scene.voiceoverScript]);

    // ── Generate voiceover (one TTS call per scene) ──
    const handleGenerateVoiceover = useCallback(async () => {
        const text = collectedVoiceoverText;
        if (!text.trim()) {
            notify('No voiceover text found in shots. Enable "Include narrator voiceover" and regenerate your screenplay.', 'warning');
            return;
        }

        setGeneratingVoiceover(true);
        try {
            const toneHint = deriveToneHint(scene.emotionalTone);
            const res = await fetch('/api/generate-scene-vo', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    voiceoverText: text,
                    voice: scene.voiceoverVoice || 'nova',
                    toneHint,
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Voiceover generation failed');

            onUpdateScene({
                ambientAudioUrl: scene.ambientAudioUrl, // preserve existing
                voiceoverScript: text,                   // cache for stale detection
            });

            // For now store as ambient-style URL — will migrate to media-store ref
            // TODO: Store via media-store as voiceoverRef
            notify(`Narrator voiceover generated (${data.durationSec}s, ${data.provider})`, 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Voiceover generation failed';
            notify(msg, 'error');
        } finally {
            setGeneratingVoiceover(false);
        }
    }, [collectedVoiceoverText, scene.emotionalTone, scene.voiceoverVoice, scene.ambientAudioUrl, onUpdateScene, notify]);

    // Generate ambient audio from prompt
    const handleGenerateAmbient = useCallback(async () => {
        const prompt = scene.ambientAudioPrompt;
        if (!prompt?.trim()) {
            notify('Enter an ambient sound description first', 'warning');
            return;
        }

        setGeneratingAmbient(true);
        try {
            const res = await fetch('/api/route-sfx', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    capability: 'text-to-sfx',
                    prompt,
                    durationSec: 22, // max for ElevenLabs — will loop in timeline
                    providerKeys: getProviderConfig(),
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Ambient generation failed');

            onUpdateScene({ ambientAudioUrl: data.audioUrl });
            notify('Ambient audio generated', 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Ambient generation failed';
            notify(msg, 'error');
        } finally {
            setGeneratingAmbient(false);
        }
    }, [scene.ambientAudioPrompt, onUpdateScene, notify]);

    // Generate soundtrack from prompt
    const handleGenerateSoundtrack = useCallback(async () => {
        const prompt = scene.soundtrackPrompt;
        if (!prompt?.trim()) {
            notify('Enter a soundtrack description first', 'warning');
            return;
        }

        setGeneratingSoundtrack(true);
        try {
            // Re-use SFX endpoint for now — music routers are stubs
            const res = await fetch('/api/route-sfx', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    capability: 'text-to-sfx',
                    prompt: `Music: ${prompt}`,
                    durationSec: 22,
                    providerKeys: getProviderConfig(),
                }),
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Soundtrack generation failed');

            onUpdateScene({ soundtrackUrl: data.audioUrl });
            notify('Soundtrack generated', 'success');
        } catch (err) {
            const msg = err instanceof Error ? err.message : 'Soundtrack generation failed';
            notify(msg, 'error');
        } finally {
            setGeneratingSoundtrack(false);
        }
    }, [scene.soundtrackPrompt, onUpdateScene, notify]);

    // Volume change handler
    const handleVolumeChange = useCallback((channel: keyof typeof volumes, value: number) => {
        onUpdateScene({
            audioVolume: { ...volumes, [channel]: value },
        });
    }, [volumes, onUpdateScene]);

    const hasVoiceoverText = collectedVoiceoverText.trim().length > 0;

    return (
        <div className="scene-audio-lane">
            <div className="scene-audio-lane__label">
                Scene Audio
            </div>

            <div className="scene-audio-lane__tracks">
                {/* Voiceover Track (narrator — scene level) */}
                {hasVoiceoverText && (
                    <div className="scene-audio-lane__track">
                        <div className="scene-audio-lane__track-header">
                            <span className="scene-audio-lane__track-name">
                                Narrator VO
                                {isVoiceoverStale && (
                                    <span
                                        style={{
                                            fontSize: '9px',
                                            color: 'var(--accent-orange, #f59e0b)',
                                            marginLeft: '6px',
                                            fontWeight: 600,
                                        }}
                                        title="Shots have changed since last generation — regenerate for updated narration"
                                    >
                                        outdated
                                    </span>
                                )}
                            </span>
                            <input
                                type="range"
                                min="0"
                                max="100"
                                value={volumes.voiceover}
                                onChange={(e) => handleVolumeChange('voiceover', parseInt(e.target.value))}
                                className="scene-audio-lane__volume"
                                title={`Voiceover: ${volumes.voiceover}%`}
                            />
                        </div>

                        {/* VO text preview (read-only, from shots) */}
                        <div style={{
                            fontSize: '10px',
                            color: 'rgba(255,255,255,0.4)',
                            padding: '4px 8px',
                            maxHeight: '48px',
                            overflow: 'hidden',
                            lineHeight: 1.4,
                            fontStyle: 'italic',
                        }}>
                            {collectedVoiceoverText.slice(0, 200)}
                            {collectedVoiceoverText.length > 200 ? '...' : ''}
                        </div>

                        <div className="scene-audio-lane__generate">
                            <button
                                className="scene-audio-lane__generate-btn"
                                onClick={handleGenerateVoiceover}
                                disabled={generatingVoiceover}
                                title={`Generate narrator voiceover (${deriveToneHint(scene.emotionalTone)} tone)`}
                                style={{ minWidth: '110px' }}
                            >
                                {generatingVoiceover ? 'Generating...' : isVoiceoverStale ? 'Regenerate VO' : 'Generate VO'}
                            </button>
                        </div>
                    </div>
                )}

                {/* Ambient Track */}
                <div className="scene-audio-lane__track">
                    <div className="scene-audio-lane__track-header">
                        <span className="scene-audio-lane__track-name">Ambient</span>
                        <input
                            type="range"
                            min="0"
                            max="100"
                            value={volumes.ambient}
                            onChange={(e) => handleVolumeChange('ambient', parseInt(e.target.value))}
                            className="scene-audio-lane__volume"
                            title={`Ambient: ${volumes.ambient}%`}
                        />
                    </div>

                    {scene.ambientAudioUrl ? (
                        <div className="scene-audio-lane__preview">
                            <audio src={scene.ambientAudioUrl} controls className="scene-audio-lane__player" />
                            <button
                                className="scene-audio-lane__regenerate"
                                onClick={handleGenerateAmbient}
                                disabled={generatingAmbient}
                            >
                                Redo
                            </button>
                        </div>
                    ) : (
                        <div className="scene-audio-lane__generate">
                            <input
                                type="text"
                                className="scene-audio-lane__prompt-input"
                                placeholder="e.g. busy kitchen, pots clanging, muffled voices"
                                value={scene.ambientAudioPrompt || ''}
                                onChange={(e) => onUpdateScene({ ambientAudioPrompt: e.target.value })}
                                onKeyDown={(e) => e.stopPropagation()}
                            />
                            <button
                                className="scene-audio-lane__generate-btn"
                                onClick={handleGenerateAmbient}
                                disabled={generatingAmbient || !scene.ambientAudioPrompt?.trim()}
                            >
                                {generatingAmbient ? '...' : 'Gen'}
                            </button>
                        </div>
                    )}
                </div>

                {/* Soundtrack Track */}
                <div className="scene-audio-lane__track">
                    <div className="scene-audio-lane__track-header">
                        <span className="scene-audio-lane__track-name">Music</span>
                        <input
                            type="range"
                            min="0"
                            max="100"
                            value={volumes.soundtrack}
                            onChange={(e) => handleVolumeChange('soundtrack', parseInt(e.target.value))}
                            className="scene-audio-lane__volume"
                            title={`Soundtrack: ${volumes.soundtrack}%`}
                        />
                    </div>

                    {scene.soundtrackUrl ? (
                        <div className="scene-audio-lane__preview">
                            <audio src={scene.soundtrackUrl} controls className="scene-audio-lane__player" />
                            <button
                                className="scene-audio-lane__regenerate"
                                onClick={handleGenerateSoundtrack}
                                disabled={generatingSoundtrack}
                            >
                                Redo
                            </button>
                        </div>
                    ) : (
                        <div className="scene-audio-lane__generate">
                            <input
                                type="text"
                                className="scene-audio-lane__prompt-input"
                                placeholder="e.g. tense suspense piano, low strings, cinematic"
                                value={scene.soundtrackPrompt || ''}
                                onChange={(e) => onUpdateScene({ soundtrackPrompt: e.target.value })}
                                onKeyDown={(e) => e.stopPropagation()}
                            />
                            <button
                                className="scene-audio-lane__generate-btn"
                                onClick={handleGenerateSoundtrack}
                                disabled={generatingSoundtrack || !scene.soundtrackPrompt?.trim()}
                            >
                                {generatingSoundtrack ? '...' : 'Gen'}
                            </button>
                        </div>
                    )}
                </div>

                {/* Mix Level Summary */}
                <div className="scene-audio-lane__mix-summary">
                    <span title="Dialogue volume">DLG {volumes.dialogue}%</span>
                    <span title="SFX volume">SFX {volumes.sfx}%</span>
                    <span title="Ambient volume">AMB {volumes.ambient}%</span>
                    <span title="Soundtrack volume">MUS {volumes.soundtrack}%</span>
                    {hasVoiceoverText && <span title="Voiceover volume">VO {volumes.voiceover}%</span>}
                </div>
            </div>
        </div>
    );
}
