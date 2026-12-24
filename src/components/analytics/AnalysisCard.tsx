/** The match screen's way in to the full analysis: the top takeaway, or what's inside. */
import { router } from 'expo-router';
import { Text } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Screen';
import { Match } from '@/domain/types';
import { useMatchAnalysis } from '@/features/analytics/useMatchAnalysis';
import { useTheme } from '@/theme';

export function AnalysisCard({ match }: { match: Match }) {
  const t = useTheme();
  const analysis = useMatchAnalysis(match);
  const top = analysis?.insights[0];
  return (
    <Card>
      <Text style={t.type.cardTitle}>{top ? top.title : 'See how the points were won and lost'}</Text>
      <Text style={[t.type.body, { marginTop: 6 }]}>{top ? top.detail : 'Serving, rally length, big points and how points were lost, with every number explained.'}</Text>
      <Button label="Open match analysis" variant="secondary" onPress={() => router.push(`/analysis/${match.id}`)} style={{ marginTop: 14 }} />
    </Card>
  );
}
