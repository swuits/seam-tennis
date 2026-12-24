/**
 * Which video format to record, given what the player chose, what the phone can do, and how
 * much battery, storage and cooling it has left. Re-planned before every part, so a phone that
 * overheats in set two steps down instead of shutting the camera off.
 */
import { SEGMENT_SECONDS } from '../video';

export type CaptureQuality = 'saver' | 'standard' | 'sharp' | 'slow120' | 'slow240';
export type ThermalState = 'nominal' | 'fair' | 'serious' | 'critical';

export interface VideoFormat {
  width: number;
  height: number;
  fps: number;
}

/** A size the camera offers, with its highest frame rate. */
export interface CameraFormat {
  width: number;
  height: number;
  maxFps: number;
}

interface Preset extends VideoFormat {
  label: string;
  hint: string;
  bitrate: number;
}

/** Heaviest last. */
export const QUALITY_ORDER: readonly CaptureQuality[] = ['saver', 'standard', 'sharp', 'slow120', 'slow240'];

export const QUALITY: Record<CaptureQuality, Preset> = {
  saver: { label: '30 fps', hint: 'Longest battery, smallest files', width: 1280, height: 720, fps: 30, bitrate: 2_500_000 },
  standard: { label: '60 fps', hint: 'Smooth, and best for auto-scoring', width: 1280, height: 720, fps: 60, bitrate: 4_500_000 },
  sharp: { label: '60 fps HD', hint: 'Full HD detail', width: 1920, height: 1080, fps: 60, bitrate: 6_000_000 },
  slow120: { label: '120 fps', hint: 'Slow motion. Uses more battery and heats the phone', width: 1920, height: 1080, fps: 120, bitrate: 10_000_000 },
  slow240: { label: '240 fps', hint: 'Extreme slow motion, best for short practice', width: 1280, height: 720, fps: 240, bitrate: 12_000_000 },
};

/** Each part must stay under the 50 MB upload limit. Leaves room for sound and busy scenes. */
const PART_BYTES = 45_000_000;
/** The camera closes the part at this size whatever happens. */
export const MAX_PART_BYTES = 48 * 1024 * 1024;

export interface PhoneState {
  freeBytes?: number | null;
  /** 0..1 */
  battery?: number | null;
  charging?: boolean;
  lowPowerMode?: boolean;
  thermal?: ThermalState | null;
}

export type StepDownReason = 'heat' | 'battery' | 'storage' | 'camera';

export interface CapturePlan extends VideoFormat {
  quality: CaptureQuality;
  bitrate: number;
  partSeconds: number;
  /** Set when this is lighter than what the player chose. */
  reason?: StepDownReason;
}

const LOW_BATTERY = 0.15;
const LOW_STORAGE_BYTES = 3_000_000_000;

const lighter = (a: CaptureQuality, b: CaptureQuality): CaptureQuality =>
  QUALITY_ORDER.indexOf(a) <= QUALITY_ORDER.indexOf(b) ? a : b;

const supports = (formats: readonly CameraFormat[], want: VideoFormat): boolean =>
  formats.some((f) => f.width === want.width && f.height === want.height && f.maxFps >= want.fps);

/** Qualities this camera can really record. Without format control, only the plain one. */
export function availableQualities(formats: readonly CameraFormat[] | null): CaptureQuality[] {
  if (!formats?.length) return ['saver'];
  return QUALITY_ORDER.filter((q) => q === 'saver' || supports(formats, QUALITY[q]));
}

export const bytesPerHour = (q: CaptureQuality): number => (QUALITY[q].bitrate / 8) * 3600;

export function planCapture(chosen: CaptureQuality, formats: readonly CameraFormat[] | null, phone: PhoneState = {}): CapturePlan {
  const limits: [boolean, CaptureQuality, StepDownReason][] = [
    [phone.thermal === 'critical', 'saver', 'heat'],
    [phone.thermal === 'serious', 'standard', 'heat'],
    [!phone.charging && (Boolean(phone.lowPowerMode) || (phone.battery != null && phone.battery >= 0 && phone.battery < LOW_BATTERY)), 'saver', 'battery'],
    [phone.freeBytes != null && phone.freeBytes < LOW_STORAGE_BYTES, 'saver', 'storage'],
  ];
  let quality = chosen;
  let reason: StepDownReason | undefined;
  limits.forEach(([applies, cap, why]) => {
    const next = lighter(quality, cap);
    if (applies && next !== quality) {
      quality = next;
      reason = why;
    }
  });
  const available = availableQualities(formats);
  if (!available.includes(quality)) {
    const rank = QUALITY_ORDER.indexOf(quality);
    quality = [...available].reverse().find((q) => QUALITY_ORDER.indexOf(q) < rank) ?? 'saver';
    reason = 'camera';
  }
  const { width, height, fps, bitrate } = QUALITY[quality];
  return { quality, width, height, fps, bitrate, partSeconds: Math.min(SEGMENT_SECONDS, Math.floor((PART_BYTES * 8) / bitrate)), ...(reason ? { reason } : {}) };
}
