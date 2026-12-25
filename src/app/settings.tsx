import { router } from 'expo-router';
import { Text } from 'react-native';
import { Field, Segmented, ToggleRow } from '@/components/ui/Controls';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { playSound } from '@/lib/sounds';
import { ThemeMode, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { Button } from '@/components/ui/Button';

export default function Settings() {
  const t = useTheme();
  const s = useAppStore((x) => x.settings);
  const set = useAppStore((x) => x.setSettings);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Field label="Your name" value={s.myName} onChangeText={(v) => set({ myName: v })} placeholder="Shown on scoreboards" />

      <Section title="Look">
        <Segmented<ThemeMode>
          label="Theme"
          value={s.theme}
          onChange={(v) => set({ theme: v })}
          options={[
            { value: 'system', label: 'Auto' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <ToggleRow label="High contrast" hint="Black background, yellow and cyan, thick outlines. Easy to read in bright sun." value={s.highContrast} onChange={(v) => set({ highContrast: v })} />
        <ToggleRow label="Large buttons" hint="Bigger scoring buttons and touch targets" value={s.largeButtons} onChange={(v) => set({ largeButtons: v })} />
        <ToggleRow label="Reduce motion" hint="Turns off button animations" value={s.reduceMotion} onChange={(v) => set({ reduceMotion: v })} />
        <Text style={[t.type.small, { marginTop: 8 }]}>Text follows your device’s text size setting.</Text>
      </Section>

      <Section title="Feedback">
        <ToggleRow
          label="Sound effects"
          hint="A rising note when you win a point, a falling one when you don’t"
          value={s.sounds}
          onChange={(v) => {
            set({ sounds: v });
            playSound('pointMe');
          }}
        />
        <ToggleRow label="Haptics" hint="Vibrate on points, games and sets" value={s.haptics} onChange={(v) => set({ haptics: v })} />
        <Button label="Hear the match sound" variant="ghost" disabled={!s.sounds} onPress={() => playSound('match')} />
      </Section>

      <Section title="Scoring">
        <ToggleRow label="Voice commands" hint="“My point”, “their point”, “fault”, “undo”" value={s.voiceCommands} onChange={(v) => set({ voiceCommands: v })} />
        <ToggleRow label="Detect when points end" hint="Listens for ball strikes and asks who won" value={s.autoDetectPoints} onChange={(v) => set({ autoDetectPoints: v })} />
        <ToggleRow label="Score matches from video automatically" hint="When a match with video ends, upload it and let Seam Vision fill in the score (needs an account and the worker on your Mac)" value={s.autoAnalyse} onChange={(v) => set({ autoAnalyse: v })} />
        <ToggleRow label="Tag serve and shot details" hint="Adds 1st/2nd serve and how the point ended" value={s.detailedTagging} onChange={(v) => set({ detailedTagging: v })} />
        <ToggleRow label="Log court conditions" hint="Checks your location once when a match starts to record temperature and wind (Open-Meteo)" value={s.logWeather} onChange={(v) => set({ logWeather: v })} />
      </Section>

      <Section title="Help">
        <Button label="Replay the welcome" variant="secondary" hint="Phone placement and a practice point" onPress={() => router.push('/welcome')} />
      </Section>

      <Section title="Privacy">
        <Card>
          <Text style={t.type.small}>
            Video and audio stay on your device unless you back them up. Point detection on the web runs entirely in your browser. Voice commands use your device’s speech recogniser. Court conditions send only a rounded location to Open-Meteo, with no account.
          </Text>
        </Card>
      </Section>

      <Text style={[t.type.small, { textAlign: 'center', marginTop: 40, ...t.fonts.quote, fontSize: 16 }]}>
        Seam: named for the curve that runs around every tennis ball.
      </Text>
      <Text style={[t.type.label, { textAlign: 'center', marginTop: 6 }]}>Scored the way it has been since 1877</Text>
    </Screen>
  );
}
