// Live Step 4 (2026-11-14): the trainer check marked the DFR pipeline FAILED because nanobind prints leak warnings
// to stderr when Python EXITS — after a successful import printed "ok". The check read the last line of stdout+stderr,
// so one harmless warning stopped a whole rented GPU. Lock: stdout decides; a real import error still fails loudly.
// Also: a failed setup is never a green notice, and its reason survives the stop (it is what the Usage row says).
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const SH = readFileSync(join(__dirname, '../../gpu-pod/train-check.sh'), 'utf8');
// the DFR lines exactly as shipped, run with a fake python
const dfrBlock = SH.split('\n').filter((l) => /dfr_err|DFR pipeline/.test(l)).join('\n');

function runWithFakePython(stdout: string, stderr: string, code = 0): string {
  const d = mkdtempSync(join(tmpdir(), 'dfr-'));
  const py = join(d, 'py');
  writeFileSync(join(d, 'out'), stdout); writeFileSync(join(d, 'err'), stderr);
  writeFileSync(py, `#!/bin/bash\ncat '${d}/out'\ncat '${d}/err' >&2\nexit ${code}\n`);
  chmodSync(py, 0o755);
  const script = `PY=${py}\nrow(){ echo "$1|$2|$3"; }\n${dfrBlock}\n`;
  return execFileSync('bash', ['-c', script]).toString();
}

describe('trainer check: DFR pipeline', () => {
  it('import ok + nanobind leak warnings at exit → ok (was a false failure that stopped the GPU)', () => {
    const out = runWithFakePython('ok\n', 'nanobind: leaked 3 instances!\nSee https://nanobind.readthedocs.io/en/latest/refleaks.html\n');
    expect(out).toMatch(/^ok\|DFR pipeline/m);
  });
  it('a real import error still fails, with its own words (not the leak noise)', () => {
    const out = runWithFakePython('', "ModuleNotFoundError: No module named 'ltx_pipelines'\nnanobind: leaked 1 instances!\n", 1);
    expect(out).toMatch(/^no\|DFR pipeline/m);
    expect(out).toContain('ModuleNotFoundError');
  });
});

describe('a failed GPU setup is loud and keeps its reason', () => {
  const clock = readFileSync(join(__dirname, '../components/CloudGpuClock.tsx'), 'utf8');
  const gpu = readFileSync(join(__dirname, '../lib/cloud-gpu/cloud-gpu.ts'), 'utf8');
  it('setup failure → error notice, never success (owner 2026-11-14: said by announceGpuEnd, kind from gpuEndKind)', () => {
    expect(clock).toMatch(/if \(r\.phase === 'failed'\) return void stopNow\('setup-failed'\)/);
    expect(clock).toMatch(/announceGpuEnd\(end, before\)/);
    expect(gpu).toMatch(/stopError \|\| end === 'setup-failed' \|\| end === 'gone' \? 'error' : 'warning'/);
  });
  it('stop keeps a failed rental’s reason (Usage row error ≠ "stopping…")', () => {
    expect(gpu).toMatch(/r\.phase === 'failed' \? \{ detail: r\.detail \}/);
  });
});
