import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { Call, HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES, SERVICE_FROM_NET } from '@/domain/vision';
import { useTheme } from '@/theme';

export interface MapBounce {
  x: number;
  y: number;
  call: Call;
  kind?: 'serve' | 'rally';
}

interface Props {
  bounces: MapBounce[];
  width: number;
  /** Highlight one bounce (e.g. the one being reviewed). */
  highlight?: number;
}

const PAD = 1.4; // metres of run-off drawn around the court

/**
 * Top-down court in true proportions with every bounce plotted. The camera end is at the
 * bottom. In = ball-yellow, out = red, close = open ring; serves are drawn as squares.
 */
export function CourtMap({ bounces, width, highlight }: Props) {
  const t = useTheme();
  const W = HALF_DOUBLES * 2 + PAD * 2;
  const H = HALF_LENGTH * 2 + PAD * 2;
  const s = width / W;
  const height = H * s;
  const X = (x: number): number => (x + HALF_DOUBLES + PAD) * s;
  const Y = (y: number): number => (y + HALF_LENGTH + PAD) * s;
  const line = t.isDark || t.isHighContrast ? 'rgba(255,255,255,0.85)' : '#FFFFFF';
  const surface = t.isHighContrast ? '#000' : '#2F6B52';
  const runoff = t.isHighContrast ? '#000' : '#3B7D60';

  const summary = useMemo(() => {
    const inn = bounces.filter((b) => b.call === 'in').length;
    const out = bounces.filter((b) => b.call === 'out').length;
    const close = bounces.filter((b) => b.call === 'close').length;
    const deep = bounces.filter((b) => Math.abs(b.y) > HALF_LENGTH - 2.5).length;
    return `Court map of ${bounces.length} bounces: ${inn} in, ${out} out, ${close} too close to call. ${deep} landed within 2.5 metres of a baseline.`;
  }, [bounces]);

  const lines: [number, number, number, number, number?][] = [
    [-HALF_SINGLES, -HALF_LENGTH, -HALF_SINGLES, HALF_LENGTH],
    [HALF_SINGLES, -HALF_LENGTH, HALF_SINGLES, HALF_LENGTH],
    [-HALF_SINGLES, -SERVICE_FROM_NET, HALF_SINGLES, -SERVICE_FROM_NET],
    [-HALF_SINGLES, SERVICE_FROM_NET, HALF_SINGLES, SERVICE_FROM_NET],
    [0, -SERVICE_FROM_NET, 0, SERVICE_FROM_NET],
    [-HALF_DOUBLES - 0.9, 0, HALF_DOUBLES + 0.9, 0, 2.2],
  ];

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ borderRadius: 18, overflow: 'hidden', alignSelf: 'center' }}>
      <Svg width={width} height={height}>
        <Rect x={0} y={0} width={width} height={height} fill={runoff} />
        <Rect x={X(-HALF_DOUBLES)} y={Y(-HALF_LENGTH)} width={HALF_DOUBLES * 2 * s} height={HALF_LENGTH * 2 * s} fill={surface} stroke={line} strokeWidth={1.5} />
        {lines.map(([x1, y1, x2, y2, w], i) => (
          <Line key={i} x1={X(x1)} y1={Y(y1)} x2={X(x2)} y2={Y(y2)} stroke={line} strokeWidth={w ?? 1.5} />
        ))}
        {bounces.map((b, i) => {
          const fill = b.call === 'in' ? t.color.ball : b.call === 'out' ? t.color.opp : 'transparent';
          const stroke = b.call === 'close' ? '#FFFFFF' : t.isHighContrast ? '#FFF' : '#0F1115';
          const r = i === highlight ? 7 : 4.5;
          return b.kind === 'serve' ? (
            <Rect key={i} x={X(b.x) - r} y={Y(b.y) - r} width={r * 2} height={r * 2} rx={1.5} fill={fill} stroke={stroke} strokeWidth={b.call === 'close' ? 2 : 1} />
          ) : (
            <Circle key={i} cx={X(b.x)} cy={Y(b.y)} r={r} fill={fill} stroke={stroke} strokeWidth={b.call === 'close' ? 2 : 1} />
          );
        })}
      </Svg>
    </View>
  );
}
