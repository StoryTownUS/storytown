/* ═══════════════════════════════════════════════════════════════
   useAIChat — Unified AI Chat Hook
   
   The core abstraction. Every chat-using surface mounts this
   single hook configured for its context. Handles:
   
   - LLM streaming via /api/chat
   - Extraction parsing (reuses parseExtraction from story-chat-prompt.ts)
   - Commit-intent detection on every user message
   - Ingest routing via /api/extract-document
   - State via ai-chat-store (partitioned by surface)
   - Error handling with structured error states
   - PostHog observability events
   - wakeUp context injection (production state)
   
   ARCHITECTURE CONTRACT: All AD chat surfaces consume the
   wakeUp context through this hook. Surface-specific chat components
   inherit it by using this hook. If a new surface skips this
   hook, the AD loses that context on that surface.
   
   See AI_ASSISTANT_ARCHITECTURE.md §3 for the design.
   ═══════════════════════════════════════════════════════════════ */

'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { useAIChatStore } from '@/stores/ai-chat-store';
import { detectCommitIntent } from '@/lib/ai-chat/commit-intent';
import { parseExtraction } from '@/lib/story-chat-prompt';
import { ingestDocument } from '@/lib/ai-chat/ingest';
import { useDecisionStore } from '@/stores/decision-store';
import { getProviderConfig, getGoogleKeyTier } from '@/lib/providerStore';
import { getLLMKeyBag, getSelectedBrain } from '@/lib/llm/llm-keys-client';
import { getAuthHeaders } from '@/lib/getAuthHeaders';
import type {
    Surface,
    ChatMessage,
    FocusContext,
    ExtractionSchema,
    IngestInput,
    IngestResult,
    AIChatError,
    UseAIChatResult,
    ImageAttachment,
} from '@/lib/ai-chat/types';
import type { CommitHandler } from '@/lib/ai-chat/commit-handler';

/* ─── Hook Config ─── */

export interface AIChatConfig<T> {
    /** Which surface is calling — drives system prompt and analytics */
    surface: Surface;
    /** System prompt builder for this surface */
    systemPrompt: () => string;
    /** Schema describing what the AI should extract */
    extractionSchema: ExtractionSchema<T>;
    /** Called when commit intent fires AND extraction is committable */
    commitHandler: CommitHandler<T>;
    /** Phrases that count as commit intent. Defaults provided. */
    commitIntentPhrases?: string[];
    /** Optional: live context — the currently-focused entity */
    focusContext?: FocusContext;

    /**
     * ── Lab-specific overrides (Phase C-2) ──
     * These three fields exist because Lab uses a dedicated Gemini endpoint
     * with non-streaming JSON responses and server-side code context injection.
     * No new surface-specific fields without explicit review.
     * If a third surface needs custom API behavior, refactor to a single
     * sendStrategy() function per surface.
     */

    /** Override API endpoint (default: '/api/chat'). Lab uses '/api/lab/chat'. */
    apiEndpoint?: string;
    /** Response format. 'stream' = SSE (default), 'json' = full JSON response. */
    responseFormat?: 'stream' | 'json';
    /**
     * Extra body fields merged into the API request at send time.
     * Called at send time — should read latest store state, not capture
     * closure values from render time. Refs are OK (the ref object itself
     * is stable; only .current mutates).
     */
    extraBody?: () => Record<string, unknown>;
}

/* ─── PostHog Event Helpers ─── */

function emitPostHogEvent(event: string, props: Record<string, unknown>) {
    try {
        // posthog is loaded globally via PostHogProvider
        if (typeof window !== 'undefined' && (window as any).posthog?.capture) {
            (window as any).posthog.capture(event, props);
        }
    } catch { /* non-critical */ }
}

/* ─── Stable Constants (prevent Zustand selector infinite loops) ─── */

const EMPTY_MESSAGES: import('@/lib/ai-chat/types').ChatMessage[] = [];

