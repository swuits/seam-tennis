import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Scoreboard } from '@/components/match/Scoreboard';
import { StatsTable } from '@/components/match/StatsTable';
import { Button } from '@/components/ui/Button';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { mergeComments } from '@/domain/matchOps';
import { momentLabel } from '@/domain/playback';
import { replay } from '@/domain/scoring';
import { computeStats } from '@/domain/stats';
import { Match } from '@/domain/types';
import { formatClock } from '@/domain/video';
import { NotesPanel } from '@/features/review/ReviewTools';
import { ReviewPlayer } from '@/features/review/ReviewPlayer';
import { fetchSharedVideo, momentLink, REFRESH_MS, SharedVideo, startFrom } from '@/features/share/sharedVideo';
import { fetchSharedMatch, postSharedComment } from '@/lib/sync';
import { useTheme } from '@/theme';

/** Public, read-only match page for coaches and friends. They can leave notes on any moment. */
export default function SharedMatch() {
  const t = useTheme();
  const { token, t: startParam } = useLocalSearchParams<{ token: string; t?: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [video, setVideo] = useState<SharedVideo | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [time, setTime] = useState(0);
  const api = useRef<{ seek: (t: number) => void; pause: () => void } | null>(null);
  const onReady = useCallback((a: { seek: (t: number) => void; pause: () => void }) => {
    api.current = a;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const shared = await fetchSharedMatch(token);
        if (cancelled) return;
        if (!shared) {
          setState('missing');
          return;
        }
        setMatch(mergeComments({ ...shared.match, comments: shared.match.comments ?? [] }, shared.comments));
        setState('ready');
        const loaded = await fetchSharedVideo(token).catch(() => null);
        if (cancelled) return;
        setVideo(loaded);
        setVideoFailed(!loaded);
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    // New links before the old ones expire. If one round fails, the next may not.
    const id = setInterval(() => {
      fetchSharedVideo(token, { withAnalysis: false })
        .then((next) => setVideo((v) => ({ ...next, vision: v?.vision })))
        .catch((e) => console.warn('Video links not refreshed', e));
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [token]);

  const computed = useMemo(() => (match ? { r: replay(match.format, match.firstServer, match.points), stats: computeStats(match) } : null), [match]);

  if (state === 'loading') {
    return (
      <Screen title="Loading match…">
        <ActivityIndicator color={t.color.text} />
      </Screen>
    );
  }
  if (state !== 'ready' || !match || !computed) {
    return (
      <Screen title={state === 'missing' ? 'Link not found' : 'Could not load'}>
        <Text style={t.type.body}>{state === 'missing' ? 'This share link is invalid or was turned off by its owner.' : 'Check your connection and try again.'}</Text>
      </Screen>
    );
  }
  const names = { me: match.myName, opp: match.opponentName };

  return (
    <Screen eyebrow="Shared on Seam" title={`${match.myName} vs ${match.opponentName}`}>
      <View style={{ marginTop: 12 }}>
        <Scoreboard state={computed.r.state} format={match.format} names={names} />
      </View>
      {video?.segments.length ? (
        <View style={{ marginTop: 16 }}>
          <ReviewPlayer match={match} segments={video.segments} sharedVision={video.vision} startAt={startFrom(startParam)} onTime={setTime} onReady={onReady} />
          <Button
            label={copied ? 'Link copied' : `Copy link to ${formatClock(time)}`}
            size="sm"
            variant="secondary"
            style={{ marginTop: 12 }}
            onPress={() => {
              Clipboard.setStringAsync(momentLink(token, time))
                .then(() => setCopied(true))
                .catch((e) => console.warn('Copy failed', e));
              setTimeout(() => setCopied(false), 2000);
            }}
          />
        </View>
      ) : (
        <Card style={{ marginTop: 16 }}>
          <Text style={t.type.small}>
            {videoFailed ? 'The video could not be loaded. Reload the page to try again.' : video ? 'No video has been backed up for this match yet. Stats and notes are below.' : 'Loading the video…'}
          </Text>
        </Card>
      )}
      <View style={{ marginTop: 16 }}>
        <NotesPanel
          comments={match.comments}
          time={time}
          defaultAuthor=""
          label={(x) => momentLabel(match, x)}
          onJump={(x) => api.current?.seek(x)}
          onAdd={async (body, author) => {
            const c = await postSharedComment(token, time, author, body);
            setMatch((m) => (m ? mergeComments(m, [c]) : m));
          }}
        />
      </View>
      <Section title="Stats">
        <StatsTable stats={computed.stats} names={names} />
      </Section>
    </Screen>
  );
}
