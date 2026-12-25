import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { GrowBar } from '@/components/ui/Motion';
import { Card } from '@/components/ui/Screen';
import { matchShots, roundSpeed, summariseShots } from '@/domain/analytics/shots';
import { formatPct } from '@/domain/stats';
import { Match } from '@/domain/types';
import { formatClock } from '@/domain/video';
import { shotsByPoint, summarizeVision } from '@/domain/vision';
import { useAuth } from '@/lib/auth';
import { analyseMatch, refreshVision, shouldAutoAnalyse } from '@/lib/cloud/vision';
import { isCloudEnabled } from '@/lib/supabase';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';
import { displayLine } from '@/theme/tokens';
import { CourtMap, MapBounce } from './CourtMap';
import { WorkerStatus } from './WorkerStatus';
import { AutoScorePanel } from './AutoScorePanel';

const POLL_MS = 4000;

/** Seam Vision on the match summary: start an analysis, follow it, explore the line calls. */
export function VisionCard({ match }: { match: Match }) {
  const t = useTheme();
  const { session } = useAuth();
  const entry = useAppStore((s) => s.vision[match.id]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { width } = useWindowDimensions();
  const mapW = Math.min(width - 72, 300);

  const autoAnalyse = useAppStore((s) => s.settings.autoAnalyse);
  const active = entry?.status === 'queued' || entry?.status === 'running' || entry?.status === 'uploading';
  const polling = entry?.status === 'queued' || entry?.status === 'running';
  // Start automatically when you open a finished match that hasn't been analysed yet.
  useEffect(() => {
    if (!session || !isCloudEnabled) return;
    if (shouldAutoAnalyse(match, entry, autoAnalyse)) analyseMatch(match.id).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, match.id, match.status, match.video.length, autoAnalyse]);

  useEffect(() => {
    if (!polling) return;
    const id = setInterval(() => refreshVision(match.id).catch(() => undefined), POLL_MS);
    refreshVision(match.id).catch(() => undefined);
    return () => clearInterval(id);
  }, [polling, match.id]);

  const analysis = useMemo(() => {
    const result = entry?.result;
    if (!result) return null;
    const points = shotsByPoint(match, result);
    const tagged = points.flatMap((p) => p.bounces);
    const mapped: MapBounce[] = tagged.length
      ? tagged.map((b) => ({ x: b.court[0], y: b.court[1], call: b.call.call, kind: b.kind }))
      : result.bounces.map((b) => ({ x: b.court[0], y: b.court[1], call: b.rallyCall }));
    const notable = (tagged.length ? tagged.map((b) => ({ t: b.t, call: b.call.call, margin: b.call.marginM, kind: b.kind })) : result.bounces.map((b) => ({ t: b.t, call: b.rallyCall, margin: b.marginM, kind: 'rally' as const })))
      .filter((b) => b.call !== 'in')
      .slice(0, 8);
    // Speeds are yours only, and only when Seam knows which end you were at (see domain/analytics/shots).
    return { summary: summarizeVision(points, result.bounces), mine: summariseShots(matchShots(match, result).shots, 'me'), mapped, notable, court: Boolean(result.court) };
  }, [entry?.result, match]);

  const whose = match.kind === 'doubles' ? 'Your pair’s' : 'Your';

  const start = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await analyseMatch(match.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the analysis.');
    } finally {
      setBusy(false);
    }
  };

  if (match.video.length === 0) return null;

  return (
    <Card>
      <View style={styles.head}>
        <Text style={t.type.heading}>Seam Vision</Text>
        <Text style={t.type.label}>Ball · court · line calls</Text>
      </View>
      {session && entry?.status !== 'done' ? (
        <View style={{ marginBottom: 12 }}>
          <WorkerStatus />
        </View>
      ) : null}

      {!entry || entry.status === 'idle' || entry.status === 'error' ? (
        <View style={{ gap: 10 }}>
          <Text style={t.type.small}>
            Tracks the ball, finds the court and every bounce, then scores the match, makes line calls and estimates shot speed. Runs on your Seam Vision worker.
          </Text>
          {!session ? (
            <Text style={[t.type.small, { color: t.color.text }]}>Sign in and Seam will upload and score your matches automatically when they end.</Text>
          ) : null}
          {entry?.status === 'error' ? <Text style={[t.type.small, { color: t.color.danger }]}>{entry.message}</Text> : null}
          {error ? <Text style={[t.type.small, { color: t.color.danger }]}>{error}</Text> : null}
          <Button label={entry?.status === 'error' ? 'Try again' : 'Analyse this match'} loading={busy} onPress={session ? start : () => router.push('/auth')} />
        </View>
      ) : null}

      {active ? (
        <View style={{ gap: 8 }} accessible accessibilityLiveRegion="polite" accessibilityLabel={`Analysis ${Math.round((entry?.progress ?? 0) * 100)} percent. ${entry?.message ?? ''}`}>
          <Text style={t.type.body}>{entry?.message ?? 'Working…'}</Text>
          <GrowBar pct={entry?.progress ?? 0} color={t.color.text} track={t.color.surfaceAlt} />
          <Text style={t.type.small}>
            {entry?.status === 'uploading'
              ? 'Keep Seam open until the upload finishes.'
              : 'You can leave this screen. If you didn\'t keep score, Seam fills it in when the analysis is done.'}
          </Text>
        </View>
      ) : null}

      {entry?.status === 'done' && analysis ? (
        <View style={{ gap: 14 }}>
          {!analysis.court ? <Text style={[t.type.small, { color: t.color.danger }]}>The court wasn’t fully visible, so line calls may be unreliable. Film from behind the baseline with all four corners in view.</Text> : null}
          <View style={styles.kpis}>
            {[
              { label: 'In, both players', value: analysis.summary.inPct === null ? '—' : `${Math.round(analysis.summary.inPct * 100)}%` },
              { label: `${whose} typical serve`, value: analysis.mine.serveKmh ? `${roundSpeed(analysis.mine.serveKmh)}` : '—', unit: 'km/h' },
              { label: `${whose} rally ball`, value: analysis.mine.rallyKmh ? `${roundSpeed(analysis.mine.rallyKmh)}` : '—', unit: 'km/h' },
              { label: `${whose} deep balls`, value: analysis.mine.deep.total ? formatPct(analysis.mine.deep) : '—' },
            ].map((k) => (
              <View key={k.label} style={[styles.kpi, { backgroundColor: t.color.surfaceAlt }]} accessible accessibilityLabel={`${k.label}: ${k.value} ${k.unit ?? ''}`}>
                <Text style={t.type.label}>{k.label}</Text>
                <Text style={{ ...t.fonts.title, fontSize: 30, lineHeight: displayLine(30), color: t.color.text }}>
                  {k.value}
                  {k.unit && k.value !== '—' ? <Text style={[t.type.small, { fontSize: 12 }]}> {k.unit}</Text> : null}
                </Text>
              </View>
            ))}
          </View>

          {entry.result ? <AutoScorePanel match={match} result={entry.result} /> : null}

          <CourtMap bounces={analysis.mapped} width={mapW} />
          <View style={styles.legend}>
            {[
              { label: 'In', fill: t.color.ball, ring: false },
              { label: 'Out', fill: t.color.opp, ring: false },
              { label: 'Close', fill: 'transparent', ring: true },
            ].map((l) => (
              <View key={l.label} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: l.fill, borderWidth: l.ring ? 2 : 1, borderColor: t.color.text }]} />
                <Text style={t.type.small}>{l.label}</Text>
              </View>
            ))}
            <Text style={t.type.small}>■ serve  ● rally</Text>
          </View>

          {analysis.notable.length ? (
            <View>
              <Text style={[t.type.label, { marginBottom: 6 }]}>Calls worth a look</Text>
              {analysis.notable.map((c, i) => (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  accessibilityLabel={`${c.kind === 'serve' ? 'Serve' : 'Rally ball'} ${c.call === 'close' ? 'too close to call' : 'out'} by ${Math.abs(Math.round(c.margin * 100))} centimetres at ${formatClock(c.t)}. Open in review.`}
                  onPress={() => router.push({ pathname: '/match/[id]/review', params: { id: match.id, t: String(Math.max(0, c.t - 2)) } })}
                  style={[styles.callRow, { borderBottomColor: t.color.border, minHeight: t.minTouch }]}
                >
                  <View style={[styles.badge, { backgroundColor: c.call === 'out' ? t.color.opp : 'transparent', borderColor: t.color.text, borderWidth: c.call === 'close' ? 1.5 : 0 }]}>
                    <Text style={{ ...t.fonts.display, fontSize: 11, color: c.call === 'out' ? t.color.onOpp : t.color.text }}>{c.call.toUpperCase()}</Text>
                  </View>
                  <Text style={[t.type.body, { flex: 1 }]}>
                    {c.kind === 'serve' ? 'Serve' : 'Rally'} · {c.margin > 0 ? 'in' : 'out'} by {Math.abs(Math.round(c.margin * 100))} cm
                  </Text>
                  <Text style={t.type.small}>{formatClock(c.t)} ›</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Button label="Re-analyse" variant="ghost" onPress={start} loading={busy} />
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpi: { flexGrow: 1, flexBasis: '45%', borderRadius: 16, padding: 12 },
  legend: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 14, flexWrap: 'wrap' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  callRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  badge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
});
