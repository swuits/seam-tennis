import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { z } from 'zod';
import { Scoreboard } from '@/components/match/Scoreboard';
import { StatsTable } from '@/components/match/StatsTable';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { mergeComments } from '@/domain/matchOps';
import { replay } from '@/domain/scoring';
import { computeStats } from '@/domain/stats';
import { Match, VideoSegment } from '@/domain/types';
import { NotesPanel } from '@/features/review/ReviewTools';
import { ReviewPlayer } from '@/features/review/ReviewPlayer';
import { webBaseUrl } from '@/lib/supabase';
import { fetchSharedMatch, postSharedComment } from '@/lib/sync';
import { useTheme } from '@/theme';

const videoResponse = z.object({ segments: z.array(z.object({ index: z.number(), offset: z.number(), duration: z.number().optional(), url: z.string().url() })) });

/** Public, read-only match page for coaches and friends. They can leave notes on any moment. */
export default function SharedMatch() {
  const t = useTheme();
  const { token } = useLocalSearchParams<{ token: string }>();
  const [match, setMatch] = useState<Match | null>(null);
  const [segments, setSegments] = useState<VideoSegment[]>([]);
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
        const res = await fetch(`${webBaseUrl()}/api/share-video?token=${encodeURIComponent(token)}`);
        if (res.ok && !cancelled) {
          const parsed = videoResponse.safeParse(await res.json());
          if (parsed.success) setSegments(parsed.data.segments.map((s) => ({ index: s.index, offset: s.offset, duration: s.duration, uri: s.url })));
        }
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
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
      {segments.length ? (
        <View style={{ marginTop: 16 }}>
          <ReviewPlayer match={match} segments={segments} onTime={setTime} onReady={onReady} />
        </View>
      ) : (
        <Card style={{ marginTop: 16 }}>
          <Text style={t.type.small}>No video has been backed up for this match yet. Stats and notes are below.</Text>
        </Card>
      )}
      <View style={{ marginTop: 16 }}>
        <NotesPanel
          comments={match.comments}
          time={time}
          defaultAuthor=""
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
