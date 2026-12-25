import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** Hand a text file to the user through the share sheet (Save to Files, AirDrop, mail …). */
export async function saveText(name: string, text: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing files is not available on this device.');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', UTI: 'public.json' });
}
