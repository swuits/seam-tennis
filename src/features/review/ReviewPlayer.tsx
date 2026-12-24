import { VideoPlayer, VideoView } from 'expo-video';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Scoreboard } from '@/components/match/Scoreboard';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Controls';
import { findHighlights, HighlightReason } from '@/domain/highlights';
import { buildMoments, neighbour, predictNext } from '@/domain/playback';
import { initialState, replay } from '@/domain/scoring';
import { Match, Point, VideoSegment } from '@/domain/types';
import { buildReel, formatClock, reelDuration, reelPosition, totalDuration } from '@/domain/video';
import { VisionResult } from '@/domain/vision';
import { useTheme } from '@/theme';
import { stageId } from './frameReady';
import { Layers, ReviewOverlay } from './ReviewOverlay';
import { Timeline } from './Timeline';
import { useSegmentPlayer } from './useSegmentPlayer';
import { useVision } from './useVision';

type Filter = 'all' | 'highlights' | 'myWinners' | 'pressure' | 'long' | 'lost';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All points' },
  { value: 'highlights', label: 'Highlights' },
  { value: 'myWinners', label: 'My winners & aces' },
  { value: 'pressure', label: 'Break / set points' },
  { value: 'long', label: 'Long rallies' },
  { value: 'lost', label: 'Points I lost' },
];

const REASON_LABEL: Record<HighlightReason, string> = {
  matchPoint: 'Match point',
  setPoint: 'Set point',
  breakPoint: 'Break point',
  ace: 'Ace',
  winner: 'Winner',
  longRally: 'Long rally',
};

const RATES = [0.25, 0.5, 1, 2];
const FRAME = 1 / 30;
/** Jumps land this long before the point. Same as the reel's lead-in, so one preload serves both. */
const LEAD_SEC = 1;
/** Shot jumps show the swing, not just the contact. */
const SHOT_LEAD_SEC = 0.3;
/** Pressing "previous" this soon after a moment goes to the one before it. */
const BACK_GRACE_SEC = 1.5;

const LAYERS: { key: keyof Layers; label: string }[] = [
  { key: 'trail', label: 'Ball trail' },
  { key: 'bounces', label: 'Bounces' },
  { key: 'court', label: 'Court lines' },
];

interface Props {
  match: Match;
  segments: VideoSegment[];
  startAt?: number;
  /** Analysis that came with a share link; without it, this device's own is used. */
  sharedVision?: VisionResult;
  onTime?: (t: number) => void;
  /** Exposes seek / pause so side panels can control playback. */
  onReady?: (api: { seek: (t: number) => void; pause: () => void }) => void;
}

/**
 * Must never re-render: expo-video's web view writes `src` again on each render, and once a player
 * has changed video that restarts it from the beginning. Hence memo, and only the player as a prop.
 */
const StageVideo = memo(function StageVideo({ player }: { player: VideoPlayer }) {
  return <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} allowsPictureInPicture />;
});

