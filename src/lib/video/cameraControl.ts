/**
 * Frame rate, exposure and heat, through the local iOS module `modules/seam-capture`.
 *
 * Every call is safe to make anywhere. Without the module (Android, web, Expo Go) or on a camera
 * that refuses, recording carries on with the camera's defaults.
 */
import { requireOptionalNativeModule } from 'expo';
import { nextExposure, Light, LightMeter, readLight } from '@/domain/capture/exposure';
import { GreyImage } from '@/domain/capture/court';
import { CameraFormat, ThermalState, VideoFormat } from '@/domain/capture/quality';

export const WIDE_LENS = 'AVCaptureDeviceTypeBuiltInWideAngleCamera';
export const ULTRA_WIDE_LENS = 'AVCaptureDeviceTypeBuiltInUltraWideCamera';

export type Interruption = 'heat' | 'call' | 'otherApp' | 'background' | 'unknown' | 'none';

interface Subscription {
  remove: () => void;
}

interface SeamCapture {
  thermalState: () => ThermalState;
  formats: (lens: string) => CameraFormat[];
  configure: (lens: string, width: number, height: number, fps: number) => Promise<void>;
  meter: (lens: string) => LightMeter | null;
  setExposure: (lens: string, iso: number, duration: number) => Promise<void>;
  resetExposure: (lens: string) => Promise<void>;
  greyPicture: (uri: string, maxSize: number) => Promise<{ width: number; height: number; data: string }>;
  addListener(event: 'onThermalState', cb: (e: { state: ThermalState }) => void): Subscription;
  addListener(event: 'onInterruption', cb: (e: { active: boolean; reason: Interruption }) => void): Subscription;
}

const native = requireOptionalNativeModule<SeamCapture>('SeamCapture');

export function cameraFormats(lens: string): CameraFormat[] | null {
  try {
    const formats = native?.formats(lens);
    return formats?.length ? formats : null;
  } catch {
    return null;
  }
}

/** Returns false when the camera kept its default format. */
export async function setFormat(lens: string, format: VideoFormat): Promise<boolean> {
  if (!native) return false;
  try {
    await native.configure(lens, format.width, format.height, format.fps);
    return true;
  } catch {
    return false;
  }
}

export const thermalState = (): ThermalState | null => native?.thermalState() ?? null;

export function onThermalState(cb: (state: ThermalState) => void): () => void {
  const sub = native?.addListener('onThermalState', (e) => cb(e.state));
  return () => sub?.remove();
}

export function onInterruption(cb: (active: boolean, reason: Interruption) => void): () => void {
  const sub = native?.addListener('onInterruption', (e) => cb(e.active, e.reason));
  return () => sub?.remove();
}

/** Whether photos can be turned into pixels for the framing check. */
export const canReadPictures = native !== null;
/** Far court lines are thinner than a pixel at smaller sizes, and get missed. */
export const FRAMING_WIDTH = 640;

/** Small grey version of a photo. The photo itself is deleted. */
export async function greyPicture(uri: string): Promise<GreyImage | null> {
  if (!native) return null;
  const { width, height, data } = await native.greyPicture(uri, FRAMING_WIDTH);
  const bytes = atob(data);
  return { width, height, data: Uint8Array.from(bytes, (c) => c.charCodeAt(0)) };
}

const EXPOSURE_EVERY_MS = 2000;

/** Keeps the ball sharp and the lines from burning out. Returns a function that stops it. */
export function startExposureControl(lens: string, fps: () => number): () => void {
  if (!native) return () => undefined;
  let light: Light | undefined;
  let busy = false;
  let failed = false;
  const step = async (): Promise<void> => {
    if (busy || failed) return;
    busy = true;
    try {
      const meter = native.meter(lens);
      if (!meter) return;
      const first = light === undefined;
      light = readLight(meter, light);
      const next = nextExposure(meter, { fps: fps(), light, first });
      if (next) await native.setExposure(lens, next.iso, next.duration);
    } catch {
      // Hand exposure back to the phone rather than leave it stuck.
      failed = true;
      native.resetExposure(lens).catch(() => undefined);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(step, EXPOSURE_EVERY_MS);
  return () => {
    clearInterval(timer);
    failed = true;
    native.resetExposure(lens).catch(() => undefined);
  };
}
