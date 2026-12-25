/**
 * Every point of the match, in order, like tiles: circles are yours, squares are theirs. The
 * point that turned the match is white. Points appear one by one the first time you see them.
 */
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, SharedValue, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { Side } from '@/domain/types';
import { useTheme } from '@/theme';
import { poster as C } from '@/theme/tokens';

const COLUMNS = 20;
const MS_PER_POINT = 9;

/** One path per colour: 200 points cost three shapes instead of 200. */
export function mosaicPaths(winners: readonly Side[], cell: number, turn: number | null, columns = COLUMNS): { mine: string; theirs: string; turn: string } {
  const r = cell / 2;
  const at = (i: number): string => {
    const x = (i % columns) * cell;
    const y = Math.floor(i / columns) * cell;
    return winners[i] === 'me' ? `M${x} ${y + r}a${r} ${r} 0 1 0 ${cell} 0a${r} ${r} 0 1 0 ${-cell} 0Z` : `M${x} ${y}h${cell}v${cell}h${-cell}Z`;
  };
  const pick = (side: Side): string => winners.map((w, i) => (w === side && i !== turn ? at(i) : '')).join('');
  return { mine: pick('me'), theirs: pick('opp'), turn: turn === null ? '' : at(turn) };
}

export function PointMosaic({ winners, turn, width, label }: { winners: readonly Side[]; turn: number | null; width: number; label: string }) {
  const t = useTheme();
  const cell = width / COLUMNS;
  const rows = Math.ceil(winners.length / COLUMNS);
  const paths = mosaicPaths(winners, cell, turn);
  const shown = useSharedValue(t.reduceMotion ? winners.length : 0);
  useEffect(() => {
    shown.set(withDelay(350, withTiming(winners.length, { duration: winners.length * MS_PER_POINT, easing: Easing.linear, reduceMotion: ReduceMotion.System })));
  }, [shown, winners.length]);
  const ground = t.isHighContrast ? '#000000' : C.blue;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width, height: rows * cell, backgroundColor: ground, overflow: 'hidden' }}>
      <Svg width={width} height={rows * cell}>
        <Path d={paths.theirs} fill={t.isHighContrast ? t.color.opp : C.sky} />
        <Path d={paths.mine} fill={t.isHighContrast ? t.color.me : C.sun} />
        <Path d={paths.turn} fill={C.white} />
      </Svg>
      {Array.from({ length: rows }, (_, row) => (
        <RowCover key={row} row={row} cell={cell} shown={shown} color={ground} />
      ))}
    </View>
  );
}

/** Hides a row and steps aside one point at a time. */
function RowCover({ row, cell, shown, color }: { row: number; cell: number; shown: SharedValue<number>; color: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(0, Math.min(COLUMNS, Math.floor(shown.value) - row * COLUMNS)) * cell }] }));
  return <Animated.View pointerEvents="none" style={[styles.cover, { top: row * cell - 0.5, height: cell + 1, backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({ cover: { position: 'absolute', left: 0, right: 0 } });
