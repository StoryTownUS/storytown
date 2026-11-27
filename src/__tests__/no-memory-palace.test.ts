/* AD-M0 — the old cloud memory ("Memory Palace") is retired.
   Nothing in src/ may call its routes or client again, and the files stay gone. */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const SRC = join(ROOT, 'src');

function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p, out);
        else if (/\.(ts|tsx)$/.test(name)) out.push(p);
    }
    return out;
}

describe('AD-M0 · Memory Palace retired', () => {
    it('its routes, client, embedder, hooks and phone capture screen are deleted', () => {
        for (const rel of [
            'src/app/api/palace',
            'src/lib/mempalace-client.ts',
            'src/lib/palace-formatter.ts',
            'src/lib/embed.ts',
            'src/hooks/use-context-sync.ts',
            'src/hooks/use-performance-takes.ts',
            'src/app/mobile/CaptureScreen.tsx',
        ]) {
            expect(existsSync(join(ROOT, rel)), rel).toBe(false);
        }
    });

    it('no source file calls /api/palace or imports the old client', () => {
        const self = join(SRC, '__tests__', 'no-memory-palace.test.ts');
        const hits = walk(SRC)
            .filter((f) => f !== self)
            .filter((f) => /\/api\/palace|mempalace-client|palace-formatter|@\/lib\/embed['"]/.test(readFileSync(f, 'utf8')))
            .map((f) => f.slice(ROOT.length + 1));
        expect(hits).toEqual([]);
    });

    it('the unapplied drop migration exists and drops every palace table', () => {
        const sql = readFileSync(join(ROOT, 'supabase/migrations/016_drop_memory_palace_tables.sql'), 'utf8');
        for (const t of ['palace_memories', 'palace_triples', 'palace_takes', 'palace_context']) {
            expect(sql).toMatch(new RegExp(`drop table if exists ${t}\\b`));
        }
        expect(sql).toMatch(/NOT APPLIED/);
    });
});
