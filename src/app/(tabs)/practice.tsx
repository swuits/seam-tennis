import { useShallow } from 'zustand/react/shallow';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Controls';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { DRILL_TEMPLATES, sessionMinutes, summariseDrill } from '@/domain/practice';
import { selectSessions, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { formatDate } from '@/components/match/MatchRow';

export default function Practice() {
  const t = useTheme();
  const sessions = useAppStore(useShallow(selectSessions));
  const createSession = useAppStore((s) => s.createSession);
  const [picked, setPicked] = useState<number[]>([0, 2, 6]);
  const [title, setTitle] = useState('');

  const toggle = (i: number): void => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));

  const start = (): void => {
    const s = createSession(title || 'Practice', picked.map((i) => DRILL_TEMPLATES[i]));
    router.push(`/practice/${s.id}`);
  };

  return (
    <Screen eyebrow="Practice" title="Make reps count.">
      <Text style={[t.type.body, { marginTop: 4 }]}>Pick drills, then tap make or miss (or just say “in” / “out”). Seam tracks your percentages and streaks over time.</Text>

      <Section title={`Drills (${picked.length} selected)`}>
        <View>
          {DRILL_TEMPLATES.map((d, i) => {
            const on = picked.includes(i);
            return (
              <Pressable
                key={d.name}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                aria-checked={on}
                accessibilityLabel={`${d.name}. ${d.description}${d.target ? ` Target ${Math.round(d.target * 100)} percent.` : ''}`}
                onPress={() => toggle(i)}
                style={[styles.drill, { minHeight: t.minTouch + 12, backgroundColor: on ? t.color.surface : 'transparent', borderColor: on ? t.color.text : t.color.border }]}
              >
                <View style={[styles.check, { borderColor: t.color.text, backgroundColor: on ? t.color.ball : 'transparent' }]}>
                  {on ? <Text style={{ color: t.color.onBall, fontWeight: '900' }}>✓</Text> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={t.type.bodyStrong}>{d.name}</Text>
                  <Text style={t.type.small}>{d.description}</Text>
                </View>
                {d.target ? <Text style={t.type.label}>{Math.round(d.target * 100)}%</Text> : null}
              </Pressable>
            );
          })}
        </View>
        <View style={{ marginTop: 16 }}>
          <Field label="Session name (optional)" value={title} onChangeText={setTitle} placeholder="e.g. Serve tune-up" />
          <Button label="Start practice" variant="ball" size="lg" disabled={picked.length === 0} onPress={start} />
        </View>
      </Section>

      <Section title="Past sessions">
        {sessions.length === 0 ? (
          <Card>
            <Text style={t.type.small}>Your practice history will appear here.</Text>
          </Card>
        ) : (
          sessions.map((s) => {
            const totals = s.drills.reduce(
              (acc, d) => {
                const x = summariseDrill(d);
                return { made: acc.made + x.made, total: acc.total + x.total };
              },
              { made: 0, total: 0 },
            );
            const rate = totals.total ? Math.round((totals.made / totals.total) * 100) : null;
            return (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                accessibilityLabel={`${s.title}, ${formatDate(s.startedAt)}, ${sessionMinutes(s)} minutes, ${totals.total} reps${rate !== null ? `, ${rate} percent` : ''}`}
                onPress={() => router.push(`/practice/${s.id}`)}
                style={[styles.session, { backgroundColor: t.color.surface, minHeight: t.minTouch + 16 }]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={t.type.bodyStrong}>{s.title}</Text>
                  <Text style={t.type.small}>
                    {formatDate(s.startedAt)} · {sessionMinutes(s)} min · {totals.total} reps{s.endedAt ? '' : ' · in progress'}
                  </Text>
                </View>
                <Text style={{ fontFamily: t.fonts.display, fontSize: 22, color: t.color.text }}>{rate !== null ? `${rate}%` : '—'}</Text>
              </Pressable>
            );
          })
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  drill: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderRadius: 16, padding: 12, marginBottom: 8 },
  check: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  session: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, padding: 14, marginBottom: 8 },
});
