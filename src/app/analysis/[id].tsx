import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { Bar, Bars } from '@/components/analytics/Bars';
import { ExplainLink } from '@/components/analytics/Explain';
import { ShotsPanel } from '@/components/analytics/ShotsPanel';
import { Takeaways } from '@/components/analytics/Takeaways';
import { formatDate } from '@/components/match/MatchRow';
import { ClutchCard } from '@/components/match/MatchExtras';
import { Button } from '@/components/ui/Button';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { isReliable, LostPoints, RALLY_LABEL, RallyBucket, SideEvidence } from '@/domain/analytics/evidence';
import { computeClutch } from '@/domain/clutch';
import { formatPct, pct, Ratio } from '@/domain/stats';
import { useMatchAnalysis } from '@/features/analytics/useMatchAnalysis';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

const LOST_LABEL: Record<keyof LostPoints, string> = {
  beaten: 'Beaten by a winner or ace',
  unforced: 'Unforced errors',
  forced: 'Forced errors',
  error: 'Missed (seen on video)',
  doubleFault: 'Double faults',
  unknown: 'Not recorded',
};

const rateBar = (label: string, r: Ratio): Bar[] => (r.total ? [{ label, value: `${formatPct(r)} (${r.made} of ${r.total})`, share: pct(r) ?? 0 }] : []);

function lostBars(s: SideEvidence, side: 'me' | 'opp'): Bar[] {
  const total = Object.values(s.lost).reduce((a, b) => a + b, 0);
  return (Object.keys(LOST_LABEL) as (keyof LostPoints)[])
    .filter((k) => s.lost[k] > 0)
    .map((k) => ({ label: LOST_LABEL[k], value: String(s.lost[k]), share: s.lost[k] / total, side }));
}

export default function MatchAnalysisScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const match = useAppStore((s) => s.matches[id]);
  const analysis = useMatchAnalysis(match);

  if (!match || !analysis) {
    return (
      <Screen title="Not found">
        <Button label="Back to matches" onPress={() => router.replace('/matches')} />
      </Screen>
    );
  }
  const { evidence: e, insights, video } = analysis;
  const names = { me: match.myName, opp: match.opponentName };
  const reliable = isReliable(e);
  const rally = (Object.keys(RALLY_LABEL) as RallyBucket[]).flatMap((b) => rateBar(RALLY_LABEL[b], e.me.rally[b]));
  const described = (s: SideEvidence): boolean => Object.entries(s.lost).some(([k, n]) => k !== 'unknown' && n > 0);
  const serving = [...rateBar('Deuce side', e.me.serveWon.deuce), ...rateBar('Ad side', e.me.serveWon.ad)];

  return (
    <Screen title={`Analysis vs ${match.opponentName}`} compactTitle="Analysis">
      <Text style={t.type.body}>{formatDate(match.createdAt)}</Text>
      <Section title="Takeaways">
        <Takeaways
          insights={insights}
          empty={
            e.points === 0
              ? 'Score some points and Seam will look for patterns.'
              : match.kind === 'doubles'
                ? 'Takeaways are for singles. In doubles the numbers belong to the pair, so they can’t say what one player should work on.'
              : !reliable
                ? `Seam guessed the winner of ${e.unsure} of ${e.points} points from the video and isn’t sure of them. Check the ones marked “Check this” on the match page, then come back for takeaways.`
                : 'Nothing stands out beyond luck in this match. That’s common: patterns usually show over several matches, on the Your game page.'
          }
        />
        {match.status !== 'live' ? <Button label="Your game over time" variant="ghost" onPress={() => router.push('/trends')} /> : null}
      </Section>

      {serving.length ? (
        <Section title="Points won serving, by side">
          <Card>
            <Bars bars={serving} midline />
            <ExplainLink metric="servePointsWon" />
          </Card>
        </Section>
      ) : null}

      <Section title={e.rallyEstimated ? 'Points won, by estimated rally length' : 'Points won, by rally length'}>
        <Card>
          {rally.length ? <Bars bars={rally} midline /> : <Text style={t.type.body}>Rally lengths come from recording the match. This one doesn’t have them.</Text>}
          <ExplainLink metric="rallyLength" />
        </Card>
      </Section>

      {(['me', 'opp'] as const).map((side) => (
        <Section key={side} title={`How ${names[side]} lost points`}>
          <Card>
            {described(e[side]) ? <Bars bars={lostBars(e[side], side)} /> : <Text style={t.type.body}>Turn on “Tag serve and shot details” when you start a match to see this.</Text>}
            <ExplainLink metric="lostPoints" />
          </Card>
        </Section>
      ))}

      <Section title="Under pressure">
        <ClutchCard c={computeClutch(match)} />
        <ExplainLink metric="clutch" />
      </Section>

      {video ? (
        <Section title="Shots from the video">
          <ShotsPanel video={video} evidence={e} names={names} />
        </Section>
      ) : null}
    </Screen>
  );
}
