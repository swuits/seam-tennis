import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { HoldButton } from '@/components/ui/HoldButton';
import { Card } from '@/components/ui/Screen';
import { formatBytes } from '@/domain/cloudBudget';
import { Match } from '@/domain/types';
import { isExportSupported } from '@/features/export/renderer';
import { revokeShareLink } from '@/lib/cloud/videoCloud';
import { webBaseUrl } from '@/lib/supabase';
import { useTheme } from '@/theme';
import { cancelCoachCopy, coachCopySize, makeCoachCopy, needsCoachCopy, useCoachCopy } from './coachCopy';

/** Shown while a match has a share link: copy it, switch it off, and give the coach video to watch. */
export function ShareLinkCard({ match }: { match: Match }) {
  const t = useTheme();
  const [tooBig, setTooBig] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const copy = useCoachCopy();
  const mine = copy.matchId === match.id;
  const working = mine && copy.status === 'working';
  const hasCopy = Boolean(match.coachCopy?.length);

  useEffect(() => {
    let current = true;
    needsCoachCopy(match)
      .then((x) => current && setTooBig(x))
      .catch(() => undefined); // the size is unknown: offer nothing rather than guess
    return () => {
      current = false;
    };
  }, [match]);

  const attempt = (work: () => Promise<string | null>) => (): void => {
    work().then(setMessage, (e) => setMessage(e instanceof Error ? e.message : 'Something went wrong.'));
  };

  return (
    <Card>
      <Text style={t.type.body}>Anyone with the link can watch this match and leave notes. They can’t change anything.</Text>
      {tooBig ? (
        <View style={{ marginTop: 12, gap: 10 }}>
          <Text style={t.type.small}>
            {hasCopy
              ? 'Your coach sees a smaller copy with just the points. Update it if you changed the points since.'
              : isExportSupported()
                ? `This recording is too big to upload whole. Seam can make a smaller copy with just the points, about ${formatBytes(coachCopySize(match))}. Keep Seam open while it works.`
                : 'This recording is too big to upload whole, and this version of the app can’t make a smaller copy. Coaches see the stats and notes, but no video.'}
          </Text>
          {isExportSupported() ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <Button
                label={working ? `Making the copy… ${Math.floor(copy.progress * 100)}%` : hasCopy ? 'Update coach video' : 'Make coach video'}
                size="sm"
                disabled={copy.status === 'working'}
                onPress={() => void makeCoachCopy(match)}
              />
              {working ? <Button label="Cancel" size="sm" variant="secondary" onPress={cancelCoachCopy} /> : null}
            </View>
          ) : null}
          {mine && copy.status === 'error' ? (
            <Text accessibilityLiveRegion="polite" style={[t.type.small, { color: t.color.danger }]}>
              {copy.message}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
        <Button
          label="Copy link"
          size="sm"
          variant="secondary"
          onPress={attempt(async () => {
            await Clipboard.setStringAsync(`${webBaseUrl()}/share/${match.shareToken}`);
            return 'Link copied.';
          })}
        />
      </View>
      <HoldButton
        label="Hold to turn off link"
        a11yLabel="Turn off link"
        tone="danger"
        style={{ marginTop: 10 }}
        onConfirm={attempt(async () => {
          await revokeShareLink(match.id);
          return null;
        })}
      />
      {message ? (
        <Text accessibilityLiveRegion="polite" style={[t.type.small, { marginTop: 8 }]}>
          {message}
        </Text>
      ) : null}
    </Card>
  );
}
