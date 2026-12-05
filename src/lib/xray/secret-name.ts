/** Field names that may hold credentials. Matched case-insensitively anywhere in the name.
 *  Moved as-is from trace-recorder.ts (which re-exports it): that file writes to disk, so a live route must not load it. */
export const SECRET_NAME = /key|token|secret|passw|credential|authoriz|cookie|bearer|jwt/i;
