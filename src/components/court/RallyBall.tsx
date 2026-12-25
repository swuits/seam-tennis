/**
 * The ball on the scoring court. It waits behind the baseline with whoever serves next. When a
 * point is scored the winner hits it, it bounces in the loser's half and leaves a mark, then it
 * rolls to the next server. A new tap takes over from wherever the ball is.
 */
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { SeamMark } from '@/components/brand/SeamMark';
import { CourtPlan, landingSpot, serveSpot } from '@/domain/courtPlan';
import { Side } from '@/domain/types';
import { useTheme } from '@/theme';
import { springs } from '@/theme/motion';

const SIZE = 36;
const HIT = 170;
const FLIGHT = 400;
const RETURN = 430;
const reduceMotion = ReduceMotion.System;
const out = { easing: Easing.out(Easing.quad), reduceMotion };
const glide = { easing: Easing.bezier(0.3, 0, 0.2, 1), reduceMotion };

export function RallyBall({ plan, server, inGame, played, lastWinner, gap }: { plan: CourtPlan; server: Side; inGame: number; played: number; lastWinner?: Side; gap: number }) {
  const t = useTheme();
  const home = serveSpot(plan, server, inGame, gap);
  const x = useSharedValue(home.x);
  const y = useSharedValue(home.y);
  const lift = useSharedValue(1);
  const spin = useSharedValue(0);
  const mark = useSharedValue(0);
  const markX = useSharedValue(0);
  const markY = useSharedValue(0);
  const before = useRef(played);

  useEffect(() => {
    const scored = played === before.current + 1 && lastWinner !== undefined;
    before.current = played;
    if (!scored || t.reduceMotion) {
      x.set(t.reduceMotion ? home.x : withSpring(home.x, springs.settle));
      y.set(t.reduceMotion ? home.y : withSpring(home.y, springs.settle));
      lift.set(1);
      return;
    }
    const land = landingSpot(plan, lastWinner, played);
    const strike = { x: plan.centre + (land.x - plan.centre) * -0.3, y: plan.net + (lastWinner === 'me' ? 0.72 : -0.72) * (plan.court.height / 2) };
    x.set(withSequence(withTiming(strike.x, { duration: HIT, ...out }), withTiming(land.x, { duration: FLIGHT, easing: Easing.linear, reduceMotion }), withTiming(home.x, { duration: RETURN, ...glide })));
    y.set(withSequence(withTiming(strike.y, { duration: HIT, ...out }), withTiming(land.y, { duration: FLIGHT, easing: Easing.linear, reduceMotion }), withTiming(home.y, { duration: RETURN, ...glide })));
    // Seen from above, height is size: up over the net, down to the bounce, a small hop home.
    lift.set(
      withSequence(
        withTiming(1.05, { duration: HIT, reduceMotion }),
        withTiming(1.75, { duration: FLIGHT / 2, ...out }),
        withTiming(0.92, { duration: FLIGHT / 2, easing: Easing.in(Easing.quad), reduceMotion }),
        withTiming(1.3, { duration: RETURN / 2, ...out }),
        withTiming(1, { duration: RETURN / 2, easing: Easing.in(Easing.quad), reduceMotion }),
      ),
    );
    spin.set(withTiming(spin.value + 540, { duration: HIT + FLIGHT + RETURN, ...out }));
    markX.set(land.x);
    markY.set(land.y);
    mark.set(0);
    mark.set(withDelay(HIT + FLIGHT, withSequence(withTiming(0.85, { duration: 30, reduceMotion }), withTiming(0, { duration: 900, reduceMotion }))));
    // The court's size and the score are what move the ball; the rest follows from them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [played, home.x, home.y]);

  const ball = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - SIZE / 2 }, { translateY: y.value - SIZE / 2 }, { scale: lift.value }, { rotate: `${spin.value}deg` }] }));
  // The shadow slips away from the ball as it climbs.
  const shade = useAnimatedStyle(() => ({ transform: [{ translateX: x.value - SIZE / 2 + 5 + (lift.value - 1) * 34 }, { translateY: y.value - SIZE / 2 + 7 + (lift.value - 1) * 46 }] }));
  const bounce = useAnimatedStyle(() => ({ opacity: mark.value, transform: [{ translateX: markX.value - 14 }, { translateY: markY.value - 9 }] }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <Animated.View style={[styles.mark, bounce]} />
      {t.isHighContrast ? null : <Animated.View style={[styles.shade, shade]} />}
      <Animated.View style={[styles.ball, ball]}>
        <SeamMark size={SIZE} decorative />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  ball: { position: 'absolute', left: 0, top: 0, width: SIZE, height: SIZE },
  shade: { position: 'absolute', left: 0, top: 0, width: SIZE - 4, height: SIZE - 4, borderRadius: SIZE, backgroundColor: 'rgba(0,0,0,0.3)' },
  mark: { position: 'absolute', left: 0, top: 0, width: 28, height: 18, borderRadius: 14, backgroundColor: '#FFFFFF' },
});
