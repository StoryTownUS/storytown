'use client';

/* ═══════════════════════════════════════════════════════════════
   Open Thought — Panel Content
   
   Messages + input bar with inline actions.
   Actions: attach file, assets lens, history, mic, send.
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import { useOpenThoughtStore, useActiveSession } from '@/stores/open-thought-store';
import { useProjectStore } from '@/stores/project-store';
import { MarkdownContent } from '@/components/open-thought/MarkdownContent';
import type { OpenThoughtMessage, CommitTargetType, CommitEntry } from '@/lib/open-thought-types';
import { getStoredLanguage } from '@/lib/language-store';
import { useI18n } from '@/lib/i18n';
import { recordUsageEvent } from '@/lib/usageStore';
import { getAuthHeaders } from '@/lib/getAuthHeaders';

import { StSelect } from '@/components/ui/select';
/* ─── Icons (14px inline) ─── */

function SendIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="22" y1="2" x2="11" y2="13" />
            <polygon points="22 2 15 22 11 13 2 9 22 2" />
        </svg>
    );
}

function MicSmallIcon() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="19" x2="12" y2="22" />
        </svg>
    );
}

function StopIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <rect x="4" y="4" width="16" height="16" rx="2" />
        </svg>
    );
}

function AttachIcon() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
        </svg>
    );
}

function VideoIcon() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="23 7 16 12 23 17 23 7" />
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
        </svg>
    );
}

function AssetsIcon() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <polyline points="21 15 16 10 5 21" />
        </svg>
    );
}

function HistoryIcon() {
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
        </svg>
    );
}

function CloseSmallIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
    );
}

function ThinkingIcon() {
    return (
        <svg className="ot-empty-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10" />
            <path d="M8 14s1.5 2 4 2 4-2 4-2" />
            <line x1="9" y1="9" x2="9.01" y2="9" />
            <line x1="15" y1="9" x2="15.01" y2="9" />
        </svg>
    );
}

/* ─── TTS via OpenAI (natural voice) ─── */

let currentAudio: HTMLAudioElement | null = null;

async function speakText(text: string) {
    if (typeof window === 'undefined') return;

    // Stop any ongoing playback
    if (currentAudio) {
        currentAudio.pause();
        currentAudio = null;
    }

    try {
        const { getProviderConfig } = await import('@/lib/providerStore');
        const openaiKey = getProviderConfig().openaiKey;
        const response = await fetch('/api/tts', {
            method: 'POST',
            headers: await getAuthHeaders(),
            body: JSON.stringify({ text: text.slice(0, 4096), voice: 'nova', openaiKey }),
        });

        if (!response.ok) return;

        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudio = audio;
        audio.onended = () => {
            URL.revokeObjectURL(url);
            currentAudio = null;
        };
        audio.play();
    } catch (err) {
        console.warn('[open-thought] TTS error:', err);
    }
}

function stopSpeaking() {
    if (currentAudio) {
        currentAudio.pause();
        currentAudio.currentTime = 0;
        currentAudio = null;
    }
}
/* ─── Voice Config ─── */

const OT_VOICES = [
    { id: 'nova',    label: 'Nova',    desc: 'Warm, conversational' },
    { id: 'alloy',   label: 'Alloy',   desc: 'Neutral, balanced' },
    { id: 'echo',    label: 'Echo',    desc: 'Deep, resonant' },
    { id: 'fable',   label: 'Fable',   desc: 'British, expressive' },
    { id: 'onyx',    label: 'Onyx',    desc: 'Deep, authoritative' },
    { id: 'shimmer', label: 'Shimmer', desc: 'Clear, bright' },
] as const;

type OTVoiceId = typeof OT_VOICES[number]['id'];

