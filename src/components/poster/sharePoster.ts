/** Saves a poster as a picture and opens the phone's share sheet. */
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import Svg from 'react-native-svg';
import { POSTER } from '@/domain/posterArt';

const SCALE = 4;

export async function sharePoster(svg: Svg, name: string): Promise<string> {
  const png = await new Promise<string>((resolve) => svg.toDataURL(resolve, { width: POSTER.width * SCALE, height: POSTER.height * SCALE }));
  const file = new File(Paths.cache, `${name}.png`);
  if (file.exists) file.delete();
  file.create();
  file.write(Uint8Array.from(atob(png.replace(/^data:.*?,/, '').replace(/\s/g, '')), (c) => c.charCodeAt(0)));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType: 'image/png', dialogTitle: 'Share your poster' });
  return 'Poster ready to share.';
}
