/**
 * Native video storage: each recorded segment is moved out of the camera's cache
 * into the app's document directory immediately, so it survives crashes and OS
 * cache purges. Layout: <documents>/videos/<ownerId>/seg-<index>.mp4
 */
import { Directory, File, Paths } from 'expo-file-system';
import { VideoSegment } from '@/domain/types';

const root = (): Directory => new Directory(Paths.document, 'videos');

const ownerDir = (ownerId: string): Directory => new Directory(root(), ownerId);

export async function saveSegment(ownerId: string, index: number, sourceUri: string): Promise<string> {
  const dir = ownerDir(ownerId);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const ext = sourceUri.toLowerCase().endsWith('.mov') ? 'mov' : 'mp4';
  const target = new File(dir, `seg-${index}.${ext}`);
  if (target.exists) target.delete();
  const source = new File(sourceUri);
  source.move(target);
  return source.uri;
}

/** Native segments are complete as soon as they are saved; nothing to recover. */
export async function recoverPending(_ownerId: string): Promise<{ index: number; uri: string }[]> {
  return [];
}

export async function resolvePlayable(seg: VideoSegment): Promise<string | null> {
  if (/^https?:\/\//.test(seg.uri)) return seg.uri;
  try {
    const f = new File(seg.uri);
    if (f.exists) return f.uri;
  } catch {
    // Fall through to the remote copy.
  }
  return null;
}

export async function readSegmentBlob(_seg: VideoSegment): Promise<Blob | null> {
  return null;
}

export async function deleteOwner(ownerId: string): Promise<void> {
  const dir = ownerDir(ownerId);
  if (dir.exists) dir.delete();
}

export function localFileFor(seg: VideoSegment): File | null {
  try {
    const f = new File(seg.uri);
    return f.exists ? f : null;
  } catch {
    return null;
  }
}
