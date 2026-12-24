import { useAppStore } from '@/store/useAppStore';

export type UploadGate = 'ok' | 'offline' | 'wifi';

let loaded: typeof import('expo-network') | undefined;

/** May big uploads run right now? An hour of video is over 1 GB, so mobile data is opt-in. */
export async function uploadGate(): Promise<UploadGate> {
  try {
    // Required lazily: builds made before expo-network was added don't contain the native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded ??= require('expo-network') as typeof import('expo-network');
    const Network = loaded;
    const s = await Network.getNetworkStateAsync();
    if (s.isConnected === false) return 'offline';
    return s.type === Network.NetworkStateType.CELLULAR && useAppStore.getState().settings.wifiOnlyUploads ? 'wifi' : 'ok';
  } catch {
    return 'ok'; // unknown: let the upload itself find out
  }
}
