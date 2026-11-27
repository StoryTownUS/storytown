'use client';

/* ═══════════════════════════════════════════════════════════════
   /connect/openrouter — the PKCE callback (KEY-OR1).

   openrouter.ai sends the user back here with ?code=...&state=....
   Everything happens in THIS browser tab, straight to openrouter.ai —
   the key never touches our server and is never logged (BYOK law).

   Steps: state must match the one this tab started with (else a loud
   error, nothing saved) → exchange the code for a key → save through
   the SAME saveProviderConfig the manual paste uses → run the ONE key
   check (validateKey) and record it, so Settings shows "Working" right
   away → clear the verifier/state stash → send the user back to where
   they started (router.replace — no history entry with ?code on it),
   with a plain result line.
   ═══════════════════════════════════════════════════════════════ */

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { getProviderConfig, saveProviderConfig } from '@/lib/providerStore';
import { validateKey } from '@/lib/studio-bridge/validation';
import { loadKeyChecks, recordKeyCheck } from '@/lib/settings-ui';
import { takeReturnTo } from '@/lib/return-to';
import { finishConnect, clearConnectStash, appendOrConnectReturn } from '@/lib/openrouter-connect';

function OpenRouterConnectInner() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const { user, loading: authLoading } = useAuth();
    const [status, setStatus] = useState('Connecting to OpenRouter…');
    const ran = useRef(false);

    useEffect(() => {
        if (authLoading || ran.current) return;
        ran.current = true;

        (async () => {
            const backTo = takeReturnTo(null) ?? '/bible';

            // Signed out → loud, nothing saved. The key is BYOK; it belongs to an account.
            if (!user) {
                clearConnectStash();
                setStatus('Sign in first, then connect.');
                router.replace(appendOrConnectReturn(backTo, { ok: false, reason: 'Sign in first, then connect.' }));
                return;
            }

            const code = searchParams.get('code');
            const state = searchParams.get('state');
            const result = await finishConnect(code, state);
            clearConnectStash();

            if (!result.ok) {
                setStatus(result.reason);
                router.replace(appendOrConnectReturn(backTo, { ok: false, reason: result.reason }));
                return;
            }

            // Save through the SAME key bag the manual paste uses (BYOK law — one door).
            const cfg = getProviderConfig();
            saveProviderConfig({ ...cfg, openrouterKey: result.key });
            // saveProviderConfig returns nothing and can refuse (signed out) or drop the write
            // (storage full). Read it back: a key that didn't land is a loud failure, never green.
            if (getProviderConfig().openrouterKey !== result.key) {
                const reason = 'The key came back from OpenRouter but could not be saved on this browser.';
                setStatus(reason);
                router.replace(appendOrConnectReturn(backTo, { ok: false, reason }));
                return;
            }

            // Run the ONE honest key check (openrouter-llm.ts validateKey) and record it,
            // so Settings shows "Working" the moment the user opens it — never a guess.
            const check = await validateKey('openrouter-llm', result.key);
            recordKeyCheck(loadKeyChecks(), 'openrouterKey', result.key, check.ok, check.ok ? undefined : check.reason);

            if (check.ok) {
                setStatus('OpenRouter connected · key checked.');
                router.replace(appendOrConnectReturn(backTo, { ok: true }));
            } else {
                const reason = check.reason || 'the provider said no';
                setStatus(`Connected, but the key check failed — ${reason}`);
                router.replace(appendOrConnectReturn(backTo, { ok: false, reason: `Connected, but the key check failed — ${reason}` }));
            }
        })();
    }, [authLoading, user, searchParams, router]);

    return (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', color: 'var(--stw-tx, #ccc)', background: 'var(--stw-bg, #111)' }}>
            <p>{status}</p>
        </div>
    );
}

export default function OpenRouterConnectPage() {
    return (
        <Suspense fallback={null}>
            <OpenRouterConnectInner />
        </Suspense>
    );
}
