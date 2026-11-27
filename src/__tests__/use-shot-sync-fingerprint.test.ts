/* The storyboard card must update when ONLY a shot's picture description changes
   (the AD's "Send to 1B" writes subjectDescription). use-shot-sync.ts memoizes the
   derived shot list by a fingerprint; it must include the description's CONTENT —
   a new description of the same length has to change it too (Axon review, v1.18). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

describe('use-shot-sync fingerprint reacts to a new picture description', () => {
    const src = readFileSync(join(__dirname, '../hooks/use-shot-sync.ts'), 'utf8');
    const line = src.split('\n').find((l) => l.includes('const fingerprint = sorted.map'));
    const hashSrc = /function textHash[\s\S]*?\n}\n/.exec(src)?.[0];

    it('the fingerprint hashes subjectDescription', () => {
        expect(line).toMatch(/textHash\(r\.subjectDescription\)/);
        expect(hashSrc).toBeTruthy();
    });

    it('same-length different text → different fingerprint', () => {
        // eslint-disable-next-line no-new-func
        const textHash = new Function(`${hashSrc!.replace(/\(s\?: string\): string/, '(s)')}; return textHash;`)() as (s?: string) => string;
        const a = 'Nous holds a tiny Earth in her palm.';
        const b = 'Nous holds a small orb in her hand..';
        expect(a.length).toBe(b.length);
        expect(textHash(a)).not.toBe(textHash(b));
        expect(textHash(a)).toBe(textHash(a));
        expect(textHash(undefined)).toBe('0');
    });
});
