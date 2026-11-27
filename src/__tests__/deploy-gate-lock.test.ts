/* GUARD Q1 lock (owner 2026-11-18): GitHub keeps the code honest.
   - `.github/workflows/tests.yml` runs the FULL vitest suite on PRs to main + pushes to main, sharded, with ONE
     summary job named exactly `tests` that needs every shard;
   - `scripts/deploy-gate.mjs <sha>` passes ONLY when typecheck, tests and every check main requires are `success`
     (run here against a fake `gh` on PATH — no network, no token);
   - AGENTS.md says the gate must pass before any live deploy. */
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(root, p), 'utf8');

describe('GUARD Q1 — full suite on GitHub + the go-live gate', () => {
    it('tests.yml: PR + push to main, full vitest sharded, one `tests` job needing every shard', () => {
        const y = read('.github/workflows/tests.yml');
        expect(y).toMatch(/pull_request:\s*\n\s*branches: \[main\]/);
        expect(y).toMatch(/push:\s*\n\s*branches: \[main\]/);
        expect(y).toContain('npx vitest run --shard=${{ matrix.shard }}/');
        expect(y).not.toMatch(/vitest run [^\n]*src\//); // no file filter: the WHOLE suite
        expect(y).toMatch(/\n {2}tests:\n {4}name: tests\n {4}needs: shard\n {4}if: always\(\)/);
        expect(y).toContain('test "${{ needs.shard.result }}" = "success"');
    });

    it('package.json + AGENTS.md wire the gate', () => {
        expect(JSON.parse(read('package.json')).scripts['deploy:gate']).toBe('node scripts/deploy-gate.mjs');
        expect(read('AGENTS.md')).toContain('Before any live deploy: `npm run deploy:gate -- <sha>` must pass');
        expect(read('AGENTS.md')).toContain('An admin merge never excuses a red check.');
    });

    // Fake `gh api --paginate --slurp <path>`: answers from a JSON map (path prefix → slurped pages).
    function gate(runs: { name: string; status: string; conclusion: string | null; id?: number }[], rulesetChecks: string[] = ['typecheck']) {
        const dir = mkdtempSync(path.join(tmpdir(), 'gate-'));
        const answers = {
            'repos/StoryTownUS/story-town/rules/branches/main': [[{ type: 'required_status_checks', parameters: { required_status_checks: rulesetChecks.map(context => ({ context })) } }]],
            'check-runs': [{ check_runs: runs.map((r, i) => ({ id: r.id ?? i + 1, html_url: 'u', ...r })) }],
            'statuses': [[]],
        };
        writeFileSync(path.join(dir, 'answers.json'), JSON.stringify(answers));
        writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env node
const a = require(${JSON.stringify(path.join(dir, 'answers.json'))}); const p = process.argv.at(-1);
if (p.includes('/protection/')) { process.stderr.write('HTTP 404'); process.exit(1); }
const k = Object.keys(a).find(k => p.includes(k)); process.stdout.write(JSON.stringify(a[k]));`);
        chmodSync(path.join(dir, 'gh'), 0o755);
        const r = spawnSync(process.execPath, [path.join(root, 'scripts/deploy-gate.mjs'), 'abc1234'], {
            encoding: 'utf8', env: { ...process.env, PATH: `${dir}${path.delimiter}${process.env.PATH}` },
        });
        rmSync(dir, { recursive: true, force: true });
        return { code: r.status, out: r.stdout + r.stderr };
    }
    const ok = (name: string) => ({ name, status: 'completed', conclusion: 'success' });

    it('passes only when typecheck, tests and every ruleset check are green', () => {
        expect(gate([ok('typecheck'), ok('tests'), ok('shard thing')]).code).toBe(0);
        const red = gate([ok('typecheck'), { name: 'tests', status: 'completed', conclusion: 'failure' }]);
        expect(red.code).toBe(1);
        expect(red.out).toMatch(/RED\s+tests: failure/);
        const pending = gate([ok('typecheck'), { name: 'tests', status: 'in_progress', conclusion: null }]);
        expect(pending.code).toBe(1);
        expect(pending.out).toMatch(/PENDING\s+tests: in_progress/);
        expect(gate([ok('typecheck')]).out).toMatch(/MISSING\s+tests/);
        expect(gate([ok('typecheck'), ok('tests')], ['typecheck', 'lab-lock']).code).toBe(1); // a ruleset check that never ran
        expect(gate([ok('typecheck'), { name: 'tests', status: 'completed', conclusion: 'skipped' }]).code).toBe(1);
    });

    it('a re-run: the newest run of a check decides', () => {
        expect(gate([ok('typecheck'), { name: 'tests', status: 'completed', conclusion: 'failure', id: 1 }, { ...ok('tests'), id: 2 }]).code).toBe(0);
        expect(gate([ok('typecheck'), { ...ok('tests'), id: 1 }, { name: 'tests', status: 'completed', conclusion: 'failure', id: 2 }]).code).toBe(1);
    });
});
