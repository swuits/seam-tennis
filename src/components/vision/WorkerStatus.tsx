import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PulseDot } from '@/components/ui/Motion';
import { describeWorker, workerState, WorkerState } from '@/domain/vision';
import { useAuth } from '@/lib/auth';
import { fetchWorkerHeartbeat } from '@/lib/cloud/vision';
import { isCloudEnabled } from '@/lib/supabase';
import { useTheme } from '@/theme';

const REFRESH_MS = 10_000;

/** Live "is the Seam Vision worker on my Mac running?" status, refreshed every 10 s. */
export function useWorkerStatus(): WorkerState | null {
  const { session } = useAuth();
  const [state, setState] = useState<WorkerState | null>(null);
  useEffect(() => {
    if (!session || !isCloudEnabled) return;
    let alive = true;
    const check = (): void => {
      fetchWorkerHeartbeat()
        .then((beat) => alive && setState(workerState(beat)))
        .catch(() => alive && setState(null));
    };
    check();
    const id = setInterval(check, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [session]);
  return state;
}

export function WorkerStatus({ showHelp = true }: { showHelp?: boolean }) {
  const t = useTheme();
  const state = useWorkerStatus();
  if (!state) return null;
  const online = state.kind === 'online';
  const color = !online ? t.color.danger : state.busy ? t.color.text : t.color.success;
  const label = describeWorker(state);
  return (
    <View accessible accessibilityRole="text" accessibilityLiveRegion="polite" accessibilityLabel={`Seam Vision: ${label}`}>
      <View style={[styles.pill, { backgroundColor: t.color.surfaceAlt }]}>
        <PulseDot color={color} active={online && state.busy} size={9} />
        <Text style={[t.type.small, { color: t.color.text, fontFamily: t.fonts.bodyMedium }]}>{label}</Text>
      </View>
      {!online && showHelp ? (
        <Text style={[t.type.small, { marginTop: 6 }]}>
          Start it on your Mac: <Text style={{ fontFamily: t.fonts.bodyBold, color: t.color.text }}>cd seam-tennis-app/vision && .venv/bin/python -m seam_vision worker</Text>. Jobs you queue now will wait for it.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
});
