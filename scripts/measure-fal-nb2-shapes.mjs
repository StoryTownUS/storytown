// Step 4d: measure what fal Nano Banana 2 REALLY makes per shape — ONE 0.5K call each (~$0.06, fal's 0.5K = 0.75 × $0.08).
// Key from the env at run time only (never printed):  FAL_KEY=… node scripts/measure-fal-nb2-shapes.mjs [shape …]
// Prints "shape  W×H" per shape; record the result in src/lib/studio-bridge/pixel-table.ts ('fal-nano-banana:nano-banana-2').
const key = process.env.FAL_KEY;
if (!key) { console.error('FAL_KEY is not set — nothing was spent.'); process.exit(1); }
const shapes = process.argv.slice(2).length ? process.argv.slice(2) : ['21:9', '3:2', '5:4', '4:5', '2:3', '4:1', '1:4', '8:1', '1:8'];
for (const aspect_ratio of shapes) {
    try {
        const r = await fetch('https://fal.run/fal-ai/nano-banana-2', {
            method: 'POST', headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt: 'a plain grey wall', aspect_ratio, resolution: '0.5K', num_images: 1, output_format: 'png' }),
        });
        if (!r.ok) throw new Error(`fal ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const url = (await r.json()).images?.[0]?.url;
        if (!url) throw new Error('no image url');
        const png = Buffer.from(await (await fetch(url)).arrayBuffer());
        // PNG IHDR: width/height are big-endian uint32 at bytes 16..24.
        console.log(`${aspect_ratio}\t${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`);
    } catch (e) { console.log(`${aspect_ratio}\tFAILED — ${e instanceof Error ? e.message : e}`); }
}
