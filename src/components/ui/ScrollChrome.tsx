/**
 * Shared scroll state between screens and floating chrome. Scrolling down (reading) tucks
 * the tab bar away into a smaller pill; any upward scroll brings it back. Screens outside the
 * tab navigator simply have no provider.
 */
import { createContext, ReactNode, useContext } from 'react';
import { SharedValue, useSharedValue } from 'react-native-reanimated';

interface Chrome {
  /** 0 = full tab bar, 1 = compact. */
  compact: SharedValue<number>;
}

const Ctx = createContext<Chrome | null>(null);

export function ScrollChromeProvider({ children }: { children: ReactNode }) {
  const compact = useSharedValue(0);
  return <Ctx.Provider value={{ compact }}>{children}</Ctx.Provider>;
}

export const useScrollChrome = (): Chrome | null => useContext(Ctx);
