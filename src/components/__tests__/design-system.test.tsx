import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { HoldButton } from '@/components/ui/HoldButton';
import { Numeral, splitNumber } from '@/components/ui/Type';
import { barcodeBars } from '@/components/tennis/Ticket';
import { Stamp, tiltFor } from '@/components/tennis/Stamp';
import { zigzag } from '@/components/tennis/Scorecard';
import { sparkPath } from '@/components/tennis/Sparkline';
import { ScrambleText } from '@/components/ui/Motion';


// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock is hoisted above the imports
jest.mock('react-native-reanimated', () => require('@/test/reanimatedMock'));

describe('pure layout helpers', () => {
  test('splitNumber dims only the decimal part', () => {
    expect(splitNumber('63.4')).toEqual(['63', '.4']);
    expect(splitNumber('1,515')).toEqual(['1,515', '']);
    expect(splitNumber('3–0')).toEqual(['3–0', '']);
    expect(splitNumber('—')).toEqual(['—', '']);
  });

  test('barcode: one bar per point, tall for won, capped to the latest points', () => {
    const bars = barcodeBars([{ winner: 'me' }, { winner: 'opp' }], 100, 20);
    expect(bars).toEqual([
      { x: 0, h: 20, won: true },
      { x: 50, h: 9, won: false },
    ]);
    expect(barcodeBars(Array(200).fill({ winner: 'me' }), 90, 10, 90)).toHaveLength(90);
    expect(barcodeBars([], 100, 20)).toEqual([]);
  });

  test('stamp tilt is stable and within ±3°', () => {
    expect(tiltFor('bagel')).toBe(tiltFor('bagel'));
    for (const id of ['bagel', 'clay', 'goldenSet', 'careerSlam']) expect(Math.abs(tiltFor(id))).toBeLessThanOrEqual(3);
  });

  test('scorecard edge and sparkline geometry', () => {
    expect(zigzag(40, 10, 6)).toMatch(/^M0,0 L40,0 L40,6/);
    expect(zigzag(40, 10, 6).endsWith('Z')).toBe(true);
    const { d, last } = sparkPath([1500, 1520, 1510], 100, 30);
    expect(d.startsWith('M')).toBe(true);
    expect(last?.x).toBeCloseTo(97);
    expect(sparkPath([1500], 100, 30).d).toBe('');
  });
});

describe('components', () => {
  test('Numeral reads the whole value to screen readers', async () => {
    await render(<Numeral value="63.4" unit="%" />);
    expect(screen.getByLabelText('63.4%')).toBeTruthy();
  });

  test('HoldButton: a tap does not confirm, a full hold does, and screen readers can activate', async () => {
    jest.useFakeTimers();
    const onConfirm = jest.fn();
    await render(<HoldButton label="Hold to end" a11yLabel="End match" onConfirm={onConfirm} holdMs={500} />);
    const btn = screen.getByRole('button', { name: 'End match' });
    await fireEvent(btn, 'pressIn');
    await fireEvent(btn, 'pressOut');
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent(btn, 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  test('Stamp describes itself, earned or not', async () => {
    await render(
      <>
        <Stamp id="bagel" count={3} />
        <Stamp id="goldenSet" earned={false} />
      </>,
    );
    expect(screen.getByLabelText(/Bagel stamp, earned 3 times\. Won a set 6–0\./)).toBeTruthy();
    expect(screen.getByLabelText(/Golden set stamp, not earned yet/)).toBeTruthy();
  });

  test('ScrambleText always announces the final value', async () => {
    const { rerender } = await render(<ScrambleText value="15" />);
    await rerender(<ScrambleText value="30" />);
    expect(screen.getByLabelText('30')).toBeTruthy();
  });

  test('sanity: test renderer works with Text', async () => {
    await render(<Text>ok</Text>);
    expect(screen.getByText('ok')).toBeTruthy();
  });
});
