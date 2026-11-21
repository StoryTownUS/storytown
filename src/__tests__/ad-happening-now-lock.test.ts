/* @vitest-environment jsdom */
/* LOCK — WHAT'S HAPPENING NOW: ONE FEED, TWO READERS (owner 2026-11-14: "Whatever the Bell tells the user, the AD must
   already know before it answers anything. It's not about the GPU — it's the harness."). LOCKS.md rows 2026-11-14.
   1. Every AD state report carries the block, built from the Bell store (a red added to the store is in the next report).
   2. Read reds drop out; ongoing ambers (live GPU, "Not saved") stay; lines since the AD's previous turn are in.
   3. Size cap ~1.5 KB with an "N more" line.
   4. Honesty: a reply against the block ("pod X rented" while no GPU; "nothing is wrong" with an unread red) is held.
   5. A NEW red → ONE AD chat line (same words, app line), never repeated; ambers are not posted from the Bell.
   6. Silenced routine notices never appear (they never reach the store; the block reads only the store). */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { useErrorLogStore, bell, newReds } from '@/stores/error-log-store';
import { useADConversationStore } from '@/stores/ad-conversation-store';
import { useCloudGpuStore, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import {
  gatherHappeningNow, happeningNowLines, sinceLastTurn, HAPPENING_MAX_CHARS, HAPPENING_RULE,
} from '@/lib/assistant-director/ad-state-report';
import { checkReply, sendBackNote } from '@/lib/assistant-director/ad-honesty';

const rental = (p: Partial<Rental> = {}): Rental => ({
  podId: 'pod123', url: 'https://pod123-8888.proxy.runpod.net', token: 'T', gpu: 'NVIDIA A100-SXM4-80GB', costPerHr: 2.4,
  maxHours: 5, profile: 'render', rentedAt: new Date(Date.now() - 30 * 60_000).toISOString(), phase: 'ready', detail: 'ready',
  minutesLeft: 200, busyWith: [], idleSince: Date.now(), idleWarned: false, lastChecked: Date.now(), freeGb: 41, ...p,
});
let turn = 100;
const report = async () => (await gatherHappeningNow(++turn)).join('\n'); // a new director message each call
const appLines = () => useADConversationStore.getState().turns.filter((t) => t.appLine).map((t) => t.step);

beforeEach(() => {
  useErrorLogStore.setState({ entries: [], unreadCount: 0, isOpen: false, flash: null });
  useCloudGpuStore.setState({ rental: null, lastError: null });
  useADConversationStore.setState({ activeProjectId: 'p1', jobProjectId: null, turns: [], byProject: {} });
});

describe('1. the block is the Bell store, read on every AD turn', () => {
  it('a red added to the store is in the next report, with its id and the rule', async () => {
    await report();
    bell('Render failed: ComfyUI refused the job', 'error', undefined, 'Muybridge');
    const id = useErrorLogStore.getState().entries[0].id;
    const r = await report();
    expect(r).toContain("WHAT'S HAPPENING NOW");
    expect(r).toContain(HAPPENING_RULE);
    expect(r).toMatch(new RegExp(`RED \\(unread\\) · \\d\\d:\\d\\d · id ${id} · Muybridge: Render failed: ComfyUI refused the job`));
  });
  it('gatherStateReport wires it in (the one report every AD call gets)', () => {
    const src = readFileSync('src/lib/assistant-director/ad-state-report.ts', 'utf8');
    expect(src).toMatch(/happening: await gatherHappeningNow\(/);
    expect(src).toMatch(/useErrorLogStore\.getState\(\)\.entries/); // the Bell's own list — never a second one
  });
});

describe('2. reds drop out once read; ongoing ambers stay; new since last turn is in', () => {
  it('read red drops out; a live GPU and "Not saved" stay', async () => {
    useCloudGpuStore.setState({ rental: rental() });
    bell('Upload failed', 'error');
    await report();
    useErrorLogStore.getState().markAllRead();
    const r = await report();
    expect(r).not.toContain('Upload failed');
    expect(r).toMatch(/Cloud GPU: .* \(pod pod123\) · ready .*billing: running since/);
    expect(r).toContain('Cloud GPU free disk: 41 GB');
  });
  it('no GPU → says so; an unread amber stays until read', async () => {
    bell('The cloud GPU was idle for 15 min', 'warning', undefined, 'Cloud GPU');
    await report();
    const r = await report();
    expect(r).toContain('Cloud GPU: none rented');
    expect(r).toContain('AMBER (unread)');
  });
  it('a success since the previous turn is in once, then gone the turn after', () => {
    const t0 = 1_000_000;
    sinceLastTurn(500, t0);
    const s1 = sinceLastTurn(501, t0 + 10);
    const entries = [{ id: 'a', timestamp: t0 + 5, message: 'Picture made', kind: 'success' as const, read: true }];
    expect(happeningNowLines(entries, s1, []).join('\n')).toContain('Picture made');
    const s2 = sinceLastTurn(502, t0 + 20);
    expect(happeningNowLines(entries, s2, []).join('\n')).not.toContain('Picture made');
  });
});

describe('3. size cap', () => {
  it('stays near 1.5 KB and says how many more', () => {
    const entries = Array.from({ length: 60 }, (_, i) => ({ id: `e${i}`, timestamp: 2_000_000 - i, message: `Render ${i} failed: the engine said no`, kind: 'error' as const, read: false }));
    const out = happeningNowLines(entries, 0, ['Cloud GPU: none rented.']);
    expect(out.join('\n').length).toBeLessThanOrEqual(HAPPENING_MAX_CHARS + 60);
    expect(out.at(-1)).toMatch(/^ {2}… \d+ more in the Bell \(older\)\.$/);
    expect(out[2]).toContain('id e0'); // newest first
  });
});

describe('4. honesty: a reply against the block is held', () => {
  it('"pod X rented" while the block says no GPU → held; true when one is', () => {
    const v = checkReply('Pod abc123 rented — it is booting now.', [], undefined, { gpuRented: false, unreadReds: [] });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.kind).toBe('contradicts-now');
      expect(sendBackNote(v)).toContain("WHAT'S HAPPENING NOW");
    }
    expect(checkReply('Pod abc123 rented — it is booting now.', [], undefined, { gpuRented: true, unreadReds: [] }).ok).toBe(true);
    expect(checkReply('No GPU is running right now.', [], undefined, { gpuRented: false, unreadReds: [] }).ok).toBe(true);
    expect(checkReply('The GPU was running earlier.', [], undefined, { gpuRented: false, unreadReds: [] }).ok).toBe(true);
  });
  it('"nothing is wrong" with an unread red → held; fine with none', () => {
    const facts = { gpuRented: false, unreadReds: ['Render failed: ComfyUI refused the job'] };
    const v = checkReply('Nothing is wrong — everything is fine.', [], undefined, facts);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.fact).toContain('ComfyUI refused');
    expect(checkReply('Nothing is wrong — everything is fine.', [], undefined, { gpuRented: false, unreadReds: [] }).ok).toBe(true);
  });
  it('a past outcome said as now stays stale-outcome (reused, not a second checker)', () => {
    const v = checkReply('The GPU setup failed.', [], undefined, { gpuRented: false, unreadReds: [] });
    expect(!v.ok && v.kind).toBe('stale-outcome');
  });
  it('both AD reply paths pass the live facts', () => {
    expect(readFileSync('src/lib/assistant-director/ad-loop.ts', 'utf8')).toMatch(/checkReply\(text, receipts, io\.brain\?\.\(\), await nowFacts\(lastDirector(?:, notesSinceDirector\(thread\(\)\))?\)\)/); // F3 KR-4: + the director's words
    expect(readFileSync('src/lib/assistant-director/ad-media-wrapup.ts', 'utf8')).toMatch(/await nowFacts\(\)\)/);
  });
});

