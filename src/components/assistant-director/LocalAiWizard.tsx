'use client';

/* ═══════════════════════════════════════════════════════════════
   LocalAiWizard — the click-through "Get Free AI" walkthrough.

   For NON-technical users. Three plain steps:
     1) Download the setup file (a button — grabs the .bat/.command).
        This is the ONE OS-level step a browser can't do itself.
     2) The app watches for the local server to come alive (auto).
     3) Download the AI model IN-APP with a live progress bar.
   No terminal, no repo, no commands typed.
   ═══════════════════════════════════════════════════════════════ */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_LOCAL_MODEL, DEFAULT_OLLAMA_URL } from '@/lib/assistant-director/local-ai-config';

const DEFAULT_URL = DEFAULT_OLLAMA_URL;
const DEFAULT_MODEL = DEFAULT_LOCAL_MODEL;

type ServerState = 'unknown' | 'checking' | 'up' | 'down';

function isWindows(): boolean {
    if (typeof navigator === 'undefined') return true;
    return /win/i.test(navigator.platform) || /windows/i.test(navigator.userAgent);
}

export function LocalAiWizard({
    baseUrl = DEFAULT_URL,
    model = DEFAULT_MODEL,
    onReady,
}: {
    baseUrl?: string;
    model?: string;
    onReady?: (model: string) => void;
}) {
    const [server, setServer] = useState<ServerState>('unknown');
    const [hasModel, setHasModel] = useState(false);
    const [pulling, setPulling] = useState(false);
    const [pct, setPct] = useState(0);
    const [pullMsg, setPullMsg] = useState('');
    const [error, setError] = useState<string | null>(null);
    const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const setupFile = isWindows()
        ? '/local-ai/StoryTown-Local-AI-Setup.bat'
        : '/local-ai/StoryTown-Local-AI-Setup.command';

    const checkServer = useCallback(async () => {
        setServer('checking');
        try {
            const res = await fetch('/api/local-ai/status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseUrl }),
            });
            const data = await res.json();
            if (data.ok) {
                setServer('up');
                const models: Array<{ name: string }> = data.models || [];
                const present = models.some((m) => m.name === model || m.name.split(':')[0] === model.split(':')[0]);
                setHasModel(present);
                if (present) onReady?.(model);
                return true;
            }
            setServer('down');
            return false;
        } catch {
            setServer('down');
            return false;
        }
    }, [baseUrl, model, onReady]);

    // On mount + poll every 4s until the server is up (catches the moment
    // the user finishes running the setup file).
    useEffect(() => {
        void checkServer();
        pollRef.current = setInterval(() => {
            if (server !== 'up') void checkServer();
        }, 4000);
        return () => { if (pollRef.current) clearInterval(pollRef.current); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (server === 'up' && pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    }, [server]);

    const downloadModel = useCallback(async () => {
        setPulling(true);
        setError(null);
        setPct(0);
        setPullMsg('Starting download…');
        try {
            const res = await fetch('/api/local-ai/pull', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseUrl, model }),
            });
            if (!res.body) throw new Error('No response stream');
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += decoder.decode(value, { stream: true });
                const lines = buf.split('\n');
                buf = lines.pop() || '';
                for (const line of lines) {
                    if (!line.trim()) continue;
                    const j = JSON.parse(line) as { status?: string; pct?: number; error?: string; done?: boolean };
                    if (j.error) { setError(j.error); continue; }
                    if (typeof j.pct === 'number') setPct(j.pct);
                    if (j.status) setPullMsg(j.status);
                    if (j.done) { setHasModel(true); onReady?.(model); }
                }
            }
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Download failed');
        } finally {
            setPulling(false);
        }
    }, [baseUrl, model, onReady]);

    const step1Done = server === 'up';
    const step2Done = step1Done && hasModel;

    return (
        <div style={S.wrap}>
            <div style={S.title}>Get free AI — a quick one-time setup</div>
            <div style={S.sub}>No coding. Two clicks and a wait. Runs on your own computer, private and free.</div>

            {/* STEP 1 — install the local engine (the one OS step) */}
            <div style={S.step}>
                <span style={{ ...S.badge, ...(step1Done ? S.badgeDone : {}) }}>{step1Done ? '✓' : '1'}</span>
                <div style={S.stepBody}>
                    <div style={S.stepTitle}>Download &amp; run the setup file</div>
                    <div style={S.stepText}>
                        {step1Done
                            ? 'Local engine detected — you\u2019re set.'
                            : 'Click to download, then double-click the file and follow the prompt. It installs the free engine your computer needs.'}
                    </div>
                    {!step1Done && (
                        <a href={setupFile} download style={S.primaryBtn}>
                            ⬇ Download setup for {isWindows() ? 'Windows' : 'Mac'}
                        </a>
                    )}
                </div>
            </div>

            {/* STEP 2 — waiting for the engine (auto) */}
            <div style={S.step}>
                <span style={{ ...S.badge, ...(step1Done ? S.badgeDone : {}) }}>{step1Done ? '✓' : '2'}</span>
                <div style={S.stepBody}>
                    <div style={S.stepTitle}>Waiting for the engine</div>
                    <div style={S.stepText}>
                        {server === 'checking' && 'Checking your computer…'}
                        {server === 'up' && 'Connected to your local engine ✓'}
                        {server === 'down' && 'Not detected yet — run the setup file above. This checks itself automatically.'}
                        {server === 'unknown' && 'Checking…'}
                    </div>
                    {server === 'down' && (
                        <button style={S.linkBtn} onClick={() => void checkServer()}>Check again now</button>
                    )}
                </div>
            </div>

            {/* STEP 3 — download the model IN-APP */}
            <div style={S.step}>
                <span style={{ ...S.badge, ...(step2Done ? S.badgeDone : {}) }}>{step2Done ? '✓' : '3'}</span>
                <div style={S.stepBody}>
                    <div style={S.stepTitle}>Download the AI model</div>
                    <div style={S.stepText}>
                        {step2Done
                            ? 'Model ready — the Assistant Director now runs locally. 🎬'
                            : 'A one-time download (several GB). Happens right here — you\u2019ll see progress.'}
                    </div>

                    {step1Done && !hasModel && !pulling && (
                        <button style={S.primaryBtn} onClick={() => void downloadModel()}>
                            ⬇ Download the model
                        </button>
                    )}

                    {pulling && (
                        <div style={{ marginTop: 8 }}>
                            <div style={S.progressTrack}>
                                <div style={{ ...S.progressFill, width: `${pct}%` }} />
                            </div>
                            <div style={S.progressMeta}>{pullMsg} {pct > 0 ? `— ${pct}%` : ''}</div>
                        </div>
                    )}

                    {error && <div style={S.error}>⚠ {error}</div>}
                </div>
            </div>

            {step2Done && (
                <div style={S.doneBanner}>All set — close this and talk to your Assistant Director.</div>
            )}
        </div>
    );
}

