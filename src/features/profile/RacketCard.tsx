import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Controls';
import { HoldButton } from '@/components/ui/HoldButton';
import { Card } from '@/components/ui/Screen';
import { hoursSinceStrung, kgToUnit, Racket, RESTRING_HOURS } from '@/domain/player';
import { useTheme } from '@/theme';
import { readRacket } from './racketForm';

interface Props {
  racket: Racket;
  unit: 'kg' | 'lb';
  played: readonly { at: string; seconds: number }[];
  onSave: (r: Racket) => void;
  onRemove: () => void;
  startOpen?: boolean;
}

export function RacketCard({ racket, unit, played, onSave, onRemove, startOpen = false }: Props) {
  const t = useTheme();
  const [open, setOpen] = useState(startOpen);
  const hours = hoursSinceStrung(racket.strungOn, played);
  const details = [racket.strings, racket.tensionKg ? `${kgToUnit(racket.tensionKg, unit)} ${unit}` : null].filter(Boolean).join(' · ');
  if (open) {
    return (
      <RacketForm
        racket={racket}
        unit={unit}
        onSave={(r) => {
          onSave(r);
          setOpen(false);
        }}
        onRemove={onRemove}
      />
    );
  }
  return (
    <Card style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={t.type.cardTitle}>{racket.name}</Text>
          {details ? <Text style={t.type.small}>{details}</Text> : null}
          {hours !== null ? (
            <Text style={t.type.small}>
              {hours.toFixed(1)} h in Seam since the last restring.{hours >= RESTRING_HOURS ? ' Time for new strings?' : ''}
            </Text>
          ) : null}
        </View>
        <Button label="Edit" hint={`Edit ${racket.name}`} size="sm" variant="secondary" onPress={() => setOpen(true)} />
      </View>
    </Card>
  );
}

function RacketForm({ racket, unit, onSave, onRemove }: Pick<Props, 'racket' | 'unit' | 'onSave' | 'onRemove'>) {
  const [form, setForm] = useState({
    name: racket.name,
    strings: racket.strings ?? '',
    tension: racket.tensionKg ? String(kgToUnit(racket.tensionKg, unit)) : '',
    strungOn: racket.strungOn ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({});
  const set = (key: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [key]: v }));
  const save = () => {
    const read = readRacket(racket.id, form, unit);
    if ('errors' in read) setErrors(read.errors);
    else onSave(read.racket);
  };
  return (
    <Card style={{ marginBottom: 12 }}>
      <Field label="Racket" value={form.name} onChangeText={set('name')} error={errors.name} maxLength={80} placeholder="Brand and model" />
      <Field label="Strings" value={form.strings} onChangeText={set('strings')} maxLength={80} />
      <Field label={`Tension (${unit})`} value={form.tension} onChangeText={set('tension')} error={errors.tension} keyboardType="decimal-pad" />
      <Field label="Last strung" value={form.strungOn} onChangeText={set('strungOn')} error={errors.strungOn} placeholder="YYYY-MM-DD" maxLength={10} />
      <Button label="Save racket" onPress={save} />
      <HoldButton label="Hold to remove" a11yLabel="Remove racket" tone="danger" onConfirm={onRemove} style={{ marginTop: 10 }} />
    </Card>
  );
}
