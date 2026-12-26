/**
 * Review side tools: shot speed estimate and timestamped notes.
 */
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Chip, Field } from '@/components/ui/Controls';
import { Card } from '@/components/ui/Screen';
import { Comment } from '@/domain/types';
import { estimateSpeed, formatClock, SPEED_PRESETS, SpeedPreset } from '@/domain/video';
import { useTheme } from '@/theme';

export function SpeedTool({ time, onPause }: { time: number; onPause: () => void }) {
  const t = useTheme();
  const [contact, setContact] = useState<number | null>(null);
  const [bounce, setBounce] = useState<number | null>(null);
  const [preset, setPreset] = useState<SpeedPreset>('serve');
  const p = SPEED_PRESETS[preset];
  const est = contact !== null && bounce !== null ? estimateSpeed(p.distanceM, bounce - contact, 30, p.peakFactor) : null;

  return (
    <Card>
      <Text style={t.type.heading}>Shot speed</Text>
      <Text style={[t.type.small, { marginVertical: 6 }]}>
        Step frame by frame. Mark the frame the racket hits the ball, then the frame it bounces.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(Object.keys(SPEED_PRESETS) as SpeedPreset[]).map((k) => (
          <Chip key={k} label={SPEED_PRESETS[k].label} selected={preset === k} onPress={() => setPreset(k)} />
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
        <Button
          label={contact === null ? 'Mark contact' : `Contact ${formatClock(contact)}.${String(Math.round((contact % 1) * 100)).padStart(2, '0')}`}
          variant="secondary"
          onPress={() => {
            onPause();
            setContact(time);
            setBounce(null);
          }}
          style={{ flex: 1 }}
        />
        <Button
          label={bounce === null ? 'Mark bounce' : 'Bounce marked'}
          variant="secondary"
          disabled={contact === null}
          onPress={() => {
            onPause();
            setBounce(time);
          }}
          style={{ flex: 1 }}
        />
      </View>
      {est ? (
        <View accessible accessibilityLiveRegion="polite" accessibilityLabel={`Estimated ${Math.round(est.peakMph)} miles per hour off the racket`} style={{ marginTop: 12 }}>
          <Text style={{ ...t.fonts.display, fontSize: 40, color: t.color.text }}>
            {Math.round(est.peakMph)} <Text style={t.type.body}>mph</Text>
          </Text>
          <Text style={t.type.small}>
            ≈ {Math.round(est.peakKmh)} km/h off the racket · likely {Math.round(est.rangeMph[0])}–{Math.round(est.rangeMph[1])} mph (±1 frame). Average over the flight {Math.round(est.avgMph)} mph.
          </Text>
        </View>
      ) : contact !== null && bounce !== null ? (
        <Text style={[t.type.small, { color: t.color.danger, marginTop: 8 }]}>Mark the bounce after the contact.</Text>
      ) : null}
    </Card>
  );
}

export function NotesPanel({
  comments,
  time,
  onAdd,
  onJump,
  defaultAuthor,
  label,
}: {
  comments: Comment[];
  time: number;
  onAdd: (body: string, author: string) => Promise<void> | void;
  onJump: (t: number) => void;
  defaultAuthor: string;
  /** Names the point a moment belongs to. */
  label?: (t: number) => string | null;
}) {
  const t = useTheme();
  const [body, setBody] = useState('');
  const [author, setAuthor] = useState(defaultAuthor);
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  const add = async (): Promise<void> => {
    if (!body.trim()) {
      setError('Write a note first.');
      return;
    }
    setSaving(true);
    try {
      await onAdd(body.trim(), author.trim() || 'Me');
      setBody('');
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the note.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <Text style={t.type.heading}>Notes on moments</Text>
      {comments.length === 0 ? <Text style={[t.type.small, { marginVertical: 6 }]}>No notes yet. Pause on a moment and add one.</Text> : null}
      {comments.map((c) => {
        const where = [formatClock(c.t), label?.(c.t)].filter(Boolean).join(' · ');
        return (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          accessibilityLabel={`${c.author} at ${where}: ${c.body}. Jump to this moment.`}
          onPress={() => onJump(c.t)}
          style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.color.border, minHeight: t.minTouch }}
        >
          <Text style={t.type.label}>
            {where} · {c.author}
          </Text>
          <Text style={t.type.body}>{c.body}</Text>
        </Pressable>
        );
      })}
      <View style={{ marginTop: 12 }}>
        <Field label="Your name" value={author} onChangeText={setAuthor} maxLength={60} />
        <Field label={`Note at ${formatClock(time)}`} value={body} onChangeText={setBody} multiline maxLength={1000} error={error} placeholder="e.g. Toss drifting right on this serve" />
        <Button label="Add note" onPress={add} loading={saving} />
      </View>
    </Card>
  );
}
