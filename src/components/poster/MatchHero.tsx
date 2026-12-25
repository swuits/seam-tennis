/**
 * The top of a finished match: its poster edge to edge, every point as a tile, and the one point
 * that turned it.
 */
import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg from 'react-native-svg';
import { Button } from '@/components/ui/Button';
import { Rise } from '@/components/ui/Motion';
import { PAGE_GUTTER, PAGE_WIDTH } from '@/components/ui/Screen';
import { posterSpec } from '@/domain/posterArt';
import { replay } from '@/domain/scoring';
import { Match } from '@/domain/types';
import { turningPoint } from '@/domain/winChance';
import { arrivesWithPage } from '@/lib/pageMotion';
import { useTheme } from '@/theme';
import { MatchPoster } from './MatchPoster';
import { PointMosaic } from './PointMosaic';
import { sharePoster } from './sharePoster';

/** Wider than this, the poster stands beside its points instead of above them. */
const SIDE_BY_SIDE = 640;
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];
const percent = (v: number): string => `${Math.round(v * 100)}%`;

export function MatchHero({ match }: { match: Match }) {
  const t = useTheme();
  const sheet = useRef<Svg>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const page = Math.min(useWindowDimensions().width, PAGE_WIDTH);
  const beside = page >= SIDE_BY_SIDE;
  const inner = page - PAGE_GUTTER * 2;
  const posterWidth = beside ? Math.round(inner * 0.46) : page;
  const mosaicWidth = beside ? inner - posterWidth - 24 : page;
  const { turn, context, spec } = useMemo(() => {
    const point = turningPoint(match.format, match.firstServer, match.points);
    return { turn: point, context: point ? replay(match.format, match.firstServer, match.points).contexts[point.index] : null, spec: posterSpec(match) };
  }, [match]);
  const names = { me: match.myName, opp: match.opponentName };
  // Flown in from the page before, the poster is already here.
  const [Poster] = useState(() => (arrivesWithPage() ? View : Rise));
  const count = match.points.length;

  const share = async (): Promise<void> => {
    if (!sheet.current) return;
    setBusy(true);
    try {
      setNote(await sharePoster(sheet.current, `Seam ${names.me} v ${names.opp}`.replace(/[\\/:*?"<>|]/g, '')));
    } catch (e) {
      setNote(e instanceof Error ? e.message : 'The poster couldn’t be shared.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={beside ? styles.beside : { marginHorizontal: -PAGE_GUTTER }}>
      <Poster>
        <View accessible accessibilityRole="header" accessibilityLabel={`vs ${names.opp}`}>
          <MatchPoster ref={sheet} match={match} width={posterWidth} framed={beside} />
        </View>
        <Text style={styles.spoken}>{spec.description}</Text>
      </Poster>
      {count ? (
        <View style={{ width: mosaicWidth }}>
          <PointMosaic winners={match.points.map((p) => p.winner)} turn={turn?.index ?? null} width={mosaicWidth} label={`All ${count} points in order`} />
          <View style={{ paddingHorizontal: beside ? 0 : PAGE_GUTTER, paddingTop: 18, gap: 16 }}>
            <Text style={t.type.small}>
              {count === 1 ? 'The first point' : `All ${count} points, in order`}. Circles are {names.me === 'Me' ? 'yours' : `${names.me}’s`}, squares are {names.opp}’s.
            </Text>
            {turn && context ? (
              <View>
                <Text style={t.type.cardTitle}>The point that turned it</Text>
                <Text style={[t.type.body, { marginTop: 4 }]}>
                  The white one: {names[turn.winner]} won it at {context.scoreBefore.replace(/(\d)-(\d)/g, '$1–$2')} in the {ORDINALS[context.setIndex]} set, and the chance of winning went from {percent(turn.before)} to {percent(turn.after)}.
                </Text>
                {match.video.length && match.points[turn.index].startT !== undefined ? (
                  <Button
                    label="Watch that point"
                    variant="secondary"
                    size="sm"
                    style={styles.watch}
                    onPress={() => router.push({ pathname: '/match/[id]/review', params: { id: match.id, t: String(match.points[turn.index].startT) } })}
                  />
                ) : null}
              </View>
            ) : null}
            <Button testID="share-poster" label="Share the poster" variant="ball" size="lg" loading={busy} onPress={share} />
            {note ? (
              <Text accessibilityLiveRegion="polite" style={t.type.small}>
                {note}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  beside: { flexDirection: 'row', gap: 24, marginTop: 16 },
  watch: { alignSelf: 'flex-start', marginTop: 12 },
  // For screen readers: the poster is a drawing.
  spoken: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
});
