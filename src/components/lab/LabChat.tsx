'use client';

/* ═══════════════════════════════════════════════════════════════
   LAB CHAT — Agentic Canvas Controller
   ═══════════════════════════════════════════════════════════════
   AI assistant that sees the canvas, reads errors, and can
   build/modify workflows through structured commands.

   Phase C-2: Migrated to unified useAIChat hook.
   State → ai-chat-store (partitioned by surface='lab').
   API call → useAIChat with apiEndpoint='/api/lab/chat'.
   Canvas dispatch → onExecuteCommands callback (unchanged).
   ═══════════════════════════════════════════════════════════════ */

import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { useAIChat } from '@/hooks/use-ai-chat';
import { buildLabAgentPrompt, labExtractionSchema } from '@/lib/ai-chat/prompts/lab-agent';
import { labCommitHandler } from '@/lib/ai-chat/handlers/lab-commit';
import { getProviderConfig } from '@/lib/providerStore';
import { parseAgentResponse, type CanvasCommand, type CanvasIntent } from '@/lib/lab/canvasCommands';
import { useErrorLogStore } from '@/stores/error-log-store';
import type { CanvasSnapshot } from '@/components/lab/LabCanvas';
import type { ErrorLogEntry } from '@/stores/error-log-store';
import { FreeTierBanner, FreeTierBadge } from '@/components/FreeTierNotice';

/* ─── Per-message metadata for the UI ─── */
interface LabMsgMeta {
    intent?: CanvasIntent | null;
    commands?: CanvasCommand[];
    commandsApplied?: boolean;
    images?: string[];
}

interface LabChatProps {
    canvasSnapshot?: CanvasSnapshot | null;
    errorEntries?: ErrorLogEntry[];
    onExecuteCommands?: (commands: CanvasCommand[], intent?: CanvasIntent | null) => void;
}

