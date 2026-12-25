import { Match } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';
import { CourtSurface } from '@/theme/tokens';

/** What to paint the court: this match's surface, else the one you picked, else your last match's. */
export function useCourtSurface(match?: Pick<Match, 'surface'>): CourtSurface {
  const picked = useAppStore((s) => s.settings.court);
  const last = useAppStore((s) => Object.values(s.matches).reduce<Match | undefined>((a, m) => (m.surface && (!a || m.createdAt > a.createdAt) ? m : a), undefined)?.surface);
  return match?.surface ?? picked ?? last ?? 'hard';
}
