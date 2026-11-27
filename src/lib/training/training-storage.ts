/**
 * Training Studio storage — the private Supabase bucket `training` (migration 025_training_bucket.sql).
 * Paths are by id: `{userId}/{datasetId}/clips/{clipName}` and `{userId}/{datasetId}/versions/step_{N}.safetensors`.
 * The pod NEVER gets Supabase credentials — only short-lived signed URLs (download per clip, upload per version).
 */
import { supabase } from '@/lib/supabase';
import { invalidateMediaQuota, readMediaQuota } from '@/lib/media-cloud';
import { overQuotaWords, wouldExceed } from '@/lib/plan-limits';
import { RESUME_FILES, type ResumeFile } from './training-gate';
import { isPersonalMode, PERSONAL_TRAINING_LINE } from '@/lib/personal-mode';

export const TRAINING_BUCKET = 'training';
const HOURS = 3600;

async function userId(): Promise<string> {
  if (isPersonalMode()) throw new Error(PERSONAL_TRAINING_LINE);
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Sign in first — training files are saved to your Storytown storage');
  return data.user.id;
}

export const clipPath = (uid: string, datasetId: string, name: string) => `${uid}/${datasetId}/clips/${name}`;
export const versionPath = (uid: string, datasetId: string, step: number) => `${uid}/${datasetId}/versions/step_${step}.safetensors`;
/** One saved step's resume set (Lightricks' checkpoint dir): only the NEWEST is kept — it counts toward storage. */
export const resumePath = (uid: string, datasetId: string, step: number, file: ResumeFile) => `${uid}/${datasetId}/resume/step_${step}/${file}`;

async function signedUpload(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(TRAINING_BUCKET).createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error(`could not get an upload link (${error?.message ?? 'no answer'})`);
  return data.signedUrl;
}

/** Uploads one clip with real progress (XHR, so the bar is true). Resolves to the storage path. */
export async function uploadClip(datasetId: string, file: File, name: string, onProgress: (sent: number, total: number) => void,
  signal?: AbortSignal): Promise<string> {
  const path = clipPath(await userId(), datasetId, name);
  // Training files COUNT toward the Pro storage (owner 2026-11-12): refuse before asking for a link (the database refuses too, 025)
  const q = await readMediaQuota();
  if (q && wouldExceed(q, file.size)) throw new Error(`${overQuotaWords(q).message} (${name} is ${Math.round(file.size / 1024 ** 2)} MB)`);
  const url = await signedUpload(path);
  // ponytail: one PUT per file, no resume mid-file; add Supabase's TUS endpoint when multi-GB takes fail on bad wifi
  await new Promise<void>((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', url);
    x.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    x.setRequestHeader('x-upsert', 'true');
    x.upload.onprogress = (e) => onProgress(e.loaded, e.total || file.size);
    x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(`upload refused (HTTP ${x.status}) ${x.responseText.slice(0, 200)}`)));
    x.onerror = () => reject(new Error('upload failed — the connection dropped'));
    x.onabort = () => reject(new Error('upload paused'));
    signal?.addEventListener('abort', () => x.abort());
    x.send(file);
  });
  invalidateMediaQuota(); // the next check counts this clip
  return path;
}

/** Download links the pod uses for each clip (valid 6 h — longer than any boot + download). */
export async function clipDownloadUrls(paths: string[]): Promise<Record<string, string>> {
  const { data, error } = await supabase.storage.from(TRAINING_BUCKET).createSignedUrls(paths, 6 * HOURS);
  if (error || !data) throw new Error(`could not make download links for the GPU (${error?.message ?? 'no answer'})`);
  const out: Record<string, string> = {};
  for (const d of data) {
    if (!d.signedUrl || d.error) throw new Error(`no download link for ${d.path}: ${d.error ?? 'unknown'}`);
    out[d.path!] = d.signedUrl;
  }
  return out;
}

/** A short-lived link to SHOW a saved clip in the studio (owner 2026-11-20: after a reload the tiles said "in storage" with
 *  no picture). Viewing only — never saved anywhere (durable value = the storage path). Supabase's own signed URL. */
