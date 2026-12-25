import { useId, useState } from 'react';
import { LayoutChangeEvent, Text, View } from 'react-native';
import Svg, { ClipPath, Defs, G, Line, Path, Rect } from 'react-native-svg';
import { ExplainLink } from '@/components/analytics/Explain';
import { useTheme } from '@/theme';

interface Props {
  momentum: number[];
  names: { me: string; opp: string };
  /** Indexes where a set ended, drawn as vertical rules. */
  setBreaks?: number[];
  height?: number;
}

/**
 * Running point differential. Above the midline = you were ahead on points.
 * A text summary is provided for screen readers.
 */
export function MomentumChart({ momentum, names, setBreaks = [], height = 140 }: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const id = `m${useId().replace(/\W/g, '')}`;
  const onLayout = (e: LayoutChangeEvent): void => setWidth(e.nativeEvent.layout.width);

  if (momentum.length < 2) {
    return <Text style={t.type.small}>Momentum appears after a few points.</Text>;
  }
  const max = Math.max(3, ...momentum.map((v) => Math.abs(v)));
  const pad = 6;
  const x = (i: number): number => pad + (i / (momentum.length - 1)) * (width - pad * 2);
  const y = (v: number): number => height / 2 - (v / max) * (height / 2 - pad);
  const line = momentum.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(momentum.length - 1).toFixed(1)},${height / 2} L${x(0).toFixed(1)},${height / 2} Z`;

  const peak = Math.max(...momentum);
  const trough = Math.min(...momentum);
  const final = momentum[momentum.length - 1];
  const summary = `Momentum chart. Biggest lead for ${names.me}: ${Math.max(0, peak)} points. Biggest lead for ${names.opp}: ${Math.max(
    0,
    -trough,
  )} points. Final point difference: ${final > 0 ? `${names.me} plus ${final}` : final < 0 ? `${names.opp} plus ${-final}` : 'level'}.`;

  return (
    <View>
      <View accessible accessibilityRole="image" accessibilityLabel={summary} onLayout={onLayout}>
        {width > 0 ? (
          <Svg width={width} height={height}>
            <Defs>
              <ClipPath id={`${id}a`}>
                <Rect x={0} y={0} width={width} height={height / 2} />
              </ClipPath>
              <ClipPath id={`${id}b`}>
                <Rect x={0} y={height / 2} width={width} height={height / 2} />
              </ClipPath>
            </Defs>
            <Line x1={0} x2={width} y1={height / 2} y2={height / 2} stroke={t.color.border} strokeWidth={1} />
            {setBreaks.map((i) => (
              <Line key={i} x1={x(i)} x2={x(i)} y1={0} y2={height} stroke={t.color.textMuted} strokeDasharray="3 4" strokeWidth={1} />
            ))}
            <G clipPath={`url(#${id}a)`}>
              <Path d={area} fill={t.color.me} />
            </G>
            <G clipPath={`url(#${id}b)`}>
              <Path d={area} fill={t.color.opp} />
            </G>
            <Path d={line} stroke={t.color.text} strokeWidth={2.2} fill="none" strokeLinejoin="round" />
          </Svg>
        ) : (
          <View style={{ height }} />
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={[t.type.small, { color: t.color.text }]}>▲ {names.me} ahead</Text>
          <Text style={[t.type.small, { color: t.color.text }]}>▼ {names.opp} ahead</Text>
        </View>
      </View>
      <ExplainLink metric="momentum" />
    </View>
  );
}
