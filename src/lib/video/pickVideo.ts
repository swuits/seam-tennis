/**
 * Choosing a recorded match to import: from Photos (camera roll) or Files on a phone, or a file
 * on the web. Returns where the file is now and what we know about it; `importVideo` then keeps
 * a copy in Seam's own video folder.
 */
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { createVideoPlayer } from 'expo-video';
import { Platform } from 'react-native';

export interface PickedVideo {
  uri: string;
  name: string;
  /** Seconds; null when the picker didn't say (probe it with `probeDuration`). */
  durationSec: number | null;
  sizeBytes: number | null;
  width?: number;
  height?: number;
}

export type PickSource = 'photos' | 'files';

/** Photos can export at 960×540: plenty for analysis (the models work at 640×360) and ~4× smaller to upload. */
export async function pickVideo(source: PickSource): Promise<PickedVideo | null> {
  if (source === 'photos' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted && perm.accessPrivileges !== 'limited') {
      throw new Error('Seam needs access to your videos to import one. You can allow it in Settings.');
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['videos'],
      allowsMultipleSelection: false,
      videoExportPreset: ImagePicker.VideoExportPreset.H264_960x540,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (res.canceled || !res.assets?.[0]) return null;
    const a = res.assets[0];
    return {
      uri: a.uri,
      name: a.fileName ?? 'Video',
      durationSec: typeof a.duration === 'number' && a.duration > 0 ? a.duration / 1000 : null,
      sizeBytes: a.fileSize ?? null,
      width: a.width,
      height: a.height,
    };
  }
  const res = await DocumentPicker.getDocumentAsync({ type: ['video/*'], copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  return { uri: a.uri, name: a.name, durationSec: null, sizeBytes: a.size ?? null };
}

const PROBE_TIMEOUT_MS = 15000;

/** Web: the browser reads the length from the file's metadata. */
function probeInBrowser(uri: string): Promise<number | null> {
  return new Promise((resolve) => {
    const el = document.createElement('video');
    const finish = (v: number | null) => {
      clearTimeout(timer);
      el.removeAttribute('src');
      el.load();
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), PROBE_TIMEOUT_MS);
    el.preload = 'metadata';
    el.muted = true;
    el.onloadedmetadata = () => finish(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null);
    el.onerror = () => finish(null);
    el.src = uri;
  });
}

/** Read a video's length by loading it (without playing). Null if it can't be read. */
export function probeDuration(uri: string): Promise<number | null> {
  // expo-video's web player only loads once a view is mounted, so use a bare <video> there.
  if (Platform.OS === 'web') return probeInBrowser(uri);
  return new Promise((resolve) => {
    let done = false;
    const player = createVideoPlayer({ uri });
    const finish = (value: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub.remove();
      status.remove();
      try {
        player.release();
      } catch {
        // Already released.
      }
      resolve(value);
    };
    const sub = player.addListener('sourceLoad', ({ duration }) => finish(duration > 0 ? duration : null));
    const status = player.addListener('statusChange', ({ status: s }) => {
      if (s === 'readyToPlay' && player.duration > 0) finish(player.duration);
      if (s === 'error') finish(null);
    });
    const timer = setTimeout(() => finish(player.duration > 0 ? player.duration : null), PROBE_TIMEOUT_MS);
  });
}