export default function LabChat({ canvasSnapshot, errorEntries, onExecuteCommands }: LabChatProps) {
    const [isOpen, setIsOpen] = useState(false);
    const [input, setInput] = useState('');
    const [attachedImages, setAttachedImages] = useState<string[]>([]);
    const [msgMeta, setMsgMeta] = useState<Map<string, LabMsgMeta>>(new Map());
    const scrollRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    // ── Refs for extraBody closure safety (#6) ──
    // The ref objects are stable; only .current mutates at send time.
    const canvasRef = useRef(canvasSnapshot);
    canvasRef.current = canvasSnapshot;

    /**
     * extraBody — reads from stores/refs at call time, not closure.
     * Refs are OK: the ref object itself doesn't go stale, only
     * its .current property mutates.
     */
    const labExtraBody = useCallback(() => {
        const config = getProviderConfig();
        const errors = useErrorLogStore.getState().entries.slice(0, 10);
        return {
            canvasSnapshot: canvasRef.current ?? null,
            errorEntries: errors.map(e => ({
                message: e.message,
                detail: e.detail,
                source: e.source,
                timestamp: e.timestamp,
            })),
            googleKey: config.googleKey,
        };
    }, []); // Empty deps — reads from stores/refs at call time

    // ── Unified hook ──
    const {
        messages,
        isStreaming,
        error,
        send,
        clearError,
    } = useAIChat({
        surface: 'lab',
        systemPrompt: buildLabAgentPrompt,
        extractionSchema: labExtractionSchema,
        commitHandler: labCommitHandler,
        apiEndpoint: '/api/lab/chat',
        responseFormat: 'json',
        extraBody: labExtraBody,
        focusContext: {
            meta: {
                executeCommands: onExecuteCommands,
                canvasNodeCount: canvasSnapshot?.nodes?.length ?? 0,
                hasErrors: (errorEntries?.length ?? 0) > 0,
            },
        },
    });

    // Parse commands from each assistant message and stash in local meta
    useEffect(() => {
        const newMeta = new Map(msgMeta);
        let changed = false;

        for (const msg of messages) {
            if (msg.role !== 'assistant' || newMeta.has(msg.id)) continue;
            if (!msg.content) continue;

            const parsed = parseAgentResponse(msg.content);
            newMeta.set(msg.id, {
                intent: parsed.intent,
                commands: parsed.commands,
                commandsApplied: false,
            });
            changed = true;
        }

        if (changed) setMsgMeta(newMeta);
    }, [messages]);

    // Auto-scroll on new messages
    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [messages]);

    // Focus input when opened
    useEffect(() => {
        if (isOpen && inputRef.current) {
            inputRef.current.focus();
        }
    }, [isOpen]);

    // Auto-resize textarea
    const autoResize = useCallback(() => {
        const el = inputRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = Math.min(el.scrollHeight, 120) + 'px';
    }, []);

    // Handle image attachment
    const handleImageAttach = useCallback((files: FileList | null) => {
        if (!files) return;
        const maxImages = 3;
        const remaining = maxImages - attachedImages.length;
        if (remaining <= 0) return;

        Array.from(files).slice(0, remaining).forEach(file => {
            if (!file.type.startsWith('image/')) return;
            if (file.size > 10 * 1024 * 1024) return; // 10MB limit
            const reader = new FileReader();
            reader.onload = (e) => {
                const dataUrl = e.target?.result as string;
                setAttachedImages(prev => [...prev, dataUrl]);
            };
            reader.readAsDataURL(file);
        });
    }, [attachedImages.length]);

    const removeImage = useCallback((index: number) => {
        setAttachedImages(prev => prev.filter((_, i) => i !== index));
    }, []);

    // ── Send via unified hook ──
    const sendMessage = useCallback(async () => {
        const text = input.trim();
        if (!text && attachedImages.length === 0 || isStreaming) return;

        const images = attachedImages.length > 0 ? [...attachedImages] : undefined;
        setInput('');
        setAttachedImages([]);
        if (inputRef.current) { inputRef.current.style.height = 'auto'; }

        // Send through unified hook (images go as attachments)
        await send(text, images?.map(url => ({ url })));
    }, [input, isStreaming, send, attachedImages]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    }, [sendMessage]);

    // Apply commands to canvas
    const applyCommands = useCallback((msgId: string) => {
        const meta = msgMeta.get(msgId);
        if (!meta?.commands?.length || !onExecuteCommands) return;

        onExecuteCommands(meta.commands, meta.intent);

        // Mark as applied
        setMsgMeta(prev => {
            const next = new Map(prev);
            next.set(msgId, { ...meta, commandsApplied: true });
            return next;
        });
    }, [msgMeta, onExecuteCommands]);

    // Dynamic suggestions based on state
    const suggestions = useMemo(() => {
        const hasErrors = errorEntries && errorEntries.length > 0;
        const hasNodes = canvasSnapshot && canvasSnapshot.nodes.length > 0;

        if (hasErrors) {
            return [
                'Fix the error on my canvas',
                'What went wrong?',
                'Show me what models are available',
            ];
        }
        if (hasNodes) {
            return [
                "What's on my canvas?",
                'Optimize this workflow',
                'Replace the image model with something faster',
                'Add video generation after the image step',
            ];
        }
        return [
            'Build me an image-to-video workflow',
            'What models are available for image editing?',
            'Create a text-to-speech pipeline',
            'Show me the cheapest image generation setup',
        ];
    }, [errorEntries, canvasSnapshot]);

    return (
        <>
            {/* ── Toggle Tab ── */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                style={{
                    position: 'absolute', bottom: isOpen ? undefined : 0,
                    left: '50%', transform: 'translateX(-50%)',
                    zIndex: 20,
                    padding: '4px 16px',
                    background: '#111827ee',
                    border: '1px solid #1e293b',
                    borderBottom: isOpen ? '1px solid #1e293b' : 'none',
                    borderRadius: isOpen ? '0' : '8px 8px 0 0',
                    color: '#94a3b8',
                    fontSize: '11px', fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px',
                    backdropFilter: 'blur(12px)',
                }}
            >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                Lab Agent
                {errorEntries && errorEntries.length > 0 && (
                    <span style={{
                        width: '6px', height: '6px', borderRadius: '50%',
                        background: '#ef4444', flexShrink: 0,
                    }} />
                )}
                <svg
                    width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                    style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}
                >
                    <polyline points="18 15 12 9 6 15" />
                </svg>
            </button>

            {/* ── Chat Panel ── */}
            {isOpen && (
                <div style={{
                    position: 'absolute', bottom: 0, left: 0, right: 0,
                    height: '360px', zIndex: 15,
                    background: '#0d1117',
                    borderTop: '1px solid #1e293b',
                    display: 'flex', flexDirection: 'column',
                    fontFamily: "'DM Sans', system-ui, sans-serif",
                }}>
                    {/* Header */}
                    <div style={{
                        padding: '8px 16px',
                        borderBottom: '1px solid #1e293b',
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{
                                width: '8px', height: '8px', borderRadius: '50%',
                                background: isStreaming ? '#f59e0b' : '#10b981',
                                boxShadow: `0 0 6px ${isStreaming ? '#f59e0b40' : '#10b98140'}`,
                            }} />
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#e2e8f0' }}>
                                Lab Agent
                            </span>
                            <span style={{
                                fontSize: '9px', padding: '2px 6px', borderRadius: '4px',
                                background: '#7c3aed15', color: '#a78bfa', fontWeight: 600,
                            }}>AI</span>
                            {canvasSnapshot && canvasSnapshot.nodes.length > 0 && (
                                <span style={{
                                    fontSize: '9px', padding: '2px 6px', borderRadius: '4px',
                                    background: '#10b98115', color: '#10b981', fontWeight: 600,
                                }}>{canvasSnapshot.nodes.length} nodes</span>
                            )}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <FreeTierBadge />
                            <button
                                onClick={() => setIsOpen(false)}
                                style={{
                                    background: 'none', border: 'none', color: '#64748b',
                                    cursor: 'pointer', padding: '4px',
                                }}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>
                        </div>
                    </div>

                    {/* Error banner — suppress retry for non-recoverable (Important #4) */}
                    {error && (
                        <div style={{
                            padding: '8px 16px',
                            background: error.category === 'auth_denied' ? '#7f1d1d20' : '#991b1b20',
                            borderBottom: '1px solid #7f1d1d40',
                            fontSize: '11px', color: '#fca5a5',
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}>
                            <span>{error.message}</span>
                            {error.recoverable ? (
                                <button onClick={clearError} style={{
                                    background: 'none', border: '1px solid #7f1d1d',
                                    color: '#fca5a5', fontSize: '10px', padding: '2px 8px',
                                    borderRadius: '4px', cursor: 'pointer',
                                }}>Dismiss</button>
                            ) : (
                                <span style={{
                                    fontSize: '9px', color: '#ef4444', fontWeight: 600,
                                }}>Access required</span>
                            )}
                        </div>
                    )}

                    {/* Free-tier quality notice */}
                    <FreeTierBanner />

                    {/* Messages */}
                    <div ref={scrollRef} style={{
                        flex: 1, overflow: 'auto', padding: '12px 16px',
                        display: 'flex', flexDirection: 'column', gap: '10px',
                    }}>
                        {messages.length === 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', paddingTop: '20px' }}>
                                <div style={{ fontSize: '11px', color: '#64748b', textAlign: 'center', maxWidth: '360px' }}>
                                    I can see your canvas, read error logs, and build workflows.
                                    Ask me to create pipelines, fix errors, or swap models.
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center' }}>
                                    {suggestions.map((s, i) => (
                                        <button
                                            key={i}
                                            onClick={() => { setInput(s); inputRef.current?.focus(); }}
                                            style={{
                                                padding: '5px 10px', fontSize: '10px', fontWeight: 500,
                                                background: '#111827', border: '1px solid #1e293b',
                                                borderRadius: '6px', color: '#94a3b8', cursor: 'pointer',
                                                transition: 'border-color 0.15s',
                                            }}
                                            onMouseEnter={e => (e.currentTarget.style.borderColor = '#7c3aed50')}
                                            onMouseLeave={e => (e.currentTarget.style.borderColor = '#1e293b')}
                                        >{s}</button>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            messages.filter(m => m.role !== 'system').map((msg) => {
                                const meta = msg.role === 'assistant' ? msgMeta.get(msg.id) : null;
                                // Strip command blocks from display text
                                const displayText = meta?.commands?.length
                                    ? msg.content.replace(/```canvas-commands[\s\S]*?```/g, '').trim()
                                    : msg.content;

                                return (
                                    <div key={msg.id}>
                                        {/* Message bubble */}
                                        <div style={{
                                            display: 'flex',
                                            justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                                        }}>
                                            <div style={{
                                                maxWidth: '85%',
                                                padding: '8px 12px',
                                                borderRadius: msg.role === 'user' ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                                                background: msg.role === 'user' ? '#7c3aed20' : '#111827',
                                                border: `1px solid ${msg.role === 'user' ? '#7c3aed30' : '#1e293b'}`,
                                                color: '#e2e8f0',
                                                fontSize: '11px',
                                                lineHeight: 1.5,
                                                whiteSpace: 'pre-wrap',
                                                wordBreak: 'break-word',
                                            }}>
                                                {displayText}
                                            </div>
                                        </div>

                                        {/* Action Card — intent + commands */}
                                        {meta?.commands && meta.commands.length > 0 && (
                                            <div style={{
                                                marginTop: '8px',
                                                padding: '10px 12px',
                                                background: '#111827',
                                                border: '1px solid #7c3aed30',
                                                borderRadius: '10px',
                                                borderLeft: '3px solid #7c3aed',
                                            }}>
                                                {/* Intent */}
                                                {meta.intent && (
                                                    <div style={{ marginBottom: '8px' }}>
                                                        <div style={{ fontSize: '10px', fontWeight: 700, color: '#a78bfa', marginBottom: '4px' }}>
                                                            Intent
                                                        </div>
                                                        <div style={{ fontSize: '10px', color: '#94a3b8', lineHeight: 1.4 }}>
                                                            <strong>{meta.intent.goal}</strong>
                                                            <br />
                                                            Strategy: {meta.intent.strategy}
                                                            <br />
                                                            <span style={{ color: '#64748b' }}>{meta.intent.reasoning}</span>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Command list */}
                                                <div style={{ fontSize: '10px', color: '#64748b', marginBottom: '8px' }}>
                                                    {meta.commands.map((cmd, ci) => (
                                                        <div key={ci} style={{
                                                            padding: '2px 0',
                                                            fontFamily: "'JetBrains Mono', monospace",
                                                        }}>
                                                            <span style={{ color: '#7c3aed' }}>{cmd.action}</span>
                                                            {cmd.modelId && <span> {cmd.modelId.split('/').pop()}</span>}
                                                            {cmd.nodeId && <span style={{ color: '#94a3b8' }}> #{cmd.nodeId}</span>}
                                                            {cmd.source && cmd.target && (
                                                                <span> {cmd.source} → {cmd.target}</span>
                                                            )}
                                                            {cmd.key && <span> {cmd.key}={JSON.stringify(cmd.value)}</span>}
                                                        </div>
                                                    ))}
                                                </div>

                                                {/* Apply button */}
                                                {meta.commandsApplied ? (
                                                    <div style={{
                                                        fontSize: '10px', fontWeight: 600, color: '#10b981',
                                                        display: 'flex', alignItems: 'center', gap: '4px',
                                                    }}>
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                                            <polyline points="20 6 9 17 4 12" />
                                                        </svg>
                                                        Applied to canvas
                                                    </div>
                                                ) : (
                                                    <button
                                                        onClick={() => applyCommands(msg.id)}
                                                        style={{
                                                            padding: '5px 14px', fontSize: '10px', fontWeight: 700,
                                                            background: 'linear-gradient(135deg, #7c3aed, #3b82f6)',
                                                            color: 'white', border: 'none', borderRadius: '6px',
                                                            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px',
                                                        }}
                                                    >
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                                            <polygon points="5 3 19 12 5 21 5 3" />
                                                        </svg>
                                                        Apply to Canvas
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                        {isStreaming && (
                            <div style={{ display: 'flex', gap: '4px', padding: '8px' }}>
                                {[0, 1, 2].map(i => (
                                    <div key={i} style={{
                                        width: '6px', height: '6px', borderRadius: '50%',
                                        background: '#7c3aed',
                                        animation: `labChatPulse 1.2s ease-in-out ${i * 0.15}s infinite`,
                                    }} />
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Input */}
                    <div style={{
                        padding: '8px 16px 12px',
                        borderTop: '1px solid #1e293b',
                    }}>
                        {/* Image attachment previews */}
                        {attachedImages.length > 0 && (
                            <div style={{
                                display: 'flex', gap: '6px', marginBottom: '8px',
                                flexWrap: 'wrap',
                            }}>
                                {attachedImages.map((img, i) => (
                                    <div key={i} style={{ position: 'relative' }}>
                                        <img
                                            src={img}
                                            alt={`Attached ${i + 1}`}
                                            style={{
                                                width: '48px', height: '48px', objectFit: 'cover',
                                                borderRadius: '6px', border: '1px solid #1e293b',
                                            }}
                                        />
                                        <button
                                            onClick={() => removeImage(i)}
                                            style={{
                                                position: 'absolute', top: '-4px', right: '-4px',
                                                width: '16px', height: '16px', borderRadius: '50%',
                                                background: '#ef4444', border: 'none', color: 'white',
                                                fontSize: '10px', lineHeight: '16px', textAlign: 'center',
                                                cursor: 'pointer', padding: 0,
                                            }}
                                        >x</button>
                                    </div>
                                ))}
                            </div>
                        )}
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                            {/* Image attach button */}
                            <button
                                onClick={() => fileInputRef.current?.click()}
                                title="Attach image"
                                style={{
                                    padding: '8px', background: 'none',
                                    border: '1px solid #1e293b', borderRadius: '8px',
                                    color: '#64748b', cursor: 'pointer',
                                    display: 'flex', alignItems: 'center',
                                    flexShrink: 0,
                                }}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                                    <circle cx="8.5" cy="8.5" r="1.5" />
                                    <polyline points="21 15 16 10 5 21" />
                                </svg>
                            </button>
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                multiple
                                style={{ display: 'none' }}
                                onChange={(e) => { handleImageAttach(e.target.files); e.target.value = ''; }}
                            />
                            <textarea
                                ref={inputRef}
                                value={input}
                                onChange={e => { setInput(e.target.value); autoResize(); }}
                                onKeyDown={handleKeyDown}
                                onPaste={(e) => {
                                    // Handle pasted images (screenshots)
                                    const items = e.clipboardData?.items;
                                    if (items) {
                                        const imageFiles: File[] = [];
                                        for (let i = 0; i < items.length; i++) {
                                            if (items[i].type.startsWith('image/')) {
                                                const file = items[i].getAsFile();
                                                if (file) imageFiles.push(file);
                                            }
                                        }
                                        if (imageFiles.length > 0) {
                                            e.preventDefault();
                                            const dt = new DataTransfer();
                                            imageFiles.forEach(f => dt.items.add(f));
                                            handleImageAttach(dt.files);
                                        }
                                    }
                                }}
                                placeholder="Ask me to build workflows, fix errors, swap models..."
                                rows={1}
                                style={{
                                    flex: 1, padding: '8px 12px',
                                    background: '#111827', border: '1px solid #1e293b',
                                    borderRadius: '8px', color: '#e2e8f0',
                                    fontSize: '12px', fontFamily: 'inherit',
                                    resize: 'none', minHeight: '36px', maxHeight: '120px',
                                    overflow: 'auto',
                                }}
                            />
                            <button
                                onClick={sendMessage}
                                disabled={isStreaming || (!input.trim() && attachedImages.length === 0)}
                                style={{
                                    padding: '8px 14px',
                                    background: (input.trim() || attachedImages.length > 0) && !isStreaming ? 'linear-gradient(135deg, #7c3aed, #3b82f6)' : '#1e293b',
                                    color: (input.trim() || attachedImages.length > 0) && !isStreaming ? 'white' : '#475569',
                                    border: 'none', borderRadius: '8px',
                                    fontSize: '11px', fontWeight: 700, cursor: (input.trim() || attachedImages.length > 0) && !isStreaming ? 'pointer' : 'default',
                                    display: 'flex', alignItems: 'center', gap: '4px',
                                    flexShrink: 0,
                                }}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                    <line x1="22" y1="2" x2="11" y2="13" />
                                    <polygon points="22 2 15 22 11 13 2 9 22 2" />
                                </svg>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Keyframe animation for loading dots */}
            <style>{`
                @keyframes labChatPulse {
                    0%, 80%, 100% { opacity: 0.3; transform: scale(0.8); }
                    40% { opacity: 1; transform: scale(1); }
                }
            `}</style>
        </>
    );
}
