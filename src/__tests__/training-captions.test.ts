// CAPTION ALL (AI) LOCK (owner 2026-11-19, orchestra LoRA): Lightricks' own captioner — their instruction VERBATIM (pinned to
// their file), their model gemini-3.5-flash, their JSON key + parse; three first shown in full, the rest on the director's
// yes; one function for the button and the AD; one clip at a time; never overwrites a person's words; a failure stays on
// its clip and the rest go on; Stop stops; THROUGH the Studio Bridge route(); the trigger reaches the trainer exactly ONCE.
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/training/training-storage', () => ({
  uploadClip: vi.fn(), versionUploadUrl: vi.fn(), storedSize: vi.fn(),
  clipDownloadUrls: vi.fn(async (paths: string[]) => Object.fromEntries(paths.map((p) => [p, `https://story-town.supabase.co/storage/v1/object/sign/training/${p}?token=t`]))),
}));
const routeMock = vi.fn();
vi.mock('@/lib/studio-bridge', () => ({ route: (...a: unknown[]) => routeMock(...a) }));
vi.mock('@/lib/usage-recorder', () => ({ recordTextUsage: vi.fn() }));
vi.mock('@/lib/studio-bridge/guest-pass', () => ({ resolveLLMKeyBag: async (_r: unknown, bag: unknown) => bag, guestErrorResponse: () => null }));
vi.mock('@/lib/getAuthHeaders', () => ({ getAuthHeaders: async () => ({ 'Content-Type': 'application/json' }) }));
vi.mock('@/lib/llm/llm-keys-client', () => ({ getLLMKeyBag: () => ({ googleKey: 'g'.repeat(39) }) }));

import { captionClips, captionForTrainer, captionWithPreview, needsCaption, parseCaptionResponse, DEFAULT_VIDEO_CAPTION_INSTRUCTION,
  CAPTION_MODEL, LIGHTRICKS_CAPTION_MODEL_ID, type CaptionPost } from '@/lib/training/training-captions';
const askMock = vi.fn(async (_o: unknown) => true);
vi.mock('@/components/ui/confirm-host', () => ({ askConfirm: (o: unknown) => askMock(o) }));
import { useTrainingStore, type StudioClip } from '@/stores/training-store';
import { setPersonaAccount } from '@/lib/assistant-director/ad-persona-switch';
import { getADTool } from '@/lib/assistant-director/ad-tools';
import { CONFIRMS } from '@/lib/assistant-director/ad-change-check';

const clip = (i: number, o: Partial<StudioClip> = {}): StudioClip => ({ id: `c${i}`, name: `orch${i}.mp4`, scene: 'Hall A', seconds: 5,
  hasVoice: false, people: null, caption: '', captionBy: 'person', reviewed: false, leftOut: false, heldOut: false,
  uploaded: true, storagePath: `u1/d1/clips/orch${i}.mp4`, ...o });

function harness(clips: StudioClip[], post: CaptionPost, signal?: AbortSignal) {
  let list = clips;
  return {
    get: () => list,
    deps: () => ({ clips: () => list, update: (id: string, p: Partial<StudioClip>) => { list = list.map((c) => (c.id === id ? { ...c, ...p } : c)); },
      urls: async (ps: string[]) => Object.fromEntries(ps.map((p) => [p, `https://x/${p}`])), post, signal }),
    run: () => captionClips({ clips: () => list, update: (id, p) => { list = list.map((c) => (c.id === id ? { ...c, ...p } : c)); },
      urls: async (ps) => Object.fromEntries(ps.map((p) => [p, `https://x/${p}`])), post, signal }),
  };
}

