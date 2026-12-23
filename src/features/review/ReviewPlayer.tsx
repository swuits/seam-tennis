import { VideoView } from 'expo-video';
import { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Scoreboard } from '@/components/match/Scoreboard';
import { VisionOverlay } from '@/components/vision/VisionOverlay';
import { useAppStore } from '@/store/useAppStore';
import { Chip } from '@/components/ui/Controls';
import { initialState, replay } from '@/domain/scoring';
import { Match, Point, VideoSegment } from '@/domain/types';
import { buildReel, formatClock, reelPosition } from '@/domain/video';
import { useTheme } from '@/theme';
import { useSegmentPlayer } from './useSegmentPlayer';

type Filter = 'all' | 'myWinners' | 'pressure' | 'long' | 'lost';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All points' },
  { value: 'myWinners', label: 'My winners & aces' },
  { value: 'pressure', label: 'Break / set points' },
  { value: 'long', label: 'Long rallies' },
  { value: 'lost', label: 'Points I lost' },
];

const RATES = [0.25, 0.5, 1, 2];
const FRAME = 1 / 30;

interface Props {
  match: Match;
  segments: VideoSegment[];
  startAt?: number;
  onTime?: (t: number) => void;
  /** Exposes seek / pause so side panels can control playback. */
  onReady?: (api: { seek: (t: number) => void; pause: () => void }) => void;
}

export function ReviewPlayer({ match, segments, startAt = 0, onTime, onReady }: Props) {
  const t = useTheme();
  const { player, time, seek, error, isPlaying } = useSegmentPlayer(segments, startAt, match.id);
  const [filter, setFilter] = useState<Filter>('all');
  const [skipDead, setSkipDead] = useState(true);
  const [rate, setRate] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const [showCourt, setShowCourt] = useState(true);
  const hasVision = useAppStore((s) => Boolean(s.vision[match.id]?.result));

  const r = useMemo(() => replay(match.format, match.firstServer, match.points), [match]);
  const names = { me: match.myName, opp: match.opponentName };

  const keep = useMemo(() => {
    const ctx = r.contexts;
    return (p: Point, i: number): boolean => {
      switch (filter) {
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
  }, [filter, r.contexts]);

  const reel = useMemo(() => buildReel(match.points, { filter: keep }), [match.points, keep]);
  const timedPoints = match.points.map((p, i) => ({ p, i })).filter(({ p, i }) => p.startT !== undefined && keep(p, i));

  // Score at the current moment: the last point that ended before now.
  const lastDone = match.points.reduce((acc, p, i) => (p.endT !== undefined && p.endT <= time ? i : acc), -1);
  const scoreNow = lastDone >= 0 ? r.history[lastDone] : initialState(match.format, match.firstServer);

  useEffect(() => {
    onTime?.(time);
    if (!skipDead || !isPlaying || reel.length === 0) return;
    const target = reelPosition(reel, time);
    if (target === null) player.pause();
    else if (target - time > 0.5) seek(target);
  }, [time, skipDead, isPlaying, reel, player, seek, onTime]);

  useEffect(() => {
    player.playbackRate = rate;
  }, [rate, player]);

  useEffect(() => {
    onReady?.({ seek: (x) => seek(x), pause: () => player.pause() });
  }, [onReady, seek, player]);

  const jumpPoint = (dir: 1 | -1): void => {
    const list = timedPoints.map(({ p }) => p.startT as number);
    const target = dir === 1 ? list.find((s) => s > time + 0.5) : [...list].reverse().find((s) => s < time - 1.5);
    if (target !== undefined) seek(Math.max(0, target - 0.5), { play: true });
  };

  const step = (dir: 1 | -1): void => {
    player.pause();
    seek(Math.max(0, time + dir * FRAME));
  };

  const ctrl = (label: string, onPress: () => void, a11y: string) => (
    <Pressable key={a11y} accessibilityRole="button" accessibilityLabel={a11y} onPress={onPress} style={[styles.ctrl, { minHeight: t.minTouch, minWidth: t.minTouch, backgroundColor: t.color.surfaceAlt }]}>
      <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.text, fontSize: 15 }}>{label}</Text>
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
          <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={false} allowsPictureInPicture />
          {hasVision ? <VisionOverlay matchId={match.id} time={time} width={stage.w} height={stage.h} showCourt={showCourt} /> : null}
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
          onPress={() => (isPlaying ? player.pause() : player.play())}
          style={[styles.play, { backgroundColor: t.color.ball, minHeight: t.minTouch + 8 }]}
        >
          <Text style={{ fontFamily: t.fonts.display, fontSize: 18, color: t.color.onBall }}>{isPlaying ? 'Pause' : 'Play'}</Text>
        </Pressable>
        {ctrl('›', () => step(1), 'Forward one frame')}
        {ctrl('⏭', () => jumpPoint(1), 'Next point')}
      </View>

      <View style={[styles.row, { flexWrap: 'wrap', justifyContent: 'flex-start' }]}>
        {RATES.map((x) => (
          <Chip key={x} label={`${x}×`} selected={rate === x} onPress={() => setRate(x)} />
        ))}
        <Chip label={zoom === 1 ? 'Zoom 2×' : zoom === 2 ? 'Zoom 3×' : 'Zoom off'} selected={zoom > 1} onPress={() => setZoom(zoom === 1 ? 2 : zoom === 2 ? 3 : 1)} />
        <Chip label="Skip dead time" selected={skipDead} onPress={() => setSkipDead(!skipDead)} />
        {hasVision ? <Chip label="Court lines" selected={showCourt} onPress={() => setShowCourt(!showCourt)} /> : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 4 }}>
        {FILTERS.map((f) => (
          <Chip key={f.value} label={f.label} selected={filter === f.value} onPress={() => setFilter(f.value)} />
        ))}
      </ScrollView>

      <Text style={[t.type.small, { marginVertical: 6 }]}>
        {timedPoints.length} point{timedPoints.length === 1 ? '' : 's'} · {formatClock(reel.reduce((s, c) => s + c.end - c.start, 0))} of action
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {timedPoints.map(({ p, i }) => {
          const active = p.startT !== undefined && p.endT !== undefined && time >= p.startT && time <= p.endT;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`Point ${i + 1}, ${names[p.winner]} won, at ${formatClock(p.startT as number)}`}
              onPress={() => seek(Math.max(0, (p.startT as number) - 0.5), { play: true })}
              style={[
                styles.pointChip,
                { minHeight: t.minTouch, borderColor: active ? t.color.ball : t.color.border, backgroundColor: p.winner === 'me' ? t.color.me : t.color.opp },
              ]}
            >
              <Text style={{ color: p.winner === 'me' ? t.color.onMe : t.color.onOpp, fontFamily: t.fonts.bodyBold, fontSize: 13 }}>
                {i + 1} · {r.contexts[i]?.scoreBefore ?? ''}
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
