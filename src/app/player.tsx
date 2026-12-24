/** Your player profile: hand, backhand, level and rackets. Synced with your account. */
import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { Button } from '@/components/ui/Button';
import { Field, Segmented } from '@/components/ui/Controls';
import { Screen, Section } from '@/components/ui/Screen';
import { LEVEL_SYSTEMS, LevelSystem, parseLevel, Racket } from '@/domain/player';
import { sessionMinutes } from '@/domain/practice';
import { computeStats } from '@/domain/stats';
import { RacketCard } from '@/features/profile/RacketCard';
import { newId } from '@/lib/id';
import { useHydrated } from '@/store/useHydrated';
import { selectMatches, selectSessions, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

const MAX_RACKETS = 12;
type Unset = 'unset';

function LevelSection() {
  const t = useTheme();
  const level = useAppStore((s) => s.player.level);
  const setPlayer = useAppStore((s) => s.setPlayer);
  const [system, setSystem] = useState<LevelSystem | Unset>(level?.system ?? 'unset');
  const [text, setText] = useState(level ? String(level.value) : '');
  const [error, setError] = useState<string>();

  const choose = (next: LevelSystem | Unset) => {
    setSystem(next);
    setText('');
    setError(undefined);
    setPlayer({ level: undefined });
  };
  const save = () => {
    if (system === 'unset') return;
    if (!text.trim()) return setPlayer({ level: undefined });
    const read = parseLevel(system, text);
    if ('error' in read) return setError(read.error);
    setError(undefined);
    setPlayer({ level: { system, value: read.value } });
  };

  return (
    <Section title="Level">
      <Segmented<LevelSystem | Unset>
        label="Rating system"
        value={system}
        onChange={(v) => v !== system && choose(v)}
        options={[{ value: 'unset', label: 'None' }, ...(Object.keys(LEVEL_SYSTEMS) as LevelSystem[]).map((k) => ({ value: k, label: LEVEL_SYSTEMS[k].label }))]}
      />
      {system !== 'unset' ? (
        <>
          <Field label={`Your ${LEVEL_SYSTEMS[system].label}`} value={text} onChangeText={setText} onBlur={save} onSubmitEditing={save} error={error} keyboardType="decimal-pad" maxLength={5} />
          <Text style={t.type.small}>{LEVEL_SYSTEMS[system].hint}. Your own number; the Seam rating is worked out separately from your matches.</Text>
        </>
      ) : null}
    </Section>
  );
}

function RacketsSection() {
  const t = useTheme();
  const { rackets, tensionUnit } = useAppStore((s) => s.player);
  const setPlayer = useAppStore((s) => s.setPlayer);
  const matches = useAppStore(useShallow(selectMatches));
  const sessions = useAppStore(useShallow(selectSessions));
  const [draft, setDraft] = useState<Racket | null>(null);
  const played = useMemo(
    () => [
      ...matches.map((m) => ({ at: m.createdAt, seconds: computeStats(m).durationSec ?? 0 })),
      ...sessions.filter((s) => s.endedAt).map((s) => ({ at: s.startedAt, seconds: sessionMinutes(s) * 60 })),
    ],
    [matches, sessions],
  );

  return (
    <Section title="Rackets">
      <Segmented<'lb' | 'kg'>
        label="Tension in"
        value={tensionUnit}
        onChange={(v) => setPlayer({ tensionUnit: v })}
        options={[
          { value: 'lb', label: 'Pounds' },
          { value: 'kg', label: 'Kilograms' },
        ]}
      />
      {rackets.length === 0 && !draft ? <Text style={[t.type.small, { marginBottom: 12 }]}>Add a racket to keep its strings, tension and hours since the last restring.</Text> : null}
      {rackets.map((r) => (
        <RacketCard
          key={`${r.id}-${tensionUnit}`}
          racket={r}
          unit={tensionUnit}
          played={played}
          onSave={(next) => setPlayer({ rackets: rackets.map((x) => (x.id === r.id ? next : x)) })}
          onRemove={() => setPlayer({ rackets: rackets.filter((x) => x.id !== r.id) })}
        />
      ))}
      {draft ? (
        <RacketCard
          key={`${draft.id}-${tensionUnit}`}
          racket={draft}
          unit={tensionUnit}
          played={played}
          startOpen
          onSave={(next) => {
            setPlayer({ rackets: [...rackets, next] });
            setDraft(null);
          }}
          onRemove={() => setDraft(null)}
        />
      ) : rackets.length < MAX_RACKETS ? (
        <Button label="Add a racket" variant="secondary" onPress={() => setDraft({ id: newId(), name: '' })} />
      ) : null}
    </Section>
  );
}

export default function Player() {
  const hydrated = useHydrated();
  const name = useAppStore((s) => s.settings.myName);
  const setSettings = useAppStore((s) => s.setSettings);
  const player = useAppStore((s) => s.player);
  const setPlayer = useAppStore((s) => s.setPlayer);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Player profile' }} />
      <Section title="You">
        <Field label="Your name" value={name} onChangeText={(v) => setSettings({ myName: v })} placeholder="Shown on scoreboards" maxLength={80} />
        <Segmented<'right' | 'left' | Unset>
          label="Playing hand"
          value={player.hand ?? 'unset'}
          onChange={(v) => setPlayer({ hand: v === 'unset' ? undefined : v })}
          options={[
            { value: 'unset', label: 'Not set' },
            { value: 'right', label: 'Right' },
            { value: 'left', label: 'Left' },
          ]}
        />
        <Segmented<'one' | 'two' | Unset>
          label="Hands on the backhand"
          value={player.backhand ?? 'unset'}
          onChange={(v) => setPlayer({ backhand: v === 'unset' ? undefined : v })}
          options={[
            { value: 'unset', label: 'Not set' },
            { value: 'one', label: 'One' },
            { value: 'two', label: 'Two' },
          ]}
        />
      </Section>
      {hydrated ? <LevelSection /> : null}
      <RacketsSection />
    </Screen>
  );
}
