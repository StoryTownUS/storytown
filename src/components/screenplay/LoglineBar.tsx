/* ═══════════════════════════════════════════════════════════════
   LoglineBar — the story's spine, authored in the Writer's Room.

   Always visible under the tab bar. Empty state nudges the writer to
   set it (foundational). "Generate from screenplay" writes a faithful
   logline from the current script via /api/generate-logline (BYOK).
   Saved to project.logline (mirrors into storyContext for deep-extraction).
   ═══════════════════════════════════════════════════════════════ */

import { offerFromBody, saySwitched } from '@/lib/llm/brain-offer';
import { useState, useEffect, useRef } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useScreenplayStore } from '@/stores/screenplay-store';
import { getProviderConfig } from '@/lib/providerStore';
import { fetchAI } from '@/lib/fetchAI';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { useErrorLogStore } from '@/stores/error-log-store';

// Stable empty list: a fresh [] in a store selector re-renders forever (React getSnapshot warning).
const NO_LINES: never[] = [];

export default function LoglineBar() {
    const logline = useProjectStore((s) => s.project?.logline ?? '');
    const setLogline = useProjectStore((s) => s.setLogline);
    const lines = useScreenplayStore((s) => s.document?.lines ?? NO_LINES);

    const [draft, setDraft] = useState(logline);
    const [editing, setEditing] = useState(false);
    const [generating, setGenerating] = useState(false);
    const inputRef = useRef<HTMLInputElement>(null);

    useEffect(() => { setDraft(logline); }, [logline]);
    useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

    const commit = () => {
        const v = draft.trim();
        if (v !== logline) setLogline(v);
        setEditing(false);
    };

    // Failures go to the error alarm (bell) ONLY — one place, never also printed next to
    // the button (the owner, 2026-10-18: "that's what the bell is for").
    const fail = (message: string, detail?: string) => {
        useErrorLogStore.getState().log(`Logline: ${message}`, detail, 'Writer\u2019s Room');
    };

    const generate = async () => {
        const screenplay = lines.map((l) => l.text).join('\n').trim();
        if (!screenplay) { fail('Write or import a screenplay first.'); return; }
        setGenerating(true);
        try {
            const cfg = getProviderConfig();
            const res = await fetchAI('/api/generate-logline', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    screenplay,
                    openaiKey: cfg.openaiKey,
                    googleKey: cfg.googleKey,
                    anthropicKey: cfg.anthropicKey,
                    openrouterKey: cfg.openrouterKey,
                    ...getLLMKeyBag(), brain: getSelectedBrain(), // H-RT-22: the picked brain + the whole key bag (fal too)
                }),
            });
            const data = await res.json();
            // ai-switch-offer: the AI can't answer → the pop-up ([Use X] re-runs this); the Bell keeps the plain line.
            if (!res.ok) { fail(offerFromBody(data, 'The logline could not be written', () => { void generate(); }) || data?.error || `HTTP ${res.status}`, data?.detail); return; }
            saySwitched(data);
            setDraft(data.logline);
            setLogline(data.logline);
            setEditing(true);
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Generation failed');
        } finally {
            setGenerating(false);
        }
    };

    const hasLogline = !!logline.trim();

    return (
        <div className="logline-bar">
            <span className="logline-bar-label">LOGLINE</span>

            {editing ? (
                <input
                    ref={inputRef}
                    className="logline-bar-input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={(e) => {
                        if (e.key === 'Enter') { e.preventDefault(); commit(); }
                        if (e.key === 'Escape') { setDraft(logline); setEditing(false); }
                    }}
                    placeholder="One sentence: who wants what, and what's in the way…"
                    maxLength={300}
                />
            ) : (
                <button
                    className={`logline-bar-text ${hasLogline ? '' : 'logline-bar-text--empty'}`}
                    onClick={() => setEditing(true)}
                    title="Click to edit"
                >
                    {hasLogline ? logline : 'Set your logline — the spine of the story. Click to write, or generate from your screenplay →'}
                </button>
            )}

            <button
                className="logline-bar-gen"
                onClick={generate}
                disabled={generating}
                title="Write a logline from your screenplay"
            >
                {generating ? '…' : (hasLogline ? 'Regenerate' : 'Generate from script')}
            </button>

        </div>
    );
}
