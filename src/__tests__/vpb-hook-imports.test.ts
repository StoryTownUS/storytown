/* t_88288b47 — Storyboard "useEffect is not defined": a component calling a React hook it
   never imported. tsc can miss it (.js/.jsx, // @ts-nocheck), so this guard reads every
   file under src/components/vpb and fails when a bare hook call has no import from 'react'. */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const HOOKS = ['useEffect', 'useState', 'useRef', 'useMemo', 'useCallback', 'useLayoutEffect', 'useContext', 'useReducer'];

function walk(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(n) ? [p] : [];
    });
}

/** Strip comments so a hook named in a comment isn't counted as a call. */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('src/components/vpb — every React hook used is imported', () => {
    it('no bare hook call without an import from react', () => {
        const missing: string[] = [];
        for (const f of walk('src/components/vpb')) {
            const src = stripComments(readFileSync(f, 'utf8'));
            const imported = [...src.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]react['"]/g)].map((m) => m[1]).join(' ');
            for (const h of HOOKS) {
                const bareCall = new RegExp(`(^|[^.\\w])${h}\\s*[(<]`).test(src);
                const declaredLocally = new RegExp(`(function|const|let|var)\\s+${h}\\b`).test(src);
                if (bareCall && !declaredLocally && !new RegExp(`\\b${h}\\b`).test(imported)) missing.push(`${f}: ${h}`);
            }
        }
        expect(missing).toEqual([]);
    });
});
