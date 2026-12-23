/** Live Activities exist only on iOS; everywhere else the live score is a no-op. */
import type { LiveScoreController } from './scoreActivity.types';

export const liveScore: LiveScoreController = {
  start: () => undefined,
  update: () => undefined,
  end: () => undefined,
};