export async function clipPreviewUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(TRAINING_BUCKET).createSignedUrl(path, HOURS);
  if (error || !data?.signedUrl) throw new Error(`could not show ${path} (${error?.message ?? 'no answer'})`);
  return data.signedUrl;
}

/** One preview (step_<n>_<i>.mp4), kept per run: the GPU's copy dies with the GPU (run 2, 2026-11-21 lost all 24). */
export const previewPath = (uid: string, datasetId: string, jobId: string, file: string) => `${uid}/${datasetId}/previews/${jobId}/${file}`;
/** Saves one preview the browser fetched from the GPU into storage, READ BACK with its size — or it is not saved. */
export async function savePreview(datasetId: string, jobId: string, file: string, blob: Blob): Promise<{ path: string; bytes: number }> {
  // a real LTX preview is hundreds of KB; a few bytes = a half-written file, never "saved"
  if (blob.size < 10_000) throw new Error(`the GPU's copy is not finished (${blob.size} bytes)`);
  const path = previewPath(await userId(), datasetId, jobId, file);
  const q = await readMediaQuota(); // previews count toward storage like every training file
  if (q && wouldExceed(q, blob.size)) throw new Error(`${overQuotaWords(q).message} (preview ${file} is ${Math.round(blob.size / 1024 ** 2)} MB)`);
  const { error } = await supabase.storage.from(TRAINING_BUCKET).upload(path, blob, { upsert: true, contentType: blob.type || 'video/mp4' });
  if (error) throw new Error(`storage refused it (${error.message})`);
  invalidateMediaQuota();
  const bytes = await storedSize(path);
  if (!bytes) throw new Error('the upload finished but the file is not in storage');
  return { path, bytes };
}

/** An upload link the pod PUTs one saved version to. */
export async function versionUploadUrl(datasetId: string, step: number): Promise<{ path: string; url: string }> {
  const path = versionPath(await userId(), datasetId, step);
  const q = await readMediaQuota(); // a version's size is known only after training saves it: refuse once at or over
  if (q && q.limit !== null && q.used >= q.limit) throw new Error(overQuotaWords(q).message);
  invalidateMediaQuota();
  return { path, url: await signedUpload(path) };
}

/** READ-BACK: is the saved version really in storage, and how big? (null = not there). Never trust the pod's word. */
export async function storedSize(path: string): Promise<number | null> {
  const dir = path.slice(0, path.lastIndexOf('/'));
  const file = path.slice(path.lastIndexOf('/') + 1);
  const { data, error } = await supabase.storage.from(TRAINING_BUCKET).list(dir, { search: file, limit: 10 });
  if (error) throw new Error(`could not read storage back (${error.message})`);
  const hit = data?.find((o) => o.name === file);
  const size = (hit?.metadata as { size?: number } | undefined)?.size;
  return typeof size === 'number' ? size : null;
}

/** Upload links for one step's resume set (the pod PUTs each file; it never holds storage credentials). */
export async function resumeUploadUrls(datasetId: string, step: number): Promise<{ paths: Record<ResumeFile, string>; urls: Record<ResumeFile, string> }> {
  const uid = await userId();
  const q = await readMediaQuota();
  if (q && q.limit !== null && q.used >= q.limit) throw new Error(overQuotaWords(q).message);
  invalidateMediaQuota();
  const paths = {} as Record<ResumeFile, string>;
  const urls = {} as Record<ResumeFile, string>;
  for (const f of RESUME_FILES) {
    paths[f] = resumePath(uid, datasetId, step, f);
    urls[f] = await signedUpload(paths[f]);
  }
  return { paths, urls };
}

/** Deletes files from training storage (an older resume set once the newer one is read back; clips the owner deletes). Loud on failure. */
export async function removeStored(paths: string[]): Promise<void> {
  const { error } = await supabase.storage.from(TRAINING_BUCKET).remove(paths);
  if (error) throw new Error(`could not delete from your training storage (${error.message})`);
  invalidateMediaQuota();
}
