/**
 * Minimal Reanimated stand-in for component tests: animations jump to their end value,
 * animated components are plain views, and layout-animation builders chain to nothing.
 */
import { Image, ScrollView, Text, View } from 'react-native';

const chain: unknown = new Proxy(function () {}, { get: () => chain, apply: () => chain });
const passthrough = <T,>(v: T) => v;

const Animated = {
  View,
  Text,
  Image,
  ScrollView,
  createAnimatedComponent: <T,>(c: T) => c,
};

module.exports = {
  __esModule: true,
  default: Animated,
  ...Animated,
  useSharedValue: <T,>(v: T) => {
    const sv = {
      value: v,
      get: () => sv.value,
      set: (next: T) => {
        sv.value = next;
      },
    };
    return sv;
  },
  useDerivedValue: <T,>(f: () => T) => ({ value: f() }),
  interpolateColor: (_v: number, _input: number[], colors: string[]) => colors[colors.length - 1],
  useAnimatedStyle: () => ({}),
  useAnimatedProps: () => ({}),
  useAnimatedScrollHandler: () => () => undefined,
  withTiming: passthrough,
  withSpring: passthrough,
  withSequence: (...v: unknown[]) => v[v.length - 1],
  withRepeat: passthrough,
  withDelay: (_d: number, v: unknown) => v,
  cancelAnimation: () => undefined,
  runOnJS: <T,>(f: T) => f,
  interpolate: (v: number, input: number[], output: number[]) => output[0] + ((v - input[0]) / (input[1] - input[0] || 1)) * (output[1] - output[0]),
  Extrapolation: { CLAMP: 'clamp' },
  Easing: new Proxy({}, { get: () => passthrough }),
  ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
  FadeIn: chain,
  FadeOut: chain,
  FadeInDown: chain,
  SlideInDown: chain,
  SlideOutDown: chain,
  SlideOutUp: chain,
  LinearTransition: chain,
};
