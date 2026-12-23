/**
 * Live score on the Lock Screen and in the Dynamic Island while a match is being scored,
 * built with Expo Widgets (ActivityKit). The layout below is compiled to SwiftUI: it must be
 * pure, synchronous and self-contained (the `'widget'` directive), so colours are inlined.
 *
 * Everything is best-effort: in Expo Go, on iOS < 16.2, or with Live Activities switched off
 * in Settings, calls fail quietly and scoring carries on.
 */
import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, monospacedDigit, padding } from '@expo/ui/swift-ui/modifiers';
import type { LiveActivity, LiveActivityFactory } from 'expo-widgets';
import type { LiveScoreController, LiveScoreProps } from './scoreActivity.types';

function LiveScoreLayout(p: LiveScoreProps) {
  'widget';
  const row = (name: string, serving: boolean) => (
    <HStack spacing={6}>
      <Text modifiers={[font({ size: 13, weight: 'bold' }), foregroundStyle(serving ? '#C9DE2C' : '#00000000')]}>●</Text>
      <Text modifiers={[font({ size: 17, weight: 'semibold' })]}>{name}</Text>
    </HStack>
  );
  return {
    banner: (
      <VStack alignment="leading" spacing={6} modifiers={[padding({ all: 16 })]}>
        <HStack>
          <Text modifiers={[font({ size: 11, weight: 'bold' }), foregroundStyle('#8A8F98')]}>SEAM · LIVE</Text>
          <Spacer />
          <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle('#8A8F98')]}>{p.status}</Text>
        </HStack>
        <HStack alignment="center">
          <VStack alignment="leading" spacing={4}>
            {row(p.me, p.meServing)}
            {row(p.opp, !p.meServing)}
          </VStack>
          <Spacer />
          <VStack alignment="trailing" spacing={2}>
            <Text modifiers={[font({ size: 15, weight: 'medium' }), monospacedDigit(), foregroundStyle('#8A8F98')]}>{p.sets}</Text>
            <Text modifiers={[font({ size: 28, weight: 'bold' }), monospacedDigit()]}>{p.game}</Text>
          </VStack>
        </HStack>
      </VStack>
    ),
    compactLeading: <Text modifiers={[font({ size: 14, weight: 'bold' }), foregroundStyle('#E1F53E')]}>●</Text>,
    compactTrailing: <Text modifiers={[font({ size: 14, weight: 'bold' }), monospacedDigit()]}>{p.game}</Text>,
    minimal: <Text modifiers={[font({ size: 12, weight: 'bold' }), monospacedDigit()]}>{p.game}</Text>,
    expandedLeading: (
      <VStack alignment="leading" spacing={2}>
        <Text modifiers={[font({ size: 15, weight: 'semibold' })]}>{p.me}</Text>
        <Text modifiers={[font({ size: 15, weight: 'semibold' }), foregroundStyle('#A5ABB4')]}>{p.opp}</Text>
      </VStack>
    ),
    expandedTrailing: <Text modifiers={[font({ size: 26, weight: 'bold' }), monospacedDigit()]}>{p.game}</Text>,
    expandedBottom: (
      <HStack>
        <Text modifiers={[font({ size: 13, weight: 'medium' }), monospacedDigit(), foregroundStyle('#A5ABB4')]}>{p.sets}</Text>
        <Spacer />
        <Text modifiers={[font({ size: 13, weight: 'medium' }), foregroundStyle('#A5ABB4')]}>{p.status}</Text>
      </HStack>
    ),
  };
}

let factory: LiveActivityFactory<LiveScoreProps> | null | undefined;
let current: LiveActivity<LiveScoreProps> | null = null;

function getFactory(): LiveActivityFactory<LiveScoreProps> | null {
  if (factory !== undefined) return factory;
  try {
    // Lazy so Expo Go (which lacks the native module) never crashes at import time.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createLiveActivity } = require('expo-widgets') as typeof import('expo-widgets');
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
