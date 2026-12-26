import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Share, Text, View } from 'react-native';
import { AnalysisCard } from '@/components/analytics/AnalysisCard';
import { MomentumChart } from '@/components/match/MomentumChart';
import { PointList } from '@/components/match/PointList';
import { StatsTable } from '@/components/match/StatsTable';
import { MatchHero } from '@/components/poster/MatchHero';
import { VisionCard } from '@/components/vision/VisionCard';
import { ClutchCard, ConditionsCard, StampsRow } from '@/components/match/MatchExtras';
import { Scorecard } from '@/components/tennis/Scorecard';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { Eyebrow, Numeral } from '@/components/ui/Type';
import { computeClutch } from '@/domain/clutch';
import { ballChangePoints, matchStamps } from '@/domain/lore';
import { replay, setLabel } from '@/domain/scoring';
import { computeStats } from '@/domain/stats';
import { formatClock } from '@/domain/video';
import { needsCoachCopy } from '@/features/share/coachCopy';
import { ShareLinkCard } from '@/features/share/ShareLinkCard';
import { useAuth } from '@/lib/auth';
import { backupVideo, createShareLink, findPointsInVideo } from '@/lib/cloud/videoCloud';
import { isCloudEnabled } from '@/lib/supabase';
import { deleteOwner } from '@/lib/video/videoStore';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { INK } from '@/theme/tokens';
import { Later } from '@/components/ui/Later';
import { formatDate } from '@/components/match/MatchRow';

