import { Paths } from 'expo-file-system';

/** Free space on this device in bytes, or null when it can't be told. */
export async function freeSpace(): Promise<number | null> {
  try {
    const n = Paths.availableDiskSpace;
    return n > 0 ? n : null;
  } catch {
    return null;
  }
}
