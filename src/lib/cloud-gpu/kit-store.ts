/* The GPU kit in OUR storage — SERVER ONLY. RunPod caps a request body at 100 KB (413, live 2026-11-14), so the kit
   can't ride in the rent request: it lives in the private 'gpu-kit' bucket as kit-<sha256>.tar.gz (uploaded on the first
   rent of a new kit), and each rent hands the pod a signed link + the sha256 (gpu-pod/fetch-kit.sh checks it).
   Our own server key (SUPABASE_SERVICE_ROLE_KEY, as the other server routes) — never a user key, never logged.
   The kit holds no secrets (scanned 2026-11-14). Bucket: supabase/migrations/027_gpu_kit_bucket.sql. */
import { createClient } from '@supabase/supabase-js';
import { GPU_KIT_B64, GPU_KIT_SHA256 } from './gpu-kit.generated';
import { RentFail } from './runpod'; // circular on purpose: used only inside the call

export const KIT_BUCKET = 'gpu-kit';
export const KIT_PATH = `kit-${GPU_KIT_SHA256}.tar.gz`;
export const KIT_LINK_SECONDS = 24 * 3600; // the pod's hard cap: a RunPod restart inside it can still fetch the kit

const notUploaded = (what: string) => new RentFail(
  `The GPU setup package isn't uploaded yet — ${what}. Nothing was rented; $0 spent.`, 'kit-missing');

/** A signed link to the exact kit this app version boots from (uploads it once if missing) + its sha256. */
export async function kitForPod(): Promise<{ url: string; sha256: string }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw notUploaded("the app's storage key isn't set on this server (SUPABASE_SERVICE_ROLE_KEY)");
  const bucket = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(KIT_BUCKET);
  let signed = await bucket.createSignedUrl(KIT_PATH, KIT_LINK_SECONDS);
  if (signed.error || !signed.data?.signedUrl) { // first rent of this kit: put it there, then sign
    const up = await bucket.upload(KIT_PATH, new Blob([new Uint8Array(Buffer.from(GPU_KIT_B64, 'base64'))], { type: 'application/gzip' }),
      { contentType: 'application/gzip', upsert: true });
    if (up.error) {
      throw notUploaded(/bucket/i.test(up.error.message)
        ? `the app's storage has no "${KIT_BUCKET}" place yet (run supabase/migrations/027_gpu_kit_bucket.sql once)`
        : `storing it failed: ${up.error.message}`);
    }
    signed = await bucket.createSignedUrl(KIT_PATH, KIT_LINK_SECONDS);
    if (signed.error || !signed.data?.signedUrl) throw notUploaded(`no link could be made for it: ${signed.error?.message ?? 'no link'}`);
  }
  return { url: signed.data.signedUrl, sha256: GPU_KIT_SHA256 };
}