export default function MatchSummary() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const match = useAppStore((s) => s.matches[id]);
  const { session } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const computed = useMemo(
    () =>
      match
        ? {
            r: replay(match.format, match.firstServer, match.points),
            stats: computeStats(match),
            clutch: computeClutch(match),
            stamps: matchStamps(match),
            balls: ballChangePoints(match.format, match.firstServer, match.points).length,
          }
        : null,
    [match],
  );

  if (!match || !computed) {
    return (
      <Screen title="Not found">
        <Button label="Back to matches" onPress={() => router.replace('/matches')} />
      </Screen>
    );
  }
  const { r, stats, clutch, stamps, balls } = computed;
  const names = { me: match.myName, opp: match.opponentName };
  const setBreaks = r.contexts.filter((c) => c.event === 'set').map((c) => c.index);
  const hasVideo = match.video.length > 0;
  const untimed = match.points.some((p) => !p.autoDetected);
  // An imported recording waiting for Seam Vision: lead with its progress, not an empty scorecard.
  const scoringImport = match.source === 'imported' && match.points.length === 0;

  const run = async (label: string, fn: () => Promise<string>): Promise<void> => {
    setBusy(label);
    setMessage(null);
    try {
      setMessage(await fn());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(null);
    }
  };

  const share = () =>
    run('share', async () => {
      const url = await createShareLink(match, { backup: !(await needsCoachCopy(match)) });
      await Clipboard.setStringAsync(url);
      await Share.share({ message: `Watch my match vs ${match.opponentName} on Seam and leave notes on any moment: ${url}` }).catch(() => undefined);
      return 'Share link copied. Anyone with it can watch and comment (they cannot edit).';
    });

  const del = () => {
    useAppStore.getState().deleteMatch(match.id);
    deleteOwner(match.id).catch(() => undefined);
    router.replace('/matches');
  };

  return (
    <Screen compactTitle={`vs ${match.opponentName}`} edges={['left', 'right']}>
      <MatchHero match={match} />

      {scoringImport && isCloudEnabled ? (
        <Section title="Scoring from the video">
          <VisionCard match={match} />
        </Section>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        {hasVideo ? <Button label="Watch and review" onPress={() => router.push(`/match/${match.id}/review`)} style={{ flexGrow: 1 }} /> : null}
        {!r.state.winner && !scoringImport ? <Button label="Continue scoring" variant="secondary" onPress={() => {
          useAppStore.getState().mutateMatch(match.id, (m) => ({ ...m, status: 'live' }));
          router.push({ pathname: '/match/[id]/live', params: { id: match.id, record: hasVideo ? '1' : '0' } });
        }} style={{ flexGrow: 1 }} /> : null}
        {isCloudEnabled ? (
          <Button label="Share with coach" variant="secondary" loading={busy === 'share'} onPress={session ? share : () => router.push('/auth')} style={{ flexGrow: 1 }} />
        ) : null}
      </View>
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginTop: 10, color: t.color.text }]}>
          {message}
        </Text>
      ) : null}

      {match.shareToken && session && isCloudEnabled ? (
        <Section title="Shared with your coach">
          <ShareLinkCard match={match} />
        </Section>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
        {[
          { label: 'Duration', value: stats.durationSec !== null ? formatClock(stats.durationSec) : '—' },
          { label: 'Ball in play', value: stats.activePlaySec !== null ? formatClock(stats.activePlaySec) : '—' },
          { label: 'Longest rally', value: stats.longestRally ? `${stats.longestRally}` : '—' },
        ].map((k) => (
          <Card key={k.label} style={{ flex: 1, padding: 14 }}>
            <Eyebrow>{k.label}</Eyebrow>
            <Numeral value={k.value} size={24} style={{ marginTop: 4 }} />
          </Card>
        ))}
      </View>

      {stamps.length ? (
        <Section title="Earned this match">
          <StampsRow ids={stamps} />
        </Section>
      ) : null}

      {match.conditions ? (
        <Section title="On court">
          <ConditionsCard c={match.conditions} />
        </Section>
      ) : null}

      <Later>
      {match.points.length ? (
        <Section title="Analysis">
          <AnalysisCard match={match} />
        </Section>
      ) : null}

      <Section title="Momentum">
        <MomentumChart momentum={stats.momentum} names={names} setBreaks={setBreaks} />
      </Section>

      {hasVideo && isCloudEnabled && !scoringImport ? (
        <Section title="Ball tracking & line calls">
          <VisionCard match={match} />
        </Section>
      ) : null}

      <Section title="Under pressure">
        <ClutchCard c={clutch} />
      </Section>

      <Section title="Stats">
        <StatsTable stats={stats} names={names} />
        {!match.points.some((p) => p.serve) ? (
          <Text style={[t.type.small, { marginTop: 8 }]}>Turn on “Tag serve and shot details” when you start a match to fill in serve and error stats.</Text>
        ) : null}
      </Section>

      {hasVideo && isCloudEnabled ? (
        <Section title="Video">
          <Card>
            <Text style={t.type.body}>
              {match.video.length} segment{match.video.length === 1 ? '' : 's'} on this device
              {match.video.every((v) => v.remotePath) ? ', backed up to your account.' : '.'}
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
              {!match.video.every((v) => v.remotePath) ? (
                <Button
                  label="Back up video"
                  variant="secondary"
                  loading={busy === 'backup'}
                  onPress={() =>
                    session
                      ? run('backup', async () => `Backed up ${await backupVideo('match', match.id, match.video, (d, n) => setMessage(`Uploading ${d}/${n}…`))} segment(s).`)
                      : router.push('/auth')
                  }
                />
              ) : null}
              {untimed ? (
                <Button
                  label="Find points in video"
                  variant="secondary"
                  loading={busy === 'detect'}
                  onPress={() =>
                    run('detect', async () => {
                      const res = await findPointsInVideo(match);
                      return `Heard ${res.detected} rallies and lined up ${res.applied} point(s) with the video.`;
                    })
                  }
                />
              ) : null}
            </View>
          </Card>
        </Section>
      ) : null}

      <Section title={`Points (${match.points.length})`}>
        <Text style={[t.type.small, { marginBottom: 8 }]}>Tap a point to fix who won it, watch it, or delete it. The score updates instantly.</Text>
        <PointList
          match={match}
          contexts={r.contexts}
          onFlip={(p) => useAppStore.getState().updatePoint(match.id, p.id, { winner: p.winner === 'me' ? 'opp' : 'me' })}
          onDelete={(p) => useAppStore.getState().removePoint(match.id, p.id)}
          onJump={hasVideo ? (p) => router.push({ pathname: '/match/[id]/review', params: { id: match.id, t: String(p.startT ?? 0) } }) : undefined}
        />
      </Section>

      {r.state.winner ? (
        <View style={{ marginTop: 36 }}>
          <Scorecard
            title="Official scorecard"
            subtitle={`${names.me} v ${names.opp}, ${formatDate(match.createdAt)}`}
            lines={[
              { label: 'Result', value: r.state.sets.map(setLabel).join(' ') },
              { label: 'Winner', value: names[r.state.winner] },
              { label: 'Aces', value: `${stats.me.aces} – ${stats.opp.aces}` },
              { label: 'Double faults', value: `${stats.me.doubleFaults} – ${stats.opp.doubleFaults}` },
              { label: 'Points won', value: `${stats.me.pointsWon} – ${stats.opp.pointsWon}` },
              { label: 'Ball changes', value: String(balls) },
              ...(stats.durationSec !== null ? [{ label: 'Time on court', value: formatClock(stats.durationSec) }] : []),
            ]}
            footer={<Text style={[t.type.small, { textAlign: 'center', color: t.isHighContrast ? t.color.text : INK }]}>Scored point by point with Seam</Text>}
          />
        </View>
      ) : null}

      <View style={{ marginTop: 32, gap: 10 }}>
        {match.opponentId ? <Button label={`Head to head vs ${match.opponentName}`} variant="secondary" onPress={() => router.push(`/opponent/${match.opponentId}`)} /> : null}
        <HoldButton label="Hold to delete match" a11yLabel="Delete match" tone="danger" onConfirm={del} />
      </View>
      </Later>
    </Screen>
  );
}
