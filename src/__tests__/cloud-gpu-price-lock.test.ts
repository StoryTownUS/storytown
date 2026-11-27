// GPU RENT ASK CARD KNOWS ITS PRICE (owner live test 2026-11-14, Step 4). The cost gate prices rentCloudGpu /
// extendCloudGpu from THE pick the rent runs (cloud-gpu pickGpu) × RunPod's live rate × hours; the card is the rent's own
// (GPU · RunPod · rate · most · setup + the limit line), engine "RunPod · <GPU>", never "not known". Market unreadable →
// no card, no rent, $0. Mocks only — nothing is ever rented.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/usageStore', () => ({ recordUsageEvent: vi.fn(), setGpuShareWords: vi.fn() }));
vi.mock('@/lib/providerStore', async (orig) => {
  const real = await orig<typeof import('@/lib/providerStore')>();
  let mem: import('@/lib/providerStore').UserProviderConfig = { runpodKey: 'rk' };
  return { ...real, getProviderConfig: () => mem, saveProviderConfig: (c: typeof mem) => { mem = c; } };
});
let spent = 0;
vi.mock('@/hooks/usage-events', async (orig) => ({ ...(await orig<object>()), loadUsageEvents: async () => [], sumProjectSpend: () => spent }));

import { useCloudGpuStore, pickGpu, type GpuOffer, type Rental } from '@/lib/cloud-gpu/cloud-gpu';
import { evaluateBudget } from '@/lib/assistant-director/ad-budget';
import { costlyGate, withEngine } from '@/lib/assistant-director/ad-executor';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { useADBudgetStore } from '@/stores/ad-budget-store';

const A100 = 'NVIDIA A100-SXM4-80GB';
const MARKET: GpuOffer[] = [
  { id: 'NVIDIA L40S', name: 'L40S', memoryGb: 48, pricePerHour: 1.09, fit: 'too-small' },
  { id: A100, name: 'A100 SXM', memoryGb: 80, pricePerHour: 2.19, fit: 'proven' },
  { id: 'NVIDIA H100 80GB HBM3', name: 'H100 SXM', memoryGb: 80, pricePerHour: 3.99, fit: 'untested' },
];
let rentBody: Record<string, unknown> | null = null;
function fakeApp(o: { market?: 'ok' | 'down' } = {}) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
    if (url === '/api/cloud-gpu/gpus') return o.market === 'down' ? json({ ok: false, reason: 'RunPod did not answer (HTTP 503)', kind: 'provider' }, 502) : json({ ok: true, gpus: MARKET });
    if (url === '/api/cloud-gpu/rent') { rentBody = JSON.parse(String(init.body)); return json({ ok: true, pod: { podId: 'pod1', url: 'https://pod1', token: 't', gpu: rentBody!.gpu, gpuName: 'A100 SXM', costPerHr: 2.19, maxHours: 5, profile: 'render', rentedAt: new Date().toISOString() } }); }
    return json({ ok: false }, 404);
  });
}
const PROJECT = 'proj-gpu';
/** The executor's own steps for a costly call (evaluateBudget → costlyGate → withEngine). */
async function card(key: string, args: Record<string, unknown>, mode: 'smart' | 'manual' | 'off' = 'smart') {
  const v = await evaluateBudget(getADTool(key)!, args, PROJECT);
  const g = costlyGate(v, mode, false, () => 'fallback ask');
  return { v, g, prompt: 'ask' in g ? withEngine(g.ask, v) : null };
}

beforeEach(() => {
  spent = 0; rentBody = null;
  useCloudGpuStore.setState({ rental: null, lastError: null });
  useADBudgetStore.getState().setCap(PROJECT, 50);
  setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
  vi.stubGlobal('fetch', fakeApp());
});

