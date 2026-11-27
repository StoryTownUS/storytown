'use client';
/* Maintenance: clear the OPEN project's media (one-time test cleanup, 2026-10-08).
   Not linked from the app. Shows exactly what will go, deletes only after an explicit click. */
import { useEffect, useState } from 'react';

export default function ClearProjectMediaPage() {
    const [info, setInfo] = useState<{ name: string; bin: number; bible: number; files: number } | null>(null);
    const [state, setState] = useState<'idle' | 'working' | 'done' | 'error'>('idle');
    const [msg, setMsg] = useState('');
    const [loadError, setLoadError] = useState('');

    useEffect(() => {
        let alive = true;
        let tries = 0;
        const load = async () => {
            const { useProjectStore } = await import('@/stores/project-store');
            const p = useProjectStore.getState().project;
            if (!p) {
                // A fresh tab has no project open yet: open the one the app remembers as last used.
                if (tries === 0) {
                    const lastId = (() => { try { return localStorage.getItem('storytown-active-project-id'); } catch { return null; } })();
                    if (!lastId) { if (alive) setLoadError('No project found. Open your project in the app first, then reload this page.'); return; }
                    useProjectStore.getState().loadProjectById(lastId);
                }
                if (++tries > 40) { if (alive) setLoadError('Could not open your last project. Open it in the app first, then reload this page.'); return; }
                setTimeout(load, 250);
                return;
            }
            const { listKeys } = await import('@/lib/media-store');
            const files = (await listKeys()).filter(k => k.includes(`:${p.id}`)).length;
            const bible = p.bibleEntities.filter(e => e.imageUrl || e.media?.imageRef || e.media?.imageVersions?.length).length;
            if (alive) setInfo({ name: p.name, bin: p.binAssets?.length ?? 0, bible, files });
        };
        void load();
        return () => { alive = false; };
    }, [state]);

    const run = async () => {
        setState('working');
        try {
            const { clearProjectMedia } = await import('@/lib/clear-project-media');
            const r = await clearProjectMedia();
            setMsg(`Cleared ${r.binItems} Bin item(s), images on ${r.bibleImages} Bible card(s), ${r.looks} look(s), and their stored files.`);
            setState('done');
        } catch (e) {
            setMsg(e instanceof Error ? e.message : String(e));
            setState('error');
        }
    };

    const box: React.CSSProperties = { maxWidth: 560, margin: '80px auto', padding: 24, background: '#0f131c', border: '1px solid #2a3142', borderRadius: 14, color: '#e8ecf4', fontFamily: 'inherit' };
    return (
        <div style={{ minHeight: '100vh', background: '#06080c' }}>
            <div style={box}>
                <h2 style={{ margin: '0 0 6px' }}>Clear this project&apos;s media</h2>
                {loadError ? <p style={{ color: '#fca5a5' }}>{loadError}</p> : !info ? <p>Opening your last project…</p> : (
                    <>
                        <p style={{ color: '#9aa3b5', margin: '0 0 16px' }}>Project: <b style={{ color: '#e8ecf4' }}>{info.name}</b></p>
                        <ul style={{ lineHeight: 1.8, margin: '0 0 16px' }}>
                            <li>{info.bin} item(s) in the Bin</li>
                            <li>Images on {info.bible} Bible card(s), plus their looks</li>
                            <li>{info.files} stored file(s) on this computer (and their cloud copies)</li>
                        </ul>
                        <p style={{ color: '#f2d692' }}>Your script, Bible text and shot list are NOT touched. Only images, video and audio.</p>
                        <button
                            onClick={run}
                            disabled={state === 'working' || (info.bin === 0 && info.files === 0)}
                            style={{ marginTop: 8, padding: '11px 18px', borderRadius: 10, border: 'none', background: '#dc2626', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                        >
                            {state === 'working' ? 'Clearing…' : 'Delete all media in this project'}
                        </button>
                        {msg && <p style={{ marginTop: 14, color: state === 'error' ? '#fca5a5' : '#86efac' }}>{msg}</p>}
                    </>
                )}
            </div>
        </div>
    );
}
