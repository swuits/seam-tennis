import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Controls';
import { Card } from '@/components/ui/Screen';
import { exportPlan, Framing, PresetId, PRESETS } from '@/domain/exportPlan';
import { pointAt } from '@/domain/playback';
import { Match } from '@/domain/types';
import { formatClock } from '@/domain/video';
import { useVision } from '@/features/review/useVision';
import { useTheme } from '@/theme';
import { isExportSupported } from './renderer';
import { SAVE_LABEL, saveVideo } from './saveVideo';
import { useExport } from './useExport';

const PRESET_IDS = Object.keys(PRESETS) as PresetId[];

/** "Make a video": the match's highlights, or the point on screen, ready for a platform. */
export function ExportCard({ match, time }: { match: Match; time: number }) {
  const t = useTheme();
  const vision = useVision(match.id);
  const [preset, setPreset] = useState<PresetId>('vertical');
  const [onePoint, setOnePoint] = useState(false);
  const [captions, setCaptions] = useState(true);
  const [follow, setFollow] = useState(true);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { state, start, reset } = useExport(match.video, match.id);

  // Playback carries on while a video is being made; the choice of point must not.
  const [chosen, setChosen] = useState<number | null>(null);
  const current = state.status === 'idle' || state.status === 'error' ? pointAt(match.points, time) : chosen;
  const canFollow = preset === 'vertical' && Boolean(vision.result?.ball.length);
  const frame: Framing = canFollow && follow ? 'fill' : 'fit';
  const nothingHere = onePoint && current === null;
  const plan = useMemo(
    () => (nothingHere ? null : exportPlan(match, { preset, frame, captions, vision: vision.result, pointIndex: onePoint ? (current ?? undefined) : undefined })),
    [match, preset, frame, captions, vision.result, onePoint, current, nothingHere],
  );
  if (!isExportSupported()) return null;

  const change = (apply: () => void) => (): void => {
    reset();
    setSaveError(null);
    apply();
  };
  const save = async (): Promise<void> => {
    if (state.status !== 'done') return;
    try {
      await saveVideo(state.video, `Seam vs ${match.opponentName} ${preset}.mp4`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'The video could not be saved.');
    }
  };

  const empty = !plan || plan.cuts.length === 0;
  const summary = nothingHere
    ? 'Go to a point in the video first.'
    : empty
      ? 'No highlights yet. Aces, winners, long rallies and big points are used once they are scored with video.'
      : `${PRESETS[preset].width} × ${PRESETS[preset].height} · ${formatClock(plan.duration)} long${onePoint && current !== null ? ` · point ${current + 1}` : ''}`;
  const message = saveError ?? (state.status === 'error' ? state.message : null);

  return (
    <Card>
      <Text style={t.type.cardTitle}>Make a video</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
        {PRESET_IDS.map((id) => (
          <Chip key={id} label={PRESETS[id].label} selected={preset === id} onPress={change(() => setPreset(id))} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        <Chip label="Best moments" selected={!onePoint} onPress={change(() => setOnePoint(false))} />
        <Chip label="Just this point" selected={onePoint} onPress={change(() => setOnePoint(true))} />
        <Chip label="Captions" selected={captions} onPress={change(() => setCaptions(!captions))} />
        {canFollow ? <Chip label="Follow the ball" selected={follow} onPress={change(() => setFollow(!follow))} /> : null}
      </View>
      <Text style={[t.type.small, { marginTop: 10 }]}>{summary}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
        {state.status === 'done' ? (
          <>
            <Button label={SAVE_LABEL} onPress={() => void save()} />
            <Button label="Make another" variant="secondary" onPress={reset} />
          </>
        ) : (
          <Button
            label={state.status === 'working' ? `Making your video… ${Math.round(state.progress * 100)}%` : 'Make video'}
            disabled={empty || state.status === 'working'}
            onPress={() => {
              if (!plan) return;
              setChosen(current);
              void start(plan);
            }}
          />
        )}
        {state.status === 'working' ? <Button label="Cancel" variant="secondary" onPress={reset} /> : null}
      </View>
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginTop: 10, color: t.color.danger }]}>
          {message}
        </Text>
      ) : null}
    </Card>
  );
}
