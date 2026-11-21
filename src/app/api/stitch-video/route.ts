/* ─── Story Town — API Route: /api/stitch-video ─── */
/* Server-side video stitching using FFmpeg */
/*
 * Single-phase architecture:
 *   POST — receives clips, stitches via FFmpeg, returns the MP4 binary directly
 *
 * The client fetches the response as a blob, creates a blob URL,
 * and triggers download via <a download="filename.mp4">. Blob URLs
 * always respect the download attribute — no naming issues.
 *
 * The old two-phase POST+GET approach (park file → serve via GET) caused:
 *   - UUID filenames in browser download history
 *   - Race conditions between cleanup timer and download
 *   - Files landing in browser temp dirs instead of ~/Downloads
 */

import { NextRequest, NextResponse } from 'next/server';
import { writeFile, readFile, unlink, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { execSync, execFileSync } from 'child_process';
import { guardedFetch } from '@/lib/net-guard';

interface StitchRequest {
    clips: Array<{
        url: string;         // base64 data URL or http URL
        shotIndex: number;
        duration: number;
        type?: 'image' | 'video';  // default: 'video' (backward-compatible)
        mimeType?: string;         // e.g. 'image/png', 'video/mp4'
    }>;
    projectName: string;
}

/**
 * Check if FFmpeg is available on the system.
 */
function checkFfmpeg(): boolean {
    try {
        execSync('ffmpeg -version', { stdio: 'pipe' });
        return true;
    } catch {
        return false;
    }
}

/**
 * Download a clip from URL (handles base64 data URLs and http URLs).
 */
async function downloadClip(url: string, outputPath: string): Promise<void> {
    if (url.startsWith('data:')) {
        // Base64 data URL
        const base64 = url.split(',')[1];
        const buffer = Buffer.from(base64, 'base64');
        await writeFile(outputPath, buffer);
    } else {
        // HTTP URL
        const res = await guardedFetch(url);
        if (!res.ok) throw new Error(`Failed to download clip: ${res.status}`);
        const buffer = Buffer.from(await res.arrayBuffer());
        await writeFile(outputPath, buffer);
    }
}

/**
 * POST /api/stitch-video
 * Receives clip data, stitches via FFmpeg, returns the MP4 binary directly.
 *
 * The client reads the response as a blob, creates a blob URL, and
 * triggers download with <a download="ProjectName_export.mp4">.
 * This guarantees correct filenames across all browsers.
 */
export async function POST(request: NextRequest) {
    // Check FFmpeg availability
    if (!checkFfmpeg()) {
        return NextResponse.json(
            {
                error: 'FFmpeg not found. Install it with: brew install ffmpeg (Mac) or sudo apt install ffmpeg (Linux)',
                ffmpegMissing: true,
            },
            { status: 500 },
        );
    }

    try {
        const body: StitchRequest = await request.json();

        if (!body.clips || body.clips.length === 0) {
            return NextResponse.json(
                { error: 'No video clips provided' },
                { status: 400 },
            );
        }

        // Create temp directory for this stitch job
        const jobId = `stitch_${Date.now()}`;
        const jobDir = join(tmpdir(), 'story-town', jobId);

        if (!existsSync(join(tmpdir(), 'story-town'))) {
            await mkdir(join(tmpdir(), 'story-town'), { recursive: true });
        }
        await mkdir(jobDir, { recursive: true });

        // ── Phase 1: Download + normalize each clip ──
        // Images → convert to H.264 video at the shot's duration
        // Videos → re-encode to common resolution/codec
        // This two-pass approach ensures concat works regardless of input mix.
        const normalizedPaths: string[] = [];

        // Detect whether a clip is an image from its data URL MIME or the explicit type field
        const isImageClip = (clip: StitchRequest['clips'][number]): boolean => {
            if (clip.type === 'image') return true;
            if (clip.type === 'video') return false;
            // Infer from data URL MIME (backward compatibility)
            if (clip.url.startsWith('data:image/')) return true;
            if (clip.mimeType?.startsWith('image/')) return true;
            return false;
        };

        // Detect file extension from MIME or data URL
        const getImageExt = (clip: StitchRequest['clips'][number]): string => {
            const mime = clip.mimeType || clip.url.match(/^data:([^;,]+)/)?.[1] || '';
            if (mime.includes('png')) return 'png';
            if (mime.includes('webp')) return 'webp';
            return 'jpg';
        };

        for (let i = 0; i < body.clips.length; i++) {
            const clip = body.clips[i];
            const idx = String(i).padStart(3, '0');
            const normalizedPath = join(jobDir, `norm_${idx}.mp4`);

            if (isImageClip(clip)) {
                // ── Still image → video ──
                // Download as image, then use FFmpeg to create a video of `clip.duration` seconds
                const ext = getImageExt(clip);
                const imgPath = join(jobDir, `img_${idx}.${ext}`);
                await downloadClip(clip.url, imgPath);

                const dur = Math.max(0.5, clip.duration || 3);
                const imgArgs = [
                    '-y',
                    '-loop', '1',
                    '-i', imgPath,
                    '-t', String(dur),
                    '-c:v', 'libx264',
                    '-preset', 'fast',
                    '-crf', '20',
                    '-pix_fmt', 'yuv420p',
                    '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black',
                    '-r', '30',
                    '-an',
                    normalizedPath,
                ];

                try {
                    execFileSync('ffmpeg', imgArgs, { stdio: 'pipe', timeout: 60000 });
                    console.log(`[stitch] Clip ${i}: image → ${dur}s video`);
                } catch (err: any) {
                    const stderr = err?.stderr?.toString?.() || err?.message || 'unknown';
                    console.error(`[stitch] Failed to convert image clip ${i}:`, stderr);
                    continue;
                }
            } else {
                // ── Video clip → normalize resolution/codec ──
                const rawPath = join(jobDir, `raw_${idx}.mp4`);
                await downloadClip(clip.url, rawPath);

                const normArgs = [
                    '-y',
                    '-i', rawPath,
                    '-c:v', 'libx264',
                    '-preset', 'fast',
                    '-crf', '20',
                    '-pix_fmt', 'yuv420p',
                    '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black',
                    '-c:a', 'aac', '-b:a', '128k',
                    '-r', '30',
                    normalizedPath,
                ];

                try {
                    execFileSync('ffmpeg', normArgs, { stdio: 'pipe', timeout: 120000 });
                    console.log(`[stitch] Clip ${i}: video normalized`);
                } catch (err: any) {
                    const stderr = err?.stderr?.toString?.() || err?.message || 'unknown';
                    console.error(`[stitch] Failed to normalize video clip ${i}:`, stderr);
                    continue;
                }
            }

            normalizedPaths.push(normalizedPath);
        }

        if (normalizedPaths.length === 0) {
            await cleanupDir(jobDir);
            return NextResponse.json(
                { error: 'No clips could be processed. Check media formats.' },
                { status: 400 },
            );
        }

        // ── Phase 2: Concat all normalized clips ──
        const concatContent = normalizedPaths
            .map((p) => `file '${p}'`)
            .join('\n');
        const concatPath = join(jobDir, 'concat.txt');
        await writeFile(concatPath, concatContent);

        // All clips are now same codec/resolution/fps — safe to stream-copy
        const outputPath = join(jobDir, 'output.mp4');
        const concatArgs = [
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', concatPath,
            '-c', 'copy',
            '-movflags', '+faststart',
            outputPath,
        ];

        try {
            execFileSync('ffmpeg', concatArgs, { stdio: 'pipe', timeout: 300000 });
        } catch (ffmpegError: any) {
            await cleanupDir(jobDir);
            const stderr = ffmpegError?.stderr?.toString?.() || '';
            const msg = stderr || (ffmpegError instanceof Error ? ffmpegError.message : 'FFmpeg concat failed');
            console.error('[stitch] Concat failed:', msg);
            return NextResponse.json({ error: msg }, { status: 500 });
        }

        // Read the output file into memory
        const fileBuffer = await readFile(outputPath);

        // Clean up entire job directory (including the output)
        await cleanupDir(jobDir);

        const safeName = (body.projectName || 'export').replace(/[^a-zA-Z0-9_-]/g, '_');

        console.log(`[stitch-video] Delivered ${safeName}_export.mp4 (${(fileBuffer.length / 1048576).toFixed(1)}MB, ${body.clips.length} clips)`);

        // Return the MP4 binary directly — client will blob it and trigger download
        return new Response(fileBuffer, {
            status: 200,
            headers: {
                'Content-Type': 'video/mp4',
                'Content-Disposition': `attachment; filename="${safeName}_export.mp4"`,
                'Content-Length': String(fileBuffer.length),
                'Cache-Control': 'no-store',
                'X-Clip-Count': String(body.clips.length),
            },
        });
    } catch (error) {
        console.error('Video stitching error:', error);
        const message = error instanceof Error ? error.message : 'An unexpected error occurred';
        return NextResponse.json({ error: message }, { status: 500 });
    }
}

/**
 * Remove temp directory and all files inside.
 */
async function cleanupDir(dir: string): Promise<void> {
    try {
        const { readdir } = await import('fs/promises');
        const files = await readdir(dir);
        for (const file of files) {
            await unlink(join(dir, file));
        }
        const { rmdir } = await import('fs/promises');
        await rmdir(dir);
    } catch {
        // Ignore cleanup errors
    }
}
