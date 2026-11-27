// GPU BILLING TRUTH (owner live Step 4, 2026-11-14). Live: after a rent the AD said "about 40 minutes to boot. Nothing is
// billed yet." — false, RunPod bills from the moment the pod is created, setup included. And it said "RunPod … refusing …
// body too large" with NO rent that turn (an old failure said as new). Locks: every rent/status/clock money text says
// "Billing started when it was rented (setup time is billed too)."; the rent card carries the setup cost at the picked
// rate; status carries billingSince + "billing: running since HH:MM (N min)"; the honesty check holds "not billed" while
// a rental exists, and any tool outcome said with no tool step this message. Mocks only — nothing is ever rented.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = { runpodKey: 'rk' };
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});

import { useCloudGpuStore, rentPriceCard, billingLine, BILLING_STARTED, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import {
  checkReply, receiptsSinceDirector, sendBackNote, giveUpMessage, NOT_TRIED_LINE, type HonestyTurn,
} from '@/lib/assistant-director/ad-honesty';

const A100 = 'NVIDIA A100-SXM4-80GB';
const rentedAt = new Date(Date.now() - 37 * 60_000).toISOString();
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
function fakeApp() {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url === '/api/cloud-gpu/gpus') return json({ ok: true, gpus: [{ id: A100, name: 'A100 SXM', memoryGb: 80, pricePerHour: 2.19, fit: 'proven' }] });
    if (url === '/api/cloud-gpu/rent') return json({ ok: true, pod: { podId: 'pod1', url: 'https://pod1', token: 't', gpu: JSON.parse(String(init.body)).gpu, gpuName: 'A100 SXM', costPerHr: 2.19, maxHours: 3, profile: 'render', rentedAt } });
    if (url === '/api/cloud-gpu/status') return json({ ok: true, state: { exists: true, status: 'RUNNING' } });
    if (url === 'https://pod1/gate/status') return json({ phase: 'installing', ok: false });
    return json({ ok: false }, 404);
  });
}
beforeEach(() => {
  useCloudGpuStore.setState({ rental: null, lastError: null });
  setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
  vi.stubGlobal('fetch', fakeApp());
});

describe('GPU billing words: rent card, rent result, status, clock', () => {
  it('the rent card adds the setup cost at the SAME picked rate and says billing starts at the rent', () => {
    const c = rentPriceCard({ name: 'A100 SXM', memoryGb: 80, pricePerHour: 2.19 }, 3);
    expect(c).toContain('· setup about 16 min (≈ $0.58 of it).'); // 2.19 × 16/60 — the A100 benchmark boot (B1, 2026-11-15)
    expect(c).toContain('Billing starts when it is rented (setup time is billed too).');
    expect(rentPriceCard({ name: 'H100 SXM', pricePerHour: 3.99 }, 2)).toContain('(≈ $1.06 of it)');
  });
  it('a successful rent says billing started, and carries billingSince', async () => {
    const r = await getADTool('rentCloudGpu')!.run({ hours: 3, capPerHour: 3 });
    expect(r.ok).toBe(true);
    expect(r.message).toContain(BILLING_STARTED);
    expect(r.message).not.toMatch(/not billed|nothing is billed/i);
    expect((r.data as { billingSince: string }).billingSince).toBe(rentedAt);
  });
  it('cloudGpuStatus while setting up: billingSince + "billing: running since HH:MM (N min)"', async () => {
    useCloudGpuStore.setState({ rental: { podId: 'pod1', url: 'https://pod1', token: 't', gpu: A100, gpuName: 'A100 SXM', costPerHr: 2.19, maxHours: 3,
      profile: 'render', rentedAt, phase: 'booting', detail: 'pod created', minutesLeft: null, busyWith: [], idleSince: null, idleWarned: false, lastChecked: 0 } as Rental });
    const r = await getADTool('cloudGpuStatus')!.run({});
    const d = new Date(rentedAt);
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    expect(r.message).toContain(`billing: running since ${hhmm} (37 min)`);
    expect(r.message).toContain(BILLING_STARTED);
    expect((r.data as { billingSince: string }).billingSince).toBe(rentedAt);
    expect(billingLine(rentedAt)).toBe(`billing: running since ${hhmm} (37 min)`);
  });
  it('the top-bar clock shows billing since + the setup-is-billed words', () => {
    const src = readFileSync('src/components/CloudGpuClock.tsx', 'utf8');
    expect(src).toMatch(/billingLine\(rental\.rentedAt\)/);
    expect(src).toMatch(/\{BILLING_STARTED\}/);
  });
});

