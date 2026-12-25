/**
 * The part of a long page that is below the screen when it opens. It is built once the page has
 * landed, so that what you tapped starts moving at once instead of waiting for things out of view.
 */
import { ReactNode, startTransition, useEffect, useState } from 'react';
import { arrivesWithPage, whenLanded } from '@/lib/pageMotion';

export function useLanded(): boolean {
  const [landed, setLanded] = useState(() => !arrivesWithPage());
  useEffect(() => {
    if (landed) return;
    // A transition is built in small pieces, so scrolling stays smooth meanwhile.
    return whenLanded(() => startTransition(() => setLanded(true)));
  }, [landed]);
  return landed;
}

export const Later = ({ children }: { children: ReactNode }): ReactNode => (useLanded() ? children : null);
