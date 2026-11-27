// Live Step 4 run 2 (2026-11-14): setup failed with "fatal: destination path '…/custom_nodes/comfyui_controlnet_aux'
// already exists and is not an empty directory". The model download runs IN PARALLEL with setup-pod.sh and had already
// written the DWPose model into that node's ckpts/ folder, so `git clone` refused. Lock: clone_at turns an existing,
// non-empty folder into the pinned repo in place and keeps the downloaded files.
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const SH = join(__dirname, '../../gpu-pod/setup-pod.sh');
const cloneAt = readFileSync(SH, 'utf8').match(/^clone_at\(\) \{[\s\S]*?^\}/m)?.[0] ?? '';

function run(script: string): string {
  return execFileSync('bash', ['-c', script], { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } }).toString();
}

describe('setup-pod clone_at vs the parallel model download', () => {
  it('a node folder that already holds downloaded models becomes the pinned repo; the models stay', () => {
    const out = run(`set -e; T=$(mktemp -d)
      git init -q "$T/src"; git -C "$T/src" -c user.email=a@b -c user.name=a commit -q --allow-empty -m one
      PIN=$(git -C "$T/src" rev-parse HEAD)
      mkdir -p "$T/node/ckpts/hr16"; echo model > "$T/node/ckpts/hr16/dw.pt"
      die(){ echo "DIE $*"; exit 1; }
      ${cloneAt}
      clone_at "$T/node" "file://$T/src" "$PIN" >/dev/null
      echo "head=$(git -C "$T/node" rev-parse HEAD) pin=$PIN model=$(cat "$T/node/ckpts/hr16/dw.pt")"`);
    const m = out.match(/head=(\w+) pin=(\w+) model=(\w+)/);
    expect(m?.[1]).toBe(m?.[2]);
    expect(m?.[3]).toBe('model');
  });
  it('an empty/missing folder still clones normally', () => {
    const out = run(`set -e; T=$(mktemp -d)
      git init -q "$T/src"; git -C "$T/src" -c user.email=a@b -c user.name=a commit -q --allow-empty -m one
      PIN=$(git -C "$T/src" rev-parse HEAD); die(){ echo "DIE $*"; exit 1; }
      ${cloneAt}
      clone_at "$T/fresh" "file://$T/src" "$PIN" >/dev/null; git -C "$T/fresh" rev-parse HEAD; echo "$PIN"`);
    const [a, b] = out.trim().split('\n');
    expect(a).toBe(b);
  });
});
