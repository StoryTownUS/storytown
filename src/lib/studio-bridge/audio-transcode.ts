/* ═══════════════════════════════════════════════════════════════
   Studio Bridge — Audio Transcode (Server-Side)

   Runner slices sound as a 16-bit PCM WAV (sliceAudioToWav in
   clip-ai.ts produces 'audio/wav' with pcm_s16le ). That's the
   one-format-in contract — we never change the runner's format.

   Ltx-direct rejects PCM WAV (only accepts aac/mp3/opus/flac),
   so the bridge transcodes server-side with the system FFmpeg
   before the request leaves the server, only for providers that
   declare acceptedAudioMimes in their manifest.

   Uses child_process.execFile (no buffer ceiling — ffmpeg reads
   from stdin and writes to stdout, both piped). No new
   dependencies beyond what the repo already has.
   ═══════════════════════════════════════════════════════════════ */

import { execFile } from 'child_process';

// PCM WAV mime types that need transcoding
const PCM_WAV_MIMES = ['audio/wav', 'audio/wave', 'audio/x-wav'];

/**
 * Preferred transcode target — the list the provider accepts that
 * is cheapest to produce from PCM WAV. Order: mp3 (fastest, universal),
 * then aac, opus, flac.
 */
const TRANSCODE_CANDIDATES: Record<string, string[]> = {
    'audio/mpeg': ['-c:a', 'mp3', '-b:a', '192k'],
    'audio/aac': ['-c:a', 'aac', '-b:a', '192k'],
    'audio/opus': ['-c:a', 'libopus', '-b:a', '128k'],
    'audio/flac': ['-c:a', 'flac'],
};

/** Pick the best target mime the provider accepts. */
function pickTarget(accepted: string[]): { mime: string; args: string[] } | null {
    const order = ['audio/mpeg', 'audio/aac', 'audio/opus', 'audio/flac'];
    for (const m of order) {
        if (accepted.includes(m)) {
            const args = TRANSCODE_CANDIDATES[m];
            if (!args) continue;
            return { mime: m, args };
        }
    }
    return null;
}

/** Returns true when the mime type indicates PCM WAV. */
export function isPcmWav(mimeType: string | undefined | null): boolean {
    if (!mimeType) return false;
    const clean = mimeType.toLowerCase().trim();
    return PCM_WAV_MIMES.includes(clean) || clean.startsWith('audio/wav');
}

/**
 * Transcode a PCM WAV data URI to the best format the provider accepts.
 * Returns the new data URI + the new mime type, or null if no candidate
 * matched (caller should then throw a loud error).
 */
export async function transcodeWavToAccepted(
    dataUri: string,
    acceptedMimes: string[],
    providerId: string,
): Promise<{ dataUri: string; mimeType: string } | null> {
    const target = pickTarget(acceptedMimes);
    if (!target) return null;

    // Parse the data URI: "data:audio/wav;base64,AAAA…"
    const commaIdx = dataUri.indexOf(',');
    if (commaIdx === -1) {
        throw new Error(
            `${providerId}: cannot transcode — audio is not a valid data URI (missing comma separator).`
        );
    }
    const b64 = dataUri.slice(commaIdx + 1);
    const wavBuf = Buffer.from(b64, 'base64');

    // Pipe WAV bytes → ffmpeg stdin → mp3/aac/etc. stdout
    const outBuf = await ffmpegTranscode(wavBuf, target.args, providerId);

    const newB64 = outBuf.toString('base64');
    return {
        dataUri: `data:${target.mime};base64,${newB64}`,
        mimeType: target.mime,
    };
}

/**
 * Run ffmpeg with piped stdin/stdout. Uses execFile (no shell),
 * 30 s timeout, and surfaces the full stderr on failure.
 */
function ffmpegTranscode(
    input: Buffer,
    outputArgs: string[],
    providerId: string,
): Promise<Buffer> {
    return new Promise<Buffer>((resolve, reject) => {
        // Flags: -hide_banner, -y (overwrite), -f wav pipe:0, <output_args>, -f <format> pipe:1
        // The last -f flag must match the codec: mp3 produces mp3, aac produces adts…
        const outFormat = outputArgs[1] === 'aac' ? 'adts' : outputArgs[1];
        const args = [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'wav', '-i', 'pipe:0',
            ...outputArgs,
            '-f', outFormat, 'pipe:1',
        ];

        const child = execFile('ffmpeg', args, {
            maxBuffer: 100 * 1024 * 1024, // 100 MB ceiling (30s stereo WAV uncompressed = ~10 MB)
            timeout: 30_000,
        }, (err, stdout, stderr) => {
            if (err) {
                const detail = (stderr || '').trim().slice(0, 500) || (err.message || String(err));
                reject(new Error(
                    `${providerId}: PCM transcode failed — FFmpeg error: ${detail}`
                ));
                return;
            }
            if (!stdout || stdout.length === 0) {
                reject(new Error(
                    `${providerId}: PCM transcode produced empty output.`
                ));
                return;
            }
            resolve(stdout as unknown as Buffer);
        });

        // Pipe the WAV bytes into stdin
        if (child.stdin) {
            child.stdin.write(input);
            child.stdin.end();
        }
    });
}
