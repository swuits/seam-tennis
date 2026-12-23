import type { LiveScoreProps } from '@/domain/liveScore';

export type { LiveScoreProps };

export interface LiveScoreController {
  start(props: LiveScoreProps, matchId: string): void;
  update(props: LiveScoreProps): void;
  end(final?: LiveScoreProps): void;
}
