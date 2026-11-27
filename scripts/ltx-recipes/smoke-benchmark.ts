/** smoke.ts → the benchmark table (src/lib/job-status/gpu-benchmarks.ts): one measured run appended ABOVE the marker
 *  line. Pure line builder + one file write (kept apart so a test can run it on a copy). */
import { readFileSync, writeFileSync } from 'node:fs';

export const BENCH_MARKER = '  // smoke.ts appends measured runs above this line';

export function benchmarkLine(r: { recipe: string; gpu: string; width?: number; height?: number; seconds?: number; wallS: number; at: string }): string {
  const size = r.width && r.height ? ` width: ${r.width}, height: ${r.height},` : '';
  const len = r.seconds ? ` seconds: ${Math.round(r.seconds * 100) / 100},` : '';
  return `  { recipe: ${JSON.stringify(r.recipe)}, gpu: ${JSON.stringify(r.gpu)},${size}${len} wallS: ${Math.round(r.wallS)}, waitS: 0, at: '${r.at}', source: 'smoke' }, // smoke.ts\n`;
}

export function appendBenchmark(file: string, line: string): void {
  const src = readFileSync(file, 'utf8');
  const i = src.indexOf(BENCH_MARKER);
  if (i < 0) throw new Error(`smoke.ts: the benchmark table lost its marker line ("${BENCH_MARKER.trim()}") — not appended`);
  writeFileSync(file, src.slice(0, i) + line + src.slice(i));
}