function AudioPlayer({ text, voice, openaiKey }: { text: string; voice: OTVoiceId; openaiKey?: string }) {
    const [state, setState] = React.useState<'idle' | 'loading' | 'playing' | 'paused'>('idle');
    const [progress, setProgress] = React.useState(0);
    const [duration, setDuration] = React.useState(0);
    const audioRef = React.useRef<HTMLAudioElement | null>(null);
    const blobUrlRef = React.useRef<string | null>(null);

    // Fetch TTS audio — stream for instant playback
    const ensureAudio = React.useCallback(async () => {
        if (audioRef.current) return audioRef.current;

        setState('loading');
        try {
            const response = await fetch('/api/tts', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ text: text.slice(0, 4096), voice, openaiKey }),
            });
            if (!response.ok) { setState('idle'); return null; }

            // Try streaming via MediaSource for instant playback
            if (typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported('audio/mpeg')) {
                const mediaSource = new MediaSource();
                const url = URL.createObjectURL(mediaSource);
                blobUrlRef.current = url;
                const audio = new Audio(url);
                audioRef.current = audio;

                audio.onloadedmetadata = () => {
                    if (isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
                };
                audio.ondurationchange = () => {
                    if (isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
                };
                audio.ontimeupdate = () => {
                    if (audio.duration && isFinite(audio.duration)) {
                        setProgress(audio.currentTime / audio.duration);
                    }
                };
                audio.onended = () => { setState('paused'); setProgress(1); };

                mediaSource.addEventListener('sourceopen', async () => {
                    const sourceBuffer = mediaSource.addSourceBuffer('audio/mpeg');
                    const reader = response.body?.getReader();
                    if (!reader) return;

                    const pump = async () => {
                        while (true) {
                            const { done, value } = await reader.read();
                            if (done) {
                                if (mediaSource.readyState === 'open') {
                                    mediaSource.endOfStream();
                                }
                                break;
                            }
                            // Wait for previous append to finish
                            if (sourceBuffer.updating) {
                                await new Promise<void>(r => sourceBuffer.addEventListener('updateend', () => r(), { once: true }));
                            }
                            sourceBuffer.appendBuffer(value);
                            await new Promise<void>(r => sourceBuffer.addEventListener('updateend', () => r(), { once: true }));
                        }
                    };
                    pump().catch(console.warn);
                }, { once: true });

                return audio;
            }

            // Fallback: full blob download (Safari, older browsers)
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            blobUrlRef.current = url;
            const audio = new Audio(url);
            audioRef.current = audio;

            audio.onloadedmetadata = () => {
                if (isFinite(audio.duration) && audio.duration > 0) setDuration(audio.duration);
            };
            audio.ontimeupdate = () => {
                if (audio.duration) setProgress(audio.currentTime / audio.duration);
            };
            audio.onended = () => { setState('paused'); setProgress(1); };

            return audio;
        } catch {
            setState('idle');
            return null;
        }
    }, [text, voice, openaiKey]);

    const handlePlayPause = React.useCallback(async () => {
        // Stop any other audio playing in Open Thought
        stopSpeaking();

        if (state === 'playing') {
            audioRef.current?.pause();
            setState('paused');
            return;
        }

        const audio = await ensureAudio();
        if (!audio) return;

        if (progress >= 1) {
            audio.currentTime = 0;
            setProgress(0);
        }

        currentAudio = audio;
        audio.play();
        setState('playing');
    }, [state, progress, ensureAudio]);

    const handleSeek = React.useCallback((e: React.MouseEvent<HTMLDivElement>) => {
        const audio = audioRef.current;
        if (!audio || !audio.duration) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        audio.currentTime = pct * audio.duration;
        setProgress(pct);
    }, []);

    // Cleanup
    React.useEffect(() => {
        return () => {
            if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
            audioRef.current?.pause();
        };
    }, []);

    const formatTime = (s: number) => {
        if (!isFinite(s) || isNaN(s)) return '0:00';
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, '0')}`;
    };

    return (
        <div className="ot-audio-player">
            <button
                className={`ot-audio-play-btn ${state === 'playing' ? 'ot-audio-play-btn--playing' : ''}`}
                onClick={handlePlayPause}
                title={state === 'playing' ? 'Pause' : 'Play'}
            >
                {state === 'loading' ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="ot-audio-spinner">
                        <circle cx="12" cy="12" r="10" strokeDasharray="60" strokeDashoffset="20" />
                    </svg>
                ) : state === 'playing' ? (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <rect x="6" y="4" width="4" height="16" rx="1" />
                        <rect x="14" y="4" width="4" height="16" rx="1" />
                    </svg>
                ) : (
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                        <polygon points="5 3 19 12 5 21 5 3" />
                    </svg>
                )}
            </button>

            <div className="ot-audio-track" onClick={handleSeek}>
                <div className="ot-audio-progress" style={{ width: `${progress * 100}%` }} />
            </div>

            {duration > 0 && (
                <span className="ot-audio-time">
                    {formatTime(progress * duration)}
                </span>
            )}
        </div>
    );
}

/* ─── Character Text Parser ─── */

const PSYCH_KEYWORDS = /\b(fear|stance|truth|motivation|contradiction|dependency|privately|internally|psycholog|emotion|wants|needs|believes|afraid|driven|obsess|conflict|desire|flaw|wound|secret|guilt|shame|proud|insecur|vulnerab)\b/i;
const AGE_PATTERN = /\b(?:in\s+(?:his|her|their)\s+)?(\d{2}s?|teens?|twenties|thirties|forties|fifties|sixties|seventies|eighties)\b/i;
const HAIR_PATTERN = /\b(hair|bald|brunette|blonde|redhead|curly|straight|braided|shaved|ponytail|afro)\b/i;
const CLOTHING_PATTERN = /\b(wear(?:s|ing)?|dressed|suit|jacket|shirt|pants|dress|uniform|jeans|coat|apron|sneakers|boots|leather)\b/i;

interface ParsedCharacter {
    name: string;
    appearance: { raceOrSpecies: string; gender: string; hair: string; clothing: string; age: string; distinguishing: string };
    personality: string;
    psychological: string;
}

function parseCharacterText(raw: string): ParsedCharacter {
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return { name: raw.trim(), appearance: { raceOrSpecies: '', gender: 'Unspecified', hair: '', clothing: '', age: '', distinguishing: '' }, personality: '', psychological: '' };

    // First line = name (strip markdown bold/heading)
    const name = lines[0].replace(/^\*\*|\*\*$/g, '').replace(/^#{1,4}\s+/, '').trim();
    const rest = lines.slice(1);

    if (rest.length === 0) {
        return { name, appearance: { raceOrSpecies: '', gender: 'Unspecified', hair: '', clothing: '', age: '', distinguishing: '' }, personality: '', psychological: '' };
    }

    const physicalLines: string[] = [];
    const psychLines: string[] = [];

    for (const line of rest) {
        if (PSYCH_KEYWORDS.test(line)) {
            psychLines.push(line);
        } else {
            physicalLines.push(line);
        }
    }

    // Extract structured appearance from physical lines
    const physicalText = physicalLines.join(' ');
    let age = '';
    const ageMatch = physicalText.match(AGE_PATTERN);
    if (ageMatch) age = ageMatch[0];

    let hair = '';
    const hairSentences = physicalLines.filter(l => HAIR_PATTERN.test(l));
    if (hairSentences.length > 0) {
        const match = hairSentences[0].match(/[^.]*\bhair\b[^.]*/i) || hairSentences;
        hair = (typeof match === 'string' ? match : match[0]).trim();
    }

    let clothing = '';
    const clothSentences = physicalLines.filter(l => CLOTHING_PATTERN.test(l));
    if (clothSentences.length > 0) {
        clothing = clothSentences[0].trim().slice(0, 120);
    }

    // Everything else in physical = distinguishing / general description
    const distinguishing = physicalLines
        .filter(l => !hairSentences.includes(l) && !clothSentences.includes(l))
        .join('. ')
        .slice(0, 200);

    // Personality = first physical line (usually the summary sentence)
    const personality = physicalLines[0]?.slice(0, 120) || '';

    return {
        name,
        appearance: { raceOrSpecies: '', gender: 'Unspecified', hair, clothing, age, distinguishing },
        personality,
        psychological: psychLines.join('\n'),
    };
}

/* ─── Location Text Parser ─── */

const ENV_INTERIOR = /\b(interior|indoor|inside|room|office|kitchen|apartment|studio|hallway|lobby|bathroom|bedroom|living room|closet)\b/i;
const ENV_EXTERIOR = /\b(exterior|outdoor|outside|street|park|bridge|rooftop|garden|highway|alley|beach|forest|mountain|field|parking lot)\b/i;
const TOD_PATTERN = /\b(dawn|morning|noon|afternoon|dusk|evening|night|golden hour|sunrise|sunset|overcast|midnight|twilight)\b/i;

interface ParsedLocation {
    name: string;
    environment: 'interior' | 'exterior' | 'mixed';
    timeOfDay: string;
    keyFeatures: string[];
}

function parseLocationText(raw: string): ParsedLocation {
    const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length === 0) return { name: raw.trim(), environment: 'interior', timeOfDay: '', keyFeatures: [] };

    // First line = name (strip markdown)
    const name = lines[0].replace(/^\*\*|\*\*$/g, '').replace(/^#{1,4}\s+/, '').trim();
    const rest = lines.slice(1);
    const allText = rest.join(' ');

    // Detect environment
    const hasInt = ENV_INTERIOR.test(allText) || ENV_INTERIOR.test(name);
    const hasExt = ENV_EXTERIOR.test(allText) || ENV_EXTERIOR.test(name);
    const environment: 'interior' | 'exterior' | 'mixed' = hasInt && hasExt ? 'mixed' : hasExt ? 'exterior' : 'interior';

    // Extract time of day
    const todMatch = allText.match(TOD_PATTERN) || name.match(TOD_PATTERN);
    const timeOfDay = todMatch ? todMatch[0].toLowerCase() : '';

    // Key features = remaining lines as individual features
    const keyFeatures = rest
        .map(l => l.replace(/^\*\*|\*\*$/g, '').replace(/^[-•]\s*/, '').trim())
        .filter(Boolean);

    return { name, environment, timeOfDay, keyFeatures };
}

/* ─── Content Splitting Logic ─── */

/** Split content into individual beats: bullets first, then paragraphs */
function splitIntoBeats(content: string): string[] {
    // Strip markdown formatting for clean beats
    const clean = content
        .replace(/\*\*(.*?)\*\*/g, '$1')  // bold
        .replace(/\*(.*?)\*/g, '$1')      // italic
        .replace(/#{1,4}\s+/g, '')        // headings
        .trim();

    // Check for bullet/numbered lists first
    const bulletLines = clean.split('\n').filter(l =>
        /^\s*[-•*]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)
    );
    if (bulletLines.length >= 2) {
        return bulletLines.map(l =>
            l.replace(/^\s*[-•*]\s+/, '').replace(/^\s*\d+[.)]\s+/, '').trim()
        ).filter(Boolean);
    }

    // Fall back to paragraph splitting
    const paragraphs = clean.split(/\n\n+/).map(p => p.trim()).filter(Boolean);
    return paragraphs.length > 0 ? paragraphs : [clean];
}

/** Auto-chunk treatment into sections (~300 chars each for readability) */
function chunkTreatment(content: string): string[] {
    const paragraphs = content.split(/\n\n+/).map(p => p.trim()).filter(Boolean);
    if (paragraphs.length <= 1) return [content.trim()];

    // Group paragraphs into ~300 char sections
    const sections: string[] = [];
    let current = '';
    for (const p of paragraphs) {
        if (current.length + p.length > 400 && current.length > 0) {
            sections.push(current.trim());
            current = p;
        } else {
            current += (current ? '\n\n' : '') + p;
        }
    }
    if (current.trim()) sections.push(current.trim());
    return sections;
}

/* ─── Commit Menu (⋯ → "Turn into Beats" / "Expand into Treatment") ─── */

function CommitMenu({ content, messageId }: { content: string; messageId: string }) {
    const [open, setOpen] = React.useState(false);
    const [autoCommitState, setAutoCommitState] = React.useState<'idle' | 'loading' | 'preview'>('idle');
    const [classifiedSections, setClassifiedSections] = React.useState<Array<{ text: string; type: CommitTargetType }>>([]);
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    const menuRef = React.useRef<HTMLDivElement>(null);
    const [menuPos, setMenuPos] = React.useState<{ top: number; right: number } | null>(null);
    const addCommit = useOpenThoughtStore((s) => s.addCommitToMessage);

    // Position menu above trigger when opening
    React.useEffect(() => {
        if (!open || !triggerRef.current) return;
        const rect = triggerRef.current.getBoundingClientRect();
        setMenuPos({
            top: rect.top - 6,
            right: window.innerWidth - rect.right,
        });
    }, [open]);

    // Close on outside click
    React.useEffect(() => {
        if (!open) return;
        const handler = (e: MouseEvent) => {
            if (
                menuRef.current && !menuRef.current.contains(e.target as Node) &&
                triggerRef.current && !triggerRef.current.contains(e.target as Node)
            ) {
                setOpen(false);
                setAutoCommitState('idle');
            }
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [open]);

    const handleManualCommit = React.useCallback(async (target: 'beats' | 'single-beat' | 'treatment') => {
        const { useStoryStore } = await import('@/stores/story-store');
        const { useToastStore } = await import('@/stores/toast-store');

        // Auto-init story document if none exists (conceptId 0 = ScreenplayEditor default)
        let store = useStoryStore.getState();
        if (!store.document) {
            store.loadForConcept(0);
            store = useStoryStore.getState();
        }

        // Helper: emit decision event for commits
        const emitCommitEvent = async (eventType: 'beat_commit' | 'treatment_commit', text: string) => {
            try {
                const { useDecisionStore } = await import('@/stores/decision-store');
                const { useProjectStore } = await import('@/stores/project-store');
                const projectId = useProjectStore.getState().project?.id;
                if (projectId) {
                    useDecisionStore.getState().emitEvent({
                        eventType,
                        projectId,
                        userResponseType: 'accept',
                        intent: { source: 'open_thought', text },
                        context: { phase: 'write', pageContext: 'open_thought' },
                    });
                }
            } catch { /* non-critical */ }
        };

        if (target === 'beats') {
            const beats = splitIntoBeats(content);
            beats.forEach(b => {
                store.addBeat(b);
                addCommit(messageId, { text: b, type: 'beat' });
            });
            emitCommitEvent('beat_commit', `${beats.length} beats`);
            useToastStore.getState().showToast(`${beats.length} beat${beats.length > 1 ? 's' : ''} added`, 'success');
        } else if (target === 'single-beat') {
            const clean = content.replace(/#{1,4}\s+/g, '').trim();
            store.addBeat(clean);
            addCommit(messageId, { text: clean, type: 'beat' });
            emitCommitEvent('beat_commit', clean);
            useToastStore.getState().showToast('Beat added', 'success');
        } else if (target === 'treatment') {
            const sections = chunkTreatment(content);
            sections.forEach(s => {
                store.addTreatmentSection(s);
                addCommit(messageId, { text: s, type: 'treatment' });
            });
            emitCommitEvent('treatment_commit', `${sections.length} sections`);
            useToastStore.getState().showToast(`Treatment ${sections.length > 1 ? `(${sections.length} sections) ` : ''}added`, 'success');
        }

        setOpen(false);
    }, [content, messageId, addCommit]);

    // Auto Commit: classify via LLM
    const handleAutoCommit = React.useCallback(async () => {
        setAutoCommitState('loading');
        try {
            const { getProviderConfig } = await import('@/lib/providerStore');
            const config = getProviderConfig();
            const openaiKey = config.openaiKey || undefined;

            const res = await fetch('/api/classify-content', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({ content, openaiKey }),
            });

            if (!res.ok) throw new Error(`Classification failed: ${res.status}`);
            const data = await res.json();
            setClassifiedSections(data.sections || []);
            setAutoCommitState('preview');
        } catch (err) {
            console.error('[auto-commit] Classification error:', err);
            const { useToastStore } = await import('@/stores/toast-store');
            useToastStore.getState().showToast('Classification failed', 'error');
            setAutoCommitState('idle');
        }
    }, [content]);

    // Change type of a classified section
    const changeSectionType = React.useCallback((idx: number, newType: CommitTargetType) => {
        setClassifiedSections(prev => prev.map((s, i) => i === idx ? { ...s, type: newType } : s));
    }, []);

    // Remove a section from preview
    const removeSection = React.useCallback((idx: number) => {
        setClassifiedSections(prev => prev.filter((_, i) => i !== idx));
    }, []);

    // Confirm all classified sections
    const confirmAutoCommit = React.useCallback(async () => {
        const { useStoryStore } = await import('@/stores/story-store');
        const { useToastStore } = await import('@/stores/toast-store');

        // Auto-init story document if none exists
        let storyStore = useStoryStore.getState();
        if (!storyStore.document) {
            storyStore.loadForConcept(0);
            storyStore = useStoryStore.getState();
        }

        let beatCount = 0;
        let treatmentCount = 0;
        let tagCount = 0;

        for (const section of classifiedSections) {
            // Add highlight commit to message
            addCommit(messageId, { text: section.text, type: section.type });

            // Route to stores
            if (section.type === 'beat') {
                storyStore.addBeat(section.text);
                beatCount++;
            } else if (section.type === 'treatment') {
                storyStore.addTreatmentSection(section.text);
                treatmentCount++;
            } else if (section.type === 'character') {
                const { useBibleStore } = await import('@/stores/bible-store');
                useBibleStore.getState().addCharacterBible({
                    id: `char-${Date.now()}-${tagCount}`,
                    name: section.text.trim(),
                    appearance: { raceOrSpecies: '', gender: 'Unspecified', hair: '', clothing: '', age: '', distinguishing: '' },
                    personality: '',
                    firstAppearanceShotId: '',
                    shotIds: [],
                });
                tagCount++;
            } else if (section.type === 'location') {
                const { useBibleStore } = await import('@/stores/bible-store');
                useBibleStore.getState().addLocationBible({
                    id: `loc-${Date.now()}-${tagCount}`,
                    name: section.text.trim(),
                    angles: [],
                    environment: 'interior',
                    timeOfDay: '',
                    keyFeatures: [],
                    shotIds: [],
                });
                tagCount++;
            } else {
                const { useBibleStore } = await import('@/stores/bible-store');
                useBibleStore.getState().addObjectBible({
                    id: `obj-${Date.now()}-${tagCount}`,
                    name: section.text.trim(),
                    description: '',
                    significance: '',
                    visualDetails: '',
                    shotIds: [],
                });
                tagCount++;
            }
        }

        // ── Emit DecisionEvents for each auto-committed section ──
        try {
            const { useDecisionStore } = await import('@/stores/decision-store');
            const { useProjectStore } = await import('@/stores/project-store');
            const projectId = useProjectStore.getState().project?.id;
            if (projectId) {
                const typeMap: Record<string, 'beat_commit' | 'treatment_commit' | 'character_edit' | 'location_edit'> = {
                    beat: 'beat_commit', treatment: 'treatment_commit',
                    character: 'character_edit', location: 'location_edit',
                };
                for (const section of classifiedSections) {
                    useDecisionStore.getState().emitEvent({
                        eventType: typeMap[section.type] || 'beat_commit',
                        projectId,
                        userResponseType: 'accept',
                        intent: { source: 'open_thought', text: section.text.slice(0, 100) },
                        context: { phase: 'write', pageContext: 'open_thought' },
                    });
                }
            }
        } catch { /* non-critical */ }

        // Summary toast
        const parts: string[] = [];
        if (beatCount) parts.push(`${beatCount} beat${beatCount > 1 ? 's' : ''}`);
        if (treatmentCount) parts.push(`${treatmentCount} treatment`);
        if (tagCount) parts.push(`${tagCount} tagged`);
        useToastStore.getState().showToast(`Committed: ${parts.join(', ')}`, 'success');

        setOpen(false);
        setAutoCommitState('idle');
    }, [classifiedSections, messageId, addCommit]);

    return (
        <>
            <button
                ref={triggerRef}
                className={`ot-commit-trigger ${open ? 'ot-commit-trigger--open' : ''}`}
                onClick={() => {
                    setOpen(!open);
                    if (open) setAutoCommitState('idle');
                }}
                title="Commit to project"
            >
                Commit
            </button>
            {open && menuPos && typeof window !== 'undefined' && ReactDOM.createPortal(
                <div
                    ref={menuRef}
                    className="ot-commit-menu"
                    style={{
                        position: 'fixed',
                        top: menuPos.top,
                        right: menuPos.right,
                        transform: 'translateY(-100%)',
                        width: autoCommitState === 'preview' ? 340 : 220,
                    }}
                >
                    {autoCommitState === 'idle' && (
                        <>
                            {/* Auto Commit */}
                            <button className="ot-commit-item ot-commit-item--auto" onClick={handleAutoCommit}>
                                Auto Commit
                                <span className="ot-commit-item-desc">LLM classifies all sections</span>
                            </button>
                            <div className="ot-commit-divider" />
                            <div className="ot-commit-group-label">Manual</div>
                            <button className="ot-commit-item" onClick={() => handleManualCommit('beats')}>
                                Turn into Beats
                            </button>
                            <button className="ot-commit-item ot-commit-item--sub" onClick={() => handleManualCommit('single-beat')}>
                                Add as single beat
                            </button>
                            <div className="ot-commit-divider" />
                            <button className="ot-commit-item" onClick={() => handleManualCommit('treatment')}>
                                Expand into Treatment
                            </button>
                        </>
                    )}

                    {autoCommitState === 'loading' && (
                        <div className="ot-auto-loading">
                            <div className="ot-auto-spinner" />
                            <span>Analyzing content...</span>
                        </div>
                    )}

                    {autoCommitState === 'preview' && (
                        <div className="ot-auto-preview">
                            <div className="ot-auto-preview-header">
                                <span>Review before committing</span>
                                <span className="ot-auto-preview-count">{classifiedSections.length} sections</span>
                            </div>
                            <div className="ot-auto-preview-list">
                                {classifiedSections.map((s, i) => (
                                    <div key={i} className="ot-auto-section">
                                        <div className="ot-auto-section-header">
                                            <StSelect
                                                value={s.type}
                                                onChange={(e) => changeSectionType(i, e.target.value as CommitTargetType)}
                                            >
                                                {COMMIT_TARGETS.map(t => (
                                                    <option key={t.type} value={t.type}>{t.label}</option>
                                                ))}
                                            </StSelect>
                                            <button className="ot-auto-remove" onClick={() => removeSection(i)} title="Remove">x</button>
                                        </div>
                                        <p className="ot-auto-section-text">{s.text.slice(0, 120)}{s.text.length > 120 ? '...' : ''}</p>
                                    </div>
                                ))}
                            </div>
                            <div className="ot-auto-preview-actions">
                                <button className="ot-auto-cancel" onClick={() => setAutoCommitState('idle')}>
                                    Back
                                </button>
                                <button
                                    className="ot-auto-confirm"
                                    onClick={confirmAutoCommit}
                                    disabled={classifiedSections.length === 0}
                                >
                                    Confirm All
                                </button>
                            </div>
                        </div>
                    )}
                </div>,
                document.body,
            )}
        </>
    );
}

/* ─── Commit Target Labels & Colors ─── */

const COMMIT_TARGETS: { type: CommitTargetType; label: string }[] = [
    { type: 'beat',      label: 'Beat' },
    { type: 'treatment', label: 'Treatment' },
    { type: 'character', label: 'Character' },
    { type: 'location',  label: 'Location' },
];

/* ─── Selection Toolbar ─── */

function SelectionToolbar({ messageId, containerRef }: { messageId: string; containerRef: React.RefObject<HTMLDivElement | null> }) {
    const [pos, setPos] = React.useState<{ top: number; left: number } | null>(null);
    const [selectedText, setSelectedText] = React.useState('');
    const [visible, setVisible] = React.useState(false);
    const addCommit = useOpenThoughtStore((s) => s.addCommitToMessage);
    const toolbarRef = React.useRef<HTMLDivElement>(null);

    React.useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const handleSelection = () => {
            const sel = window.getSelection();
            if (!sel || sel.isCollapsed || !sel.rangeCount) {
                // Small delay before hiding — lets click events on toolbar fire first
                setTimeout(() => {
                    const sel2 = window.getSelection();
                    if (!sel2 || sel2.isCollapsed) {
                        setVisible(false);
                        setPos(null);
                    }
                }, 150);
                return;
            }

            // Check if selection is inside this message
            const range = sel.getRangeAt(0);
            if (!container.contains(range.commonAncestorContainer)) {
                setVisible(false);
                return;
            }

            const text = sel.toString().trim();
            if (text.length < 3) {
                setVisible(false);
                return;
            }

            // Position toolbar above selection — lock on first render
            const rect = range.getBoundingClientRect();
            const containerRect = container.getBoundingClientRect();
            setPos({
                top: rect.top - containerRect.top - 42,
                left: Math.max(0, rect.left - containerRect.left + rect.width / 2 - 100),
            });
            setSelectedText(text);
            setVisible(true);
        };

        document.addEventListener('mouseup', handleSelection);
        return () => document.removeEventListener('mouseup', handleSelection);
    }, [containerRef]);

    const handleCommit = React.useCallback(async (type: CommitTargetType) => {
        if (!selectedText) return;

        // 1. Add commit highlight to the message
        addCommit(messageId, { text: selectedText, type });

        // 2. Route to appropriate store
        // NOTE: useStoryStore IS the beat/treatment store (story-store.ts re-exports as useWritingStore)
        const { useStoryStore } = await import('@/stores/story-store');
        const { useToastStore } = await import('@/stores/toast-store');

        // Auto-init writing document if none exists
        // conceptId 0 matches the default used by ScreenplayEditor
        let storyStore = useStoryStore.getState();
        if (!storyStore.document) {
            storyStore.loadForConcept(0);
            // Re-fetch state after init (loadForConcept calls set() synchronously)
            storyStore = useStoryStore.getState();
        }

        if (type === 'beat') {
            storyStore.addBeat(selectedText);
            useStoryStore.getState(); // ensure state is flushed
            useToastStore.getState().showToast('Beat committed', 'success');
        } else if (type === 'treatment') {
            storyStore.addTreatmentSection(selectedText);
            useToastStore.getState().showToast('Treatment committed', 'success');
        } else if (type === 'character') {
            const { useBibleStore } = await import('@/stores/bible-store');
            const bible = useBibleStore.getState();
            const id = `char-${Date.now()}`;
            const parsed = parseCharacterText(selectedText);
            bible.addCharacterBible({
                id,
                name: parsed.name,
                appearance: parsed.appearance,
                personality: parsed.personality,
                psychologicalProfile: parsed.psychological || undefined,
                firstAppearanceShotId: '',
                shotIds: [],
            });
            useToastStore.getState().showToast(`${parsed.name} added to Bible`, 'success');
        } else if (type === 'location') {
            const { useBibleStore } = await import('@/stores/bible-store');
            const bible = useBibleStore.getState();
            const id = `loc-${Date.now()}`;
            const parsed = parseLocationText(selectedText);
            bible.addLocationBible({
                id,
                name: parsed.name,
                angles: [],
                environment: parsed.environment,
                timeOfDay: parsed.timeOfDay,
                keyFeatures: parsed.keyFeatures,
                shotIds: [],
            });
            useToastStore.getState().showToast(`${parsed.name} added to Bible`, 'success');
        } else {
            // prop
            const { useBibleStore } = await import('@/stores/bible-store');
            const bible = useBibleStore.getState();
            const id = `obj-${Date.now()}`;
            bible.addObjectBible({
                id,
                name: selectedText.trim(),
                description: '',
                significance: '',
                visualDetails: '',
                shotIds: [],
            });
            useToastStore.getState().showToast('Prop added to Bible', 'success');
        }

        // Clear selection
        window.getSelection()?.removeAllRanges();
        setVisible(false);
        setPos(null);
    }, [selectedText, messageId, addCommit]);

    if (!pos || !visible) return null;

    return (
        <div
            ref={toolbarRef}
            className="ot-selection-toolbar"
            style={{ top: pos.top, left: pos.left }}
            onMouseDown={(e) => e.preventDefault()} // prevent losing selection
        >
            {COMMIT_TARGETS.map((t) => (
                <button
                    key={t.type}
                    className={`ot-sel-btn ot-sel-btn--${t.type}`}
                    onMouseDown={(e) => { e.stopPropagation(); handleCommit(t.type); }}
                >
                    {t.label}
                </button>
            ))}
        </div>
    );
}

/* ─── Committed Content Renderer ─── */

function CommittedMarkdown({ content, commits, messageId }: { content: string; commits?: CommitEntry[]; messageId: string }) {
    const [editTarget, setEditTarget] = React.useState<string | null>(null);
    const [editPos, setEditPos] = React.useState<{ top: number; left: number } | null>(null);
    const changeType = useOpenThoughtStore((s) => s.changeCommitType);
    const removeCommit = useOpenThoughtStore((s) => s.removeCommitFromMessage);
    const containerRef = React.useRef<HTMLDivElement>(null);

    if (!commits || commits.length === 0) {
        return <MarkdownContent content={content} />;
    }

    // Build segments: find committed substrings and wrap them
    // Strip markdown to match plaintext selections against raw content
    const stripMd = (s: string) => s.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1').replace(/#{1,4}\s+/g, '');
    const plainContent = stripMd(content);

    const sortedCommits = [...commits]
        .map((c) => {
            // Try exact match first
            let idx = content.indexOf(c.text);
            if (idx >= 0) return { ...c, idx, matchLen: c.text.length };
            // Try matching against stripped content and map back
            const plainIdx = plainContent.indexOf(c.text);
            if (plainIdx >= 0) {
                // Map plaintext position back to raw content position
                let rawPos = 0, plainPos = 0;
                while (plainPos < plainIdx && rawPos < content.length) {
                    // Skip markdown markers
                    if (content.substring(rawPos, rawPos + 2) === '**') { rawPos += 2; continue; }
                    if (content[rawPos] === '*' && content[rawPos - 1] !== '*' && content[rawPos + 1] !== '*') { rawPos++; continue; }
                    if (content[rawPos] === '#' && (rawPos === 0 || content[rawPos - 1] === '\n')) {
                        while (rawPos < content.length && content[rawPos] === '#') rawPos++;
                        if (content[rawPos] === ' ') rawPos++;
                        continue;
                    }
                    rawPos++; plainPos++;
                }
                // Find how many raw chars cover the committed text
                let endRaw = rawPos, endPlain = plainIdx;
                const targetEnd = plainIdx + c.text.length;
                while (endPlain < targetEnd && endRaw < content.length) {
                    if (content.substring(endRaw, endRaw + 2) === '**') { endRaw += 2; continue; }
                    if (content[endRaw] === '*' && content[endRaw - 1] !== '*' && content[endRaw + 1] !== '*') { endRaw++; continue; }
                    endRaw++; endPlain++;
                }
                return { ...c, idx: rawPos, matchLen: endRaw - rawPos };
            }
            return { ...c, idx: -1, matchLen: 0 };
        })
        .filter((c) => c.idx >= 0)
        .sort((a, b) => a.idx - b.idx);

    if (sortedCommits.length === 0) {
        return <MarkdownContent content={content} />;
    }

    // Split content into committed and uncommitted segments
    const segments: Array<{ text: string; commit?: CommitEntry }> = [];
    let cursor = 0;

    for (const c of sortedCommits) {
        if (c.idx > cursor) {
            segments.push({ text: content.slice(cursor, c.idx) });
        }
        if (c.idx >= cursor) {
            segments.push({ text: content.slice(c.idx, c.idx + c.matchLen), commit: c });
            cursor = c.idx + c.matchLen;
        }
    }
    if (cursor < content.length) {
        segments.push({ text: content.slice(cursor) });
    }

    const handleHighlightClick = (commitText: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (editTarget === commitText) {
            setEditTarget(null);
            return;
        }
        const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const cRect = containerRef.current?.getBoundingClientRect();
        if (cRect) {
            setEditPos({
                top: rect.bottom - cRect.top + 4,
                left: rect.left - cRect.left,
            });
        }
        setEditTarget(commitText);
    };

    return (
        <div className="ot-committed-wrap" ref={containerRef}>
            {segments.map((seg, i) =>
                seg.commit ? (
                    <mark
                        key={i}
                        className={`ot-committed ot-committed--${seg.commit.type}`}
                        onClick={(e) => handleHighlightClick(seg.commit!.text, e)}
                        title={`Committed as ${seg.commit.type}`}
                    >
                        <MarkdownContent content={seg.text} />
                    </mark>
                ) : (
                    <MarkdownContent key={i} content={seg.text} />
                )
            )}

            {/* Edit popover */}
            {editTarget && editPos && (
                <div
                    className="ot-commit-edit"
                    style={{ top: editPos.top, left: editPos.left }}
                >
                    <span className="ot-commit-edit-label">Change to:</span>
                    {COMMIT_TARGETS.map((t) => (
                        <button
                            key={t.type}
                            className={`ot-sel-btn ot-sel-btn--${t.type}`}
                            onMouseDown={(e) => {
                                e.stopPropagation();
                                changeType(messageId, editTarget, t.type);
                                setEditTarget(null);
                            }}
                        >
                            {t.label}
                        </button>
                    ))}
                    <button
                        className="ot-sel-btn ot-sel-btn--remove"
                        onMouseDown={(e) => {
                            e.stopPropagation();
                            removeCommit(messageId, editTarget);
                            setEditTarget(null);
                        }}
                    >
                        Remove
                    </button>
                </div>
            )}
        </div>
    );
}

/* ─── Message Renderer ─── */
function MessageItem({ message, voice, openaiKey }: { message: OpenThoughtMessage; voice: OTVoiceId; openaiKey?: string }) {
    const contentRef = React.useRef<HTMLDivElement>(null);

    return (
        <div className={`ot-message ot-message--${message.role}`}>
            <div className="ot-message-content" ref={contentRef} style={{ position: 'relative' }}>
                {message.role === 'assistant' ? (
                    <>
                        <CommittedMarkdown
                            content={message.content}
                            commits={message.commits}
                            messageId={message.id}
                        />
                        <SelectionToolbar messageId={message.id} containerRef={contentRef} />
                    </>
                ) : (
                    message.content
                )}
            </div>
            {message.role === 'assistant' && (
                <>
                    <div className="ot-message-actions">
                        <AudioPlayer text={message.content} voice={voice} openaiKey={openaiKey} />
                        <CommitMenu content={message.content} messageId={message.id} />
                    </div>
                </>
            )}
        </div>
    );
}

/* ─── Streaming Message ─── */
function StreamingMessage({ content }: { content: string }) {
    if (!content) return null;
    return (
        <div className="ot-message ot-message--assistant ot-message--streaming">
            <div className="ot-message-content">
                <MarkdownContent content={content} />
            </div>
        </div>
    );
}

/* ─── Panel Props ─── */
interface OpenThoughtPanelProps {
    isRecording: boolean;
    onToggleRecording: () => void;
    onClose: () => void;
}

/* ─── Panel Content ─── */

export function OpenThoughtPanel({ isRecording, onToggleRecording, onClose }: OpenThoughtPanelProps) {
    const activeTab = useOpenThoughtStore((s) => s.activeTab);
    const setTab = useOpenThoughtStore((s) => s.setTab);
    const addMessage = useOpenThoughtStore((s) => s.addMessage);
    const ensureSession = useOpenThoughtStore((s) => s.ensureSession);
    const pageContext = useOpenThoughtStore((s) => s.pageContext);
    const streamingContent = useOpenThoughtStore((s) => s.streamingContent);
    const isStreaming = useOpenThoughtStore((s) => s.isStreaming);
    const setStreamingContent = useOpenThoughtStore((s) => s.setStreamingContent);
    const clearStreamingContent = useOpenThoughtStore((s) => s.clearStreamingContent);
    const voiceTranscript = useOpenThoughtStore((s) => s.voiceTranscript);
    const clearVoiceTranscript = useOpenThoughtStore((s) => s.clearVoiceTranscript);
    const session = useActiveSession();
    const project = useProjectStore((s) => s.project);
    const { t } = useI18n();

    const [input, setInput] = useState('');
    const [textSize, setTextSize] = useState<0 | 1 | 2>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('ot_textSize');
            return (saved === '1' || saved === '2') ? Number(saved) as 0|1|2 : 0;
        }
        return 0;
    });
    const TEXT_SIZES = [13, 15, 18] as const;
    const TEXT_LABELS = ['S', 'M', 'L'] as const;
    const cycleTextSize = useCallback(() => {
        setTextSize(prev => {
            const next = ((prev + 1) % 3) as 0|1|2;
            localStorage.setItem('ot_textSize', String(next));
            return next;
        });
    }, []);
    const [voiceIdx, setVoiceIdx] = useState<number>(() => {
        if (typeof window !== 'undefined') {
            const saved = localStorage.getItem('ot_voice');
            const idx = OT_VOICES.findIndex(v => v.id === saved);
            return idx >= 0 ? idx : 0;
        }
        return 0;
    });
    const [showVoicePicker, setShowVoicePicker] = useState(false);
    const [showHighlights, setShowHighlights] = useState(true);
    const [cachedOpenAIKey, setCachedOpenAIKey] = useState<string | undefined>(undefined);

    // Cache the BYOK key on mount for TTS calls
    useEffect(() => {
        import('@/lib/providerStore').then(({ getProviderConfig }) => {
            setCachedOpenAIKey(getProviderConfig().openaiKey || undefined);
        }).catch(() => {});
    }, []);
    const currentVoice = OT_VOICES[voiceIdx];

    // Get BYOK key for TTS calls
    const getOpenAIKey = useCallback(async (): Promise<string | undefined> => {
        try {
            const { getProviderConfig } = await import('@/lib/providerStore');
            return getProviderConfig().openaiKey || undefined;
        } catch { return undefined; }
    }, []);

    const selectVoice = useCallback(async (idx: number) => {
        stopSpeaking();
        const voice = OT_VOICES[idx];
        setVoiceIdx(idx);
        setShowVoicePicker(false);
        localStorage.setItem('ot_voice', voice.id);

        // Play voice preview with BYOK key
        const openaiKey = await getOpenAIKey();
        try {
            const res = await fetch('/api/tts', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    text: `Hello, my name is ${voice.label}. I'll be your companion here in Open Thought.`,
                    voice: voice.id,
                    openaiKey,
                }),
            });
            if (!res.ok) return;
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            currentAudio = audio;
            audio.onended = () => { URL.revokeObjectURL(url); currentAudio = null; };
            audio.play();
        } catch { /* TTS preview failed silently */ }
    }, [getOpenAIKey]);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const userScrolledUp = useRef(false);

    // Ensure session exists — use project ID when available, fallback to 'unsaved'
    // so messages are NEVER silently dropped before a project loads.
    useEffect(() => {
        ensureSession(project?.id || 'unsaved');
    }, [project?.id, ensureSession]);

    // Detect manual scroll — if user scrolls up, stop auto-scroll
    useEffect(() => {
        const el = contentRef.current;
        if (!el) return;
        const handleScroll = () => {
            const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
            userScrolledUp.current = distFromBottom > 60;
        };
        el.addEventListener('scroll', handleScroll, { passive: true });
        return () => el.removeEventListener('scroll', handleScroll);
    }, []);

    // Auto-scroll only if user hasn't scrolled up
    useEffect(() => {
        if (!userScrolledUp.current) {
            messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [session?.messages.length, streamingContent]);

    // Reset scroll lock when a new user message is sent (new message = fresh context)
    useEffect(() => {
        if (session?.messages.length) {
            const last = session.messages[session.messages.length - 1];
            if (last.role === 'user') {
                userScrolledUp.current = false;
            }
        }
    }, [session?.messages.length]);

    // Focus input on open
    useEffect(() => {
        setTimeout(() => inputRef.current?.focus(), 300);
    }, []);

    // Voice transcript sync
    useEffect(() => {
        if (voiceTranscript) {
            setInput(voiceTranscript);
        }
    }, [voiceTranscript]);

    // Auto-resize textarea whenever input changes (typing, voice, or programmatic)
    useEffect(() => {
        if (inputRef.current) {
            inputRef.current.style.height = 'auto';
            inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 120) + 'px';
        }
    }, [input]);

    const recentMessages = useMemo(() => {
        if (!session) return [];
        return session.messages.slice(-20).map((m) => ({
            role: m.role,
            content: m.content,
        }));
    }, [session]);

    const handleSend = useCallback(async () => {
        const text = input.trim();
        if (!text || isStreaming) return;

        setInput('');
        clearVoiceTranscript();

        addMessage({
            role: 'user',
            content: text,
            source: 'text',
        });

        try {
            const { getProviderConfig } = await import('@/lib/providerStore');
            const config = getProviderConfig();

            // Pass BYOK key if available — server falls back to its own env key
            const openaiKey = config.openaiKey || undefined;

            // Check if user has ANY API keys configured
            const hasAnyKey = !!(config.openaiKey || config.googleKey || config.falKey || config.siliconflowKey || config.klingKey || config.replicateKey || config.bflKey);
            const shownFreeTierNotice = localStorage.getItem('ot_free_tier_notice_shown');

            const contextParts: string[] = [];
            if (pageContext.page) contextParts.push(`User is on: ${pageContext.page}`);
            if (pageContext.focusedShotId) contextParts.push(`Focused shot: ${pageContext.focusedShotId}`);
            if (pageContext.focusedSceneId) contextParts.push(`Focused scene: ${pageContext.focusedSceneId}`);
            if (pageContext.selectedEntityId) contextParts.push(`Selected entity: ${pageContext.selectedEntityId} (${pageContext.selectedEntityType || 'unknown'})`);

            // ── Wake-Up Context: inject production state ──
            try {
                const { useProductionGraphStore } = await import('@/stores/production-graph-store');
                const wakeUpCtx = await useProductionGraphStore.getState().getFullWakeUpContext();
                if (wakeUpCtx && wakeUpCtx !== 'No project loaded') {
                    // Truncate to ~800 tokens (≈3200 chars) to protect prompt quality
                    const truncated = wakeUpCtx.length > 3200 ? wakeUpCtx.slice(0, 3200) + '\n[...truncated]' : wakeUpCtx;
                    contextParts.push(truncated);
                }
            } catch { /* non-critical — OT works without wake-up context */ }

            // ── Project creative direction ──
            const storyWorld = project?.storyWorld || '';
            const visualStyle = project?.visualStyle || '';

            console.log('[OT CONTEXT]', contextParts.join('\n').slice(0, 300) + '...');

            const messages = [
                ...recentMessages,
                { role: 'user', content: text },
            ];

            const response = await fetch('/api/chat/open-thought', {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    messages,
                    openaiKey,
                    pageContext: contextParts.join('\n'),
                    projectSummary: project?.name || '',
                    storyWorld,
                    visualStyle,
                    language: getStoredLanguage(),
                }),
            });

            if (!response.ok) {
                const errBody = await response.text().catch(() => '');
                throw new Error(`API ${response.status}: ${errBody.slice(0, 100)}`);
            }

            const reader = response.body?.getReader();
            if (!reader) throw new Error('No response body');

            const decoder = new TextDecoder();
            let accumulated = '';
            const streamStart = Date.now();

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                accumulated += decoder.decode(value, { stream: true });
                setStreamingContent(accumulated);
            }

            clearStreamingContent();

            // Record usage for the streaming chat call (fallback: derive provider/model from brain)
            try {
                const { getSelectedBrain } = await import('@/lib/llm/llm-keys-client');
                const brain = getSelectedBrain();
                const [brainProvider, brainModel] = brain ? brain.split(':') : ['unknown', undefined];
                recordUsageEvent({
                    channel: 'text',
                    task: 'open-thought',
                    provider: brainProvider || 'unknown',
                    model: brainModel,
                    latencyMs: Date.now() - streamStart,
                    estimatedCost: 0, // streaming doesn't return token counts
                    success: true,
                });
            } catch { /* non-critical — usage recording is best-effort */ }

            addMessage({
                role: 'assistant',
                content: accumulated,
                source: 'text',
            });
        } catch (err) {
            console.error('[open-thought] Streaming error:', err);
            clearStreamingContent();
            const msg = err instanceof Error ? err.message : 'Unknown error';
            addMessage({
                role: 'assistant',
                content: `Something went wrong: ${msg}`,
                source: 'text',
            });
        }
    }, [input, isStreaming, addMessage, recentMessages, pageContext, project, setStreamingContent, clearStreamingContent, clearVoiceTranscript]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSend();
        }
    }, [handleSend]);

    // Tab switching from action buttons
    const handleTabToggle = useCallback((tab: 'thought' | 'assets' | 'history') => {
        setTab(activeTab === tab ? 'thought' : tab);
    }, [activeTab, setTab]);

    return (
        <div className="ot-panel-body" style={{ '--ot-font-size': `${TEXT_SIZES[textSize]}px` } as React.CSSProperties} data-highlights={showHighlights ? 'on' : 'off'}>
            {/* ── Messages / Content Area (scrollable, fills space) ── */}
            <div className="ot-panel-content" ref={contentRef}>
                {activeTab === 'thought' && (
                    <>
                        {(!session || session.messages.length === 0) && !streamingContent && (
                            <div className="ot-empty">
                                <ThinkingIcon />
                                <p className="ot-empty-text">
                                    {t('ot.emptyHint')}
                                </p>
                            </div>
                        )}

                        {session?.messages.map((msg) => (
                            <MessageItem key={msg.id} message={msg} voice={currentVoice.id} openaiKey={cachedOpenAIKey} />
                        ))}

                        <StreamingMessage content={streamingContent} />
                        <div ref={messagesEndRef} />
                    </>
                )}

                {activeTab === 'assets' && (
                    <div className="ot-empty">
                        <AssetsIcon />
                        <p className="ot-empty-text">
                            {t('ot.assetsHint')}
                        </p>
                    </div>
                )}

                {activeTab === 'history' && (
                    <div className="ot-empty">
                        <HistoryIcon />
                        <p className="ot-empty-text">
                            {t('ot.historyHint')}
                        </p>
                    </div>
                )}
            </div>

            {/* ── Input Bar with Inline Actions (BOTTOM) ── */}
            <div className="ot-input-area ot-input-area--bottom">
                <div className="ot-input-row">
                    <textarea
                        ref={inputRef}
                        className="ot-input"
                        placeholder={t('ot.placeholder')}
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        rows={1}
                    />
                </div>

                {/* Action bar below input */}
                <div className="ot-actions-row">
                    <div className="ot-actions-left">
                        <button
                            className="ot-action-btn"
                            title="Attach file"
                        >
                            <AttachIcon />
                        </button>

                        <button
                            className="ot-action-btn"
                            title="Record performance"
                            onClick={() => {
                                // Performance capture placeholder — will open camera capture
                                // in Phase 1.5 (requires MediaDevices API integration)
                                console.log('[OT] Performance capture requested — coming soon');
                            }}
                        >
                            <VideoIcon />
                        </button>

                        <div className="ot-action-divider" />

                        <button
                            className={`ot-action-btn ${activeTab === 'assets' ? 'ot-action-btn--active' : ''}`}
                            onClick={() => handleTabToggle('assets')}
                            title="Assets"
                        >
                            <AssetsIcon />
                        </button>

                        <button
                            className={`ot-action-btn ${activeTab === 'history' ? 'ot-action-btn--active' : ''}`}
                            onClick={() => handleTabToggle('history')}
                            title="History"
                        >
                            <HistoryIcon />
                        </button>
                    </div>

                    <div className="ot-actions-right">
                        {/* Highlight toggle */}
                        <button
                            className={`ot-action-btn ${showHighlights ? 'ot-action-btn--active' : ''}`}
                            onClick={() => setShowHighlights(!showHighlights)}
                            title={showHighlights ? 'Hide commit highlights' : 'Show commit highlights'}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                        </button>
                        {/* Text size */}
                        <button
                            className="ot-action-btn ot-action-btn--text-size"
                            onClick={cycleTextSize}
                            title={`Text size: ${TEXT_LABELS[textSize]}`}
                        >
                            <span className="ot-text-size-label">A<span className="ot-text-size-sub">{TEXT_LABELS[textSize]}</span></span>
                        </button>
                        {/* Voice Picker */}
                        <div style={{ position: 'relative' }}>
                            <button
                                className={`ot-action-btn ot-action-btn--voice ${showVoicePicker ? 'ot-action-btn--active' : ''}`}
                                onClick={() => setShowVoicePicker(!showVoicePicker)}
                                title={`Voice: ${currentVoice.label} — ${currentVoice.desc}`}
                            >
                                <span className="ot-voice-label">{currentVoice.label}</span>
                            </button>
                            {showVoicePicker && (
                                <div className="ot-voice-picker">
                                    {OT_VOICES.map((v, i) => (
                                        <button
                                            key={v.id}
                                            className={`ot-voice-picker-item ${i === voiceIdx ? 'ot-voice-picker-item--active' : ''}`}
                                            onClick={() => selectVoice(i)}
                                        >
                                            <span className="ot-voice-picker-name">{v.label}</span>
                                            <span className="ot-voice-picker-desc">{v.desc}</span>
                                        </button>
                                    ))}
                                </div>
                            )}</div>
                        {/* Mic */}
                        <button
                            className={`ot-action-btn ot-action-btn--mic ${isRecording ? 'ot-action-btn--recording' : ''}`}
                            onClick={onToggleRecording}
                            title={isRecording ? 'Stop recording' : 'Voice input'}
                        >
                            {isRecording ? <StopIcon /> : <MicSmallIcon />}
                        </button>

                        {/* Send */}
                        <button
                            className="ot-action-btn ot-action-btn--send"
                            onClick={handleSend}
                            disabled={!input.trim() || isStreaming}
                            title="Send"
                        >
                            <SendIcon />
                        </button>

                        <div className="ot-action-divider" />

                        {/* Close */}
                        <button
                            className="ot-action-btn ot-action-btn--close"
                            onClick={onClose}
                            title="Close"
                        >
                            <CloseSmallIcon />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
