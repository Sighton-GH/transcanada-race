/**
 * What a drive says when it saves itself at a checkpoint.
 *
 * A checkpoint is written without a word (src/app/game.ts, the `checkpointDue` branch), so a player
 * whose first save lands six minutes into a 944 km race has only the "NEXT SAVE" counter resetting to
 * go on. The first checkpoint of a drive says it was saved; later ones stay quiet, because a message
 * every 10 km would be noise on a drive that lasts hours.
 */
export class CheckpointNotice {
  private told = false;
  /** The drive began again, so its next checkpoint is worth saying. */
  reset(): void { this.told = false; }
  /** The message for the checkpoint just written at `progressM`, or null when there is nothing to say. */
  saved(progressM: number): string | null {
    if (this.told) return null;
    this.told = true;
    if (!Number.isFinite(progressM) || progressM < 0) return 'Drive saved';
    return `Drive saved at km ${Math.round(progressM / 1000)}`;
  }
}
