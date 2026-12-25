import { Camera } from 'expo-camera';
import * as Location from 'expo-location';

export type PermissionState = 'allowed' | 'blocked' | 'not asked' | 'unknown';
export interface PermissionInfo {
  key: 'camera' | 'microphone' | 'location';
  label: string;
  why: string;
  state: PermissionState;
}

const read = async (ask: () => Promise<{ granted: boolean; canAskAgain: boolean; status: string }>): Promise<PermissionState> => {
  try {
    const p = await ask();
    if (p.granted) return 'allowed';
    return p.status === 'undetermined' ? 'not asked' : 'blocked';
  } catch {
    return 'unknown'; // some browsers don't say
  }
};

/** What Seam may use on this device. Only looks; never asks. */
export async function readPermissions(): Promise<PermissionInfo[]> {
  const [camera, microphone, location] = await Promise.all([
    read(() => Camera.getCameraPermissionsAsync()),
    read(() => Camera.getMicrophonePermissionsAsync()),
    read(() => Location.getForegroundPermissionsAsync()),
  ]);
  return [
    { key: 'camera', label: 'Camera', why: 'To record matches and practice.', state: camera },
    { key: 'microphone', label: 'Microphone', why: 'Sound on recordings, voice commands and hearing when a point ends.', state: microphone },
    { key: 'location', label: 'Location', why: 'Weather when a match starts. Turn off “Log court conditions” in Settings to stop this.', state: location },
  ];
}
