// Lets plain Node load the APP's own ComfyUI code (src/lib/ai/comfyui-run.ts) so the runner renders through the
// exact functions the browser path uses ("one action, two doors", docs/ad/HONESTY.md). Maps `@/x` → src/x.ts and
// extension-less relative imports → .ts. Registered by gpu-run.ts before it imports the app module.
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = new URL('../../src/', import.meta.url);

export async function resolve(specifier, context, next) {
  let spec = specifier;
  if (spec.startsWith('@/')) spec = new URL(spec.slice(2), SRC).href;
  if ((spec.startsWith('file:') || spec.startsWith('.')) && !/\.[cm]?[jt]s$/.test(spec)) {
    const base = spec.startsWith('file:') ? spec : new URL(spec, context.parentURL).href;
    for (const ext of ['.ts', '.tsx', '/index.ts']) {
      if (existsSync(fileURLToPath(base + ext))) return next(pathToFileURL(fileURLToPath(base + ext)).href, context);
    }
  }
  return next(spec, context);
}
