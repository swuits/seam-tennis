import { StyleSheet, Text, View } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { ExplainLink, ExplainRow } from '@/components/analytics/Explain';
import { Takeaways } from '@/components/analytics/Takeaways';
import { Sparkline } from '@/components/tennis/Sparkline';
import { Card, Rows, Screen, Section } from '@/components/ui/Screen';
import { Em } from '@/components/ui/Type';
import { sumRatios } from '@/domain/analytics/confidence';
import { describeTrend, Direction } from '@/domain/analytics/trends';
import { clutchFrom, describeClutch } from '@/domain/clutch';
import { useGameAnalysis } from '@/features/analytics/useMatchAnalysis';
import { selectMatches, useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

const DIRECTION: Record<Direction, string> = { improving: '▲ Improving', slipping: '▼ Slipping', steady: 'Steady', notEnough: 'Not enough yet' };

export default function TrendsScreen() {
  const t = useTheme();
  const matches = useAppStore(useShallow(selectMatches));
  const game = useGameAnalysis(matches);
  const split = game.career?.pressure;
  const clutch = split ? clutchFrom(split) : null;
  const bigPoints = split ? sumRatios([split.serve.pressure, split.receive.pressure]) : null;

  return (
    <Screen
      compactTitle="Your game"
      title={
        <>
          Your game, <Em>over time.</Em>
        </>
      }
    >
      <Text style={t.type.body}>{`From ${game.used} match${game.used === 1 ? '' : 'es'}`}</Text>
      <Section title="Takeaways">
        <Takeaways
          insights={game.insights}
          empty={game.used === 0 ? 'Finish a match and Seam will start looking for patterns in your game.' : 'No pattern stands out beyond luck yet. The more matches you score, the more Seam can see.'}
        />
      </Section>

      <Section title="Trends">
        <Card>
          <Rows>
            {game.trends.map((x) => (
              <ExplainRow key={x.metric.id} metric={x.metric.id} label={`${x.metric.label}: ${DIRECTION[x.direction]}. ${describeTrend(x)}`}>
                <View style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <Text style={t.type.bodyStrong}>{x.metric.label}</Text>
                    <Text style={[t.type.small, { color: t.color.text }]}>{DIRECTION[x.direction]}</Text>
                    <Text style={t.type.small}>{describeTrend(x)}</Text>
                  </View>
                  <Sparkline values={x.values} width={84} height={34} />
                </View>
              </ExplainRow>
            ))}
          </Rows>
          <ExplainLink metric="trend" />
        </Card>
      </Section>

      <Section title="Big points, all matches">
        <Card>
          <Text style={t.type.body}>{describeClutch(clutch?.clutchIndex ?? null, clutch?.verdict ?? 'tooFew')}</Text>
          {bigPoints?.total ? (
            <Text style={[t.type.small, { marginTop: 4 }]}>
              {bigPoints.made} of {bigPoints.total} big points won.
            </Text>
          ) : null}
          <ExplainLink metric="clutch" />
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12 } });
