import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Chip, Field, Segmented, ToggleRow } from '@/components/ui/Controls';
import { Screen, Section } from '@/components/ui/Screen';
import { recorderCapabilities } from '@/components/recorder/Recorder';
import { DEFAULT_FORMAT, FinalSetRule, MatchFormat, Side } from '@/domain/types';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

type Preset = 'standard' | 'matchTb' | 'oneSet' | 'short' | 'bestOf5';

const PRESETS: Record<Preset, { label: string; format: MatchFormat }> = {
  standard: { label: 'Best of 3', format: DEFAULT_FORMAT },
  matchTb: { label: '2 sets + match TB', format: { ...DEFAULT_FORMAT, finalSet: 'matchTiebreak' } },
  oneSet: { label: 'One set', format: { ...DEFAULT_FORMAT, bestOf: 1 } },
  short: { label: 'Short sets (4)', format: { ...DEFAULT_FORMAT, gamesPerSet: 4, finalSet: 'matchTiebreak' } },
  bestOf5: { label: 'Best of 5', format: { ...DEFAULT_FORMAT, bestOf: 5 } },
};

export default function NewMatch() {
  const t = useTheme();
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
  const [record, setRecord] = useState(true);
  const [location, setLocation] = useState('');
  const [error, setError] = useState<string | undefined>();

  const recent = useMemo(() => Object.values(opponents).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6), [opponents]);

  const start = (): void => {
    if (!opponent.trim()) {
      setError('Who are you playing? Add a name so you can track head to head.');
      return;
    }
    const base = PRESETS[preset].format;
    const format: MatchFormat = { ...base, noAd, finalSet: base.finalSet === 'matchTiebreak' ? 'matchTiebreak' : finalSet };
    if (myName.trim() && myName.trim() !== settings.myName) setSettings({ myName: myName.trim() });
    const match = createMatch({ myName: myName || 'Me', opponentName: opponent, format, firstServer, location: location || undefined });
    router.replace({ pathname: '/match/[id]/live', params: { id: match.id, record: record ? '1' : '0' } });
  };

  return (
    <Screen edges={['left', 'right', 'bottom']}>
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

      <Section title="Format">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {(Object.keys(PRESETS) as Preset[]).map((p) => (
            <Chip key={p} label={PRESETS[p].label} selected={preset === p} onPress={() => setPreset(p)} />
          ))}
        </View>
        <ToggleRow label="No-ad scoring" hint="Deciding point at deuce" value={noAd} onChange={setNoAd} />
        {PRESETS[preset].format.finalSet !== 'matchTiebreak' ? (
          <View style={{ marginTop: 14 }}>
            <Segmented<FinalSetRule>
              label="Deciding set"
              value={finalSet}
              onChange={setFinalSet}
              options={[
                { value: 'tiebreak', label: 'Tiebreak' },
                { value: 'advantage', label: 'Advantage' },
              ]}
            />
          </View>
        ) : null}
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
          hint="Saved in 2-minute pieces so nothing is lost if the app closes"
          value={record}
          onChange={setRecord}
        />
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
        <ToggleRow label="Speak the score" value={settings.spokenScore} onChange={(v) => setSettings({ spokenScore: v })} />
        <ToggleRow label="Tag serve and shot details" hint="Unlocks serve %, winners and errors" value={settings.detailedTagging} onChange={(v) => setSettings({ detailedTagging: v })} />
      </Section>

      <Field label="Court / location (optional)" value={location} onChangeText={setLocation} placeholder="e.g. Riverside courts" />

      <Text style={[t.type.small, { marginBottom: 12 }]}>
        Tip: lean the phone on the fence behind the baseline, landscape, with the whole court in view. You can also skip tapping entirely: after the match, Seam Vision can score it from the video.
      </Text>
      <Button testID="begin-match" label="Start match" variant="ball" size="lg" onPress={start} />
    </Screen>
  );
}
