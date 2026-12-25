/** A player with a clay win, a grass loss and a hard-court match in progress. */
import { Page } from '@playwright/test';

const format = { bestOf: 3, gamesPerSet: 6, noAd: false, tiebreakPoints: 7, finalSet: 'tiebreak', matchTiebreakPoints: 10 };
const points = (games: string) => [...games].flatMap((g, n) => Array.from({ length: 4 }, (_, i) => ({ id: `p${n * 4 + i}`, winner: g === 'm' ? 'me' : 'opp' })));
const day = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();
const match = (id: string, opponentName: string, surface: string, games: string, status: string, ago: number) => ({
  id, kind: 'singles', myName: 'Sam', opponentName, format, firstServer: 'me', points: points(games), status, surface, location: 'Club courts', createdAt: day(ago), updatedAt: day(ago), video: [], comments: [],
});

const matches = {
  won: match('won', 'Carlos', 'clay', 'oomomommmm' + 'momommmm', 'finished', 1),
  lost: match('lost', 'Venus', 'grass', 'oooooo' + 'omoooooo', 'finished', 5),
  live: match('live', 'Alexandra', 'hard', 'mom', 'live', 0),
};

/** Fills the store before the app opens, then goes to `path`. */
export async function openAsPlayer(page: Page, path: string, settings: Record<string, unknown> = {}, ids: (keyof typeof matches)[] = ['won', 'lost']): Promise<void> {
  const state = { settings: { onboarded: true, myName: 'Sam', ...settings }, matches: Object.fromEntries(ids.map((id) => [id, matches[id]])) };
  await page.addInitScript((saved) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('seam-store-v1', saved);
  }, JSON.stringify({ state, version: 1 }));
  await page.goto(path);
}
