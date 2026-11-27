/* ═══════════════════════════════════════════════════════════════
   AD-6 (2026-10-23): the AD's shot list and showShot must name the SAME model the card foot shows.
   ───────────────────────────────────────────────────────────────
   LIVE BUG: `readTimeline`'s shot lines and `showShot` reported model 'best available' while the
   card foot showed the real model ("Image to Video · MiniMax H3 Max Turbo", "Audio to Video · LTX
   2.5 Fast"). The card's truth is `useSegmentPlan.chosen` = `chosenModel(rankModels(map, job, keys,
   duration), modelPick)` then `plainModelName(chosen.model)`. The AD had its own copy that returned
   'best available' whenever no model was pinned.
   Fix = ONE ACTION, TWO DOORS: `shotModelName(seg)` spells the EXACT same expression with the same
   two exported functions, so the two doors can never disagree. Proof here.
   ═══════════════════════════════════════════════════════════════ */
import { describe, it, expect } from 'vitest';
import { shotLines, shotModelName } from '@/components/vpb/ltx/muybridge-handle';
import { CAPABILITY_MAP } from '@/lib/capability-map.data';
import { rankModels, chosenModel, plainModelName } from '@/lib/capability-map';
import { userKeySet } from '@/lib/capability-keys';
import type { Segment } from '@/lib/segments';
import type { Job } from '@/lib/capability-map';

const seg = (p: Partial<Segment>): Segment => ({
  id: 's', timelineId: 'tl-1', trackId: 'v1', start: 10, duration: 5, job: 'text-to-video',
  source: {} as Segment['source'], prompt: 'Waves', status: 'empty', createdAt: 0, updatedAt: 0, ...p,
});

/** The card foot's model, spelled EXACTLY as SegmentCard/SegmentSettings compute it. */
const cardFootModel = (s: Pick<Segment, 'job' | 'duration' | 'modelPick'>): string =>
  plainModelName(chosenModel(rankModels(CAPABILITY_MAP, s.job, userKeySet(), s.duration), s.modelPick)!.model);

describe('shotModelName is the card foot, spelled the same way (AD-6)', () => {
  it('never says "best available" — an unpinned shot resolves the real default pick', () => {
    // Every job with a model the user's keys CAN run: the AD must name that model, not a placeholder.
    for (const job of ['text-to-video', 'image-to-video', 'audio-to-video', 'text-to-speech'] as Job[]) {
      const s = seg({ job, modelPick: undefined });
      const name = shotModelName(s);
      expect(name).not.toBe('best available');
      // Whatever the card foot resolves (or its honest "no model for your keys") — the SAME words.
      const picked = chosenModel(rankModels(CAPABILITY_MAP, job, userKeySet(), s.duration), undefined);
      expect(name).toBe(picked ? plainModelName(picked.model) : 'no model for your keys');
    }
  });

  it('a pinned pick wins and matches the card foot verbatim', () => {
    // Pin the FIRST model the map has for the job, however it is spelled for this user's keys.
    const ranked = rankModels(CAPABILITY_MAP, 'text-to-video', userKeySet(), 5);
    const pin = ranked[0];
    const s = seg({ job: 'text-to-video', modelPick: `${pin.model.manifestId}|${pin.model.modelId}` });
    expect(shotModelName(s)).toBe(plainModelName(pin.model));
    expect(shotModelName(s)).toBe(cardFootModel(s));
  });

  it('a gpu:-prefixed pick is read the same way by both doors (prefix stripped, id compared)', () => {
    // Only meaningful when the user actually holds a comfyui key; otherwise skip honestly.
    const gpu = rankModels(CAPABILITY_MAP, 'text-to-video', userKeySet(), 5).find((r) => r.model.manifestId === 'comfyui');
    if (!gpu) return;   // no local box configured — the card shows nothing GPU either
    const s = seg({ job: 'text-to-video', modelPick: `gpu:local|${gpu.model.manifestId}|${gpu.model.modelId}` });
    expect(shotModelName(s)).toBe(plainModelName(gpu.model));
    expect(shotModelName(s)).toBe(cardFootModel(s));
  });

  it('the compact shot line carries the card-foot model, not "best available"', () => {
    const lines = shotLines([seg({ id: 'seg-a', job: 'audio-to-video', modelPick: undefined })]);
    expect(lines[0]).not.toMatch(/best available/);
    expect(lines[0]).toContain(shotModelName(seg({ job: 'audio-to-video', modelPick: undefined })));
  });
});
