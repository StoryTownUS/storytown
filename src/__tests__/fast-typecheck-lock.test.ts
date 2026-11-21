/**
 * LOCK (owner 2026-11-15): TypeScript 7 (tsgo) runs NEXT TO the classic checker, never instead of it.
 * Builders use `npm run check:types:fast` (≈12× faster) while working; the required check stays `tsc --noEmit`
 * on TypeScript 5 until TS 7.1 restores the compiler API the rest of our tooling needs. Switch then, on purpose.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
const tsVersion = JSON.parse(readFileSync(join(process.cwd(), 'node_modules/typescript/package.json'), 'utf8')).version as string;

describe('fast typecheck sits next to the required one', () => {
    it('check:types:fast is tsgo, pinned exactly', () => {
        expect(pkg.scripts['check:types:fast']).toBe('tsgo --noEmit');
        expect(pkg.devDependencies['@typescript/native-preview']).toMatch(/^\d+\.\d+\.\d+-dev\.\d+\.\d+$/);
    });
    it('the required `tsc` is still the classic TypeScript 5 (no package shadows its command)', () => {
        expect(pkg.devDependencies.typescript ?? pkg.dependencies?.typescript).toBe('^5');
        expect(tsVersion.startsWith('5.')).toBe(true);
        const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
        expect(Object.entries(all).filter(([n, v]) => n !== 'typescript' && /npm:typescript@/.test(v))).toEqual([]);
    });
});
