/* ═══════════════════════════════════════════════════════════════
   M3.2v-B — hostFrame(): provider-agnostic frame hosting
   
   Turns any frame (data URI or URL) into a publicly-fetchable URL
   for url-only providers (LTX-direct, Kling, Runway, etc.).
   
   Backed by Supabase Storage (existing 'media' bucket) with signed
   URLs for temporary public access. No provider key required.
   
   - data: URI → decode → upload to Supabase → signed URL (TTL)
   - http(s) URL → passthrough (already public)
   - uuid path → unenumerable
   - signed URL TTL → frames don't stay public forever
   
   This is the shared url-encoding primitive for the whole model
   roster. Invoked whenever a provider's wire imageEncoding === 'url'.
   ═══════════════════════════════════════════════════════════════ */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { isPersonalMode, PERSONAL_HOST_FRAME_LINE } from '@/lib/personal-mode';

const BUCKET = 'media';
const FRAME_PREFIX = 'temp-frames';
const VIDEO_PREFIX = 'temp-videos';
const SIGNED_URL_TTL = 600; // 10 minutes — enough for generation + polling

/** Upload cap (security hardening 2026-11-27): nothing bigger than this goes into our storage. */
export const HOST_MAX_BYTES = 200 * 1024 * 1024;
export const HOST_TOO_BIG_LINE = 'This file is over 200 MB — too big to send to the video engine. Nothing was uploaded or spent. Use a shorter or smaller file.';
/** Checked on the base64 text BEFORE decoding (≈ 3/4 of its length), so a huge string is never turned into bytes. */
function assertHostSize(bytes: number): void {
    if (bytes > HOST_MAX_BYTES) throw new Error(HOST_TOO_BIG_LINE);
}

// Track hosted frames for cleanup
const hostedFrames: Array<{ path: string; uploadedAt: number }> = [];

/**
 * Get a server-side Supabase client.
 * Uses service role key if available (bypasses RLS), falls back to anon key.
 */
function getServerSupabase(): SupabaseClient {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (isPersonalMode()) throw new Error(PERSONAL_HOST_FRAME_LINE);
    if (!url || !key) {
        throw new Error('[hostFrame] Supabase env vars not configured');
    }
    return createClient(url, key);
}

/**
 * Host a frame as a publicly-fetchable URL.
 * 
 * - If the frame is already a public URL → passthrough
 * - If it's a data: URI → upload to Supabase Storage → return signed URL
 * 
 * The signed URL expires after SIGNED_URL_TTL seconds.
 * UUID-based paths prevent enumeration.
 * 
 * @param frame  A data: URI (base64) or an http(s) URL
 * @returns      A publicly-fetchable URL (valid for ~10 minutes)
 */
export async function hostFrame(frame: string): Promise<string> {
    // Already a public URL → passthrough
    if (frame.startsWith('http://') || frame.startsWith('https://')) {
        console.log(`[hostFrame] Passthrough (already public): ${frame.slice(0, 80)}`);
        return frame;
    }

    // Must be a data: URI
    if (!frame.startsWith('data:')) {
        throw new Error(`[hostFrame] Unsupported frame format: ${frame.slice(0, 30)}...`);
    }

    // Parse data URI
    const commaIdx = frame.indexOf(',');
    if (commaIdx < 0) throw new Error('[hostFrame] Invalid data URI (no comma)');
    
    const mimeMatch = frame.slice(0, commaIdx).match(/data:([^;]+)/);
    const mimeType = mimeMatch?.[1] || 'image/png';
    const b64 = frame.slice(commaIdx + 1);
    assertHostSize(Math.floor(b64.length * 3 / 4));
    const buffer = Buffer.from(b64, 'base64');
    
    // Generate unguessable path
    const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
    const uuid = randomUUID();
    const path = `${FRAME_PREFIX}/${uuid}.${ext}`;
    
    console.log(`[hostFrame] Uploading ${Math.round(buffer.length / 1024)}KB ${mimeType} → ${path}`);

    const supabase = getServerSupabase();
    
    // Upload to Supabase Storage
    const blob = new Blob([buffer], { type: mimeType });
    const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, {
            upsert: true,
            contentType: mimeType,
        });

    if (uploadError) {
        throw new Error(`[hostFrame] Upload failed: ${uploadError.message}`);
    }

    // Generate signed URL (publicly fetchable for TTL seconds)
    const { data: signedData, error: signError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL);

    if (signError || !signedData?.signedUrl) {
        // Cleanup the uploaded file on sign failure
        await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
        throw new Error(`[hostFrame] Signed URL failed: ${signError?.message || 'no URL returned'}`);
    }

    // Track for cleanup
    hostedFrames.push({ path, uploadedAt: Date.now() });

    console.log(`[hostFrame] Hosted: ${signedData.signedUrl.slice(0, 80)}... (TTL=${SIGNED_URL_TTL}s)`);
    return signedData.signedUrl;
}

