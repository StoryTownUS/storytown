/* DEV ONLY — serves the speed test film's tiny ffmpeg testsrc clips/pictures (scripts/speed-test-media/).
   404 outside development. Only the known names; nothing else on disk is reachable. */
import { readFile } from 'fs/promises';
import path from 'path';

const FILES: Record<string, string> = {
    'clip1.mp4': 'video/mp4', 'clip2.mp4': 'video/mp4', 'clip3.mp4': 'video/mp4', 'clip4.mp4': 'video/mp4',
    'pic1.jpg': 'image/jpeg', 'pic2.jpg': 'image/jpeg', 'pic3.jpg': 'image/jpeg', 'pic4.jpg': 'image/jpeg',
    'pic32.jpg': 'image/jpeg', 'pic916.jpg': 'image/jpeg', 'clip916.mp4': 'video/mp4', 'tone.m4a': 'audio/mp4',
};

export async function GET(_req: Request, ctx: { params: Promise<{ name: string }> }) {
    const { name } = await ctx.params;
    if (process.env.NODE_ENV !== 'development' || !FILES[name]) return new Response('Not found', { status: 404 });
    const bytes = await readFile(path.join(process.cwd(), 'scripts', 'speed-test-media', name));
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': FILES[name] } });
}
