import Svg, { Line, Rect } from 'react-native-svg';

/**
 * Decorative top-down tennis court in thin lines (true ITF proportions:
 * 23.77 m × 10.97 m doubles court, 8.23 m singles, service line 6.40 m from the net).
 * Used as a quiet brand motif on panels; always hidden from screen readers.
 */
export function CourtLines({ width = 190, color, strokeWidth = 1.5 }: { width?: number; color: string; strokeWidth?: number }) {
  const L = 23.77;
  const W = 10.97;
  const s = width / W;
  const h = L * s;
  const alley = ((W - 8.23) / 2) * s;
  const service = (L / 2 - 6.4) * s;
  return (
    <Svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect x={strokeWidth} y={strokeWidth} width={width - strokeWidth * 2} height={h - strokeWidth * 2} stroke={color} strokeWidth={strokeWidth} fill="none" />
      <Line x1={alley} y1={0} x2={alley} y2={h} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={width - alley} y1={0} x2={width - alley} y2={h} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={0} y1={h / 2} x2={width} y2={h / 2} stroke={color} strokeWidth={strokeWidth * 2} />
      <Line x1={alley} y1={service} x2={width - alley} y2={service} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={alley} y1={h - service} x2={width - alley} y2={h - service} stroke={color} strokeWidth={strokeWidth} />
      <Line x1={width / 2} y1={service} x2={width / 2} y2={h - service} stroke={color} strokeWidth={strokeWidth} />
    </Svg>
  );
}
