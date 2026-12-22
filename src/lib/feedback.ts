/**
 * Accessible feedback: spoken score calls and haptics, both user-controllable.
 */
import * as Haptics from 'expo-haptics';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { useAppStore } from '@/store/useAppStore';

export function speak(text: string, opts: { force?: boolean } = {}): void {
  const { spokenScore } = useAppStore.getState().settings;
  if (!spokenScore && !opts.force) return;
  Speech.stop();
  Speech.speak(text, { rate: 1.0, pitch: 1.0, language: 'en-US' });
}

type Kind = 'point' | 'game' | 'set' | 'warning' | 'select';

export function buzz(kind: Kind = 'select'): void {
  if (!useAppStore.getState().settings.haptics || Platform.OS === 'web') return;
  const run = async (): Promise<void> => {
    switch (kind) {
      case 'point':
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      case 'game':
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      case 'set':
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      case 'warning':
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      default:
        return Haptics.selectionAsync();
    }
  };
  run().catch(() => undefined); // Haptics are best-effort; some devices have no motor.
}
