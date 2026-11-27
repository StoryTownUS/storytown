// POD STG FIX LOCK (job pod-stg-fix, live 2026-11-15 on the A100). The maker's Dev Two-Stage (STG 1.0) and ltx-foley
// crashed at SamplerCustomAdvanced: "'AttentionTensorContainer' object has no attribute 'shape'" — ComfyUI >= 0.40 wraps
// attention inputs and our pinned ComfyUI-LTXVideo (44c8a36b) returns the wrapper from STG's skip path
// (https://github.com/Lightricks/ComfyUI-LTXVideo/issues/579). setup-pod.sh applies LTX PR #580's diff, or stops loudly;
// pod-check proves it is there. The recipe keeps the maker's STG; the pod is fixed, not the recipe.
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PATCH_REL = 'gpu-pod/patches/ltxvideo-stg-attention-container.patch';
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const setup = read('gpu-pod/setup-pod.sh');
const patch = read(PATCH_REL);

/** The STG step of setup-pod.sh, run for real against a fake ComfyUI-LTXVideo checkout. */
function runStep(stgPy: string, withPatch = true) {
  const start = setup.indexOf('LTXV_STG=');
  const end = setup.indexOf('if [[ "$ALLOW_LTX23" == "yes" ]]', start);
  const dir = mkdtempSync(join(tmpdir(), 'stgfix-'));
  const node = join(dir, 'ComfyUI/custom_nodes/ComfyUI-LTXVideo');
  mkdirSync(node, { recursive: true });
  writeFileSync(join(node, 'stg.py'), stgPy);
  spawnSync('git', ['init', '-q', node]);
  if (withPatch) { mkdirSync(join(dir, 'patches')); copyFileSync(join(process.cwd(), PATCH_REL), join(dir, 'patches/ltxvideo-stg-attention-container.patch')); }
  writeFileSync(join(dir, 'step.sh'), `set -euo pipefail\nCOMFY="${dir}/ComfyUI"\ndie() { echo "ERROR: $*" >&2; exit 1; }\n${setup.slice(start, end)}`);
  return spawnSync('bash', [join(dir, 'step.sh')], { encoding: 'utf8' });
}

describe('pod STG fix (LTX PR #580)', () => {
  it('the patch is exactly PR #580: the helper + the two `return _attn_tensor(v)` changes, with its header', () => {
    const diff = patch.slice(patch.indexOf('diff --git a/stg.py b/stg.py'));
    const changed = diff.split('\n').filter((l) => /^[+-](?![+-]{2} )/.test(l));
    expect(changed.filter((l) => l.startsWith('-'))).toEqual(['-            return v', '-            return v']);
    const added = changed.filter((l) => l.startsWith('+'));
    expect(added.filter((l) => l === '+            return _attn_tensor(v)')).toHaveLength(2);
    expect(added).toContain('+def _attn_tensor(t):');
    expect(added).toContain('+    return take() if callable(take) and not isinstance(t, torch.Tensor) else t');
    expect(added).toHaveLength(13); // helper (11 lines incl. blanks) + 2 returns — nothing else rides along
    expect((diff.match(/^diff --git/gm) ?? [])).toHaveLength(1);
    expect(patch).toContain('https://github.com/Lightricks/ComfyUI-LTXVideo/issues/579');
    expect(patch).toContain('https://github.com/Lightricks/ComfyUI-LTXVideo/pull/580');
    expect(patch).toMatch(/REMOVE this file .* when the ComfyUI-LTXVideo pin moves past\s+the upstream merge/s);
  });

  it('setup-pod.sh applies it right after the custom-node checkout, check first, and dies loudly', () => {
    const loop = setup.indexOf('for entry in "${CUSTOM_NODES[@]}"');
    const step = setup.indexOf('LTXV_STG=');
    expect(loop).toBeGreaterThan(0);
    expect(step).toBeGreaterThan(loop);
    expect(step).toBeLessThan(setup.indexOf('if [[ "$ALLOW_LTX23" == "yes" ]]'));
    expect(setup).toMatch(/apply --check "\$STG_PATCH" \\\n\s+\|\| die /);
    expect(setup).toMatch(/apply "\$STG_PATCH" \|\| die /);
    expect(setup).toMatch(/\[\[ -f "\$STG_PATCH" \]\] \|\| die /);
  });

  it('really runs: a stg.py it cannot patch FAILS loudly; a missing patch file FAILS; an already-fixed one passes', () => {
    const bad = runStep('def stg_attention():\n    return v\n');
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toContain('STG fix patch does NOT apply');
    const missing = runStep('return v\n', false);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain('STG fix patch missing');
    const fixed = runStep('            return _attn_tensor(v)\n');
    expect(fixed.status, fixed.stderr).toBe(0);
    expect(fixed.stdout).toContain('already has the STG fix');
    const upstream = runStep('            return v.take()\n'); // LTX's own 339ecc13 form
    expect(upstream.status, upstream.stderr).toBe(0);
  });

  it('pod-check proves it on ComfyUI >= 0.40 and names it on the ready line', () => {
    const check = read('gpu-pod/pod-check.sh');
    expect(check).toMatch(/sort -V/);
    expect(check).toContain('0.40');
    expect(check).toMatch(/row no "STG fix/);
    expect(check).toContain('+ STG fix (LTX PR #580)');
  });

  it('the patch reaches the pod: both kit lists and connect.sh setup carry it', () => {
    for (const f of ['scripts/build-gpu-kit.mjs', 'gpu-pod/run/gpu-run.ts', 'gpu-pod/connect.sh']) expect(read(f), f).toContain('ltxvideo-stg-attention-container.patch');
    expect(read('src/lib/cloud-gpu/gpu-kit.generated.ts')).toContain(PATCH_REL);
  });

  it('foley runs the maker STG (1.0) again — no kept difference claims it is off', () => {
    const wf = JSON.parse(read('workflows/ltx-foley/workflow.json'));
    expect([wf['14'].inputs.stg, wf['15'].inputs.stg]).toEqual([1, 1]);
    expect(read('workflows/ltx-foley/maker-diff.json')).not.toMatch(/"input": "stg"/);
    expect(read('workflows/ltx-foley/manifest.json')).not.toContain('held at 0');
  });
});