describe('captionClips (the one function)', () => {
  it('one clip at a time, in clip order; drafts are AI + not reviewed + never carry the trigger', async () => {
    const seen: string[] = [];
    let busy = 0;
    const h = harness([clip(1), clip(2), clip(3)], async (b) => {
      expect(++busy).toBe(1); // never two at once
      seen.push(b.name);
      await new Promise((r) => setTimeout(r, 5));
      busy--;
      return `Wide of the orchestra; the violins bow in unison (${b.name}).`;
    });
    const s = await h.run();
    expect(seen).toEqual(['orch1.mp4', 'orch2.mp4', 'orch3.mp4']);
    expect(s).toMatchObject({ captioned: 3, failed: 0, total: 3, stopped: false });
    for (const c of h.get()) {
      expect(c.captionBy).toBe('ai');
      expect(c.reviewed).toBe(false);
      expect(c.caption.startsWith('Wide of the orchestra')).toBe(true);
    }
  });

  it('never touches a caption a person wrote or approved, nor left-out / not-uploaded clips', async () => {
    const post = vi.fn(async () => 'Close on the horns.');
    const h = harness([clip(1, { caption: 'KLOTHO_ST, mine', captionBy: 'person' }), clip(2, { caption: 'KLOTHO_ST, ok', reviewed: true }),
      clip(3, { leftOut: true }), clip(4, { uploaded: false, storagePath: undefined }), clip(5)], post);
    await h.run();
    expect(post).toHaveBeenCalledTimes(1);
    expect(h.get().map((c) => c.caption)).toEqual(['KLOTHO_ST, mine', 'KLOTHO_ST, ok', '', '', 'Close on the horns.']);
  });

  it('a person typing while the model watches keeps their words', async () => {
    let h!: ReturnType<typeof harness>;
    h = harness([clip(1)], async () => {
      h.get()[0].caption = 'KLOTHO_ST, typed by me'; // the person types meanwhile
      return 'AI words';
    });
    const s = await h.run();
    expect(h.get()[0].caption).toBe('KLOTHO_ST, typed by me');
    expect(s.captioned).toBe(0);
  });

  it('a failure stays on its clip and the others continue; a retry picks the failed one up', async () => {
    let fail = true;
    const h = harness([clip(1), clip(2), clip(3)], async (b) => {
      if (b.name === 'orch2.mp4' && fail) throw new Error('Google AI error (429): quota');
      return 'Medium on the cellos.';
    });
    const s = await h.run();
    expect(s).toMatchObject({ captioned: 2, failed: 1 });
    expect(s.errors).toEqual([{ id: 'c2', name: 'orch2.mp4', error: 'Google AI error (429): quota' }]);
    expect(h.get()[1]).toMatchObject({ caption: '', captionError: 'Google AI error (429): quota' });
    fail = false;
    const again = await h.run();
    expect(again).toMatchObject({ total: 1, captioned: 1, failed: 0 });
    expect(h.get()[1].captionError).toBeUndefined();
  });

  it('Stop: no clip after the stop is sent', async () => {
    const ac = new AbortController();
    const post = vi.fn(async () => { ac.abort(); return 'Close on the drums.'; });
    const h = harness([clip(1), clip(2), clip(3)], post, ac.signal);
    const s = await h.run();
    expect(post).toHaveBeenCalledTimes(1);
    expect(s).toMatchObject({ captioned: 1, stopped: true });
  });

  it('needsCaption: only a clip with no words', () => {
    expect(needsCaption(clip(1, { caption: ' ' }))).toBe(true);
    expect(needsCaption(clip(1, { caption: 'x', captionBy: 'ai' }))).toBe(false);
  });
});

describe('three first, in full; the rest only on the director\'s yes (Lightricks SKILL.md)', () => {
  const six = () => [1, 2, 3, 4, 5, 6].map((i) => clip(i));
  it('captions 3, asks with each caption in full + "Caption the other 3 the same way?", then the rest', async () => {
    const progress: string[] = [];
    const h = harness(six(), async (b) => `Close on the saxophone (${b.name}).`);
    const ask = vi.fn(async (_q: string) => true);
    const s = await captionWithPreview({ ...h.deps(), ask, onProgress: (p) => progress.push(`${p.at}/${p.total}`) });
    expect(ask).toHaveBeenCalledTimes(1);
    const q = ask.mock.calls[0][0];
    for (const i of [1, 2, 3]) expect(q).toContain(`orch${i}.mp4\nClose on the saxophone (orch${i}.mp4).`);
    expect(q).not.toContain('orch4.mp4');
    expect(q).toContain('Caption the other 3 the same way?');
    expect(progress).toEqual(['1/6', '2/6', '3/6', '4/6', '5/6', '6/6']);
    expect(s).toMatchObject({ captioned: 6, failed: 0, total: 6, left: 0 });
  });
  it('"Not yet" stops after the three', async () => {
    const h = harness(six(), async () => 'Wide.');
    const s = await captionWithPreview({ ...h.deps(), ask: async () => false });
    expect(s).toMatchObject({ captioned: 3, left: 3 });
    expect(h.get().filter((c) => c.caption).length).toBe(3);
  });
  it('a preview failure is not retried in the same run; three or fewer clips = no question', async () => {
    const h = harness(six(), async (b) => { if (b.name === 'orch2.mp4') throw new Error('boom'); return 'Wide.'; });
    const ask = vi.fn(async (_q: string) => true);
    const s = await captionWithPreview({ ...h.deps(), ask });
    expect(ask.mock.calls[0][0]).toContain('Caption the other 3 the same way?');
    expect(s).toMatchObject({ captioned: 5, failed: 1, left: 0 });
    const few = harness([clip(1), clip(2)], async () => 'Wide.');
    const ask2 = vi.fn(async () => true);
    await captionWithPreview({ ...few.deps(), ask: ask2 });
    expect(ask2).not.toHaveBeenCalled();
  });
});

