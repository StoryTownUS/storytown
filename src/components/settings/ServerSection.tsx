'use client';

/* Settings → Access → "Run your own server" (Job 48).
   ComfyUI on your own GPU (Local) or a rented one (Cloud GPU). The on/off switch sits next to
   the name; off = folded away. Same storage as before: every change goes through `onChange`
   (SettingsPanel → setProviderConfig + saveProviderConfig) the moment it happens. */

import React, { useCallback, useState } from 'react';
import Fold from '@/components/settings/Fold';
import ComfyUILocalRecipes from '@/components/settings/ComfyUILocalRecipes';
import RentGpuPanel from '@/components/settings/RentGpuPanel';
import { comfyReachableAt } from '@/lib/ai/comfyui-client';
import { isPublicComfyHost } from '@/lib/studio-bridge/comfy-auth';
import { selectComfyMachine, setComfyMachine, type ComfyMachineId, type UserProviderConfig } from '@/lib/providerStore';

export default function ServerSection({ config, onChange }: { config: UserProviderConfig; onChange: (next: UserProviderConfig) => void }) {
    const [probe, setProbe] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
    const [showRecipes, setShowRecipes] = useState(false);
    const active: ComfyMachineId = config.comfyActive ?? 'local';

    const test = useCallback(async () => {
        setProbe('checking');
        // ComfyUI is reached from the BROWSER (tailnet/tunnel) — probe from here, same as renders.
        const target = (config.comfyUrl ?? '').trim();
        const ok = target ? await comfyReachableAt(target, undefined, config.comfyToken) : false;
        setProbe(ok ? 'ok' : 'fail');
    }, [config.comfyUrl, config.comfyToken]);

    const meta = `ComfyUI · ${config.comfyEnabled ? `On · ${active === 'local' ? 'Local' : 'Cloud GPU'}` : 'Off'}`;

    return (
        <Fold
            name="Run your own server"
            meta={meta}
            on={!!config.comfyEnabled}
            onToggle={(next) => onChange({ ...config, comfyEnabled: next })}
            testId="access-server"
        >
            <p>Make pictures and video on your own GPU computer, or a GPU you rent by the hour, with ComfyUI.</p>
            <div className="stw-seg" role="radiogroup" aria-label="Which machine renders">
                {(['local', 'cloud'] as ComfyMachineId[]).map(id => (
                    <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={active === id}
                        className={active === id ? 'on' : undefined}
                        onClick={() => {
                            if (active === id) return;
                            onChange(selectComfyMachine(config, id));
                            setProbe('idle');
                        }}
                    >
                        {id === 'local' ? 'Local' : 'Cloud GPU'}
                    </button>
                ))}
            </div>
            {/* Stage 2 (2026-11-13): rent one from here — fills the Cloud GPU address + token itself on ready. */}
            {active === 'cloud' && <RentGpuPanel config={config} onChange={onChange} />}
            <div className="stw-fld">
                <input
                    type="text"
                    aria-label="Server address"
                    placeholder={active === 'cloud' ? 'http://localhost:8188  (rented GPU through the tunnel)' : 'http://your-machine.your-tailnet.ts.net:8188'}
                    value={config.comfyUrl || ''}
                    onChange={(e) => { onChange(setComfyMachine(config, active, { url: e.target.value })); setProbe('idle'); }}
                />
                <button
                    type="button"
                    className={`stw-btn${probe === 'ok' ? ' ok' : probe === 'fail' ? ' bad' : ''}`}
                    onClick={() => void test()}
                    disabled={probe === 'checking'}
                >
                    {probe === 'checking' ? 'Testing…' : probe === 'ok' ? 'Connected ✓' : probe === 'fail' ? 'Unreachable ✗' : 'Test connection'}
                </button>
            </div>
            {/* Public https address → a token is REQUIRED (t_e4209a44); tailnet/localhost stay optional. */}
            {isPublicComfyHost(config.comfyUrl || '') && (
                <>
                    <div className="stw-fld">
                        <input
                            type="password"
                            aria-label="ComfyUI access token"
                            className={config.comfyToken ? undefined : 'bad'}
                            placeholder="ComfyUI access token (required — this address is public)"
                            value={config.comfyToken || ''}
                            onChange={(e) => onChange(setComfyMachine(config, active, { token: e.target.value }))}
                        />
                    </div>
                    {!config.comfyToken && <p className="stw-err">Public address — add the token or generation will refuse.</p>}
                </>
            )}
            {probe === 'fail' && <p className="stw-err">Couldn&apos;t reach {config.comfyUrl || 'the server'}. Is ComfyUI running, and is this computer on the same network / tunnel?</p>}
            <button type="button" className="stw-link" onClick={() => setShowRecipes(v => !v)}>
                {showRecipes ? 'Hide what my server can run' : 'What can my server run?'}
            </button>
            {showRecipes && (
                <div style={{ marginTop: 10 }}>
                    <ComfyUILocalRecipes comfyUrl={probe === 'ok' ? config.comfyUrl : undefined} comfyToken={config.comfyToken} />
                </div>
            )}
        </Fold>
    );
}
