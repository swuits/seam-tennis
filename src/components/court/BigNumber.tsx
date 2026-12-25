/**
 * A score as big as the half it stands on. It is outlined in the court's own paint, so the lines
 * stop short of it instead of running through. New values roll in from the player's side.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { FadeOut, ReduceMotion } from 'react-native-reanimated';
import Svg, { Text as SvgText } from 'react-native-svg';
import { fitSize } from '@/domain/letters';
import { Enter } from '@/components/ui/Enter';
import { arrivals } from '@/theme/motion';
import { family } from '@/theme/tokens';

const leave = FadeOut.duration(90).reduceMotion(ReduceMotion.System);

export function BigNumber({ value, width, height, color, outline, from }: { value: string; width: number; height: number; color: string; outline: string; from: 'above' | 'below' }) {
  // Digits are 0.69 em tall, so this size fills the height.
  const size = fitSize(value, 'SeamScore', width, height / 0.74);
  // The first number is simply there; the ones after it roll in.
  const [shown, setShown] = useState({ value, fresh: true });
  if (shown.value !== value) setShown({ value, fresh: false });
  const text = { x: width / 2, y: height / 2 + size * 0.345, fontSize: size, fontFamily: family('SeamScore'), textAnchor: 'middle' } as const;
  return (
    <View style={{ width, height }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
      <Enter key={value} arrival={arrivals.roll(shown.fresh ? 0 : height * (from === 'below' ? 0.3 : -0.3))} exiting={leave} style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height}>
          <SvgText {...text} fill={outline} stroke={outline} strokeWidth={size * 0.19} strokeLinejoin="round">
            {value}
          </SvgText>
          <SvgText {...text} fill={color}>
            {value}
          </SvgText>
        </Svg>
      </Enter>
    </View>
  );
}
