/**
 * Keeping the hidden players in step with the playhead while playing (used by useMediaEngine).
 *
 * A player that is moved (seeked) while playing needs a moment before it shows pictures again;
 * on long phone clips with few keyframes that can take most of a second. If the playhead keeps
 * running meanwhile, the player lands behind it, gets moved again, and never plays: the playhead
 * runs on while the picture and sound stand still. So the clock waits for a moved player, and a
 * player is not moved again for drift until its last move has had time to land.
 */

/** How long the clock waits at most for a moved player to play again. */
export const SEEK_HOLD_MS = 2500;
/** A player is not moved again for drift sooner than this after its last move. */
export const RESEEK_GAP_MS = 1000;
/** Drift (seconds) a playing player may have before it is moved back in step. */
export const PLAYING_DRIFT_S = 0.25;

/**
 * Should a playing player be moved to where the playhead wants it?
 * `force` = the person jumped (timeline click, slider, keys): always move unless already there.
 */
export function shouldSeekWhilePlaying(o: {
  drift: number;
  seeking: boolean;
  msSinceLastSeek: number;
  force: boolean;
}): boolean {
  if (o.force) return o.drift > 0.05;
  if (o.seeking || o.drift <= PLAYING_DRIFT_S) return false;
  return o.msSinceLastSeek >= RESEEK_GAP_MS;
}

/** Should the clock wait for a player that was just moved and is not showing pictures yet? */
export function holdClockForSeek(o: { msSinceSeek: number; seeking: boolean; readyState: number }): boolean {
  return o.msSinceSeek < SEEK_HOLD_MS && (o.seeking || o.readyState < 3);
}
