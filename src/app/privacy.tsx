/** Data & privacy: is everything safe, who can see it, and how to take it out or delete it. */
import { router, Stack } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { Screen, Section } from '@/components/ui/Screen';
import { ConflictsSection, DeletedSection, SharedLinksSection, StorageWarning, SyncSection } from '@/features/sync/SafetySections';
import { PermissionsSection, WhereDataGoesSection, YourDataSection } from '@/features/sync/YourDataSections';

export default function Privacy() {
  return (
    <Screen edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Data & privacy' }} />
      <StorageWarning />
      <SyncSection />
      <ConflictsSection />
      <DeletedSection />
      <Section title="Video">
        <Button label="Video storage" variant="secondary" onPress={() => router.push('/storage')} />
      </Section>
      <SharedLinksSection />
      <WhereDataGoesSection />
      <PermissionsSection />
      <YourDataSection />
    </Screen>
  );
}
