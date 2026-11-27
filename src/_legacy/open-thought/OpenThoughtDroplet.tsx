'use client';

/* ═══════════════════════════════════════════════════════════════
   Open Thought — Glowing Orb → Chat Panel
   
   Idle: a single glowing mic orb (small, alive, breathing).
   Active: orb morphs into a full chat panel.
   
   Voice: Web Speech API (browser-native).
   ═══════════════════════════════════════════════════════════════ */

import React, { useCallback, useRef, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useOpenThoughtStore } from '@/stores/open-thought-store';
import { OpenThoughtPanel } from './OpenThoughtPanel';
import { getStoredLanguage } from '@/lib/language-store';
import '@/styles/open-thought.css';

/* Language code → BCP-47 locale for speech recognition */
const SPEECH_LOCALES: Record<string, string> = {
    en: 'en-US', es: 'es-ES', pt: 'pt-BR', fr: 'fr-FR',
    ja: 'ja-JP', ko: 'ko-KR', zh: 'zh-CN', de: 'de-DE',
    it: 'it-IT', ar: 'ar-SA', hi: 'hi-IN',
};

/* ─── Icons ─── */

function MicIcon({ size = 20 }: { size?: number }) {
    return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="2" width="6" height="12" rx="3" />
            <path d="M5 10a7 7 0 0 0 14 0" />
            <line x1="12" y1="19" x2="12" y2="22" />
        </svg>
    );
}

function CloseIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
        </svg>
    );
}

/* ─── Voice Input Hook ─── */

function useVoiceInput(onTranscript: (text: string) => void) {
    const [isRecording, setIsRecording] = useState(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const recognitionRef = useRef<any>(null);

    const startRecording = useCallback(() => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const SpeechRecognitionCtor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognitionCtor) {
            console.warn('[open-thought] Speech recognition not supported');
            return;
        }

        const recognition = new SpeechRecognitionCtor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = SPEECH_LOCALES[getStoredLanguage() || 'en'] || 'en-US';

        let finalTranscript = '';

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onresult = (event: any) => {
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                if (result.isFinal) {
                    finalTranscript += result[0].transcript + ' ';
                } else {
                    interim += result[0].transcript;
                }
            }
            onTranscript((finalTranscript + interim).trim());
        };

        recognition.onend = () => setIsRecording(false);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        recognition.onerror = (event: any) => {
            console.warn('[open-thought] Speech error:', event.error);
            setIsRecording(false);
        };

        recognitionRef.current = recognition;
        recognition.start();
        setIsRecording(true);
    }, [onTranscript]);

    const stopRecording = useCallback(() => {
        if (recognitionRef.current) {
            recognitionRef.current.stop();
            recognitionRef.current = null;
        }
        setIsRecording(false);
    }, []);

    const toggleRecording = useCallback(() => {
        if (isRecording) stopRecording();
        else startRecording();
    }, [isRecording, startRecording, stopRecording]);

    return { isRecording, toggleRecording };
}

/* ─── Main Component ─── */

/**
 * @param hideOrb  AD-U4: suppress the standalone floating orb (the old bottom
 *   "face"). The Assistant Director is now the single face — this panel is
 *   summoned FROM the AD overlay (Deep tools) via the shared open-thought-store,
 *   so all its powers (TTS, classify, commit/extraction, history) are preserved
 *   without a second competing presence on screen.
 */
