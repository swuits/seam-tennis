/**
 * Seam motion system — springs, not fixed-duration tweens, so every animation can be
 * interrupted and re-targeted from its current on-screen value.
 *
 * - `settle`  critically damped (no overshoot): the default for UI that just appears.
 * - `snappy`  quick and critically damped: press feedback, toggles.
 * - `lively`  a touch of bounce, reserved for physical moments (scoring a point).
 *
 * Every config honours the OS "Reduce Motion" setting (ReduceMotion.System): springs
 * jump straight to their end value and entering animations become cross-fades.
 */
import type { Animated } from "react-native";
import {
  FadeIn,
  FadeOut,
  LinearTransition,
  ReduceMotion,
  SlideInDown,
  SlideOutDown,
  WithSpringConfig,
} from "react-native-reanimated";

export const springs = {
  settle: { dampingRatio: 1, duration: 420, reduceMotion: ReduceMotion.System },
  snappy: { dampingRatio: 1, duration: 260, reduceMotion: ReduceMotion.System },
  lively: {
    dampingRatio: 0.72,
    duration: 380,
    reduceMotion: ReduceMotion.System,
  },
} satisfies Record<string, WithSpringConfig>;

/** Where something arrives from, for `Enter`. */
export interface Arrival {
  x?: number;
  y?: number;
  rotate?: number;
  delay?: number;
  spring: WithSpringConfig;
}

export const arrivals = {
  /** Stacked content (cards, rows): a small rise, one after another. */
  up: (index = 0, wait = 0): Arrival => ({ y: 14, delay: wait + Math.min(index, 8) * 55, spring: springs.settle }),
  /** A whole screen's content on first open. */
  screen: { y: 10, spring: { ...springs.settle, duration: 460 } } as Arrival,
  /** Steps of a flow: the next page comes in from the side you're heading to. */
  page: (forward: boolean): Arrival => ({ x: forward ? 44 : -44, delay: 60, spring: springs.settle }),
  /** A poster going up on the wall: it swings in a little askew and settles straight. */
  poster: (index = 0): Arrival => ({
    y: 46,
    rotate: [-5, 4, -3, 5][index % 4],
    delay: 60 + Math.min(index, 6) * 80,
    spring: { ...springs.lively, duration: 560 },
  }),
  /** A new number rolling onto the court. */
  roll: (by: number): Arrival => ({ y: by, spring: { ...springs.lively, dampingRatio: 0.8 } }),
  /** Lines printing down a slip. */
  line: (index: number): Arrival => ({ y: -6, delay: 80 + index * 60, spring: springs.snappy }),
};

export const fadeIn = FadeIn.duration(180).reduceMotion(ReduceMotion.System);
export const fadeOut = FadeOut.duration(140).reduceMotion(ReduceMotion.System);

/** Bottom sheets enter and leave along the same path (spatial consistency). */
export const sheetIn = SlideInDown.springify(380)
  .dampingRatio(0.86)
  .reduceMotion(ReduceMotion.System);
export const sheetOut = SlideOutDown.springify(300)
  .dampingRatio(1)
  .reduceMotion(ReduceMotion.System);

/** Press feedback scale: applied on touch-down, released with `snappy`. */
export const PRESS_SCALE = 0.965;

/**
 * Lists that change in place (filters, deleted points, rows that expand): new rows fade in,
 * removed rows fade out, and everything else glides to its new position instead of jumping.
 */
export const listItemIn = (index = 0) =>
  FadeIn.duration(220)
    .delay(Math.min(index, 10) * 30)
    .reduceMotion(ReduceMotion.System);
export const listItemOut = FadeOut.duration(150).reduceMotion(
  ReduceMotion.System,
);
export const listLayout = LinearTransition.springify(380)
  .dampingRatio(1)
  .reduceMotion(ReduceMotion.System);

/** The step you leave gives way at once. */
export const pageOut = FadeOut.duration(110).reduceMotion(ReduceMotion.System);

/** Switching tabs on a phone: the next one glides in from the side you're heading to. */
export const TAB_MOVE = { animation: "spring" as const, config: { stiffness: 320, damping: 36, mass: 1, overshootClamping: true } };
const TAB_SHIFT = 48;
export const tabScene = ({ current }: { current: { progress: Animated.Value } }) => ({
  sceneStyle: {
    opacity: current.progress.interpolate({ inputRange: [-1, -0.4, 0, 0.4, 1], outputRange: [0, 0, 1, 0, 0] }),
    transform: [{ translateX: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-TAB_SHIFT, 0, TAB_SHIFT] }) }],
  },
});
