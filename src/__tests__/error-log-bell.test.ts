/* @vitest-environment jsdom */
/* ─── Error Log Bell — Persistence Tests ─── */
/* Tests that the Bell (error log) persists to localStorage and survives refresh.
 * Core requirement: entries written to the store are saved to localStorage
 * and would be restored on page reload (hydration handled by zustand persist). */

import { describe, it, expect, beforeEach } from 'vitest';
import { useErrorLogStore } from '@/stores/error-log-store';

describe('ErrorLogStore persistence', () => {
    beforeEach(() => {
        // Clear store and localStorage before each test
        localStorage.clear();
        useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false });
    });

    it('persists entries to localStorage with key st:error-log', () => {
        useErrorLogStore.getState().log('Test error', 'Detail', 'TestSource');
        
        const state = useErrorLogStore.getState();
        expect(state.entries).toHaveLength(1);
        expect(state.entries[0].message).toBe('Test error');
        expect(state.entries[0].detail).toBe('Detail');
        expect(state.entries[0].source).toBe('TestSource');
        expect(state.unreadCount).toBe(1);
        
        // Verify persisted to localStorage
        const storedData = localStorage.getItem('st:error-log');
        expect(storedData).toBeDefined();
        
        const parsed = JSON.parse(storedData!);
        expect(parsed.state.entries).toHaveLength(1);
        expect(parsed.state.entries[0].message).toBe('Test error');
    });

    it('persists unreadCount to localStorage', () => {
        useErrorLogStore.getState().log('Error 1');
        useErrorLogStore.getState().log('Error 2');
        useErrorLogStore.getState().markAllRead();
        useErrorLogStore.getState().log('Error 3');
        
        const storedData = localStorage.getItem('st:error-log');
        const parsed = JSON.parse(storedData!);
        expect(parsed.state.unreadCount).toBe(1); // Only Error 3 is unread
    });

    it('keeps only last 200 entries', () => {
        // v1.88 raised the cap 100 -> 200 on purpose (every notice now lands in the Bell). Add 201.
        for (let i = 0; i < 201; i++) {
            useErrorLogStore.getState().log(`Error ${i}`);
        }
        
        const state = useErrorLogStore.getState();
        expect(state.entries).toHaveLength(200);
        expect(state.entries[0].message).toBe('Error 200'); // Most recent first
        expect(state.entries[199].message).toBe('Error 1'); // Oldest kept
        
        // Verify persistence also has 100
        const storedData = localStorage.getItem('st:error-log');
        const parsed = JSON.parse(storedData!);
        expect(parsed.state.entries).toHaveLength(200);
    });

    it('markAllRead sets all entries to read and clears unreadCount', () => {
        useErrorLogStore.getState().log('Error 1');
        useErrorLogStore.getState().log('Error 2');
        
        useErrorLogStore.getState().markAllRead();
        
        const state = useErrorLogStore.getState();
        expect(state.unreadCount).toBe(0);
        expect(state.entries.every(e => e.read)).toBe(true);
        
        // Verify persisted
        const storedData = localStorage.getItem('st:error-log');
        const parsed = JSON.parse(storedData!);
        expect(parsed.state.unreadCount).toBe(0);
    });

    it('clearAll removes all entries', () => {
        useErrorLogStore.getState().log('Error 1');
        useErrorLogStore.getState().log('Error 2');
        
        useErrorLogStore.getState().clearAll();
        
        const state = useErrorLogStore.getState();
        expect(state.entries).toHaveLength(0);
        expect(state.unreadCount).toBe(0);
        
        // Verify persisted
        const storedData = localStorage.getItem('st:error-log');
        const parsed = JSON.parse(storedData!);
        expect(parsed.state.entries).toHaveLength(0);
        expect(parsed.state.unreadCount).toBe(0);
    });

    it('setOpen updates visibility state', () => {
        expect(useErrorLogStore.getState().isOpen).toBe(false);
        
        useErrorLogStore.getState().setOpen(true);
        expect(useErrorLogStore.getState().isOpen).toBe(true);
        
        useErrorLogStore.getState().setOpen(false);
        expect(useErrorLogStore.getState().isOpen).toBe(false);
    });
});