/**
 * #45: Host a video binary as a publicly-fetchable signed URL.
 * 
 * For providers that return binary MP4 directly (e.g. LTX-direct sync path).
 * Uploads to Supabase Storage and returns a signed URL — works across
 * Vercel lambda invocations (stateless, no in-memory cache).
 * 
 * Same pattern as hostFrame but takes a Buffer instead of a data URI.
 * 
 * @param buffer    Raw MP4 binary data
 * @param mimeType  Video mime type (default: video/mp4)
 * @returns         A publicly-fetchable signed URL (valid for ~10 minutes)
 */
export async function hostVideo(buffer: Buffer, mimeType = 'video/mp4'): Promise<string> {
    assertHostSize(buffer.length);
    const uuid = randomUUID();
    const ext = mimeType.includes('webm') ? 'webm' : 'mp4';
    const path = `${VIDEO_PREFIX}/${uuid}.${ext}`;

    console.log(`[hostVideo] Uploading ${Math.round(buffer.length / 1024)}KB ${mimeType} → ${path}`);

    const supabase = getServerSupabase();

    const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
    const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, blob, {
            upsert: true,
            contentType: mimeType,
        });

    if (uploadError) {
        throw new Error(`[hostVideo] Upload failed: ${uploadError.message}`);
    }

    const { data: signedData, error: signError } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, SIGNED_URL_TTL);

    if (signError || !signedData?.signedUrl) {
        await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
        throw new Error(`[hostVideo] Signed URL failed: ${signError?.message || 'no URL returned'}`);
    }

    // Track for cleanup (same pool as frames)
    hostedFrames.push({ path, uploadedAt: Date.now() });

    console.log(`[hostVideo] Hosted: ${signedData.signedUrl.slice(0, 80)}... (TTL=${SIGNED_URL_TTL}s)`);
    return signedData.signedUrl;
}

/**
 * Host any media given as a data: URI (e.g. a slice of sound for audio-to-video) and
 * return a short-lived signed URL the provider can fetch. Same bucket + cleanup as frames.
 */
export async function hostMedia(dataUri: string): Promise<string> {
    const m = /^data:([^;,]+)(;base64)?,([\s\S]*)$/.exec(dataUri);
    if (!m || !m[2]) throw new Error('[hostMedia] expected a base64 data: URI');
    const mime = m[1];
    assertHostSize(Math.floor(m[3].length * 3 / 4));
    const buf = Buffer.from(m[3], 'base64');
    const ext = mime.startsWith('video/') ? (mime.includes('webm') ? 'webm' : mime.includes('quicktime') ? 'mov' : 'mp4')
        : mime.includes('wav') ? 'wav' : mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac') ? 'm4a' : mime.includes('ogg') ? 'ogg' : mime.includes('webm') ? 'webm' : 'bin';
    const path = `${VIDEO_PREFIX}/${randomUUID()}.${ext}`;
    const supabase = getServerSupabase();
    const { error } = await supabase.storage.from(BUCKET).upload(path, new Blob([new Uint8Array(buf)], { type: mime }), { upsert: true, contentType: mime });
    if (error) throw new Error(`[hostMedia] Upload failed: ${error.message}`);
    const { data, error: signError } = await supabase.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_TTL);
    if (signError || !data?.signedUrl) {
        await supabase.storage.from(BUCKET).remove([path]).catch(() => {});
        throw new Error(`[hostMedia] Signed URL failed: ${signError?.message || 'no URL returned'}`);
    }
    hostedFrames.push({ path, uploadedAt: Date.now() });
    return data.signedUrl;
}

/**
 * Clean up hosted frames that are older than maxAge (default: 15 minutes).
 * Call after generation completes (success or failure).
 * Non-blocking, non-throwing — cleanup failures are logged but don't propagate.
 */
export async function cleanupHostedFrames(maxAgeMs = 15 * 60 * 1000): Promise<void> {
    const now = Date.now();
    const expired = hostedFrames.filter(f => now - f.uploadedAt > maxAgeMs);
    
    if (expired.length === 0) return;
    
    console.log(`[hostFrame] Cleaning up ${expired.length} expired frames`);
    
    try {
        const supabase = getServerSupabase();
        const paths = expired.map(f => f.path);
        await supabase.storage.from(BUCKET).remove(paths);
        
        // Remove from tracking
        for (const f of expired) {
            const idx = hostedFrames.indexOf(f);
            if (idx >= 0) hostedFrames.splice(idx, 1);
        }
        
        console.log(`[hostFrame] Cleaned up ${expired.length} frames`);
    } catch (err) {
        console.warn(`[hostFrame] Cleanup failed (non-fatal):`, err);
    }
}

