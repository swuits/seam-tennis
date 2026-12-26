/**
 * A draggable strip of time. Drag or tap anywhere to move; arrow keys and screen-reader
 * swipes step through it. What the strip shows (points, shots) is drawn by the caller.
 */
import { ReactNode, useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, Platform, StyleSheet, View } from 'react-native';
import { Moment, snapTime, timelineFraction } from '@/domain/playback';
import { formatClock } from '@/domain/video';
import { useTheme } from '@/theme';

/** A finger within this many pixels of a moment lands on it. */
const SNAP_PX = 7;

interface KeyPress {
  key: string;
  preventDefault: () => void;
}

interface Props {
  label: string;
  start: number;
  end: number;
  time: number;
  height: number;
  /** Moments a drag snaps to. */
  snapTo: readonly Moment[];
  /** Seconds per arrow key press / screen-reader swipe. */
  stepSec: number;
  onScrubStart: () => void;
  onScrub: (t: number) => void;
  onScrubEnd: (t: number) => void;
  children: (width: number) => ReactNode;
}

export function Scrubber({ label, start, end, time, height, snapTo, stepSec, onScrubStart, onScrub, onScrubEnd, children }: Props) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const grab = useRef({ x: 0, pageX: 0 });

  const timeAt = (pageX: number): number => {
    const x = grab.current.x + pageX - grab.current.pageX;
    const perPx = (end - start) / Math.max(1, width);
    const raw = start + Math.min(width, Math.max(0, x)) * perPx;
    return Math.min(end, Math.max(start, snapTime(snapTo, raw, SNAP_PX * perPx)));
  };
  const drop = (e: GestureResponderEvent): void => onScrubEnd(timeAt(e.nativeEvent.pageX));

  const step = (dir: 1 | -1): void => {
    const to = Math.min(end, Math.max(start, time + dir * stepSec));
    onScrubStart();
    onScrubEnd(to);
  };
  const keys =
    Platform.OS === 'web'
      ? ({
          tabIndex: 0 as const,
          onKeyDown: (e: KeyPress) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
            e.preventDefault();
            step(e.key === 'ArrowRight' ? 1 : -1);
          },
        } as object) // DOM-only props, which React Native's types don't have
      : {};
  const x = timelineFraction(time - start, end - start) * width;

  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      // Inside a scrolling page: once the drag has started, the page may not take it over.
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        grab.current = { x: e.nativeEvent.locationX, pageX: e.nativeEvent.pageX };
        onScrubStart();
        onScrub(timeAt(e.nativeEvent.pageX));
      }}
      onResponderMove={(e) => onScrub(timeAt(e.nativeEvent.pageX))}
      onResponderRelease={drop}
      onResponderTerminate={drop}
      {...keys}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: Math.round(start), max: Math.round(end), now: Math.round(Math.min(end, Math.max(start, time))), text: formatClock(time) }}
      aria-valuemin={Math.round(start)}
      aria-valuemax={Math.round(end)}
      aria-valuenow={Math.round(Math.min(end, Math.max(start, time)))}
      aria-valuetext={formatClock(time)}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.touch, { minHeight: Math.max(height, t.minTouch) }]}
    >
      <View pointerEvents="none" style={[styles.track, { height, backgroundColor: t.color.surfaceAlt }]}>
        {width > 0 ? children(width) : null}
      </View>
      <View pointerEvents="none" style={[styles.head, { height: height + 10, backgroundColor: t.color.text, borderColor: t.color.bg, transform: [{ translateX: x - 2.5 }] }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  touch: { justifyContent: 'center', userSelect: 'none' },
  track: { borderRadius: 10, overflow: 'hidden' },
  head: { position: 'absolute', left: 0, width: 5, borderRadius: 3, borderWidth: 1 },
});
