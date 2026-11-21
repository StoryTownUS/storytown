// TRAINING STORAGE LOCK (owner 2026-11-12): training files COUNT toward the user's Pro storage, live in the user's own
// folder, and only a paid plan can upload. The app refuses before asking for an upload link; the database refuses too.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const quota = { used: 9.9 * 1024 ** 3, limit: 10 * 1024 ** 3 };
const signed = vi.fn(async () => ({ data: { signedUrl: 'https://x.supabase.co/sign' }, error: null }));
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    storage: { from: () => ({ createSignedUploadUrl: signed }) } },
}));
vi.mock('@/lib/media-cloud', () => ({ readMediaQuota: async () => quota, invalidateMediaQuota: () => {} }));

import { uploadClip, versionUploadUrl } from '@/lib/training/training-storage';

const sql = readFileSync(join(__dirname, '../../supabase/migrations/025_training_bucket.sql'), 'utf8');

describe('training files count toward Pro storage', () => {
  it('a clip that would pass the limit is refused BEFORE any upload link is made', async () => {
    const file = new File([new Uint8Array(1)], 'take.mov');
    Object.defineProperty(file, 'size', { value: 500 * 1024 ** 2 });
    await expect(uploadClip('d1', file, 'take.mov', () => {})).rejects.toThrow('Your cloud is full');
    expect(signed).not.toHaveBeenCalled();
  });
  it('no new version link once the account is at the limit', async () => {
    quota.used = quota.limit;
    await expect(versionUploadUrl('d1', 500)).rejects.toThrow('Your cloud is full');
    expect(signed).not.toHaveBeenCalled();
  });
  it('the database counts BOTH buckets in one quota and applies the quota policy to training', () => {
    expect(sql).toMatch(/bucket_id IN \('media', 'training'\)/);
    expect(sql).toMatch(/bucket_id NOT IN \('media', 'training'\) OR public\.media_upload_allowed/);
  });
  it('the database keeps each user in their own folder and uploads paid-only', () => {
    expect(sql).toMatch(/foldername\(name\)\)\[1\] = auth\.uid\(\)::text and public\.has_paid_plan\(auth\.uid\(\)\)/);
    expect(sql).toMatch(/tier in \('pro', 'solo', 'studio'\)/);
    expect(sql).toMatch(/'training', 'training', false/); // private bucket
  });
});
