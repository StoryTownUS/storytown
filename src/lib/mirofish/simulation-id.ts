/** A MiroFish simulation id goes into the MiroFish URL path — only letters, digits, _ and -, up to 64
 *  (security hardening 2026-11-27: no `../` or `?` can steer the server's request). */
export function isMirofishSimulationId(v: unknown): v is string {
    return typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
}
export const BAD_SIMULATION_ID_LINE = 'That simulation id is not valid.';
