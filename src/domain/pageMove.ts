/** Which way the app moves when you go from one page to another. Pure, so it can be tested. */

export const TAB_PATHS = ['/', '/matches', '/practice', '/profile'];
/** Forms you fill in and leave: they come up over the page like a sheet and drop away again. */
const SHEETS = ['/match/new', '/match/import', '/auth'];

export type PageMove =
  /** One level deeper, or back out. */
  | 'push'
  | 'back'
  /** A form coming up, or going down. */
  | 'sheet-up'
  | 'sheet-down'
  /** A tab to the right, or to the left. */
  | 'tab-right'
  | 'tab-left'
  /** Stepping onto the court to score, or off it. */
  | 'enter-court'
  | 'leave-court';

const isCourt = (path: string): boolean => path === '/welcome' || /^\/match\/[^/]+\/live$/.test(path);

export function pageMove(from: string, to: string, back = false): PageMove {
  const [a, b] = [TAB_PATHS.indexOf(from), TAB_PATHS.indexOf(to)];
  if (a >= 0 && b >= 0) return b >= a ? 'tab-right' : 'tab-left';
  if (isCourt(to)) return 'enter-court';
  if (isCourt(from)) return 'leave-court';
  // Tabs are the ground floor: arriving at one from anywhere else is going back.
  const out = back || b >= 0;
  if (SHEETS.includes(from) && out) return 'sheet-down';
  if (SHEETS.includes(to) && !out) return 'sheet-up';
  return out ? 'back' : 'push';
}

/** The match whose poster a page shows at its top, if it is one. */
export function posterOn(path: string): string | null {
  const id = /^\/match\/([^/]+)$/.exec(path)?.[1];
  return id && !SHEETS.includes(path) ? decodeURIComponent(id) : null;
}

/** `/match/[id]` and its params as a path; what is left over (search params) does not matter here. */
export function pathOf(href: unknown): string | null {
  if (typeof href === 'string') return href.split(/[?#]/)[0] || '/';
  if (!href || typeof href !== 'object' || !('pathname' in href)) return null;
  const { pathname, params } = href as { pathname: string; params?: Record<string, unknown> };
  return pathname.replace(/\[([^\]]+)\]/g, (_, key: string) => encodeURIComponent(String(params?.[key] ?? '')));
}
