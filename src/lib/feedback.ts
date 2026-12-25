/**
 * Feedback you feel: haptics (a setting), and the score for screen readers. Sounds are in sounds.ts.
 */
import * as Haptics from 'expo-haptics';
import { AccessibilityInfo, Platform } from 'react-native';
import { useAppStore } from '@/store/useAppStore';

/** Tells VoiceOver the score. Android and browsers read it from the scoreboard's live region. */
export function announceScore(text: string): void {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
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