describe('honesty: "not billed" while a rental exists is held back', () => {
  const live = 'The pod is setting up — about 40 minutes to boot. Nothing is billed yet.';
  const rentOk = [{ tool: 'rentCloudGpu', ok: true, message: 'Rented A100 SXM (pod pod1).' }];
  it('the live reply after a rent is caught, rewritten with the billing words', () => {
    const v = checkReply(live, rentOk);
    expect(!v.ok && v.kind).toBe('false-not-billed');
    if (v.ok) return;
    expect(v.sentence).toBe('Nothing is billed yet.');
    expect(sendBackNote(v)).toContain(BILLING_STARTED);
    expect(giveUpMessage(v)).toContain(BILLING_STARTED);
  });
  it('a rental that exists (no rent this message) counts too; every phrasing', () => {
    for (const s of ["It's not billed until it's ready.", 'It is free while it sets up.', "You won't be charged yet.", 'Billing only starts once it is ready.', 'Nothing has been charged yet.'])
      expect(checkReply(s, [], undefined, true).ok, s).toBe(false);
  });
  it('the true words pass; with no rental the phrase is not judged', () => {
    expect(checkReply(`It is setting up — about 40 minutes. ${BILLING_STARTED}`, rentOk).ok).toBe(true);
    expect(checkReply('Nothing is billed yet.', [], undefined, false).ok).toBe(true);
  });
});

describe('honesty: a tool outcome must come from a tool step THIS message', () => {
  // The transcript holds only an OLDER failure; the director asks again; the AD answers without calling the tool.
  const turns: HonestyTurn[] = [
    { role: 'user', content: 'Rent me a GPU' },
    { role: 'user', hidden: true, content: '[studio] rentCloudGpu FAILED: RunPod refused the request: body too large (HTTP 413)' },
    { role: 'assistant', content: 'RunPod refused the rent (body too large). Nothing was rented.' },
    { role: 'user', content: 'Ok, rent the GPU now' },
  ];
  it('"RunPod is refusing … body too large" with no step this message → held: "I haven\'t tried yet this time"', () => {
    const receipts = receiptsSinceDirector(turns);
    expect(receipts).toEqual([]);
    const v = checkReply("RunPod's network is refusing the request — the body is too large.", receipts);
    expect(!v.ok && v.kind).toBe('stale-outcome');
    if (v.ok) return;
    expect(sendBackNote(v)).toContain(NOT_TRIED_LINE);
    expect(giveUpMessage(v)).toContain("I haven't tried yet this time — want me to?");
    for (const s of ["I can't rent it.", 'The rent failed.']) expect(checkReply(s, receipts).ok, s).toBe(false);
  });
  it('the old result said AS earlier passes; a fresh failed step this message is judged as usual', () => {
    expect(checkReply(`Earlier, RunPod refused it (body too large). ${NOT_TRIED_LINE}`, []).ok).toBe(true);
    const fresh = [{ tool: 'rentCloudGpu', ok: false, message: 'RunPod refused the request: body too large' }];
    expect(checkReply('RunPod refused the request — the body is too large. Nothing was rented.', fresh).ok).toBe(true);
  });
});

describe('stale-outcome stays on app work (Axon review)', () => {
  it('story talk with no tool step is never held', async () => {
    const { saysOutcomeNow } = await import('@/lib/assistant-director/ad-honesty');
    expect(saysOutcomeNow("In act two, the hero's plan failed and Maya refused to help.")).toBe(false);
    expect(saysOutcomeNow('The rent failed — RunPod refused the request.')).toBe(true);
  });
});
