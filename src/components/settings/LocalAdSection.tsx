'use client';

/* Settings → Access → "Assistant Director on this computer" (Job 48).
   Explanation + the model list (which one fits THIS computer) — the one-click installer is a
   SEPARATE later job. Until then the existing guided setup (LocalAiWizard → Ollama) and the
   address field do the work. Switch next to the name; off = folded away.
   Every change goes through `onChange` (SettingsPanel → setProviderConfig + saveProviderConfig). */

import React, { useCallback, useEffect, useState } from 'react';
import Fold from '@/components/settings/Fold';
import { LocalAiWizard } from '@/components/assistant-director/LocalAiWizard';
import { DEFAULT_LOCAL_MODEL } from '@/lib/assistant-director/local-ai-config';
import type { UserProviderConfig } from '@/lib/providerStore';
import { LOCAL_AD_MODELS, bestFitModel, cleanGpuName, describeComputer, isDedicatedGpu } from '@/lib/settings-ui';

import { StSelect } from '@/components/ui/select';
/** Read what the browser lets us see: memory (capped at 8 by browsers) and the graphics card name. */
function readComputer(): { memoryGb: number | null; gpu: string | null } {
    if (typeof navigator === 'undefined') return { memoryGb: null, gpu: null };
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    let gpu: string | null = null;
    try {
        const gl = document.createElement('canvas').getContext('webgl');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        if (gl && ext) gpu = cleanGpuName(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)));
    } catch { /* the browser hides it — we just don't show it */ }
    return { memoryGb: typeof mem === 'number' && mem > 0 ? mem : null, gpu };
}

export default function LocalAdSection({ config, onChange }: { config: UserProviderConfig; onChange: (next: UserProviderConfig) => void }) {
    const [probe, setProbe] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
    const [installed, setInstalled] = useState<Array<{ name: string; size?: string }>>([]);
    const [showWizard, setShowWizard] = useState(false);
    const [computer, setComputer] = useState<{ memoryGb: number | null; gpu: string | null } | null>(null);
    const baseUrl = config.ollamaBaseUrl || 'http://localhost:11434';

    useEffect(() => { setComputer(readComputer()); }, []);

    const check = useCallback(async (url?: string) => {
        setProbe('checking');
        try {
            const res = await fetch('/api/local-ai/status', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseUrl: url || baseUrl }),
            });
            const data = await res.json();
            if (data.ok) { setInstalled(data.models || []); setProbe('ok'); }
            else { setInstalled([]); setProbe('fail'); }
        } catch (err) {
            console.warn('[Settings] local AD status check failed:', err);
            setProbe('fail');
        }
    }, [baseUrl]);

    const best = bestFitModel(LOCAL_AD_MODELS, computer?.memoryGb ?? null, isDedicatedGpu(computer?.gpu));
    const picked = config.localAiModel || DEFAULT_LOCAL_MODEL;
    const isInstalled = (id: string) => installed.some(m => m.name === id || m.name === `${id}:latest`);

    return (
        <Fold
            name="Assistant Director on this computer"
            meta={`Free · private · ${config.localAiEnabled ? 'On' : 'Off'}`}
            on={!!config.localAiEnabled}
            onToggle={(next) => {
                onChange({ ...config, localAiEnabled: next });
                if (next) void check(config.ollamaBaseUrl);
            }}
            testId="access-local-ad"
        >
            <p>
                Your AD can think on your own computer instead of a paid service. Nothing leaves your machine
                and it costs nothing. It needs a free app (Ollama) and one AD model.
            </p>
            <p style={{ color: 'var(--stw-tx)', marginBottom: 4 }}>
                Your computer: {computer ? describeComputer(computer.memoryGb, computer.gpu) : '…'}
            </p>
            {LOCAL_AD_MODELS.map(m => {
                const on = picked === m.id;
                return (
                    <div key={m.id} className="stw-row" style={{ gridTemplateColumns: '1fr 70px 90px' }} data-testid={`local-ad-model-${m.label}`}>
                        <span title={m.id}>{m.label} — {best?.id === m.id ? 'best fit for you' : m.note}{isInstalled(m.id) ? ' · installed' : ''}</span>
                        <span>{m.sizeGb} GB</span>
                        <span>
                            <button
                                type="button"
                                className={`stw-btn${on ? ' g' : ''}`}
                                aria-pressed={on}
                                onClick={() => onChange({ ...config, localAiModel: m.id })}
                            >
                                {on ? 'Picked' : 'Pick'}
                            </button>
                        </span>
                    </div>
                );
            })}
            <p className="stw-note" style={{ margin: '6px 0 10px' }}>
                One-click install is coming in a later update. For now the guided setup below installs Ollama and the picked model.
            </p>

            {!showWizard ? (
                <button type="button" className="stw-btn g" onClick={() => setShowWizard(true)}>Set up — guided</button>
            ) : (
                <div style={{ marginTop: 6 }}>
                    <LocalAiWizard
                        baseUrl={baseUrl}
                        model={picked}
                        onReady={(m) => { onChange({ ...config, localAiModel: m }); void check(config.ollamaBaseUrl); }}
                    />
                    <button type="button" className="stw-link" style={{ marginTop: 8 }} onClick={() => setShowWizard(false)}>Hide guided setup</button>
                </div>
            )}

            <p className="stw-note" style={{ margin: '12px 0 0' }}>Already have Ollama? Its address:</p>
            <div className="stw-fld">
                <input
                    type="text"
                    aria-label="Ollama address"
                    placeholder="http://localhost:11434"
                    value={config.ollamaBaseUrl || ''}
                    onChange={(e) => { onChange({ ...config, ollamaBaseUrl: e.target.value || undefined }); setProbe('idle'); }}
                />
                <button
                    type="button"
                    className={`stw-btn${probe === 'ok' ? ' ok' : probe === 'fail' ? ' bad' : ''}`}
                    onClick={() => void check(config.ollamaBaseUrl)}
                    disabled={probe === 'checking'}
                >
                    {probe === 'checking' ? 'Checking…' : probe === 'ok' ? 'Running ✓' : probe === 'fail' ? 'Not running ✗' : 'Check'}
                </button>
            </div>
            {probe === 'ok' && installed.length > 0 && (
                <div className="stw-fld">
                    <span className="stw-note">Use</span>
                    <StSelect
                        aria-label="Installed model"
                        value={installed.some(m => m.name === picked) ? picked : ''}
                        onChange={(e) => { if (e.target.value) onChange({ ...config, localAiModel: e.target.value }); }}
                    >
                        <option value="">Pick an installed model…</option>
                        {installed.map(m => <option key={m.name} value={m.name}>{m.name}{m.size ? ` (${m.size})` : ''}</option>)}
                    </StSelect>
                </div>
            )}
            {probe === 'fail' && (
                <p className="stw-err">Couldn&apos;t reach Ollama at {baseUrl}. Start it (run the guided setup, or &quot;ollama serve&quot;) and check again.</p>
            )}
        </Fold>
    );
}
