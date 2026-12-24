/** Takeaways: what stands out, the numbers behind it, what to try, and the drill for it. */
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Screen';
import { Insight, suggestedDrills } from '@/domain/analytics/insights';
import { useTheme } from '@/theme';
import { ExplainLink } from './Explain';

const SURE: Record<Insight['strength'], string> = { clear: 'Clear', watch: 'Worth watching' };

export function TakeawayCard({ insight: i }: { insight: Insight }) {
  const t = useTheme();
  const clear = i.strength === 'clear';
  return (
    <Card style={{ marginBottom: 10 }}>
      <View style={styles.tags}>
        <Text style={t.type.label}>{i.kind === 'focus' ? 'To work on' : 'Strength'}</Text>
        <View style={[styles.sure, { borderColor: t.color.text, backgroundColor: clear ? t.color.ball : 'transparent' }]}>
          <Text style={[t.type.label, { color: clear ? t.color.onBall : t.color.text }]}>{SURE[i.strength]}</Text>
        </View>
      </View>
      <Text accessibilityRole="header" style={[t.type.cardTitle, { marginTop: 6 }]}>
        {i.title}
      </Text>
      <Text style={[t.type.body, { marginTop: 6 }]}>{i.detail}</Text>
      <Text style={[t.type.body, { marginTop: 6, color: t.color.textMuted }]}>{i.advice}</Text>
      {!clear ? <Text style={[t.type.small, { marginTop: 6 }]}>This could still be luck. See if it shows up again.</Text> : null}
      <ExplainLink metric={i.metric} />
    </Card>
  );
}

export const practiceLink = (drills: readonly string[]) => ({ pathname: '/practice' as const, params: { drills: drills.join('|') } });

export function Takeaways({ insights, empty, limit = 4 }: { insights: readonly Insight[]; empty: string; limit?: number }) {
  const t = useTheme();
  const drills = suggestedDrills(insights);
  if (insights.length === 0) {
    return (
      <Card>
        <Text style={t.type.body}>{empty}</Text>
      </Card>
    );
  }
  return (
    <View>
      {insights.slice(0, limit).map((i) => (
        <TakeawayCard key={i.id} insight={i} />
      ))}
      {drills.length ? (
        <Card tone="alt">
          <Text style={t.type.label}>Practise this next</Text>
          {drills.map((d) => (
            <Text key={d.drill} style={[t.type.body, { marginTop: 6 }]}>
              {d.drill}
            </Text>
          ))}
          <Button label="Set up this practice" onPress={() => router.push(practiceLink(drills.map((d) => d.drill)))} style={{ marginTop: 14 }} />
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  tags: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sure: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 2 },
});
