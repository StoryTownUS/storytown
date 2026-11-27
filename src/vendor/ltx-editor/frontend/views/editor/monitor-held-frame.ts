/* Story Town (F-10, paid live run 2026-11-23: after Finish the film the player kept the old clip until a reload).
   When a clip keeps its id but its FILE changes (a finished result lands on it), the monitor holds the old frame
   until the new file has one — then nothing un-held it while paused, so the old picture stayed on screen. This is
   the un-hold, run once the new video can show a frame. Pure DOM, no React. Returns the new held path. */
export function releaseHeldFrame(pool: Map<string, HTMLVideoElement>, video: HTMLVideoElement, activePath: string, heldPath: string): string {
  if (!heldPath || pool.get(activePath) !== video || video.readyState < 2 || video.seeking) return heldPath
  const held = pool.get(heldPath)
  if (held && held !== video) held.style.opacity = '0'
  video.style.opacity = '1'
  return ''
}
