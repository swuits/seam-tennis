import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { applyH, ballTrail, containRect, HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES, rallyCall, SERVICE_FROM_NET, VisionResult } from '@/domain/vision';
import { loadBallTrack } from '@/lib/cloud/vision';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

const COURT: [number, number, number, number][] = [
  [-HALF_DOUBLES, -HALF_LENGTH, HALF_DOUBLES, -HALF_LENGTH],
  [-HALF_DOUBLES, HALF_LENGTH, HALF_DOUBLES, HALF_LENGTH],
  [-HALF_DOUBLES, -HALF_LENGTH, -HALF_DOUBLES, HALF_LENGTH],
  [HALF_DOUBLES, -HALF_LENGTH, HALF_DOUBLES, HALF_LENGTH],
  [-HALF_SINGLES, -HALF_LENGTH, -HALF_SINGLES, HALF_LENGTH],
  [HALF_SINGLES, -HALF_LENGTH, HALF_SINGLES, HALF_LENGTH],
  [-HALF_SINGLES, -SERVICE_FROM_NET, HALF_SINGLES, -SERVICE_FROM_NET],
  [-HALF_SINGLES, SERVICE_FROM_NET, HALF_SINGLES, SERVICE_FROM_NET],
  [0, -SERVICE_FROM_NET, 0, SERVICE_FROM_NET],
];

interface Props {
  matchId: string;
  time: number;
  width: number;
  height: number;
  showCourt: boolean;
}

/**
 * Draws Seam Vision results on top of the replay: projected court lines, a fading ball
 * trail, and each bounce's call for a moment after it lands. Decorative for screen readers;
 * the same information is in the Vision card and the call list.
 */
export function VisionOverlay({ matchId, time, width, height, showCourt }: Props) {
  const t = useTheme();
  const result = useAppStore((s) => s.vision[matchId]?.result);
  const [loaded, setLoaded] = useState<VisionResult['ball']>([]);
  // Small results keep their track inline; big ones load it separately.
  const inline = result?.ball.length ? result.ball : null;
  const ball = inline ?? loaded;

  useEffect(() => {
    if (!result || result.ball.length) return;
    let alive = true;
    loadBallTrack(matchId)
      .then((b) => alive && setLoaded(b))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [matchId, result]);

  if (!result || width === 0) return null;
  const seg = result.segments?.[0];
  const rect = containRect(width, height, seg?.width ?? 16, seg?.height ?? 9);
  const P = (nx: number, ny: number): [number, number] => [rect.x + nx * rect.w, rect.y + ny * rect.h];
  const trail = ballTrail(ball, time);
  const recent = result.bounces.filter((b) => time - b.t >= 0 && time - b.t < 1.4);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Svg width={width} height={height}>
        {showCourt && result.court
          ? COURT.map(([x1, y1, x2, y2], i) => {
              const [ax, ay] = P(...applyH(result.court!.courtToNorm, x1, y1));
              const [bx, by] = P(...applyH(result.court!.courtToNorm, x2, y2));
              return <Line key={i} x1={ax} y1={ay} x2={bx} y2={by} stroke="rgba(225,245,62,0.75)" strokeWidth={1.2} />;
            })
          : null}
        {trail.map(([bt, nx, ny], i) => {
          const [x, y] = P(nx, ny);
          const age = (time - bt) / 0.35;
          return <Circle key={i} cx={x} cy={y} r={Math.max(1.5, 4.5 - age * 3)} fill={t.color.ball} opacity={Math.max(0.15, 1 - age)} />;
        })}
        {recent.map((b, i) => {
          const [x, y] = P(b.img[0], b.img[1]);
          const color = b.rallyCall === 'out' ? '#FF4A3A' : b.rallyCall === 'close' ? '#FFFFFF' : '#E1F53E';
          return <Circle key={`b${i}`} cx={x} cy={y} r={12} stroke={color} strokeWidth={2.5} fill="none" />;
        })}
      </Svg>
      {recent.map((b, i) => {
        const [x, y] = P(b.img[0], b.img[1]);
        const call = rallyCall(b.court[0], b.court[1]);
        const out = call.call === 'out';
        return (
          <View key={`l${i}`} style={[styles.chip, { left: Math.min(width - 130, x + 14), top: Math.max(4, y - 34), backgroundColor: out ? '#D12A1B' : '#0F1115' }]}>
            <Text style={[styles.chipText, { color: out ? '#FFFFFF' : '#E1F53E' }]}>
              {call.call.toUpperCase()} · {Math.abs(Math.round(call.marginM * 100))} cm{b.speed ? ` · ${Math.round(b.speed.kmh)} km/h` : ''}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { position: 'absolute', borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  chipText: { fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
