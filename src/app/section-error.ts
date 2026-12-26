export const GAME_UPDATED = 'The game was updated. Reload the page to continue.';
/** A section of the race that cannot be had by asking again: this version of it is no longer on the server, or damaged there. */
export class SectionUnavailableError extends Error {
  constructor(message = GAME_UPDATED, options?: ErrorOptions) { super(message, options); this.name = 'SectionUnavailableError'; }
}
