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
import {
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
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

/** Staggered entrance for stacked content (cards, rows). */
export const enterUp = (index = 0, wait = 0) =>
  FadeInDown.springify(420)
    .dampingRatio(1)
    .withInitialValues({ transform: [{ translateY: 14 }] })
    .delay(wait + Math.min(index, 8) * 55)
    .reduceMotion(ReduceMotion.System);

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

/** A whole screen's content settling in on first open: a short fade with a small rise. */
export const screenIn = FadeInDown.springify(460)
  .dampingRatio(1)
  .withInitialValues({ transform: [{ translateY: 10 }] })
  .reduceMotion(ReduceMotion.System);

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

/** Steps of a flow: the next page comes in from the side you're heading to, the old one gives way. */
export const pageIn = (forward: boolean) =>
  (forward ? FadeInRight : FadeInLeft)
    .springify(420)
    .dampingRatio(1)
    .withInitialValues({ transform: [{ translateX: forward ? 44 : -44 }] })
    .delay(60)
    .reduceMotion(ReduceMotion.System);
export const pageOut = FadeOut.duration(110).reduceMotion(ReduceMotion.System);

/** Switching tabs: a quick cross-fade, like the system apps. */
export const TAB_FADE_MS = 180;
