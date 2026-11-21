/**
 * bridge-error.ts — the Image editor's plain-English bridge failure (moved out of
 * ImageEditLightbox.tsx unchanged so Remove BG and Layers → Cut out share it).
 *
 * A bridge failure: `message` is the plain-English line for users; `detail` keeps the raw provider text
 * for the error log (nothing is lost). Uses the bridge's `friendly` field when present (bridgedev
 * t_e1f2cad0); until then falls back to recognising the common cases here.
 */
export class BridgeError extends Error {
  detail?: string;
  constructor(message: string, detail?: string) { super(message); this.name = 'BridgeError'; this.detail = detail; }
}
export function bridgeError(body: { error?: string; friendly?: string } | undefined, fallback: string): BridgeError {
  const raw = body?.error || '';
  if (body?.friendly) return new BridgeError(body.friendly, raw || undefined);
  if (/api key not valid|API_KEY_INVALID|invalid api key|incorrect api key|\b401\b|unauthori[sz]ed/i.test(raw)) {
    const org = /google|gemini|nano-banana/i.test(raw) ? 'Google' : /openai/i.test(raw) ? 'OpenAI' : /fal/i.test(raw) ? 'fal.ai' : 'provider';
    return new BridgeError(`Your ${org} key was rejected. Re-enter it in Settings → API keys.`, raw);
  }
  if (/RESOURCE_EXHAUSTED|quota|\b429\b|billing/i.test(raw)) return new BridgeError('The provider says you are out of quota or need billing enabled.', raw);
  if (/timed out|timeout/i.test(raw)) return new BridgeError('The image service took too long. Try again or pick a different model.', raw);
  return new BridgeError(raw ? `${fallback.replace(/\s*\(\d+\)$/, '')}. Details are in the error log (bell icon).` : fallback, raw || undefined);
}
