/**
 * Two strips: the whole match (one bar per point, notes as pins) and a close-up of the rally
 * being watched (a tick per shot, a ring per bounce).
 */
import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { Moment, rallyWindow, RallyWindow } from '@/domain/playback';
import { Comment, Point } from '@/domain/types';
import { formatClock } from '@/domain/video';
import { useTheme } from '@/theme';
import { Scrubber } from './Scrubber';

const MATCH_H = 34;
const RALLY_H = 30;
const MIN_BAR = 2;

interface Props {
  points: readonly Point[];
  comments: readonly Comment[];
  moments: readonly Moment[];
  duration: number;
  time: number;
  onScrubStart: () => void;
  onScrub: (t: number) => void;
  onScrubEnd: (t: number) => void;
}

const MatchBars = memo(function MatchBars({ width, points, comments, duration }: { width: number; points: readonly Point[]; comments: readonly Comment[]; duration: number }) {
  const t = useTheme();
  const x = (s: number): number => (s / Math.max(1, duration)) * width;
  return (
    <Svg width={width} height={MATCH_H}>
      {points.map((p) =>
        p.startT === undefined || p.endT === undefined ? null : (
          // Who won is shown by height as well as colour: yours reach the top.
          <Rect
            key={p.id}
            x={x(p.startT)}
            y={p.winner === 'me' ? 6 : 16}
            width={Math.max(MIN_BAR, x(p.endT - p.startT))}
            height={p.winner === 'me' ? MATCH_H - 6 : MATCH_H - 16}
            fill={p.winner === 'me' ? t.color.text : t.color.opp}
          />
        ),
      )}
      {comments.map((c) => (
        <Circle key={c.id} cx={x(c.t)} cy={4} r={3} fill={t.color.focus} />
      ))}
    </Svg>
  );
});

const RallyTicks = memo(function RallyTicks({ width, start, end, moments }: { width: number; start: number; end: number; moments: readonly Moment[] }) {
  const t = useTheme();
  const x = (s: number): number => ((s - start) / (end - start)) * width;
  return (
    <Svg width={width} height={RALLY_H}>
      {moments
        .filter((m) => m.kind !== 'point' && m.t >= start && m.t <= end)
        .map((m, i) =>
          m.kind === 'shot' ? (
            <Line key={i} x1={x(m.t)} x2={x(m.t)} y1={5} y2={RALLY_H - 5} stroke={t.color.text} strokeWidth={2.5} strokeLinecap="round" />
          ) : (
            <Circle key={i} cx={x(m.t)} cy={RALLY_H / 2} r={4} stroke={t.color.textMuted} strokeWidth={1.5} fill="none" />
          ),
        )}
    </Svg>
  );
});

export function Timeline({ points, comments, moments, duration, time, onScrubStart, onScrub, onScrubEnd }: Props) {
  const t = useTheme();
  const starts = useMemo(() => moments.filter((m) => m.kind === 'point'), [moments]);
  const details = useMemo(() => moments.filter((m) => m.kind !== 'point'), [moments]);
  // Hold the close-up still while it is being dragged, or it would jump to another rally mid-drag.
  const [held, setHeld] = useState<RallyWindow | null>(null);
  const win = held ?? rallyWindow(points, time);

  return (
    <View style={styles.wrap}>
      <Scrubber
        label="Match timeline"
        start={0}
        end={duration}
        time={time}
        height={MATCH_H}
        snapTo={starts}
        stepSec={5}
        onScrubStart={onScrubStart}
        onScrub={onScrub}
        onScrubEnd={onScrubEnd}
      >
        {(width) => <MatchBars width={width} points={points} comments={comments} duration={duration} />}
      </Scrubber>
      <View style={styles.ends}>
        <Text style={t.type.small}>{formatClock(time)}</Text>
        <Text style={t.type.small}>{formatClock(duration)}</Text>
      </View>
      {win ? (
        <>
          <Scrubber
            label={`Point ${win.pointIndex + 1} close-up`}
            start={win.start}
            end={win.end}
            time={time}
            height={RALLY_H}
            snapTo={details}
            stepSec={0.2}
            onScrubStart={() => {
              setHeld(win);
              onScrubStart();
            }}
            onScrub={onScrub}
            onScrubEnd={(x) => {
              setHeld(null);
              onScrubEnd(x);
            }}
          >
            {(width) => <RallyTicks width={width} start={win.start} end={win.end} moments={details} />}
          </Scrubber>
          <Text style={t.type.small}>
            Point {win.pointIndex + 1}
            {details.length ? ' · lines are shots, rings are bounces' : ''}
          </Text>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 12 },
  ends: { flexDirection: 'row', justifyContent: 'space-between' },
});
