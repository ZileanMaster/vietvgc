/** The shapes of Showdown's replay and match links, apart so that the review page can bundle them without the rest. */
/** A replay or battle room, by link or id: [, id]. */
export const REPLAY_LINK = /(?:^|\/)(?:battle-)?((?:[a-z0-9]+-)?gen\d[a-z0-9]*-\d+(?:-[a-z0-9]+)?)(?:\.json|\.log)?\/?(?:[?#].*)?$/i;
/** The room of a best-of-three, by link or id: [, room, format, number]. */
export const MATCH_LINK = /(?:^|\/)(game-bestof\d+-((?:[a-z0-9]+-)?gen\d[a-z0-9]*)-(\d+))(?:-[a-z0-9]+)?\/?(?:[?#].*)?$/i;