const S: Record<string, React.CSSProperties> = {
    wrap: { display: 'flex', flexDirection: 'column', gap: 12, padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'color-mix(in srgb, var(--foreground) 4%, transparent)' },
    title: { fontSize: 15, fontWeight: 700 },
    sub: { fontSize: 12, opacity: 0.75, marginTop: -6 },
    step: { display: 'flex', gap: 10, alignItems: 'flex-start' },
    badge: { flexShrink: 0, width: 22, height: 22, borderRadius: 999, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 700, background: 'color-mix(in srgb, var(--foreground) 12%, transparent)', color: 'var(--foreground)' },
    badgeDone: { background: '#46a758', color: '#fff' },
    stepBody: { flex: 1 },
    stepTitle: { fontSize: 13, fontWeight: 600 },
    stepText: { fontSize: 12, opacity: 0.8, marginTop: 2, lineHeight: 1.5 },
    primaryBtn: { display: 'inline-block', marginTop: 8, padding: '7px 12px', borderRadius: 8, border: 'none', background: '#f76b15', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer', textDecoration: 'none' },
    linkBtn: { marginTop: 6, background: 'transparent', border: 'none', color: 'var(--accent, #6ab7ff)', cursor: 'pointer', fontSize: 12, padding: 0, textDecoration: 'underline' },
    progressTrack: { width: '100%', height: 8, borderRadius: 999, background: 'color-mix(in srgb, var(--foreground) 12%, transparent)', overflow: 'hidden' },
    progressFill: { height: '100%', background: '#46a758', transition: 'width 0.3s ease' },
    progressMeta: { fontSize: 11, opacity: 0.7, marginTop: 4 },
    error: { marginTop: 8, fontSize: 12, color: '#e5484d' },
    doneBanner: { marginTop: 4, padding: '8px 10px', borderRadius: 8, background: 'color-mix(in srgb, #46a758 20%, transparent)', fontSize: 12, fontWeight: 600 },
};
