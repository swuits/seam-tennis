import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Recorder } from '@/components/recorder/Recorder';
import { Button } from '@/components/ui/Button';
import { ToggleRow } from '@/components/ui/Controls';
import { Card, Screen, Section } from '@/components/ui/Screen';
import { DRILL_TEMPLATES, sessionMinutes, summariseDrill } from '@/domain/practice';
import { Drill, VideoSegment } from '@/domain/types';
import { parsePracticeCommand } from '@/domain/voice';
import { buzz } from '@/lib/feedback';
import { playSound } from '@/lib/sounds';
import { useVoiceCommands } from '@/lib/useVoiceCommands';
import { useAppStore } from '@/store/useAppStore';
import { InkTheme, useTheme } from '@/theme';
import { displayLine } from '@/theme/tokens';

export default function PracticeSessionScreen() {
  const t = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useAppStore((s) => s.sessions[id]);
  const settings = useAppStore((s) => s.settings);
  const [activeId, setActiveId] = useState<string | null>(session?.drills[0]?.id ?? null);
  const [record, setRecord] = useState(false);
  const live = Boolean(session && !session.endedAt);
  const [openedMs] = useState(() => Date.now());
  const clockStartMs = session?.clockStartMs ?? openedMs;

  const active = session?.drills.find((d) => d.id === activeId) ?? session?.drills[0];

  const attempt = useCallback(
    (ok: boolean) => {
      if (!session || !active) return;
      const tSec = record ? (Date.now() - clockStartMs) / 1000 : undefined;
      useAppStore.getState().recordAttempt(session.id, active.id, ok, tSec);
      const d = useAppStore.getState().sessions[session.id]?.drills.find((x) => x.id === active.id);
      if (d) {
        const s = summariseDrill(d);
        const milestone = s.total % 10 === 0;
        playSound(milestone ? 'set' : ok ? 'pointMe' : 'pointOpp');
        buzz(milestone ? 'game' : ok ? 'point' : 'warning');
      }
    },
    [session, active, record, clockStartMs],
  );

  const onTranscript = useCallback(
    (text: string) => {
      const cmd = parsePracticeCommand(text);
      if (!cmd || !session || !active) return;
      if (cmd.type === 'make') attempt(true);
      else if (cmd.type === 'miss') attempt(false);
      else if (cmd.type === 'undo') useAppStore.getState().undoAttempt(session.id, active.id);
    },
    [attempt, session, active],
  );
  const voice = useVoiceCommands(settings.voiceCommands && live, onTranscript);

  const onSegment = useCallback(
    (seg: VideoSegment) => {
      if (!session) return;
      useAppStore.getState().addSessionSegment(session.id, seg);
      if (!session.clockStartMs) useAppStore.getState().mutateSession(session.id, (s) => ({ ...s, clockStartMs }));
    },
    [session, clockStartMs],
  );

  if (!session) {
    return (
      <Screen title="Not found">
        <Button label="Back" onPress={() => router.back()} />
      </Screen>
    );
  }
  const summary = active ? summariseDrill(active) : null;
  const big = 120 * t.touchScale;

  return (
    <Screen note={`${sessionMinutes(session)} min${live ? ' so far' : ''}`} title={session.title} edges={['left', 'right', 'bottom']}>
      {live && record ? (
        <Recorder
          ownerId={session.id}
          recordVideo
          active={live && record}
          clockStartMs={clockStartMs}
          nextSegmentIndex={session.video.length ? Math.max(...session.video.map((v) => v.index)) + 1 : 0}
          onSegment={onSegment}
          style={{ height: 200, marginTop: 12 }}
        />
      ) : null}

      <View style={styles.tabs} accessibilityRole="tablist">
        {session.drills.map((d) => {
          const s = summariseDrill(d);
          const on = d.id === active?.id;
          return (
            <Pressable
              key={d.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              accessibilityLabel={`${d.name}, ${s.made} of ${s.total}`}
              onPress={() => setActiveId(d.id)}
              style={[styles.tab, { minHeight: t.minTouch, backgroundColor: on ? t.color.primary : t.color.surface }]}
            >
              <Text style={{ ...t.fonts.bodyBold, color: on ? t.color.onPrimary : t.color.text, fontSize: 13 }} numberOfLines={1}>
                {d.name}
              </Text>
              <Text style={{ color: on ? t.color.onPrimary : t.color.textMuted, fontSize: 12 }}>
                {s.made}/{s.total}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {active && summary ? (
        <InkTheme ink="sun">
          <DrillScore drill={active} summary={summary} />
        </InkTheme>
      ) : null}

      {live && active ? (
        <>
          <View style={[styles.row, { marginTop: 16 }]}>
            <Pressable accessibilityRole="button" accessibilityLabel="Make" onPress={() => attempt(true)} style={[styles.big, { height: big, backgroundColor: t.color.me }]}>
              <Text style={{ ...t.fonts.display, fontSize: 28, color: t.color.onMe }}>Make</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Miss" onPress={() => attempt(false)} style={[styles.big, { height: big, backgroundColor: t.color.opp }]}>
              <Text style={{ ...t.fonts.display, fontSize: 28, color: t.color.onOpp }}>Miss</Text>
            </Pressable>
          </View>
          <Button label="↶ Undo" variant="ghost" onPress={() => useAppStore.getState().undoAttempt(session.id, active.id)} />
          {voice.status === 'listening' ? <Text style={[t.type.small, { textAlign: 'center' }]}>🎙 Say “in”, “out” or “undo”{voice.lastHeard ? ` · heard “${voice.lastHeard}”` : ''}</Text> : null}
        </>
      ) : null}

      {live ? (
        <Section title="Options">
          <ToggleRow label="Record video" hint="Review your technique afterwards" value={record} onChange={(on) => {
            // Saved before filming starts, so video recovered after a crash still lines up.
            if (on && !session.clockStartMs) useAppStore.getState().mutateSession(session.id, (s) => ({ ...s, clockStartMs }));
            setRecord(on);
          }} />
          <ToggleRow label="Voice: in / out" value={settings.voiceCommands} onChange={(v) => useAppStore.getState().setSettings({ voiceCommands: v })} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {DRILL_TEMPLATES.filter((tpl) => !session.drills.some((d) => d.name === tpl.name))
              .slice(0, 4)
              .map((tpl) => (
                <Button key={tpl.name} label={`+ ${tpl.name}`} variant="secondary" onPress={() => useAppStore.getState().addDrill(session.id, tpl)} />
              ))}
          </View>
          <Button
            label="Finish session"
            variant="ball"
            size="lg"
            style={{ marginTop: 20 }}
            onPress={() => {
              setRecord(false);
              useAppStore.getState().endSession(session.id);
            }}
          />
        </Section>
      ) : (
        <Section title="Summary">
          {session.drills.map((d) => {
            const s = summariseDrill(d);
            return (
              <View key={d.id} style={[styles.sumRow, { borderBottomColor: t.color.border }]} accessible accessibilityLabel={`${d.name}: ${s.made} of ${s.total}${s.onTarget === true ? ', on target' : s.onTarget === false ? ', below target' : ''}`}>
                <Text style={[t.type.body, { flex: 1 }]}>{d.name}</Text>
                <Text style={t.type.bodyStrong}>
                  {s.made}/{s.total} {s.onTarget === true ? '✓' : ''}
                </Text>
              </View>
            );
          })}
          <Button label="Delete session" variant="danger" style={{ marginTop: 24 }} onPress={() => {
            useAppStore.getState().deleteSession(session.id);
            router.back();
          }} />
        </Section>
      )}
    </Screen>
  );
}

function DrillScore({ drill, summary }: { drill: Drill; summary: ReturnType<typeof summariseDrill> }) {
  const t = useTheme();
  return (
    <Card style={{ marginTop: 12, alignItems: 'center' }}>
      <Text style={t.type.label}>{drill.name}</Text>
      <Text
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${summary.made} of ${summary.total}${summary.rate !== null ? `, ${Math.round(summary.rate * 100)} percent` : ''}`}
        style={{ ...t.fonts.title, fontSize: 84, lineHeight: displayLine(84), letterSpacing: -2, color: t.color.text, fontVariant: ['tabular-nums'] }}
      >
        {summary.rate !== null ? `${Math.round(summary.rate * 100)}%` : '—'}
      </Text>
      <Text style={t.type.small}>
        {summary.made} of {summary.total} · best streak {summary.bestStreak}
        {drill.target ? ` · target ${Math.round(drill.target * 100)}%` : ''}
        {summary.recentRate !== null ? ` · last 10: ${Math.round(summary.recentRate * 100)}%` : ''}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  tab: { borderRadius: 6, paddingHorizontal: 12, paddingVertical: 6, justifyContent: 'center', maxWidth: '48%' },
  row: { flexDirection: 'row', gap: 12 },
  big: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  sumRow: { flexDirection: 'row', paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
