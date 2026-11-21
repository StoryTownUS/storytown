/* t_88288b47 — "turns.map is not a function": an old save held a non-array for a project's
   turns. The store normalises it ONCE at rehydrate (persist `merge`) with a console.warn
   naming the bad type; nobody downstream re-checks. Tests use the exported partialize. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    normaliseSavedADConversation,
    mergeSavedADConversation,
    partializeADConversation,
    useADConversationStore,
    type ADConversationStore,
} from '@/stores/ad-conversation-store';

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { warn.mockRestore(); });

const current = () => useADConversationStore.getState() as ADConversationStore;

describe('AD store rehydrate normalises turns once', () => {
    it.each([
        ['object', { 0: { role: 'user', content: 'hi' } }, 'object'],
        ['string', 'hello', 'string'],
        ['null', null, 'null'],
        ['number', 3, 'number'],
    ])('saved turns as %s → [] + warn naming the type', (_n, bad, typeName) => {
        const saved = normaliseSavedADConversation({ activeProjectId: 'p1', byProject: { p1: bad } });
        expect(saved.byProject.p1).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining(`were ${typeName}, not an array`));
    });

    it('fixes EVERY project, not only the active one (partialize maps them all)', () => {
        const merged = mergeSavedADConversation(
            { activeProjectId: 'p1', byProject: { p1: [{ role: 'user', content: 'ok' }], p2: { broken: true } } },
            current(),
        );
        // AD-M1: turns get their number (seq) on load — the cloud's key and the one-time move's order.
        expect(merged.turns).toEqual([{ role: 'user', content: 'ok', seq: 0 }]);
        expect(merged.byProject.p2).toEqual([]);
        // the real save no longer throws on the old bad project
        expect(() => partializeADConversation(merged)).not.toThrow();
        expect(partializeADConversation(merged).byProject).toEqual({ p1: [{ role: 'user', content: 'ok', seq: 0 }], p2: [] });
    });

    it('a bad active project gives live turns = [] (the overlay can map it)', () => {
        const merged = mergeSavedADConversation({ activeProjectId: 'p1', byProject: { p1: 'nope' } }, current());
        expect(Array.isArray(merged.turns)).toBe(true);
        expect(merged.turns).toEqual([]);
    });

    it('byProject itself not an object → {} + warn', () => {
        const merged = mergeSavedADConversation({ activeProjectId: 'p1', byProject: ['x'] }, current());
        expect(merged.byProject).toEqual({});
        expect(merged.turns).toEqual([]);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('byProject was array'));
    });

    it('a good save passes through untouched, no warning', () => {
        const turns = [{ role: 'assistant', content: 'Shot 1E.' }];
        const merged = mergeSavedADConversation(
            { activeProjectId: 'p1', overlayOpen: true, suppressAutoOpen: false, byProject: { p1: turns } },
            current(),
        );
        expect(merged.turns).toEqual(turns.map((t, i) => ({ ...t, seq: i }))); // AD-M1: numbered on load, nothing else changes
        expect(merged.overlayOpen).toBe(true);
        expect(warn).not.toHaveBeenCalled();
    });

    it('nothing saved → keeps the store defaults', () => {
        const merged = mergeSavedADConversation(undefined, current());
        expect(merged.turns).toEqual(current().turns);
        expect(merged.byProject).toEqual({});
    });
});