export function OpenThoughtDroplet({ hideOrb = false }: { hideOrb?: boolean } = {}) {
    const isOpen = useOpenThoughtStore((s) => s.isOpen);
    const toggle = useOpenThoughtStore((s) => s.toggle);
    const close = useOpenThoughtStore((s) => s.close);
    const setTab = useOpenThoughtStore((s) => s.setTab);
    const containerRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);

    // Drag state
    const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(null);
    const [panelSize, setPanelSize] = useState<{ w: number; h: number } | null>(null);
    const dragStart = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
    const resizeStart = useRef<{ x: number; y: number; w: number; h: number } | null>(null);

    // Voice
    const setVoiceTranscript = useOpenThoughtStore((s) => s.setVoiceTranscript);
    const { isRecording, toggleRecording } = useVoiceInput((text) => {
        setVoiceTranscript(text);
    });

    // Close on outside click (when panel is open)
    // Exclude portaled elements (commit menus, toasts) from "outside" detection
    useEffect(() => {
        if (!isOpen) return;
        function handleClick(e: MouseEvent) {
            const target = e.target as HTMLElement;
            // Check if click is inside the panel container
            if (containerRef.current && containerRef.current.contains(target)) return;
            // Check if click is inside a portaled commit menu or toolbar
            if (target.closest('.ot-commit-menu, .ot-selection-toolbar, .ot-commit-edit')) return;
            close();
        }
        const timeout = setTimeout(() => {
            document.addEventListener('mousedown', handleClick);
        }, 150);
        return () => {
            clearTimeout(timeout);
            document.removeEventListener('mousedown', handleClick);
        };
    }, [isOpen, close]);

    // Drag handlers
    const handleDragStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        const panel = panelRef.current;
        if (!panel) return;
        const rect = panel.getBoundingClientRect();
        const currentX = panelPos?.x ?? rect.left;
        const currentY = panelPos?.y ?? rect.top;
        dragStart.current = { x: e.clientX, y: e.clientY, px: currentX, py: currentY };

        const handleMove = (me: MouseEvent) => {
            if (!dragStart.current) return;
            const dx = me.clientX - dragStart.current.x;
            const dy = me.clientY - dragStart.current.y;
            setPanelPos({
                x: dragStart.current.px + dx,
                y: dragStart.current.py + dy,
            });
        };
        const handleUp = () => {
            dragStart.current = null;
            document.removeEventListener('mousemove', handleMove);
            document.removeEventListener('mouseup', handleUp);
        };
        document.addEventListener('mousemove', handleMove);
        document.addEventListener('mouseup', handleUp);
    }, [panelPos]);

    // Resize handlers (bottom-right corner — width/height grow with drag)
    const handleResizeStart = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        const panel = panelRef.current;
        if (!panel) return;
        const rect = panel.getBoundingClientRect();
        resizeStart.current = { x: e.clientX, y: e.clientY, w: rect.width, h: rect.height };

        const handleMove = (me: MouseEvent) => {
            if (!resizeStart.current) return;
            const dw = me.clientX - resizeStart.current.x;
            const dh = resizeStart.current.y - me.clientY; // inverted: drag up = grow
            setPanelSize({
                w: Math.max(320, Math.min(window.innerWidth * 0.9, resizeStart.current.w + dw)),
                h: Math.max(300, Math.min(window.innerHeight * 0.85, resizeStart.current.h + dh)),
            });
        };
        const handleUp = () => {
            resizeStart.current = null;
            document.removeEventListener('mousemove', handleMove);
            document.removeEventListener('mouseup', handleUp);
        };
        document.addEventListener('mousemove', handleMove);
        document.addEventListener('mouseup', handleUp);
    }, [panelPos]);

    const handleOrbClick = useCallback(() => {
        if (!isOpen) {
            setTab('thought');
            toggle();
        }
    }, [isOpen, setTab, toggle]);

    // Build panel style
    const panelStyle: React.CSSProperties = {};
    if (panelPos) {
        panelStyle.position = 'fixed';
        panelStyle.left = panelPos.x;
        panelStyle.top = panelPos.y;
        panelStyle.bottom = 'auto';
        panelStyle.right = 'auto';
    }
    if (panelSize) {
        panelStyle.width = panelSize.w;
        panelStyle.height = panelSize.h;
    }

    return (
        <div ref={containerRef} className="ot-container">
            {/* ── Glowing Orb (collapsed state) ── */}
            <AnimatePresence>
                {!isOpen && !hideOrb && (
                    <motion.button
                        className={`ot-orb ${isRecording ? 'ot-orb--recording' : ''}`}
                        onClick={handleOrbClick}
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.5, opacity: 0 }}
                        transition={{ duration: 0.25, ease: [0.25, 0.8, 0.25, 1] }}
                        title="Open Thought"
                    >
                        <div className="ot-orb-glow" />
                        <div className="ot-orb-icon">
                            <MicIcon size={18} />
                        </div>

                        {/* "Open Thought" label on hover */}
                        <span className="ot-orb-label">Open Thought</span>
                    </motion.button>
                )}
            </AnimatePresence>

            {/* ── Expanded Chat Panel ── */}
            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        ref={panelRef}
                        className="ot-panel"
                        style={panelStyle}
                        initial={{ scale: 0.3, opacity: 0, y: 20 }}
                        animate={{ scale: 1, opacity: 1, y: 0 }}
                        exit={{ scale: 0.3, opacity: 0, y: 20 }}
                        transition={{ duration: 0.3, ease: [0.25, 0.8, 0.25, 1] }}
                    >
                        {/* Drag handle */}
                        {/* Panel Body */}
                        <OpenThoughtPanel
                            isRecording={isRecording}
                            onToggleRecording={toggleRecording}
                            onClose={close}
                        />

                        {/* Drag handle (bottom) */}
                        <div
                            className="ot-drag-handle"
                            onMouseDown={handleDragStart}
                        >
                            <div className="ot-drag-dots" />
                        </div>

                        {/* Resize handle (top-right) */}
                        <div
                            className="ot-resize-handle"
                            onMouseDown={handleResizeStart}
                        />
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
