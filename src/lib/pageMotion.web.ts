/**
 * Page transitions in the browser, where the native stack just swaps one page for the next.
 *
 * Uses the browser's View Transitions: it keeps a picture of the page you leave, we put the next
 * page in place, and the two move together on the compositor. Building a heavy page therefore
 * never costs a frame of the animation. Where the API is missing, pages change at once, as before.
 *
 * Browsers make the page untouchable while it moves. So a touch ends the transition there and then,
 * and a tap goes to what is under the finger: nobody waits for an animation.
 */
import { router } from 'expo-router';
import { pageMove, pathOf, posterOn } from '@/domain/pageMove';
import { PAGE_MOTION_CSS } from './pageMotionCss';

/** The old page holds still until the next one is ready. If nothing changes (a dead link), let go. */
const GIVE_UP_MS = 300;
const ALREADY_THERE_MS = 30;
const POSTER = 'seam-poster';

export const browserMovesPages = typeof document !== 'undefined' && 'startViewTransition' in document;

let isReduced: () => boolean = () => false;
let shown = typeof location === 'undefined' ? '/' : location.pathname;
/** The pages behind this one, to tell the browser's Back from its Forward. */
let trail: string[] = [shown];
/** Pages being put in place. More than one when taps come faster than pages. */
let arriving = 0;
/** Navigations asked for but not done yet, and where the last of them goes. */
let pending = 0;
let target: string | null = null;
let waiting: (() => void)[] = [];
let running: ViewTransition | null = null;
let named: HTMLElement[] = [];

export const headedTo = (): string | null => target;
export const arrivesWithPage = (): boolean => arriving > 0;

export function whenLanded(then: () => void): () => void {
  let wanted = true;
  const go = (): void => {
    if (wanted) then();
  };
  if (running) running.finished.then(go, go);
  else go();
  return () => {
    wanted = false;
  };
}

export function pageShown(path: string): void {
  shown = path;
  const seen = trail.lastIndexOf(path);
  trail = seen >= 0 ? trail.slice(0, seen + 1) : [...trail, path];
  waiting.forEach((done) => done());
  waiting = [];
}

/** The match's poster as it hangs on this page, if any of it can be seen. */
function findPoster(match: string | null): HTMLElement | null {
  if (!match) return null;
  const hung = [...document.querySelectorAll<HTMLElement>('[data-poster]')].filter((el) => {
    const { top, bottom, width } = el.getBoundingClientRect();
    return el.dataset.poster === match && width > 0 && bottom > 0 && top < innerHeight;
  });
  return hung[0] ?? null;
}

const letGo = (): void => {
  named.forEach((el) => el.style.removeProperty('view-transition-name'));
  named = [];
};
const name = (el: HTMLElement | null): void => {
  if (!el) return;
  el.style.setProperty('view-transition-name', POSTER);
  named = [...named, el];
};

export function movePage(navigate: () => void, to: string | null = null, back = false): void {
  if (!browserMovesPages || document.hidden) return navigate();
  const root = document.documentElement;
  const from = shown;
  const still = isReduced();
  const match = posterOn(from) ?? (to && posterOn(to));
  pending += 1;
  target = to;
  letGo();
  // The poster is only lifted off the page if it has somewhere to go.
  if (!still && (back || (to && (posterOn(to) || pageMove(from, to) === 'back')))) name(findPoster(match));

  const transition = document.startViewTransition(async () => {
    arriving += 1;
    try {
      await new Promise<void>((resolve) => {
        // Back to the page already showing (quick taps there and back): no page will report in.
        const limit = setTimeout(resolve, to === shown ? ALREADY_THERE_MS : GIVE_UP_MS);
        waiting = [
          ...waiting,
          () => {
            clearTimeout(limit);
            resolve();
          },
        ];
        navigate();
      });
    } finally {
      arriving -= 1;
      pending -= 1;
      if (!pending) target = null;
    }
    const lifted = named.length > 0;
    letGo();
    const poster = lifted ? findPoster(match) : null;
    name(poster);
    root.dataset.move = still ? 'fade' : poster ? 'poster' : pageMove(from, shown, back);
  });
  running = transition;
  // Being overtaken by the next navigation is normal, not an error.
  transition.ready.catch(() => undefined);
  transition.finished
    .catch(() => undefined)
    .finally(() => {
      if (running !== transition) return;
      running = null;
      letGo();
      delete root.dataset.move;
    });
}

// The browser's own Back and Forward: hold the event until the old page has been pictured. Listeners
// on the window run in the order they were added, so this one has to be in place before the router's.
let installed = false;
let passing = false;
if (browserMovesPages) {
  window.addEventListener('popstate', (e) => {
    const to = location.pathname;
    // Swiping back in Safari has already moved the page, and the router's own steps are done.
    if (!installed || passing || e.hasUAVisualTransition || to === shown) return;
    e.stopImmediatePropagation();
    const pass = (): void => {
      passing = true;
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
      passing = false;
    };
    movePage(pass, to, trail.includes(to));
  });
}

if (browserMovesPages) {
  const root = document.documentElement;
  let caught = false;
  window.addEventListener(
    'pointerdown',
    (e) => {
      caught = running !== null && e.target === root;
      if (caught) running?.skipTransition();
    },
    { capture: true },
  );
  window.addEventListener(
    'click',
    (e) => {
      if (!caught || e.target !== root) return;
      caught = false;
      const { clientX, clientY } = e;
      const pass = (): boolean => {
        const under = document.elementFromPoint(clientX, clientY);
        if (!under || under === root) return false;
        under.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY }));
        return true;
      };
      // Usually the page is touchable again by now. If not, as soon as it is.
      if (!pass()) running?.finished.then(pass, pass);
    },
    { capture: true },
  );
}

export function installPageMotion(reduced: () => boolean): () => void {
  isReduced = reduced;
  if (!browserMovesPages) return () => undefined;

  installed = true;
  const style = document.createElement('style');
  style.textContent = PAGE_MOTION_CSS;
  document.head.append(style);

  // `router` is one shared object, so this covers every screen, and any added later.
  const { push, navigate, replace, dismissTo, back, dismiss, dismissAll } = router;
  Object.assign(router, {
    push: (...a: Parameters<typeof push>) => movePage(() => push(...a), pathOf(a[0])),
    navigate: (...a: Parameters<typeof navigate>) => movePage(() => navigate(...a), pathOf(a[0])),
    replace: (...a: Parameters<typeof replace>) => movePage(() => replace(...a), pathOf(a[0])),
    dismissTo: (...a: Parameters<typeof dismissTo>) => movePage(() => dismissTo(...a), pathOf(a[0]), true),
    back: (...a: Parameters<typeof back>) => movePage(() => back(...a), null, true),
    dismiss: (...a: Parameters<typeof dismiss>) => movePage(() => dismiss(...a), null, true),
    dismissAll: (...a: Parameters<typeof dismissAll>) => movePage(() => dismissAll(...a), null, true),
  });

  return () => {
    Object.assign(router, { push, navigate, replace, dismissTo, back, dismiss, dismissAll });
    style.remove();
    installed = false;
  };
}
