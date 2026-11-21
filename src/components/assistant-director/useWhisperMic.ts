'use client';

/* Whisper listening for the AD mic (Settings → Assistant Director → Listening).
   Records with MediaRecorder; on stop, posts the clip to /api/transcribe with the
   user's own OpenAI key and hands back the text. Works in any modern browser
   (unlike Chrome/Edge-only browser dictation). Loud errors, never silent. */

import { useCallback, useRef, useState } from 'react';
import { getProviderConfig } from '@/lib/providerStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

export function useWhisperMic(onText: (t: string) => void, onError?: (msg: string) => void) {
    const [recording, setRecording] = useState(false);
    const [transcribing, setTranscribing] = useState(false);
    const recRef = useRef<MediaRecorder | null>(null);
    const chunks = useRef<Blob[]>([]);

    const stopTracks = (rec: MediaRecorder | null) => rec?.stream.getTracks().forEach((t) => t.stop());

    const send = useCallback(async (blob: Blob) => {
        const key = getProviderConfig().openaiKey?.trim();
        if (!key) { onError?.('Whisper needs your OpenAI key — add it in Settings → Access, or switch Listening to browser dictation.'); return; }
        setTranscribing(true);
        try {
            const fd = new FormData();
            fd.append('audio', blob, `speech.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
            fd.append('openaiKey', key);
            fd.append('language', (navigator.language || 'en').slice(0, 2));
            const auth = await getAuthHeaders();
            const res = await fetch('/api/transcribe', {
                method: 'POST',
                headers: auth.Authorization ? { Authorization: auth.Authorization } : {},
                body: fd,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data?.error || `Whisper failed (HTTP ${res.status}).`);
            const text = String(data.text ?? '').trim();
            if (!text) { onError?.("Didn't catch any speech — try again."); return; }
            onText(text);
        } catch (e) {
            onError?.(e instanceof Error ? e.message : 'Whisper failed.');
        } finally {
            setTranscribing(false);
        }
    }, [onText, onError]);

    const toggle = useCallback(async () => {
        if (recording) {
            recRef.current?.stop();
            return;
        }
        if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            onError?.("This browser can't record audio.");
            return;
        }
        let stream: MediaStream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch (err) {
            // Say WHICH refusal it was — "blocked" for every case sent people hunting for a lock icon
            // when the real cause was no mic, a mic in use elsewhere, or the system's privacy switch.
            const name = (err as DOMException)?.name ?? '';
            onError?.(
                name === 'NotAllowedError' || name === 'SecurityError'
                    ? 'The browser blocked the microphone for this site. Click the icon at the left of the address bar → Microphone → Allow, then try again.'
                    : name === 'NotFoundError' || name === 'OverconstrainedError'
                        ? "No microphone found — plug one in or pick one in your system's sound settings, then try again."
                        : name === 'NotReadableError' || name === 'AbortError'
                            ? 'The microphone is busy or switched off — close other apps using it (calls, recorders) or check the mute switch, then try again.'
                            : `The microphone didn't start${name ? ` (${name})` : ''} — try again.`,
            );
            return;
        }
        const rec = new MediaRecorder(stream);
        chunks.current = [];
        rec.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
        rec.onstop = () => {
            setRecording(false);
            stopTracks(rec);
            recRef.current = null;
            const blob = new Blob(chunks.current, { type: rec.mimeType || 'audio/webm' });
            if (blob.size) void send(blob);
        };
        recRef.current = rec;
        rec.start();
        setRecording(true);
    }, [recording, send, onError]);

    return { recording, transcribing, toggle };
}
