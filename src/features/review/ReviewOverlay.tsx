/**
 * Draws the analysis over the video: court lines, the ball's trail and each bounce's call.
 * It follows the picture frame by frame while playing. Decorative for screen readers; the same
 * information is in the ball-tracking card.
 */
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line } from 'react-native-svg';
import { bounceMarks, isCourtView, trailLines } from '@/domain/overlay';
import { Match } from '@/domain/types';
import { applyH, ballTrail, containRect, HALF_DOUBLES, HALF_LENGTH, HALF_SINGLES, SERVICE_FROM_NET, VisionCourt, VisionResult } from '@/domain/vision';
import { useTheme } from '@/theme';
import { ReviewVision } from './useVision';

export interface Layers {
  court: boolean;
  trail: boolean;
  bounces: boolean;
}

const COURT_LINES: [number, number, number, number][] = [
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
const TRAIL_SEC = 0.6;
const BOUNCE_SHOWN_SEC = 1.4;
// Drawn on video, so fixed colours rather than theme ones.
const YELLOW = '#E1F53E';
const RED = '#FF4A3A';
const CHIP_W = 150;

type Project = (x: number, y: number) => [number, number];

const CourtLayer = memo(function CourtLayer({ court, project }: { court: VisionCourt; project: Project }) {
  return (
    <G>
      {COURT_LINES.map(([x1, y1, x2, y2], i) => {
        const [ax, ay] = project(...applyH(court.courtToNorm, x1, y1));
        const [bx, by] = project(...applyH(court.courtToNorm, x2, y2));
        return <Line key={i} x1={ax} y1={ay} x2={bx} y2={by} stroke={YELLOW} strokeOpacity={0.75} strokeWidth={1.2} />;
      })}
    </G>
  );
});

/** The picture's time: every animation frame while playing, otherwise whenever `time` moves. */
function usePictureTime(now: () => number, time: number, isPlaying: boolean): number {
  const [frame, setFrame] = useState(time);
  useEffect(() => {
    if (!isPlaying) return;
    let id = requestAnimationFrame(function tick() {
      setFrame(now());
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [isPlaying, now]);
  return isPlaying ? frame : time;
}

interface Props {
  match: Pick<Match, 'format' | 'firstServer' | 'points'>;
  vision: ReviewVision & { result: VisionResult };
  layers: Layers;
  time: number;
  now: () => number;
  isPlaying: boolean;
  width: number;
  height: number;
}

export function ReviewOverlay({ match, vision, layers, time, now, isPlaying, width, height }: Props) {
  const t = useTheme();
  const { result, ball } = vision;
  const at = usePictureTime(now, time, isPlaying);
  const marks = useMemo(() => bounceMarks(match, result), [match, result]);
  const source = result.segments?.[0];
  const project = useMemo<Project>(() => {
    const rect = containRect(width, height, source?.width ?? 16, source?.height ?? 9);
    return (nx, ny) => [rect.x + nx * rect.w, rect.y + ny * rect.h];
  }, [width, height, source?.width, source?.height]);
  if (width === 0) return null;

  const recent = layers.bounces ? marks.filter((b) => at >= b.t && at - b.t < BOUNCE_SHOWN_SEC) : [];
  const head = layers.trail ? ballTrail(ball, at, 0.1).slice(-1)[0] : undefined;

  return (
    <View testID="review-overlay" pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
      <Svg width={width} height={height}>
        {layers.court && result.court && isCourtView(result.views, at) ? <CourtLayer court={result.court} project={project} /> : null}
        {layers.trail
          ? trailLines(ball, at, TRAIL_SEC).map((l, i) => {
              const [x1, y1] = project(...l.from);
              const [x2, y2] = project(...l.to);
              return <Line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={t.color.ball} strokeOpacity={l.strength} strokeWidth={1 + l.strength * 3.5} strokeLinecap="round" />;
            })
          : null}
        {head ? <Circle cx={project(head[1], head[2])[0]} cy={project(head[1], head[2])[1]} r={4.5} fill={t.color.ball} /> : null}
        {recent.map((b) => {
          const [cx, cy] = project(...b.img);
          return <Circle key={b.t} cx={cx} cy={cy} r={12} stroke={b.call === 'out' ? RED : b.call === 'close' ? '#FFFFFF' : YELLOW} strokeWidth={2.5} fill="none" />;
        })}
      </Svg>
      {recent.map((b) => {
        const [x, y] = project(...b.img);
        const out = b.call === 'out';
        return (
          <View key={b.t} style={[styles.chip, { left: Math.max(4, Math.min(width - CHIP_W, x + 14)), top: Math.max(4, y - 34), backgroundColor: out ? '#D12A1B' : '#0F1115' }]}>
            <Text style={[styles.chipText, { color: out ? '#FFFFFF' : YELLOW }]}>
              {b.call.toUpperCase()} · {Math.abs(Math.round(b.marginM * 100))} cm{b.kmh ? ` · ${Math.round(b.kmh)} km/h` : ''}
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
