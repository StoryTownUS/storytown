// Copies the C2PA SDK's WebAssembly (Content Credentials, Authorship Phase 4) to public/c2pa/ so storyi serves it
// itself (no third-party CDN). Runs on every install, including Vercel's, so the build always has it.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let src;
try { src = join(dirname(require.resolve('@contentauth/c2pa-web/package.json')), 'dist/resources/c2pa_bg.wasm'); }
catch { console.warn('[copy-c2pa-wasm] @contentauth/c2pa-web not installed; skipped'); process.exit(0); }
if (!existsSync(src)) { console.error(`[copy-c2pa-wasm] missing ${src}`); process.exit(1); }
const dest = join(process.cwd(), 'public/c2pa/c2pa.wasm');
mkdirSync(dirname(dest), { recursive: true });
copyFileSync(src, dest);
console.log('[copy-c2pa-wasm] public/c2pa/c2pa.wasm ready');
