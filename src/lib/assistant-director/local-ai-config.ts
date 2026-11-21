/* ═══════════════════════════════════════════════════════════════
   Assistant Director — Local AI constants (single source of truth)

   The default free/local model shipped to users. Owner decision
   (2026-09): ship a PUBLIC, tool-capable model users can actually
   download. Muse is a local-only custom build (not publicly
   pullable), so it can't be the shipped default until it's
   published to a registry — swap DEFAULT_LOCAL_MODEL when it is.
   ═══════════════════════════════════════════════════════════════ */

/** Public, tool-capable model the free local setup installs by default. */
export const DEFAULT_LOCAL_MODEL = 'hf.co/mradermacher/Hermes-4-14B-GGUF:Q4_K_M';

/** Default local Ollama server URL. */
export const DEFAULT_OLLAMA_URL = 'http://localhost:11434';