/* ─── Chat-Topic Helpers ─── */

/** Map AD surface to the directing intelligence work phase */
function surfaceToPhase(surface: Surface): import('@/lib/decision-event').WorkPhase {
    switch (surface) {
        case 'develop': return 'write';
        case 'bible': return 'design';
        case 'shot': return 'produce';
        case 'vpb': return 'produce';
        case 'moodboard': return 'design';
        case 'lab': return 'design';
        default: return 'write';
    }
}

/** Get the current project ID (fire-and-forget, never throws) */
function getProjectId(): string | null {
    try {
        const { useProjectStore } = require('@/stores/project-store');
        return useProjectStore.getState().project?.id ?? null;
    } catch {
        return null;
    }
}

/**
 * Extract entity names mentioned in the conversation turn.
 * Lightweight approach:
 *   1. @mentions (regex) from user message
 *   2. Characters/locations from extraction data (if present)
 *   3. Deduplicate and return
 * No LLM call — this runs on every turn, must be fast.
 */
function extractMentionedEntities(
    userMessage: string,
    _assistantMessage: string,
    extraction: Record<string, unknown> | null,
): string[] {
    const entities = new Set<string>();

    // 1. @mentions from user input
    const atMentions = userMessage.match(/@(\w[\w\s]*?)(?=[,.\s!?]|$)/g);
    if (atMentions) {
        for (const m of atMentions) {
            entities.add(m.replace('@', '').trim());
        }
    }

    // 2. Characters/locations from extraction
    if (extraction) {
        const chars = extraction.characters as string[] | undefined;
        const locs = extraction.locations as string[] | undefined;
        if (chars) chars.forEach(c => entities.add(c));
        if (locs) locs.forEach(l => entities.add(l));
    }

    // 3. If no structured matches, check for capitalized proper nouns
    //    in the user message (2+ words starting with uppercase, basic heuristic)
    if (entities.size === 0) {
        const properNouns = userMessage.match(/\b[A-Z][a-z]+(?:\s[A-Z][a-z]+)*/g);
        if (properNouns) {
            // Filter out common sentence-starters and keep likely names
            const skipWords = new Set(['The', 'This', 'That', 'What', 'How', 'When', 'Where', 'Why', 'Can', 'Could', 'Would', 'Should', 'I', 'We', 'My', 'Hey', 'Yes', 'No', 'So', 'But', 'And', 'Or', 'Let']);
            for (const noun of properNouns) {
                if (!skipWords.has(noun) && noun.length > 2) {
                    entities.add(noun);
                }
            }
        }
    }

    return Array.from(entities);
}

/* ─── The Hook ─── */

