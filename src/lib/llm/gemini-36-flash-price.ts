/** Gemini 3.6 Flash, Standard paid tier, per 1M tokens (https://aistudio.google.com/docs/pricing, read 2026-11-24):
 *  input "$0.75 through December 31, 2026." / "$1.50 starting January 1, 2027."; output (incl. thinking) "$3.75" / "$7.50".
 *  ONE copy: llmPricing + the google-llm manifest (→ fal-llm) read it. RETIRED-MODELS-SWAP, owner GO 2026-11-24.
 *  ponytail: read once at module load — a server up across midnight Jan 1, 2027 keeps the old price until its next start. */
export const GEMINI_36_FLASH_PRICE: { input: number; output: number } = Date.now() >= Date.UTC(2027, 0, 1)
    ? { input: 1.50, output: 7.50 }
    : { input: 0.75, output: 3.75 };
