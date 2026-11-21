/* ═══════════════════════════════════════════════════════════════
   Migration Canary — chat-store → ai-chat-store
   
   Tests the one-time localStorage migration that runs on first
   app load for returning users.
   ═══════════════════════════════════════════════════════════════ */

/// <reference types="vitest" />

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { migrateChatStoreToAIChat } from '@/lib/ai-chat/migration';

/* ─── Mock localStorage ─── */

const mockStorage: Record<string, string> = {};

beforeEach(() => {
    Object.keys(mockStorage).forEach((k) => delete mockStorage[k]);

    Object.defineProperty(globalThis, 'localStorage', {
        value: {
            getItem: (key: string) => mockStorage[key] ?? null,
            setItem: (key: string, value: string) => {
                mockStorage[key] = value;
            },
            removeItem: (key: string) => {
                delete mockStorage[key];
            },
            get length() {
                return Object.keys(mockStorage).length;
            },
            key: (index: number) => Object.keys(mockStorage)[index] ?? null,
            clear: () => Object.keys(mockStorage).forEach((k) => delete mockStorage[k]),
        },
        writable: true,
        configurable: true,
    });

    // Mock window.posthog
    (globalThis as any).window = globalThis;
    (globalThis as any).posthog = { capture: vi.fn() };
});

afterEach(() => {
    delete (globalThis as any).posthog;
});

/* ─── Fixtures ─── */

const LEGACY_CHAT_STORE = {
    state: {
        messages: [
            { id: 'user-1', role: 'user', content: 'A story about a dog' },
            { id: 'assistant-1', role: 'assistant', content: 'Great idea! Let me think about this...' },
            { id: 'user-2', role: 'user', content: 'The dog is a golden retriever named Max' },
        ],
        extraction: {
            projectName: 'Max the Dog',
            storyVision: 'A heartwarming tale about a golden retriever',
            readiness: 0.6,
        },
        treatments: [
            'First treatment: Max discovers a hidden park...',
            'Second treatment: Max befriends a stray cat...',
        ],
        selectedTreatmentIndex: 1,
        showContinue: true,
        hasStarted: true,
    },
    version: 0,
};

/* ─── Tests ─── */

describe('migrateChatStoreToAIChat', () => {
    it('migrates messages from storytown-chat → storytown-ai-chat keyed by develop', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        const aiChat = JSON.parse(mockStorage['storytown-ai-chat']);
        expect(aiChat.state.conversations.develop).toHaveLength(3);
        expect(aiChat.state.conversations.develop[0].content).toBe('A story about a dog');
        expect(aiChat.state.conversations.develop[2].content).toBe(
            'The dog is a golden retriever named Max',
        );
        // Should add timestamp if missing
        expect(aiChat.state.conversations.develop[0].timestamp).toBeDefined();
    });

    it('migrates extraction', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        const aiChat = JSON.parse(mockStorage['storytown-ai-chat']);
        expect(aiChat.state.extractions.develop).toEqual({
            projectName: 'Max the Dog',
            storyVision: 'A heartwarming tale about a golden retriever',
            readiness: 0.6,
        });
    });

    it('migrates treatments and selectedTreatmentIndex', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        const aiChat = JSON.parse(mockStorage['storytown-ai-chat']);
        const ss = aiChat.state.surfaceState.develop;
        expect(ss).toBeDefined();
        expect(ss.treatments).toHaveLength(2);
        expect(ss.treatments[0]).toContain('Max discovers a hidden park');
        expect(ss.selectedTreatmentIndex).toBe(1);
    });

    it('sets storytown-chat-migrated flag', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        expect(mockStorage['storytown-chat-migrated']).toBe('true');
    });

    it('preserves existing ai-chat-store data (skip-if-exists)', () => {
        // Pre-populate ai-chat-store with develop data
        const existingAIChat = {
            state: {
                conversations: {
                    develop: [
                        { id: 'existing-1', role: 'user', content: 'Already here' },
                    ],
                },
                extractions: {},
                lastCommits: {},
                surfaceState: {},
                crossSurfaceSummary: '',
            },
        };
        mockStorage['storytown-ai-chat'] = JSON.stringify(existingAIChat);
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        // Should NOT overwrite existing data
        const aiChat = JSON.parse(mockStorage['storytown-ai-chat']);
        expect(aiChat.state.conversations.develop).toHaveLength(1);
        expect(aiChat.state.conversations.develop[0].content).toBe('Already here');
        // Flag should still be set
        expect(mockStorage['storytown-chat-migrated']).toBe('true');
    });

    it('handles corrupted JSON gracefully', () => {
        mockStorage['storytown-chat'] = '{not valid json!!!';

        // Should not throw
        expect(() => migrateChatStoreToAIChat()).not.toThrow();

        // Flag should be set
        expect(mockStorage['storytown-chat-migrated']).toBe('true');
        // No ai-chat-store created
        expect(mockStorage['storytown-ai-chat']).toBeUndefined();
        // PostHog event fired
        expect((globalThis as any).posthog.capture).toHaveBeenCalledWith(
            'ai_chat_error',
            expect.objectContaining({ category: 'migration_failed', reason: 'corrupted_json' }),
        );
    });

    it('is idempotent — calling again does nothing', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();
        const firstResult = mockStorage['storytown-ai-chat'];

        // Modify the legacy store
        const modified = JSON.parse(JSON.stringify(LEGACY_CHAT_STORE));
        modified.state.messages.push({ id: 'extra', role: 'user', content: 'New message' });
        mockStorage['storytown-chat'] = JSON.stringify(modified);

        // Run again — should not re-migrate
        migrateChatStoreToAIChat();
        expect(mockStorage['storytown-ai-chat']).toBe(firstResult);
    });

    it('does NOT delete storytown-chat (safety belt)', () => {
        mockStorage['storytown-chat'] = JSON.stringify(LEGACY_CHAT_STORE);

        migrateChatStoreToAIChat();

        // Legacy store should still exist
        expect(mockStorage['storytown-chat']).toBeDefined();
    });
});
