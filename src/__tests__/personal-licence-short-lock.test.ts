import { describe, expect, it } from 'vitest';
import { LICENCE_IN_SHORT } from '@/components/personal-account/PersonalAccountGate';
import { MUST_STAY_LINE } from '@/lib/credits';

// Owner 2026-11-27: the licence summary shows on hover over "I agree"; Licence 3.D ("must stay") must be in it.
describe('licence in short (hover on "I agree")', () => {
    it('carries the must-stay line and the paid-licence rules', () => {
        expect(LICENCE_IN_SHORT).toContain(MUST_STAY_LINE);
        expect(LICENCE_IN_SHORT.join(' ')).toMatch(/paid licence/);
        expect(LICENCE_IN_SHORT.join(' ')).toMatch(/one account per student/);
    });
});
