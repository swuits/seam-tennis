import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Chip, Field, Segmented, ToggleRow } from '@/components/ui/Controls';
import { FormatPicker, SurfacePicker } from '@/components/match/MatchSetup';
import { Screen, Section } from '@/components/ui/Screen';
import { QUALITY, QUALITY_ORDER, bytesPerHour } from '@/domain/capture/quality';
import { recorderCapabilities } from '@/components/recorder/Recorder';
import { Em } from '@/components/ui/Type';
import { Surface } from '@/domain/lore';
import { buildFormat, Preset, PRESETS } from '@/domain/formatPresets';
import { FinalSetRule, Side } from '@/domain/types';
import { logConditions } from '@/lib/weather';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

export default function NewMatch() {
  const t = useTheme();
  const { quick } = useLocalSearchParams<{ quick?: string }>();
  const settings = useAppStore((s) => s.settings);
  const opponents = useAppStore((s) => s.opponents);
  const createMatch = useAppStore((s) => s.createMatch);
  const setSettings = useAppStore((s) => s.setSettings);

  const [myName, setMyName] = useState(settings.myName || '');
  const [opponent, setOpponent] = useState('');
  const [preset, setPreset] = useState<Preset>('standard');
  const [noAd, setNoAd] = useState(false);
  const [finalSet, setFinalSet] = useState<FinalSetRule>(PRESETS.standard.format.finalSet);
  const [firstServer, setFirstServer] = useState<Side>('me');
  const [record, setRecord] = useState(quick !== '1');
  const [surface, setSurface] = useState<Surface | undefined>(() => useAppStore.getState().settings.court);
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | undefined>();

  const qualities = useMemo(() => recorderCapabilities.qualities(), []);
  // A choice made on another phone may be more than this camera can do.
  const quality = qualities.includes(settings.captureQuality) ? settings.captureQuality : (qualities.filter((q) => QUALITY_ORDER.indexOf(q) < QUALITY_ORDER.indexOf(settings.captureQuality)).pop() ?? qualities[0]);

  const recent = useMemo(() => Object.values(opponents).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6), [opponents]);

  const start = (): void => {
    if (!opponent.trim()) {
      setError('Who are you playing? Add a name so you can track head to head.');
      return;
    }
    const format = buildFormat(preset, noAd, finalSet);
    if (myName.trim() && myName.trim() !== settings.myName) setSettings({ myName: myName.trim() });
    const match = createMatch({ myName: myName || 'Me', opponentName: opponent, format, firstServer, location: location || undefined, surface });
    logConditions(match.id);
    router.replace({ pathname: '/match/[id]/live', params: { id: match.id, record: record ? '1' : '0' } });
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Text accessibilityRole="header" style={[t.type.title, { marginTop: 8, marginBottom: 16 }]}>
        {quick === '1' ? (
          <>
            Quick <Em>score.</Em>
          </>
        ) : (
          <>
            Who’s on the <Em>other side?</Em>
          </>
        )}
      </Text>
      <Field label="Your name" value={myName} onChangeText={setMyName} placeholder="Me" autoComplete="name" returnKeyType="next" />
      <Field
        label="Opponent"
        value={opponent}
        onChangeText={(v) => {
          setOpponent(v);
          setError(undefined);
        }}
        placeholder="e.g. Alex"
        error={error}
        testID="opponent-input"
      />
      {recent.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: -6, marginBottom: 10 }}>
          {recent.map((o) => (
            <Chip key={o.id} label={o.name} selected={opponent === o.name} onPress={() => setOpponent(o.name)} />
          ))}
        </View>
      ) : null}

      <Section title="Surface">
        <SurfacePicker value={surface} onChange={setSurface} />
      </Section>

      <Section title="Format">
        <FormatPicker preset={preset} onPreset={setPreset} noAd={noAd} onNoAd={setNoAd} finalSet={finalSet} onFinalSet={setFinalSet} />
      </Section>

      <Section title="Who serves first?">
        <Segmented<Side>
          label="First server"
          value={firstServer}
          onChange={setFirstServer}
          options={[
            { value: 'me', label: myName || 'Me' },
            { value: 'opp', label: opponent || 'Opponent' },
          ]}
        />
      </Section>

      <Section title="Recording">
        <ToggleRow
          label="Record video"
          hint="Saved every minute or less, so nothing is lost if the app closes"
          value={record}
          onChange={setRecord}
        />
        {record && qualities.length > 1 ? (
          <View style={{ marginVertical: 12 }}>
            <Text style={[t.type.label, { marginBottom: 8 }]}>Video quality</Text>
            <View role="group" accessibilityLabel="Video quality" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {qualities.map((q) => (
                <Chip key={q} label={QUALITY[q].label} selected={q === quality} onPress={() => setSettings({ captureQuality: q })} />
              ))}
            </View>
            <Text style={t.type.small}>
              {QUALITY[quality].hint}. About {(bytesPerHour(quality) / 1e9).toFixed(1)} GB an hour.
            </Text>
          </View>
        ) : null}
        {record ? (
          <ToggleRow
            label="Black screen while recording"
            hint="Goes black after 15 seconds to save battery and heat. Tap to wake it"
            value={settings.blackScreen}
            onChange={(v) => setSettings({ blackScreen: v })}
          />
        ) : null}
        <ToggleRow
          label="Detect when points end"
          hint={
            recorderCapabilities.liveDetection
              ? 'Listens for ball strikes and asks who won when the rally stops'
              : 'On phones, points are matched to the video after the match (needs an account)'
          }
          value={settings.autoDetectPoints}
          onChange={(v) => setSettings({ autoDetectPoints: v })}
        />
        <ToggleRow label="Voice scoring" hint='Say "my point", "their point", "fault" or "undo"' value={settings.voiceCommands} onChange={(v) => setSettings({ voiceCommands: v })} />
        <ToggleRow label="Sound effects" hint="A rising note for your points, a falling one for theirs" value={settings.sounds} onChange={(v) => setSettings({ sounds: v })} />
        <ToggleRow label="Tag serve and shot details" hint="Unlocks serve %, winners and errors" value={settings.detailedTagging} onChange={(v) => setSettings({ detailedTagging: v })} />
      </Section>

      <Field label="Court / location (optional)" value={location} onChangeText={setLocation} placeholder="e.g. Riverside courts" />

      <Text style={[t.type.small, { marginBottom: 12 }]}>
        Tip: fix the phone to the fence behind the baseline, as high as you can and sideways. Seam tells you when the whole court is in view. You can also skip tapping entirely: after the match, Seam Vision can score it from the video.
      </Text>
      <Button testID="begin-match" label="Start match" size="lg" onPress={start} />
    </Screen>
  );
}