export function useAIChat<T>(config: AIChatConfig<T>): UseAIChatResult<T> {
    const {
        surface,
        systemPrompt,
        extractionSchema,
        commitHandler,
        commitIntentPhrases,
        focusContext,
        apiEndpoint = '/api/chat',
        responseFormat = 'stream',
        extraBody,
    } = config;

    // ── Store bindings ──
    const messages = useAIChatStore((s) => s.conversations[surface] ?? EMPTY_MESSAGES);
    const storeExtraction = useAIChatStore((s) => s.extractions[surface] as T | null);
    const addMessage = useAIChatStore((s) => s.addMessage);
    const updateLastAssistant = useAIChatStore((s) => s.updateLastAssistantMessage);
    const removeLastAssistant = useAIChatStore((s) => s.removeLastAssistantMessage);
    const setExtraction = useAIChatStore((s) => s.setExtraction);
    const setLastCommit = useAIChatStore((s) => s.setLastCommit);
    const resetSurface = useAIChatStore((s) => s.resetSurface);

    // ── Local state (OK to reset on remount) ──
    const [isStreaming, setIsStreaming] = useState(false);
    const [error, setError] = useState<AIChatError | null>(null);
    const [commitError, setCommitError] = useState<AIChatError | null>(null);
    const abortRef = useRef<AbortController | null>(null);

    // ── wakeUp context (production state) ──
    // Cached per hook mount. Invalidated when a creative action fires
    // (commit, edit, etc.) so the next send() gets fresh memory.
    const wakeUpContextRef = useRef<string | null>(null);
    const wakeUpFetchedRef = useRef(false);

    /** Lazily fetch wakeUp context — only calls API on first send or after invalidation */
    const getWakeUpContext = useCallback(async (): Promise<string> => {
        if (wakeUpFetchedRef.current && wakeUpContextRef.current !== null) {
            return wakeUpContextRef.current;
        }
        try {
            const { useProductionGraphStore } = await import('@/stores/production-graph-store');
            const ctx = await useProductionGraphStore.getState().getFullWakeUpContext();
            if (ctx && ctx !== 'No project loaded') {
                // Truncate to ~800 tokens (≈3200 chars) to protect prompt quality
                const truncated = ctx.length > 3200
                    ? ctx.slice(0, 3200) + '\n[...truncated]'
                    : ctx;
                wakeUpContextRef.current = truncated;
            } else {
                wakeUpContextRef.current = '';
            }
        } catch {
            // Non-critical — AD works without memory, just with amnesia
            wakeUpContextRef.current = '';
        }
        wakeUpFetchedRef.current = true;
        return wakeUpContextRef.current;
    }, []);

    /** Invalidate cached wakeUp context — call after creative actions */
    const invalidateWakeUp = useCallback(() => {
        wakeUpFetchedRef.current = false;
        wakeUpContextRef.current = null;
    }, []);

    // Cleanup abort on unmount
    useEffect(() => {
        return () => {
            abortRef.current?.abort();
        };
    }, []);

    /* ─── Send a message ─── */
    const send = useCallback(async (text: string, attachments?: ImageAttachment[], opts?: { hidden?: boolean }) => {
        const trimmed = text.trim();
        if (!trimmed || isStreaming) return;

        setError(null);
        setCommitError(null);

        // Add user message (hidden = sent to the model, never rendered)
        const userMsg: ChatMessage = {
            id: `user-${Date.now()}`,
            role: 'user',
            content: trimmed,
            timestamp: new Date().toISOString(),
            ...(opts?.hidden ? { hidden: true } : {}),
        };
        addMessage(surface, userMsg);

        emitPostHogEvent('ai_chat_message', {
            surface,
            role: 'user',
            length: trimmed.length,
        });

        // Check commit intent BEFORE streaming the AI response
        const hasCommitIntent = detectCommitIntent(trimmed, commitIntentPhrases);
        const currentExtraction = useAIChatStore.getState().extractions[surface] as T | null;

        if (hasCommitIntent && currentExtraction && extractionSchema.isCommittable(currentExtraction)) {
            // Fire commit immediately — before AI response
            try {
                const result = await commitHandler({
                    extraction: currentExtraction,
                    surface,
                    focusContext,
                });

                if (result.ok) {
                    setLastCommit(surface, {
                        extraction: currentExtraction,
                        at: Date.now(),
                    });

                    // Invalidate wakeUp cache — project state changed
                    invalidateWakeUp();

                    emitPostHogEvent('ai_chat_commit', {
                        surface,
                        success: true,
                        extractionType: typeof currentExtraction,
                    });

                    // Add a system note so the AI acknowledges the commit
                    const commitNote: ChatMessage = {
                        id: `system-${Date.now()}`,
                        role: 'assistant',
                        content: result.toast || 'Done. Committed to the project.',
                        timestamp: new Date().toISOString(),
                    };
                    addMessage(surface, commitNote);
                    return; // Don't send to LLM — commit handled the message
                } else {
                    setCommitError({
                        category: 'commit_failed',
                        message: result.reason,
                        recoverable: result.retryable ?? true,
                    });
                    emitPostHogEvent('ai_chat_error', {
                        surface,
                        category: 'commit_failed',
                        recoverable: result.retryable ?? true,
                    });
                    // Fall through to regular LLM response
                }
            } catch (err) {
                console.error('[useAIChat] Commit handler threw:', err);
                setCommitError({
                    category: 'commit_failed',
                    message: err instanceof Error ? err.message : 'Unknown commit error',
                    recoverable: true,
                });
                emitPostHogEvent('ai_chat_error', {
                    surface,
                    category: 'commit_failed',
                    recoverable: true,
                });
                // Fall through to regular LLM response
            }
        }

        // ── Fetch from API ──
        setIsStreaming(true);
        const assistantId = `assistant-${Date.now()}`;
        addMessage(surface, {
            id: assistantId,
            role: 'assistant',
            content: '',
            timestamp: new Date().toISOString(),
        });

        const abortController = new AbortController();
        abortRef.current = abortController;

        try {
            // Build message history for the API
            const allMessages = useAIChatStore.getState().conversations[surface] || [];
            const apiMessages = allMessages
                .filter((m) => m.role !== 'system')
                .map((m, i, arr) => {
                    const msg: { role: string; content: string; images?: string[] } = {
                        role: m.role,
                        content: m.content,
                    };
                    // Critical #1: Attach images to the LAST user message in the array
                    // (matches Lab's expected per-message shape: msg.images[])
                    if (
                        attachments?.length &&
                        m.role === 'user' &&
                        i === arr.length - 2 // -2 because the empty assistant placeholder is last
                    ) {
                        msg.images = attachments.map((a) => a.url);
                    }
                    return msg;
                });

            // ── Enrich system prompt with wakeUp context ──
            // This is the integration point that gives the AD memory.
            // The surface provides its role + behavior via systemPrompt().
            // We append the production state summary.
            const wakeUpCtx = await getWakeUpContext();
            let enrichedSystemPrompt = systemPrompt();
            if (wakeUpCtx) {
                enrichedSystemPrompt += '\n\n' + wakeUpCtx;
                console.log(`[useAIChat] wakeUp injected (${wakeUpCtx.length} chars):`, wakeUpCtx.slice(0, 300));
            } else {
                console.log('[useAIChat] No wakeUp context available — AD has no memory this turn');
            }

            const response = await fetch(apiEndpoint, {
                method: 'POST',
                headers: await getAuthHeaders(),
                body: JSON.stringify({
                    messages: apiMessages,
                    systemPromptOverride: enrichedSystemPrompt,
                    openaiKey: getProviderConfig().openaiKey,
                    ...getLLMKeyBag(),
                    brain: getSelectedBrain(),
                    cachedTier: getGoogleKeyTier(),
                    ...extraBody?.(),
                }),
                signal: abortController.signal,
            });

            if (!response.ok) {
                let detail = `API error: ${response.status}`;
                const category = 'api_failure' as const;
                try {
                    const errBody = await response.json();        // chat route returns { error, details } on failure
                    detail = errBody.details || errBody.error || detail;
                } catch { /* non-JSON body (e.g. origin-lockdown plain-text 403) */ }

                // ── Friendly transient error messages ──
                // The server already retried 3× with backoff — if we're here,
                // all retries failed. Show a human message, not raw JSON.
                if (response.status === 503) {
                    detail = 'The AI is busy right now — give it a moment and try again.';
                } else if (response.status === 429) {
                    detail = 'Rate limit reached — wait a few seconds and try again.';
                }

                setError({ category, message: detail, recoverable: true });
                removeLastAssistant(surface);
                emitPostHogEvent('ai_chat_error', { surface, category, status: response.status, recoverable: true });
                return;
            }

            // ── Tier detection: cache the detected tier from the server ──
            const providerTier = response.headers.get('X-Provider-Tier');
            if (providerTier === 'free' || providerTier === 'paid') {
                try {
                    const { setGoogleKeyTier } = await import('@/lib/providerStore');
                    setGoogleKeyTier(providerTier as 'free' | 'paid');
                } catch { /* providerStore not available in test */ }
            }

            let fullResponse = '';

            if (responseFormat === 'json') {
                // ── JSON response (Lab) ──
                const data = await response.json();

                // Critical #2: Route errors to setError, not chat messages
                if (data.error) {
                    setError({
                        category: 'api_failure',
                        message: data.error,
                        recoverable: true,
                    });
                    removeLastAssistant(surface);
                    return;
                }

                const reply = data.reply || '';
                updateLastAssistant(surface, reply);
                fullResponse = reply;
            } else {
                // ── SSE streaming response (default) ──
                const reader = response.body?.getReader();
                if (!reader) throw new Error('No response body');

                const decoder = new TextDecoder();

                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;

                    const chunk = decoder.decode(value, { stream: true });
                    fullResponse += chunk;

                    // Display everything before the extraction block
                    const extractStart = fullResponse.indexOf('---EXTRACT---');
                    const displayText =
                        extractStart !== -1
                            ? fullResponse.slice(0, extractStart).trim()
                            : fullResponse;

                    updateLastAssistant(surface, displayText);
                }
            }

            // Parse extraction from complete response
            const { message: cleanMessage, extraction: newExtraction } =
                parseExtraction(fullResponse);

            // Update message with clean content (for SSE; JSON already set)
            if (responseFormat === 'stream') {
                updateLastAssistant(surface, cleanMessage);
            }

            emitPostHogEvent('ai_chat_message', {
                surface,
                role: 'assistant',
                length: cleanMessage.length,
            });

            // Update extraction state — merge with prior so data accumulates
            // (especially important for heuristic fallback extractions which are partial)
            if (newExtraction) {
                const prior = useAIChatStore.getState().extractions[surface] as Record<string, unknown> | null;
                const merged = prior ? { ...prior, ...newExtraction } : newExtraction;
                setExtraction(surface, merged as unknown);
            }

            // ── Chat-topic DecisionEvent emission ──
            // Captures what was *discussed* (not just what was edited).
            // Lightweight entity detection: @mentions + extraction characters/locations.
            try {
                const mentionedEntities = extractMentionedEntities(trimmed, cleanMessage, newExtraction as Record<string, unknown> | null);
                if (mentionedEntities.length > 0) {
                    const projectId = getProjectId();
                    if (projectId) {
                        useDecisionStore.getState().emitEvent({
                            eventType: 'chat_topic_discussed',
                            projectId,
                            userResponseType: 'accept',
                            intent: {
                                source: 'manual',
                                text: mentionedEntities.join(', '),
                            },
                            context: {
                                phase: surfaceToPhase(surface),
                                pageContext: surface,
                            },
                        });
                        console.log(`[useAIChat] chat_topic_discussed: ${mentionedEntities.join(', ')}`);
                    }
                }
            } catch { /* non-critical — don't break chat for decision capture */ }
        } catch (err) {
            if ((err as Error).name === 'AbortError') {
                // Stream was intentionally cancelled
                return;
            }

            const isNetworkError = err instanceof TypeError && (err as Error).message.includes('fetch');
            const category: AIChatError['category'] = isNetworkError
                ? 'stream_interrupted'
                : 'api_failure';

            console.error(`[useAIChat] ${category}:`, err);

            setError({
                category,
                message: err instanceof Error ? err.message : 'Unknown error',
                recoverable: true,
            });

            emitPostHogEvent('ai_chat_error', {
                surface,
                category,
                recoverable: true,
            });

            // Update the assistant message with an error notice
            updateLastAssistant(
                surface,
                'Something went wrong. Tell me more and I\'ll try again.',
            );
        } finally {
            setIsStreaming(false);
            abortRef.current = null;
        }
    }, [
        surface, isStreaming, systemPrompt, commitHandler,
        commitIntentPhrases, focusContext, extractionSchema,
        addMessage, updateLastAssistant, removeLastAssistant,
        setExtraction, setLastCommit, apiEndpoint, responseFormat, extraBody,
        getWakeUpContext, invalidateWakeUp,
    ]);

    /* ─── Ingest a document/file ─── */
    const ingest = useCallback(async (input: IngestInput): Promise<IngestResult<T>> => {
        setError(null);

        try {
            const result = await ingestDocument<T>(input);

            emitPostHogEvent('ai_chat_ingest', {
                surface,
                confidence: result.confidence,
                sourceBytes: input.file?.size || input.text?.length || 0,
            });

            // If raw, seed the conversation with the text
            if (result.confidence === 'raw' && result.rawText) {
                const seedMsg: ChatMessage = {
                    id: `user-${Date.now()}`,
                    role: 'user',
                    content: result.rawText,
                    timestamp: new Date().toISOString(),
                };
                addMessage(surface, seedMsg);
            }

            return result;
        } catch (err) {
            console.error('[useAIChat] Ingest error:', err);
            setError({
                category: 'api_failure',
                message: err instanceof Error ? err.message : 'Ingest failed',
                recoverable: true,
            });
            emitPostHogEvent('ai_chat_error', {
                surface,
                category: 'api_failure',
                recoverable: true,
            });
            return { confidence: 'raw', rawText: '' };
        }
    }, [surface, addMessage]);

    /* ─── Manual commit (for explicit-button surfaces) ─── */
    const commit = useCallback(async (): Promise<import('@/lib/ai-chat/commit-handler').CommitResult | null> => {
        setCommitError(null);
        const currentExtraction = useAIChatStore.getState().extractions[surface] as T | null;

        if (!currentExtraction) {
            setCommitError({
                category: 'commit_failed',
                message: 'Nothing to commit yet',
                recoverable: true,
            });
            return null;
        }

        if (!extractionSchema.isCommittable(currentExtraction)) {
            setCommitError({
                category: 'commit_failed',
                message: 'Not enough data to commit yet',
                recoverable: true,
            });
            return null;
        }

        try {
            const result = await commitHandler({
                extraction: currentExtraction,
                surface,
                focusContext,
            });

            if (result.ok) {
                setLastCommit(surface, {
                    extraction: currentExtraction,
                    at: Date.now(),
                });
                emitPostHogEvent('ai_chat_commit', {
                    surface,
                    success: true,
                    extractionType: typeof currentExtraction,
                });
            } else {
                setCommitError({
                    category: 'commit_failed',
                    message: result.reason,
                    recoverable: result.retryable ?? true,
                });
                emitPostHogEvent('ai_chat_error', {
                    surface,
                    category: 'commit_failed',
                    recoverable: result.retryable ?? true,
                });
            }

            return result;
        } catch (err) {
            console.error('[useAIChat] Commit error:', err);
            setCommitError({
                category: 'commit_failed',
                message: err instanceof Error ? err.message : 'Unknown commit error',
                recoverable: true,
            });
            emitPostHogEvent('ai_chat_error', {
                surface,
                category: 'commit_failed',
                recoverable: true,
            });
            return null;
        }
    }, [surface, extractionSchema, commitHandler, focusContext, setLastCommit]);

    /* ─── Reset ─── */
    const reset = useCallback(() => {
        abortRef.current?.abort();
        resetSurface(surface);
        setError(null);
        setCommitError(null);
        setIsStreaming(false);
        invalidateWakeUp(); // Fresh session = fresh memory
    }, [surface, resetSurface, invalidateWakeUp]);

    /* ─── Clear error ─── */
    const clearError = useCallback(() => {
        setError(null);
        setCommitError(null);
    }, []);

    return {
        messages,
        extraction: storeExtraction,
        isStreaming,
        error,
        commitError,
        send,
        ingest,
        commit,
        reset,
        clearError,
        /** Invalidate cached wakeUp context — call after external creative actions */
        invalidateWakeUp,
    };
}