describe('Lightricks\' captioner, copied — never our own', () => {
  const py = readFileSync(path.join(process.cwd(), 'src/__tests__/fixtures/lightricks-captioning.py'), 'utf8');
  it('DEFAULT_VIDEO_CAPTION_INSTRUCTION is their text, verbatim (Python line continuations joined)', () => {
    const open = 'DEFAULT_VIDEO_CAPTION_INSTRUCTION = """\\\n';
    const at = py.indexOf(open);
    expect(at).toBeGreaterThan(0);
    const raw = py.slice(at + open.length, py.indexOf('"""', at + open.length));
    expect(DEFAULT_VIDEO_CAPTION_INSTRUCTION).toBe(raw.split('\\\n').join(''));
  });
  it('their model id and JSON key', () => {
    expect(py).toContain(`MODEL_ID = "${LIGHTRICKS_CAPTION_MODEL_ID}"`);
    expect(CAPTION_MODEL).toBe('gemini-3.6-flash'); // RETIRED-MODELS-SWAP: Google routes their gemini-3.5-flash to 3.6 Flash
    expect(py).toContain('_CAPTION_JSON_KEY = "combined_caption_english"');
  });
  it('their parse: JSON, JSON inside text, <think> traces, truncated JSON, plain text', () => {
    expect(parseCaptionResponse('{"combined_caption_english": "Wide of the orchestra."}')).toBe('Wide of the orchestra.');
    expect(parseCaptionResponse('Sure:\n{"combined_caption_english": "Close on the harp."}\n')).toBe('Close on the harp.');
    expect(parseCaptionResponse('<think>hmm</think>{"combined_caption_english": "A"}')).toBe('A');
    expect(parseCaptionResponse('reasoning…</think>{"combined_caption_english": "B"}')).toBe('B');
    expect(parseCaptionResponse('{"combined_caption_english": "The violins bow \\"softly')).toBe('The violins bow "softly');
    expect(parseCaptionResponse('  Plain caption.  ')).toBe('Plain caption.');
  });
});

describe('the trigger reaches the trainer exactly ONCE (lora_trigger, never in the caption)', () => {
  const read = (f: string) => readFileSync(path.join(process.cwd(), f), 'utf8');
  it('make_config.py sets training_strategy.data.lora_trigger; neither pod file puts it into a caption', () => {
    expect(read('gpu-pod/train/make_config.py')).toContain('ts["data"]["lora_trigger"] = c["trigger"]');
    expect(read('gpu-pod/train/make_config.py')).not.toMatch(/caption/i);
    expect(read('gpu-pod/gate/train_api.py')).toContain('"caption": c["caption"]');
    expect(read('gpu-pod/gate/train_api.py')).not.toMatch(/trigger/);
  });
  it('captionForTrainer strips a trigger a person typed, so trainer-prepended = once', () => {
    for (const c of ['KLOTHO_ST, close on the horns.', 'close on the horns.', 'close on KLOTHO_ST the horns.']) {
      const trained = `KLOTHO_ST ${captionForTrainer(c, 'KLOTHO_ST')}`; // Lightricks' preprocessing prepends it
      expect(trained.match(/KLOTHO_ST/g)).toHaveLength(1);
    }
    expect(captionForTrainer('KLOTHO_STX wide', 'KLOTHO_ST')).toBe('KLOTHO_STX wide'); // whole word only
  });
  it('the store sends the stripped caption to the pod', () => {
    expect(read('src/stores/training-store.ts')).toContain('caption: captionForTrainer(c.caption, s.choices.trigger)');
  });
});