export function ReviewPlayer({ match, segments, startAt = 0, sharedVision, onTime, onReady }: Props) {
  const t = useTheme();
  const video = useSegmentPlayer(segments, startAt, match.id);
  const { players, active, time, now, seek, setUpcoming, play, pause, setRate: applyRate, setScrubbing, error, isPlaying } = video;
  const vision = useVision(match.id, sharedVision);
  const [filter, setFilter] = useState<Filter>('all');
  const [skipDead, setSkipDead] = useState(true);
  const [rate, setRate] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [layers, setLayers] = useState<Layers>({ trail: true, bounces: true, court: false });
  const dragging = useRef(false);
  const resumeAfterDrag = useRef(false);

  const r = useMemo(() => replay(match.format, match.firstServer, match.points), [match]);
  const names = { me: match.myName, opp: match.opponentName };

  const highlights = useMemo(() => new Map(findHighlights(match).map((h) => [h.pointIndex, h])), [match]);

  const keep = useMemo(() => {
    const ctx = r.contexts;
    return (p: Point, i: number): boolean => {
      switch (filter) {
        case 'highlights':
          return highlights.has(i);
        case 'myWinners':
          return p.winner === 'me' && (p.outcome === 'winner' || p.outcome === 'ace' || p.outcome === 'serviceWinner' || !p.outcome);
        case 'pressure':
          return Boolean(ctx[i]?.isBreakPoint || ctx[i]?.setPointFor || ctx[i]?.matchPointFor);
        case 'long':
          return (p.rallyLength ?? 0) >= 6;
        case 'lost':
          return p.winner === 'opp';
        default:
          return true;
      }
    };
  }, [filter, highlights, r.contexts]);

  const reel = useMemo(
    () =>
      filter === 'highlights'
        ? [...highlights.values()].map((h) => ({ start: h.start, end: h.end, points: [h.pointIndex] }))
        : buildReel(match.points, { filter: keep }),
    [filter, highlights, match.points, keep],
  );
  const timedPoints = useMemo(() => match.points.map((p, i) => ({ p, i })).filter(({ p, i }) => p.startT !== undefined && keep(p, i)), [match.points, keep]);
  /** Where a jump to a point lands. A very long rally in the highlights starts near its ending. */
  const landing = useCallback(
    (p: Point, i: number): number => (filter === 'highlights' ? highlights.get(i)?.start : undefined) ?? Math.max(0, (p.startT as number) - LEAD_SEC),
    [filter, highlights],
  );
  const jumps = useMemo(() => timedPoints.map(({ p, i }) => landing(p, i)).sort((x, y) => x - y), [timedPoints, landing]);
  const moments = useMemo(() => buildMoments(match.points, vision.result), [match.points, vision.result]);
  const hasShots = moments.some((m) => m.kind === 'shot');
  const duration = Math.max(totalDuration(segments), ...match.points.map((p) => p.endT ?? 0));

  // Score at the current moment: the last point that ended before now.
  const lastDone = match.points.reduce((acc, p, i) => (p.endT !== undefined && p.endT <= time ? i : acc), -1);
  const scoreNow = lastDone >= 0 ? r.history[lastDone] : initialState(match.format, match.firstServer);

  useEffect(() => {
    onTime?.(time);
    if (!skipDead || !isPlaying || dragging.current || reel.length === 0) return;
    const target = reelPosition(reel, time);
    if (target === null) pause();
    else if (target - time > 0.5) void seek(target);
  }, [time, skipDead, isPlaying, reel, pause, seek, onTime]);

  // Keep the likeliest next frame loaded, so "next" and running into the next part are instant.
  const upcoming = predictNext({ t: time, segments, jumps, clips: reel, skipDead });
  useEffect(() => setUpcoming(upcoming), [upcoming, setUpcoming]);

  useEffect(() => applyRate(rate), [rate, applyRate]);

  useEffect(() => {
    onReady?.({ seek: (x) => void seek(x), pause });
  }, [onReady, seek, pause]);

  const jumpPoint = (dir: 1 | -1): void => {
    const from = now();
    const target = dir === 1 ? jumps.find((s) => s > from + 0.05) : [...jumps].reverse().find((s) => s < from - BACK_GRACE_SEC);
    if (target !== undefined) void seek(target, { play: true });
  };

  const jumpShot = (dir: 1 | -1): void => {
    // Measured from the contact, not from where the last jump landed just before it.
    const shot = neighbour(moments, now() + SHOT_LEAD_SEC, dir, 'shot', isPlaying ? BACK_GRACE_SEC / 2 : 0);
    if (shot) void seek(Math.max(0, shot.t - SHOT_LEAD_SEC));
  };

  /** Highlights are a reel to watch: choosing them starts the first one. */
  const chooseFilter = (value: Filter): void => {
    setFilter(value);
    const [first] = highlights.values();
    if (value !== 'highlights' || !first) return;
    setSkipDead(true);
    void seek(first.start, { play: true });
  };

  const step = (dir: 1 | -1): void => {
    pause();
    void seek(Math.max(0, now() + dir * FRAME));
  };

  const scrubStart = useCallback((): void => {
    if (dragging.current) return;
    dragging.current = true;
    resumeAfterDrag.current = isPlaying;
    pause();
    setScrubbing(true);
  }, [isPlaying, pause, setScrubbing]);
  const scrubEnd = useCallback(
    (x: number): void => {
      dragging.current = false;
      setScrubbing(false);
      void seek(x, { play: resumeAfterDrag.current });
    },
    [seek, setScrubbing],
  );

  const ctrl = (label: string, onPress: () => void, a11y: string) => (
    <Pressable key={a11y} accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={[styles.ctrl, { minHeight: t.minTouch, minWidth: t.minTouch, backgroundColor: t.color.surfaceAlt }]}>
      <Text style={{ ...t.fonts.bodyBold, color: t.color.text, fontSize: 15 }}>{label}</Text>
    </Pressable>
  );

  return (
    <View>
      <View
        style={[styles.stage, { backgroundColor: '#000' }]}
        accessibilityLabel="Match video"
        accessible={false}
        onLayout={(e: LayoutChangeEvent) => setStage({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        <View style={[StyleSheet.absoluteFill, { transform: [{ scale: zoom }] }]}>
          {players.map((p, i) => (
            <View key={i} nativeID={stageId(i)} style={[StyleSheet.absoluteFill, { opacity: i === active ? 1 : 0 }]}>
              <StageVideo player={p} />
            </View>
          ))}
          {vision.result ? (
            <ReviewOverlay match={match} vision={{ result: vision.result, ball: vision.ball }} layers={layers} time={time} now={now} isPlaying={isPlaying} width={stage.w} height={stage.h} />
          ) : null}
        </View>
        <View style={styles.overlay} pointerEvents="none">
          <Scoreboard state={scoreNow} format={match.format} names={names} compact overlay />
        </View>
        <Text style={styles.clock} accessibilityLabel={`Time ${formatClock(time)}`}>
          {formatClock(time)}
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}
      </View>

      <View style={styles.row}>
        {ctrl('⏮', () => jumpPoint(-1), 'Previous point')}
        {ctrl('‹', () => step(-1), 'Back one frame')}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
          onPress={() => (isPlaying ? pause() : play())}
          style={[styles.play, { backgroundColor: t.color.ball, minHeight: t.minTouch + 8 }]}
        >
          <Text style={{ ...t.fonts.display, fontSize: 18, color: t.color.onBall }}>{isPlaying ? 'Pause' : 'Play'}</Text>
        </Pressable>
        {ctrl('›', () => step(1), 'Forward one frame')}
        {ctrl('⏭', () => jumpPoint(1), 'Next point')}
      </View>
      {hasShots ? (
        <View style={styles.row}>
          <Button label="‹ Previous shot" size="sm" variant="secondary" onPress={() => jumpShot(-1)} style={{ flex: 1 }} />
          <Button label="Next shot ›" size="sm" variant="secondary" onPress={() => jumpShot(1)} style={{ flex: 1 }} />
        </View>
      ) : null}

      <Timeline
        points={match.points}
        comments={match.comments}
        moments={moments}
        duration={duration}
        time={time}
        onScrubStart={scrubStart}
        onScrub={(x) => void seek(x)}
        onScrubEnd={scrubEnd}
      />

      <View style={[styles.row, { flexWrap: 'wrap', justifyContent: 'flex-start' }]}>
        {RATES.map((x) => (
          <Chip key={x} label={`${x}×`} selected={rate === x} onPress={() => setRate(x)} />
        ))}
        <Chip label={zoom === 1 ? 'Zoom 2×' : zoom === 2 ? 'Zoom 3×' : 'Zoom off'} selected={zoom > 1} onPress={() => setZoom(zoom === 1 ? 2 : zoom === 2 ? 3 : 1)} />
        <Chip label="Skip dead time" selected={skipDead} onPress={() => setSkipDead(!skipDead)} />
        {vision.result
          ? LAYERS.map(({ key, label }) => <Chip key={key} label={label} selected={layers[key]} onPress={() => setLayers((l) => ({ ...l, [key]: !l[key] }))} />)
          : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 4 }}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => chooseFilter(f.value)} />
        ))}
      </ScrollView>

      <Text style={[t.type.small, { marginVertical: 6 }]}>
        {filter === 'highlights' && timedPoints.length === 0
          ? 'No highlights yet. Aces, winners, long rallies and big points show up here once they are scored with video.'
          : `${timedPoints.length} point${timedPoints.length === 1 ? '' : 's'} · ${formatClock(reelDuration(reel))} of action`}
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {timedPoints.map(({ p, i }) => {
          const active = p.startT !== undefined && p.endT !== undefined && time >= p.startT && time <= p.endT;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Point ${i + 1}, ${names[p.winner]} won, at ${formatClock(p.startT as number)}`}
              onPress={() => void seek(landing(p, i), { play: true })}
              style={[
                styles.pointChip,
                { minHeight: t.minTouch, borderColor: active ? t.color.ball : t.color.border, backgroundColor: p.winner === 'me' ? t.color.me : t.color.opp },
              ]}
            >
              <Text style={{ color: p.winner === 'me' ? t.color.onMe : t.color.onOpp, ...t.fonts.bodyBold, fontSize: 13 }}>
                {i + 1} · {filter === 'highlights' ? highlights.get(i)?.reasons.map((x) => REASON_LABEL[x]).join(', ') : (r.contexts[i]?.scoreBefore ?? '')}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { width: '100%', aspectRatio: 16 / 9, borderRadius: 18, overflow: 'hidden' },
  // Explicit size: a web <video> ignores top/left/right/bottom and keeps its intrinsic size.
  video: { position: 'absolute', top: 0, left: 0, width: '100%', height: '100%' },
  overlay: { position: 'absolute', left: 8, top: 8, width: 190, maxWidth: '52%' },
  clock: { position: 'absolute', right: 10, bottom: 8, color: '#fff', fontWeight: '700', fontVariant: ['tabular-nums'], backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 6, borderRadius: 6 },
  error: { position: 'absolute', left: 12, right: 12, bottom: 36, color: '#fff', textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 12 },
  ctrl: { borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  play: { flex: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  pointChip: { borderRadius: 12, borderWidth: 2, paddingHorizontal: 12, justifyContent: 'center' },
});
