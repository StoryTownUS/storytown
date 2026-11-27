import { describe, it, expect } from 'vitest'
import { AD_TOOLS } from '@/lib/assistant-director/ad-tools'
import { useProjectStore } from '@/stores/project-store'

// Owner: the AD asks before editing. addBibleCards with replace:true overwrites the director's own words → ask first.
// 2026-11-09: only when the card HAS words of its own — a new or empty card has nothing to lose (Lena).
describe('addBibleCards asks before replacing card words', () => {
    const tool = AD_TOOLS.find((t) => t.key === 'addBibleCards')!
    const withMaya = (physicalDescription: string) => useProjectStore.setState({ project: { id: 'p', bibleEntities: [
        { id: 'c1', type: 'character', name: 'Maya', physicalDescription, description: '' },
        { id: 'l1', type: 'location', name: "Rosie's Diner", description: 'chrome and neon' },
    ] } as never })
    it('adding/filling never asks', () => {
        withMaya('red coat')
        expect(tool.destroys!({ cards: { characters: [{ name: 'Maya', physicalDescription: 'x' }] } })).toBeNull()
    })
    it('a replace asks and names the card', () => {
        withMaya('red coat')
        const q = tool.destroys!({ cards: { characters: [{ name: 'Maya', replace: true }], locations: [{ name: "Rosie's Diner" }] } })
        expect(q).toContain('Maya')
        expect(q).not.toContain('Rosie')
    })
    it('a replace on a card with NO words of its own (or a new name) never asks', () => {
        withMaya('')
        expect(tool.destroys!({ cards: { characters: [{ name: 'Maya', replace: true }, { name: 'Lena', replace: true }] } })).toBeNull()
    })
})