describe('5. a new red → one AD chat line', () => {
  it('posted once with the Bell words; a repeat folds and is not posted again; amber is not posted', async () => {
    bell('Voice failed: ElevenLabs said the key is wrong', 'error');
    await vi.waitFor(() => expect(appLines()).toContain('Voice failed: ElevenLabs said the key is wrong'));
    bell('Voice failed: ElevenLabs said the key is wrong', 'error');
    bell('Low disk on the GPU', 'warning');
    await new Promise((r) => setTimeout(r, 30));
    expect(appLines().filter((l) => l === 'Voice failed: ElevenLabs said the key is wrong')).toHaveLength(1);
    expect(appLines()).not.toContain('Low disk on the GPU');
  });
  it('newReds: only new ids, only reds, never old-session ones', () => {
    const a = { id: 'a', timestamp: 10, message: 'x', kind: 'error' as const, read: false };
    const b = { id: 'b', timestamp: 20, message: 'y', kind: 'error' as const, read: false };
    expect(newReds([a], [b, a], 0)).toEqual([b]);
    expect(newReds([], [b, a], 15)).toEqual([b]);
    expect(newReds([], [{ ...b, kind: 'warning' as const }], 0)).toEqual([]);
  });
});

describe('6. silenced routine notices never appear', () => {
  it('no source rings them, and the block lists only what the store holds', async () => {
    const all = ['src/components/vpb/ltx/ltx-persist.ts', 'src/components/vpb/ltx/LtxEditorMount.tsx', 'src/stores/project-store.ts']
      .map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const re of [/bell\(\s*'Timeline saved'/, /Timeline opened \(/, /bell\(\s*'Project saved'/, /bell\(\s*`Opened \$\{project/]) expect(all).not.toMatch(re);
    bell('Shot 2 made', 'success');
    const ids = useErrorLogStore.getState().entries.map((e) => e.id);
    const shown = [...(await report()).matchAll(/ id ([^\s:]+)/g)].map((m) => m[1]);
    for (const id of shown) expect(ids).toContain(id);
  });
});
