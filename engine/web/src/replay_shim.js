'use strict';
// What app/src/data/match.ts needs from replay.ts, without the battle code replay.ts brings. The page passes its own
// loader to findMatch, so loadReplaySource is never called.
export {MATCH_LINK, REPLAY_LINK} from '../../../app/src/data/links.ts';
export async function loadReplaySource() {
  throw new Error('the review page loads replays itself');
}
