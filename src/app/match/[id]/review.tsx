import { useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Card, Screen } from '@/components/ui/Screen';
import { momentLabel } from '@/domain/playback';
import { ExportCard } from '@/features/export/ExportCard';
import { NotesPanel, SpeedTool } from '@/features/review/ReviewTools';
import { ReviewPlayer } from '@/features/review/ReviewPlayer';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

export default function Review() {
  const t = useTheme();
  const { id, t: startParam } = useLocalSearchParams<{ id: string; t?: string }>();
  const match = useAppStore((s) => s.matches[id]);
  const [time, setTime] = useState(0);
  const api = useRef<{ seek: (t: number) => void; pause: () => void } | null>(null);
  const onReady = useCallback((a: { seek: (t: number) => void; pause: () => void }) => {
    api.current = a;
  }, []);

  if (!match) return <Screen title="Not found">{null}</Screen>;
  const start = Number(startParam ?? 0);

  return (
    <Screen edges={['left', 'right', 'bottom']}>
      {match.video.length === 0 ? (
        <Card>
          <Text style={t.type.body}>This match has no video.</Text>
        </Card>
      ) : (
        <ReviewPlayer match={match} segments={match.video} startAt={Number.isFinite(start) ? start : 0} onTime={setTime} onReady={onReady} />
      )}
      <View style={{ gap: 16, marginTop: 20 }}>
        {match.video.length ? <ExportCard match={match} time={time} /> : null}
        <SpeedTool time={time} onPause={() => api.current?.pause()} />
        <NotesPanel
          comments={match.comments}
          time={time}
          defaultAuthor={match.myName}
          label={(x) => momentLabel(match, x)}
          onJump={(x) => api.current?.seek(x)}
          onAdd={(body, author) => useAppStore.getState().addComment(match.id, { t: time, body, author })}
        />
      </View>
    </Screen>
  );
}
