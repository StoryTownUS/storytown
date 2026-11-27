import { describe, it, expect } from 'vitest'
import { isPromise } from '@/lib/assistant-director/ad-honesty'

// Live miss 2026-10-31: "Checking Shot 1E next." ended a 6-shot job silently at shot 4.
describe('an announced next step without "I" is still a promise', () => {
    it.each(['Checking Shot 1E next.', 'Reading shot 1E now.', 'Now cutting the North wall for 1D first.', 'Next, writing the Prompt Composer paragraph for 1C now.'])('%s', (s) => {
        expect(isPromise(s)).toBe(true)
    })
    it.each(['No changes or pictures.', 'Checking the plan, all six cameras are fine.', 'Nothing changed.', 'The lighting is warm now.', 'Building on that, 1C is the strongest shot.'])('not a promise: %s', (s) => {
        expect(isPromise(s)).toBe(false)
    })
})
