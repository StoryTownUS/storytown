/* ═══════════════════════════════════════════════════════════════
   Story Town — ComfyUI manifest server wiring (t_07f05153)

   Side-effect-only module: importing this file installs the REAL,
   fs-backed comfyui-loader.ts implementations into the comfyui manifest's
   server hooks (installComfyUIServerHooks). comfyui.ts itself never imports
   comfyui-loader — see the long comment in comfyui.ts for why (next dev
   bundles even a window-guarded dynamic import for the browser target and
   fails on `fs`).

   Import this ONLY from files that are unambiguously server-only and never
   bundled for the browser: Next.js Route Handler files (src/app/api/.../route.ts).
   Those files run exclusively in the Node runtime, so pulling in the fs-backed
   loader through them is safe — Next's bundler never includes a route.ts's
   imports in a client bundle.

   Usage (top of a route.ts that dispatches through the Studio Bridge):
     import '@/lib/studio-bridge/manifests/comfyui-server-wiring';
   ═══════════════════════════════════════════════════════════════ */

import { installComfyUIServerHooks } from './comfyui';
import { discoverWorkflows, findWorkflowsForCapability, readWorkflowGraph } from '@/lib/ai/comfyui-loader';
import { assertFetchableUrl } from '@/lib/net-guard';

installComfyUIServerHooks({ discoverWorkflows, findWorkflowsForCapability, readWorkflowGraph, assertFetchableUrl });
