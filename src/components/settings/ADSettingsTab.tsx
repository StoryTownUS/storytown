'use client';

/* Settings → Assistant Director — the director's personal AD.
   Name (default "AD"), how it presents, personality (typed or from a file),
   Show thinking, Listening (speech → text) and Speaking (text → speech).
   Every option stays visible; one that needs a key says which key. */

import React, { useCallback, useRef, useState } from 'react';
import { useADSettingsStore, AD_NOTES_MAX, OPENAI_VOICES, type ADPresentation } from '@/stores/ad-settings-store';
import { AD_PERSONA_PRESETS, directingStyleLabel, presetIdOfNotes } from '@/lib/assistant-director/ad-persona-presets';
import { personaLocked, switchADPersonality, usePersonaAccountStore } from '@/lib/assistant-director/ad-persona-switch';
import { usePersonaAccountSync } from '@/lib/assistant-director/use-persona-account';
import { showSwitchOutcome } from '@/components/assistant-director/ADPersonaMenu';
import { getProviderConfig } from '@/lib/providerStore';
import { getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { speak, stopSpeaking } from '@/components/assistant-director/ad-speak';
import { useToastStore } from '@/stores/toast-store';
import Fold from '@/components/settings/Fold';
import ADMemorySection from '@/components/settings/ADMemorySection';

import { StSelect } from '@/components/ui/select';
const desc: React.CSSProperties = { marginTop: 0, marginBottom: 12, fontSize: 12.5, color: 'var(--muted-foreground, #8b909a)' };
const field: React.CSSProperties = {
    width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 6,
    border: '1px solid var(--border)', background: 'transparent', color: 'var(--foreground)', fontSize: 13,
};
const needsKey: React.CSSProperties = { fontSize: 11.5, color: 'var(--muted-foreground, #8b909a)', marginLeft: 6 };

function Choice<T extends string>({ value, options, onChange }: {
    value: T; options: { value: T; label: string; hint?: string }[]; onChange: (v: T) => void;
}) {
    return (
        <div className="settings-theme-btns" role="radiogroup" style={{ flexWrap: 'wrap' }}>
            {options.map((o) => (
                <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={o.value === value}
                    className={`settings-theme-btn ${o.value === value ? 'active' : ''}`}
                    onClick={() => onChange(o.value)}
                    title={o.hint}
                >
                    {o.label}
                </button>
            ))}
        </div>
    );
}

export default function ADSettingsTab() {
    const s = useADSettingsStore();
    const cfg = getProviderConfig();
    const hasOpenAI = !!cfg.openaiKey;
    const hasEleven = !!cfg.elevenlabsKey;
    const hasVoice = hasOpenAI || hasEleven || !!cfg.minimaxKey;
    // Which engine answers read-aloud: the bridge puts ElevenLabs first when present.
    const voiceEngine = hasEleven ? 'ElevenLabs' : hasOpenAI ? 'OpenAI' : cfg.minimaxKey ? 'MiniMax' : null;

    const fileRef = useRef<HTMLInputElement>(null);
    const [previewing, setPreviewing] = useState(false);

    const loadFile = useCallback(async (file?: File | null) => {
        if (!file) return;
        if (!/\.(txt|md)$/i.test(file.name)) {
            useToastStore.getState().showToast('A personality file is a plain .txt or .md file.', 'error');
            return;
        }
        const text = await file.text();
        if (text.length > AD_NOTES_MAX) {
            useToastStore.getState().showToast(`That file is long — I kept the first ${AD_NOTES_MAX.toLocaleString()} characters.`, 'warning');
        }
        s.setPersonalityNotes(text, file.name);
    }, [s]);

    const preview = useCallback(async () => {
        setPreviewing(true);
        try {
            await speak(`Hi, I'm ${s.name.trim() || 'your AD'}. Ready when you are — what are we shooting?`, s.voiceId);
        } catch (e) {
            useToastStore.getState().showToast(e instanceof Error ? e.message : 'Preview failed.', 'error');
        } finally {
            setPreviewing(false);
        }
    }, [s.name, s.voiceId]);

    const suggested = OPENAI_VOICES.filter((v) => s.presentation === 'unspecified' || v.presents === s.presentation || v.presents === 'unspecified');
    const others = OPENAI_VOICES.filter((v) => !suggested.includes(v));

    // Which preset (if any) matches the CURRENT notes exactly — lets the picker
    // show which one is active, and tell a custom/edited persona apart from a preset.
    // AD-P1: the SAME rule as activeCharacterId (presetIdOfNotes: new or pre-2026-11-06 text), never a second copy.
    const activePresetId = presetIdOfNotes(s.personalityNotes) ?? null;

    // Picking a persona sets the whole character at once (Alejandro, 2026-10-17):
    // personality, name, how they present, their voice, and (t_6e479fe5) their directing
    // style — through the SAME setter the shot list's "Directing:" pick uses. All stay
    // editable after. One function (switchADPersonality → applyADPersonaPreset), so the Settings pick and any
    // other caller can never drift apart.
    const applyPreset = useCallback((presetId: string) => {
        // AD-P2: the SAME switch as the AD header picker and the AD's switchPersonality tool — the plan rule
        // (Free = one personality, picked once) lives inside it, so this door cannot skip it.
        void switchADPersonality(presetId).then(showSwitchOutcome);
    }, []);
    usePersonaAccountSync();
    useADSettingsStore((st) => st.personalityNotes);
    usePersonaAccountStore((st) => st.account);
    const activePreset = AD_PERSONA_PRESETS.find((p) => p.id === activePresetId) ?? null;

    // Job 48: same pattern as Access — a thin overview line first, then sections that expand.
    const listeningLabel = s.listening === 'browser' ? 'Browser dictation' : 'Whisper';
    const speakingLabel = s.speaking === 'off' ? 'Off' : `Reads aloud${voiceEngine ? ` · ${voiceEngine}` : ' · needs a voice key'}`;

    return (
        <div data-testid="ad-settings">
            <div className="stw-ov">
                <span><span className="stw-dot" /><strong>{s.name || 'AD'}</strong> · {activePreset ? activePreset.label : s.personalityNotes.trim() ? 'your own personality' : 'no personality picked'}</span>
                <span>Thinking {s.showThinking ? 'shown' : 'hidden'}</span>
                <span>Focus {s.focusMode ? 'on' : 'off'}</span>
                <span>Listening: {listeningLabel}</span>
                <span>Speaking: {s.speaking === 'off' ? 'Off' : 'On'}</span>
            </div>

            {/* ── Name & personality ── */}
            <Fold name="Name & personality" meta={activePreset ? `${s.name || 'AD'} · ${activePreset.label}` : (s.name || 'AD')}>
                <p style={desc}>
                    Your AD always talks like a film crew member. Pick one of ours or make your own.
                    Saved in this browser, for every project.
                </p>

                <label className="settings-label">Your AD</label>
                <p style={{ ...desc, marginBottom: 6 }}>
                    Each one has their own way of working — what they ask first, how they talk, how fast they move.
                    Picking one sets their name, how they present and their voice. You can change any of it below.
                </p>
                <div role="radiogroup" aria-label="Your AD" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 16 }}>
                    {AD_PERSONA_PRESETS.map((p) => {
                        const on = activePresetId === p.id;
                        return (
                            <button
                                key={p.id}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                onClick={() => applyPreset(p.id)}
                                style={{
                                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4,
                                    textAlign: 'left', padding: '12px', borderRadius: 8, cursor: 'pointer',
                                    border: on ? '1px solid var(--accent, #f97316)' : '1px solid var(--border)',
                                    background: on ? 'color-mix(in srgb, var(--accent, #f97316) 12%, transparent)' : 'transparent',
                                }}
                            >
                                <span style={{ fontSize: 14, fontWeight: 600, color: on ? 'var(--accent, #f97316)' : 'var(--foreground)' }}>
                                    {p.label}
                                    {personaLocked(p.id) && (
                                        <span data-testid="persona-pro" title="Switching AD personalities is part of Pro" style={{
                                            fontSize: 10, fontWeight: 600, marginLeft: 6, padding: '0 5px', borderRadius: 4,
                                            border: '1px solid var(--border)', color: 'var(--muted-foreground, #8b909a)', verticalAlign: 'middle',
                                        }}>Pro</span>
                                    )}
                                </span>
                                <span style={{ fontSize: 11.5, color: 'var(--muted-foreground, #8b909a)', lineHeight: 1.4 }}>{p.tagline}</span>
                                <span style={{ fontSize: 11, color: 'var(--muted-foreground, #8b909a)', marginTop: 2 }}>
                                    {p.presentation === 'woman' ? 'A woman' : 'A man'} · voice {OPENAI_VOICES.find((v) => v.id === p.openaiVoice)?.label.split(' —')[0] ?? p.openaiVoice}
                                </span>
                            </button>
                        );
                    })}
                </div>
                {activePreset && (
                    <p style={{ ...desc, marginTop: -8 }}>{activePreset.label} directs: {directingStyleLabel(activePreset.directingStyle)}</p>
                )}
                {!activePresetId && s.personalityNotes.trim() && (
                    <p style={{ ...desc, marginTop: -8 }}>Using your own personality.</p>
                )}

                <label className="settings-label" htmlFor="ad-name">Name</label>
                <input id="ad-name" className="settings-input" style={field} value={s.name} maxLength={40}
                    onChange={(e) => s.setName(e.target.value)} onBlur={() => { if (!s.name.trim()) s.setName('AD'); }} placeholder="AD" />

                <div style={{ marginTop: 14 }}>
                    <label className="settings-label">Presents as</label>
                    <Choice<ADPresentation>
                        value={s.presentation}
                        onChange={s.setPresentation}
                        options={[
                            { value: 'unspecified', label: 'Not specified' },
                            { value: 'woman', label: 'A woman' },
                            { value: 'man', label: 'A man' },
                        ]}
                    />
                </div>

                <div style={{ marginTop: 14 }}>
                    <label className="settings-label" htmlFor="ad-notes">Personality</label>
                    <p style={{ ...desc, marginBottom: 6 }}>
                        Filled in by the AD you picked — edit it freely, or write your own from scratch.
                    </p>
                    <textarea id="ad-notes" style={{ ...field, minHeight: 110, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
                        value={s.personalityNotes} maxLength={AD_NOTES_MAX}
                        onChange={(e) => s.setPersonalityNotes(e.target.value, null)}
                        placeholder="How should your AD talk and behave?" />
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 12 }}>
                        <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()}>Load a personality file…</button>
                        <input ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" hidden
                            onChange={(e) => { void loadFile(e.target.files?.[0]); e.target.value = ''; }} />
                        {s.personalityFileName && <span style={needsKey}>From {s.personalityFileName}</span>}
                        <span style={{ marginLeft: 'auto', color: 'var(--muted-foreground)' }}>
                            {s.personalityNotes.length.toLocaleString()} / {AD_NOTES_MAX.toLocaleString()}
                        </span>
                    </div>
                </div>
            </Fold>

            {/* ── Show thinking ── switch next to the name; open = what it does */}
            <Fold name="Show thinking" on={s.showThinking} onToggle={s.setShowThinking} meta={s.showThinking ? 'On' : 'Off'}>
                <p>
                    Show what the AD is doing while it works — &quot;Thinking… 4s&quot;, &quot;Read the script · 3 pages&quot;.
                    Click a line to see the detail. Off by default — work steps clutter the chat.
                </p>
            </Fold>

            {/* ── Project budget lives in Settings → Usage now (Alejandro,
                   2026-10-24) — money lives ONLY there. The AD's own
                   setProjectBudget/readProjectBudget tools drive the SAME
                   store, so the AD still sets and reads the cap. ── */}

            {/* ── Focus ── */}
            <Fold name="Focus" on={s.focusMode} onToggle={s.setFocusMode} meta={s.focusMode ? 'On' : 'Off'}>
                <p>Dim the page behind the AD while you talk, so the conversation stays clear. The eye icon in the AD switches it too.</p>
            </Fold>

            {/* ── H-RT-16 (owner 2026-11-13): the automatic continuity check is a paid AI call — off unless turned on here ── */}
            <Fold name="Automatic continuity checks" on={s.autoContinuity} onToggle={s.setAutoContinuity} meta={s.autoContinuity ? 'On' : 'Off'} testId="ad-auto-continuity">
                <p>
                    After each Story Bible or storyboard picture, the AD looks at it against the Story Bible and says what
                    won&apos;t cut together. Each look is a paid AI call on your own key, on the brain you picked
                    ({getSelectedBrain() ?? 'Auto'}), and is listed in Settings → Usage as &quot;Continuity check&quot;.
                    Off: nothing runs unless you ask the AD to check.
                </p>
            </Fold>

            {/* ── Listening ── */}
            <Fold name="Listening" meta={`${listeningLabel} · speech → text, for the mic button`}>
                <Choice
                    value={s.listening}
                    onChange={s.setListening}
                    options={[
                        { value: 'browser', label: 'Browser dictation', hint: 'Free. Works in Chrome and Edge.' },
                        { value: 'whisper', label: 'Whisper', hint: 'Works in any browser. Uses your OpenAI key.' },
                    ]}
                />
                <p style={{ ...desc, marginTop: 8 }}>
                    {s.listening === 'browser'
                        ? 'Free, built into Chrome and Edge. Words appear as you talk.'
                        : 'OpenAI Whisper — more accurate, any browser. Words appear when you stop recording.'}
                    {s.listening === 'whisper' && !hasOpenAI && <span style={needsKey}>Needs an OpenAI key.</span>}
                </p>
                <p style={{ ...desc, marginTop: -4 }}>Coming later: Whisper on your own render box, free.</p>
            </Fold>

            {/* ── Speaking ── */}
            <Fold name="Speaking" meta={`${speakingLabel} · the AD reads replies aloud`}>
                <Choice
                    value={s.speaking}
                    onChange={(v) => { s.setSpeaking(v); if (v === 'off') stopSpeaking(); }}
                    options={[
                        { value: 'off', label: 'Off' },
                        { value: 'on', label: 'Read replies aloud' },
                    ]}
                />
                {!hasVoice && <p style={{ ...desc, marginTop: 8 }}>Needs a voice key — OpenAI, ElevenLabs or MiniMax (Settings → Access).</p>}
                {hasVoice && (
                    <div style={{ marginTop: 12 }}>
                        <p style={{ ...desc, marginBottom: 6 }}>Voice engine: <strong>{voiceEngine}</strong> (from your keys).</p>
                        {voiceEngine === 'OpenAI' ? (
                            <StSelect style={{ width: '100%' }} value={s.voiceId} onChange={(e) => s.setVoiceId(e.target.value)}>
                                <option value="">Default (Nova)</option>
                                {suggested.length > 0 && (
                                    <optgroup label={s.presentation === 'unspecified' ? 'Voices' : 'Suggested'}>
                                        {suggested.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                                    </optgroup>
                                )}
                                {others.length > 0 && (
                                    <optgroup label="Other voices">
                                        {others.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
                                    </optgroup>
                                )}
                            </StSelect>
                        ) : (
                            <input style={field} value={s.voiceId} onChange={(e) => s.setVoiceId(e.target.value.trim())}
                                placeholder={voiceEngine === 'ElevenLabs' ? 'ElevenLabs voice ID — blank for the default voice' : 'Voice ID — blank for the default voice'} />
                        )}
                        <button type="button" className="btn btn-secondary" style={{ marginTop: 8 }} onClick={() => void preview()} disabled={previewing}>
                            {previewing ? 'Playing…' : '▶ Preview voice'}
                        </button>
                    </div>
                )}
            </Fold>

            {/* AD-M2b: what the AD keeps between sessions (all actions through ad-notebooks.ts) */}
            <Fold name="Memory" meta="Director sheet · production book · the AD's own notes" testId="ad-memory">
                <ADMemorySection />
            </Fold>
        </div>
    );
}
