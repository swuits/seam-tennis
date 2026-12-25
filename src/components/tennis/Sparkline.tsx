/** Tiny line chart for how a number changes over time; the last point gets a yellow dot. */
import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from '@/theme';

export function sparkPath(values: readonly number[], w: number, h: number, pad = 3): { d: string; last: { x: number; y: number } | null } {
  if (values.length < 2) return { d: '', last: null };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => ({ x: pad + (i / (values.length - 1)) * (w - pad * 2), y: pad + (1 - (v - min) / span) * (h - pad * 2) }));
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { d, last: pts[pts.length - 1] };
}

export function Sparkline({ values, width = 96, height = 32, color }: { values: readonly number[]; width?: number; height?: number; color?: string }) {
  const t = useTheme();
  const { d, last } = sparkPath(values, width, height);
  if (!d || !last) return null;
  return (
    <Svg width={width} height={height} accessible={false}>
      <Path d={d} stroke={color ?? t.color.text} strokeWidth={3} fill="none" strokeLinejoin="round" strokeLinecap="round" />
      <Circle cx={last.x} cy={last.y} r={4} fill={t.color.ball} stroke={color ?? t.color.text} strokeWidth={1.5} />
    </Svg>
  );
}
