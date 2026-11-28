import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_STORYTOWN_ICONS: 'free' }, // public copy: Lucide icons (release step 3a)
  // Studio was deleted 2026-11-08 (owner OK): old bookmarks/links land in Muybridge, project kept.
  async redirects() {
    return [{ source: '/studio', destination: '/muybridge', permanent: false }];
  },
  // ── Body size limit for API routes ──
  // Reference images as base64 can be 5-15MB each. Default is 1MB.
  // Without this, large payloads cause ECONNRESET before server-side compression runs.
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
    // Route handlers (/api/generate-video) go through proxy.ts and are capped separately
    // from serverActions — DEFAULT 10MB. Two 1080p keyframes as base64 (~15MB) exceeded
    // it, so Next truncated the body to exactly 10485760 bytes BEFORE request.json() ran →
    // "Unterminated string in JSON at position 10485760" for EVERY video provider. Raise it.
    proxyClientMaxBodySize: '50mb',
    // Tree-shake barrel packages so a named import (e.g. one icon) doesn't pull
    // the entire package into the compile graph. @hugeicons/core-free-icons is
    // ~54MB; without this, importing 3 icons via ui/context-menu.tsx dragged the
    // whole barrel into the writer's-room editor recompile. (Regression fix.)
    optimizePackageImports: [
      '@hugeicons/core-free-icons',
      '@hugeicons/react',
      'radix-ui',
    ],
  },
  // Also needed for regular API routes (non-server-actions)
  serverExternalPackages: ['sharp'],

  // ponytail: the dev-only Next indicator ("N" badge) parks itself bottom-left,
  // exactly on top of the editor's Export button. It's a dev overlay, not our chrome
  // — turn it off rather than reshuffling our own layout around it.
  devIndicators: false,

  // Security headers are handled by middleware (src/middleware.ts) for
  // per-request control (origin lockdown, nonce CSP later).

};

export default nextConfig;