describe('rentCloudGpu: the card knows its price', () => {
  it('estimate = THE picked GPU\'s live rate × hours; the card names GPU + rate + most + setup; engine "RunPod · <GPU>"', async () => {
    const { v, g, prompt } = await card('rentCloudGpu', { hours: 5, capPerHour: 3 });
    expect(v.estimateUsd).toBeCloseTo(10.95, 2);
    expect(v.engine).toBe('RunPod · A100 SXM');
    expect('ask' in g).toBe(true); // a rental always waits for the click, even when the limit covers it
    expect(prompt).toBe('Rent A100 SXM · 80 GB · RunPod · $2.19/h · up to 5 h (at most $10.95) · setup about 16 min (≈ $0.58 of it). Billing starts when it is rented (setup time is billed too). '
      + 'Runs on your own RunPod account until stopped or the time is up. Within your project spending limit. Go ahead? Engine: RunPod · A100 SXM.');
    expect(prompt).not.toMatch(/not known|no clear price/);
  });
  it('over the project limit → the rent card + "would pass … go ahead anyway?"', async () => {
    spent = 45;
    const { v, prompt } = await card('rentCloudGpu', { hours: 5, capPerHour: 3 });
    expect(v.kind).toBe('over');
    expect(prompt).toMatch(/^Rent A100 SXM · 80 GB · RunPod · \$2\.19\/h · up to 5 h \(at most \$10\.95\).* This would pass your project spending limit — go ahead anyway\?/);
  });
  it('approval Off never starts a rental without the click', async () => {
    expect('ask' in (await card('rentCloudGpu', { hours: 1, capPerHour: 3 }, 'off')).g).toBe(true);
  });
  it('a named GPU is priced by the SAME pick the rent runs, and the yes rents exactly that id', async () => {
    const { v, prompt } = await card('rentCloudGpu', { hours: 2, capPerHour: 5, gpu: 'h100' });
    const pick = pickGpu(MARKET, 'h100') as GpuOffer;
    expect(v.cellId).toBe(pick.id);
    expect(v.estimateUsd).toBeCloseTo(pick.pricePerHour * 2, 2);
    expect(prompt).toContain('Rent H100 SXM · 80 GB · RunPod · $3.99/h · up to 2 h (at most $7.98)');
    expect(prompt).toContain('Engine: RunPod · H100 SXM.');
    // the run: same pick on the same market → the same RunPod id goes to the rent route
    const r = await getADTool('rentCloudGpu')!.run({ hours: 2, capPerHour: 5, gpu: v.cellId });
    expect(r.ok).toBe(true);
    expect(rentBody!.gpu).toBe(pick.id);
  });
  it('the default (no gpu named) is the A100 the rent runs — the run sends that id', async () => {
    await getADTool('rentCloudGpu')!.run({ hours: 2, capPerHour: 3 });
    expect(rentBody!.gpu).toBe(A100);
  });
  it('market unreadable → no card, no rent, a plain line, nothing spent', async () => {
    vi.stubGlobal('fetch', fakeApp({ market: 'down' }));
    const v = await evaluateBudget(getADTool('rentCloudGpu')!, { hours: 5, capPerHour: 3 }, PROJECT);
    expect(v.refusal).toMatch(/couldn't read RunPod's GPU prices right now .* didn't rent anything\. Nothing was spent\./);
    expect(rentBody).toBeNull();
  });
  it('a GPU RunPod does not offer → refused before any card', async () => {
    const v = await evaluateBudget(getADTool('rentCloudGpu')!, { hours: 5, capPerHour: 3, gpu: 'B200' }, PROJECT);
    expect(v.refusal).toMatch(/RunPod has no GPU called "B200" on offer right now.*Nothing was spent/);
  });
});

describe('extendCloudGpu: rate × added hours', () => {
  it('prices the running GPU\'s rate × the hours added', async () => {
    useCloudGpuStore.setState({ rental: { podId: 'pod1', gpu: A100, gpuName: 'A100 SXM', costPerHr: 2.19, phase: 'ready' } as Rental });
    const { v, prompt } = await card('extendCloudGpu', { hours: 2 });
    expect(v.estimateUsd).toBeCloseTo(4.38, 2);
    expect(prompt).toBe('Keep A100 SXM · RunPod · $2.19/h · 2 more h (at most $4.38 more). It keeps billing on your own RunPod account until stopped or the time is up. Within your project spending limit. Go ahead? Engine: RunPod · A100 SXM.');
  });
  it('no rental → refusal, nothing spent', async () => {
    expect((await evaluateBudget(getADTool('extendCloudGpu')!, { hours: 2 }, PROJECT)).refusal).toMatch(/No cloud GPU is running/);
  });
});

describe('the AD can read the rate before asking', () => {
  it('cloudGpuStatus lists the live market with rates and tells the AD to say them when asked', async () => {
    const r = await getADTool('cloudGpuStatus')!.run({});
    expect(r.message).toContain('A100 SXM 80 GB $2.19/h (proven)');
    expect(r.message).toMatch(/when the director asks what a GPU costs, say these live rates/);
  });
});
