/**
 * Live score on the Lock Screen and in the Dynamic Island (iOS, Expo Widgets / ActivityKit).
 *
 * Expo Go doesn't ship the widget or SwiftUI native modules, so nothing native is even
 * imported there: the layout and expo-widgets are required lazily, only in a real build.
 * Every call is best-effort; if Live Activities are unavailable, scoring carries on.
 */
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';
import type { LiveScoreController, LiveScoreProps } from './scoreActivity.types';

let factory: LiveActivityFactory<LiveScoreProps> | null | undefined;
let current: LiveActivity<LiveScoreProps> | null = null;

export const isExpoGo = (): boolean => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

function getFactory(): LiveActivityFactory<LiveScoreProps> | null {
  if (factory !== undefined) return factory;
  if (isExpoGo()) return (factory = null);
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { createLiveActivity } = require('expo-widgets') as typeof import('expo-widgets');
    const { LiveScoreLayout } = require('./LiveScoreLayout') as typeof import('./LiveScoreLayout.ios');
    /* eslint-enable @typescript-eslint/no-require-imports */
    factory = createLiveActivity<LiveScoreProps>('LiveScore', LiveScoreLayout);
  } catch {
    factory = null;
  }
  return factory;
}

const quietly = (fn: () => unknown) => {
  try {
    const r = fn();
    if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch(() => undefined);
  } catch {
    // Live Activities unavailable: scoring is unaffected.
  }
};

export const liveScore: LiveScoreController = {
  start(props, matchId) {
    const f = getFactory();
    if (!f) return;
    quietly(() => {
      current = f.getInstances()[0] ?? f.start(props, `seam://match/${matchId}/live`);
      return current.update(props);
    });
  },
  update(props) {
    if (current) quietly(() => current?.update(props));
  },
  end(final) {
    const live = current;
    current = null;
    if (live) quietly(() => live.end('default', final));
  },
};