describe('/api/training/caption — the clip goes to Gemini through route()', () => {
  beforeEach(() => {
    routeMock.mockReset();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://story-town.supabase.co');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 })));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const call = async (body: Record<string, unknown>) => {
    const { POST } = await import('@/app/api/training/caption/route');
    const { NextRequest } = await import('next/server');
    const res = await POST(new NextRequest('http://localhost/api/training/caption', { method: 'POST', body: JSON.stringify(body) }));
    return { status: res.status, json: (await res.json()) as Record<string, unknown> };
  };
  const url = 'https://story-town.supabase.co/storage/v1/object/sign/training/u1/d1/clips/orch1.mp4?token=t';

  it('their call: clip inline (video + sound) then their instruction, gemini-3.6-flash (their 3.5 Flash, routed by Google) on Google, temperature 0, their JSON parsed', async () => {
    routeMock.mockResolvedValue({ provider: 'google-llm', cost: 0.001, metadata: { text: '{"combined_caption_english": "Wide of the orchestra."}', model: 'gemini-3.6-flash' } });
    const r = await call({ url, name: 'orch1.mp4', llmKeys: { googleKey: 'g'.repeat(39) } });
    expect(r.status).toBe(200);
    expect(r.json.caption).toBe('Wide of the orchestra.');
    const [req, , opts] = routeMock.mock.calls[0];
    expect(opts).toEqual({ preferredProvider: 'google-llm' });
    expect(req.model).toBe('gemini-3.6-flash');
    expect(req.temperature).toBe(0);
    expect(req.system).toBe('');
    const parts = req.messages[0].content as { type: string; text?: string; image_url?: { url: string } }[];
    expect(parts[0].image_url?.url).toBe(`data:video/mp4;base64,${Buffer.from([1, 2, 3]).toString('base64')}`);
    expect(parts[1].text).toBe(DEFAULT_VIDEO_CAPTION_INSTRUCTION);
  });

  it('refuses loudly: no Google key, a link that is not our training storage, a type Gemini can\'t read', async () => {
    expect((await call({ url, name: 'orch1.mp4', trigger: 'T1', llmKeys: { openaiKey: 'o'.repeat(40) } })).json.error).toContain('Google AI key');
    expect((await call({ url: 'https://evil.example/storage/v1/object/sign/training/x.mp4', name: 'x.mp4', trigger: 'T1', llmKeys: { googleKey: 'g'.repeat(39) } })).status).toBe(400);
    expect((await call({ url, name: 'orch1.mxf', trigger: 'T1', llmKeys: { googleKey: 'g'.repeat(39) } })).json.error).toContain('MP4 or MOV');
    expect(routeMock).not.toHaveBeenCalled();
  });
});

describe('the AD door runs the SAME store action, and its read-back counts the studio itself', () => {
  beforeEach(() => {
    setPersonaAccount({ userId: 'u1', tier: 'pro', proStorageGb: 10, savedPick: null });
    useTrainingStore.setState({ target: { kind: 'look', entityId: 'e1', name: 'Klotho' }, datasetId: 'd1', job: null, captioning: null,
      clips: [clip(1), clip(2, { caption: 'KLOTHO_ST, mine' }), clip(3)], choices: { preset: 'look', trigger: 'KLOTHO_ST' } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('captions through /api/training/caption, one failure loud, read back from the store', async () => {
    askMock.mockClear();
    const sent: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (u: string, init?: RequestInit) => {
      const b = JSON.parse(String(init?.body));
      sent.push(`${u} ${b.name}`);
      return b.name === 'orch3.mp4'
        ? new Response(JSON.stringify({ error: 'orch3.mp4 is 31 MB — captioning reads clips up to 20 MB.' }), { status: 413 })
        : new Response(JSON.stringify({ caption: 'Close on the trumpets.' }), { status: 200 });
    }));
    const spy = vi.spyOn(useTrainingStore.getState(), 'captionAll');
    const tool = getADTool('captionTrainingClips')!;
    expect(tool.classification).toBe('costly'); // spends on the director's key: asks first
    expect(await tool.precheck!({})).toBeNull();
    const r = await tool.run({});
    expect(spy).toHaveBeenCalledTimes(1);
    expect(askMock).not.toHaveBeenCalled(); // two clips fit in the preview: no question
    expect(sent).toEqual(['/api/training/caption orch1.mp4', '/api/training/caption orch3.mp4']);
    expect(r.ok).toBe(true);
    expect(r.message).toContain('1 captioned, 1 failed');
    expect(r.message).toContain('orch3.mp4 is 31 MB');
    const v = await CONFIRMS.captionTrainingClips({}, r, { changes: [] });
    expect(v).toMatchObject({ ok: true, checked: expect.stringContaining('1 AI draft caption') });
    expect(v.ok && v.flaw).toContain('1 clip show');
    expect(useTrainingStore.getState().clips[1].caption).toBe('KLOTHO_ST, mine');
    expect(useTrainingStore.getState().captioning).toBeNull();
  });

  it('read-back refuses a count the studio does not hold', async () => {
    const v = await CONFIRMS.captionTrainingClips({}, { ok: true, message: '', data: { captioned: 5 } }, { changes: [] });
    expect(v.ok).toBe(false);
  });

  it('nothing to caption → precheck says so', async () => {
    useTrainingStore.setState({ clips: [clip(1, { caption: 'KLOTHO_ST, x' })] });
    expect(await getADTool('captionTrainingClips')!.precheck!({})).toContain('nothing to caption');
  });
});

describe('Training Studio uses the app\'s own dialogs (never window.prompt / confirm / alert)', () => {
  const dir = path.join(process.cwd(), 'src/components/training');
  for (const f of readdirSync(dir).filter((x) => /\.tsx?$/.test(x))) {
    it(f, () => {
      expect(readFileSync(path.join(dir, f), 'utf8')).not.toMatch(/\b(window\.)?(prompt|confirm|alert)\s*\(/);
    });
  }
});
