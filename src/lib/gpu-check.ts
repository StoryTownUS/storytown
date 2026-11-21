/**
 * GPU/graphics acceleration detection for StoryTown
 * Detects when browser hardware acceleration is OFF (causes choppy video playback)
 * 
 * Detection strategy:
 * 1. Try to get WebGL context with failIfMajorPerformanceCaveat: true
 *    - Returns null if only software rendering is available
 * 2. If context exists, check WEBGL_debug_renderer_info
 *    - renderer string contains "SwiftShader", "llvmpipe", or "Software" = software rendering
 * 
 * Pure function + query param override for dev testing (?gpucheck=off)
 */

const SOFTWARE_RENDERERS = ['swiftshader', 'llvmpipe', 'software'];

export interface GpuCheckResult {
    isOff: boolean;
    reason: 'webgl-null' | 'software-renderer' | 'query-override' | null;
    renderer: string | null;
}

/**
 * Check if graphics acceleration is off in the browser
 * 
 * @param forceOverride - optional override for testing ('off' | 'on')
 * @returns GpuCheckResult with isOff flag and reason
 */
export function checkGraphicsAcceleration(forceOverride?: 'off' | 'on'): GpuCheckResult {
    // Dev-only query param override: ?gpucheck=off or ?gpucheck=on
    if (typeof window !== 'undefined' && !forceOverride) {
        const params = new URLSearchParams(window.location.search);
        const gpucheckParam = params.get('gpucheck');
        if (gpucheckParam === 'off') {
            return { isOff: true, reason: 'query-override', renderer: null };
        }
        if (gpucheckParam === 'on') {
            return { isOff: false, reason: null, renderer: 'forced-on' };
        }
    }

    // Explicit override for testing
    if (forceOverride === 'off') {
        return { isOff: true, reason: 'query-override', renderer: null };
    }
    if (forceOverride === 'on') {
        return { isOff: false, reason: null, renderer: 'forced-on' };
    }

    // Browser check - not running in browser
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        return { isOff: false, reason: null, renderer: null };
    }

    try {
        // Create a canvas to test WebGL
        const canvas = document.createElement('canvas');
        
        // Try to get WebGL context with major performance caveat
        // This will return null if only software rendering is available
        const gl = canvas.getContext('webgl', { 
            failIfMajorPerformanceCaveat: true 
        }) as WebGLRenderingContext | null;

        if (!gl) {
            // WebGL context failed - hardware acceleration is off
            return { isOff: true, reason: 'webgl-null', renderer: null };
        }

        // Context exists - check the renderer string. Read it, then GIVE THE CONTEXT BACK at once: the banner re-checks
        // every minute and a browser only allows ~16 live WebGL contexts — a leaked one would push out the canvas's own.
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        const rendererRaw: unknown = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : null;
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        if (debugInfo) {
            const renderer = rendererRaw;
            if (renderer && typeof renderer === 'string') {
                const rendererLower = renderer.toLowerCase();
                
                // Check for known software renderers
                for (const software of SOFTWARE_RENDERERS) {
                    if (rendererLower.includes(software)) {
                        return { 
                            isOff: true, 
                            reason: 'software-renderer', 
                            renderer 
                        };
                    }
                }
            }
        }

        // Hardware acceleration appears to be on
        return { isOff: false, reason: null, renderer: null };

    } catch (error) {
        // Any error during detection = assume off (safe default)
        console.warn('[gpu-check] detection failed:', error);
        return { isOff: true, reason: 'webgl-null', renderer: null };
    }
}

/**
 * Get the Chrome settings URL for graphics acceleration
 * This is what users need to paste in their address bar
 */
export const CHROME_SETTINGS_URL = 'chrome://settings/system';

/**
 * Check if the user has dismissed the GPU warning
 * Uses localStorage with 7-day expiry
 */
const DISMISS_KEY = 'storytown-gpu-warning-dismissed';
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export function isGpuWarningDismissed(): boolean {
    if (typeof localStorage === 'undefined') {
        return false;
    }
    try {
        const dismissedAt = localStorage.getItem(DISMISS_KEY);
        if (!dismissedAt) {
            return false;
        }
        const timestamp = parseInt(dismissedAt, 10);
        if (isNaN(timestamp)) {
            return false;
        }
        const now = Date.now();
        if (now - timestamp > DISMISS_DURATION_MS) {
            // Expired - clear it
            localStorage.removeItem(DISMISS_KEY);
            return false;
        }
        return true;
    } catch {
        return false;
    }
}

export function dismissGpuWarning(): void {
    if (typeof localStorage === 'undefined') {
        return;
    }
    try {
        localStorage.setItem(DISMISS_KEY, Date.now().toString());
    } catch {
        // localStorage full or unavailable - fail silently
    }
}

/**
 * Copy Chrome settings URL to clipboard
 * Falls back to returning the URL if clipboard API unavailable
 */
export async function copySettingsUrlToClipboard(): Promise<{ success: boolean; fallbackUrl?: string }> {
    const url = CHROME_SETTINGS_URL;
    
    try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
            await navigator.clipboard.writeText(url);
            return { success: true };
        }
        // Fallback: return URL for manual copy
        return { success: false, fallbackUrl: url };
    } catch {
        // Clipboard API failed
        return { success: false, fallbackUrl: url };
    }
}
