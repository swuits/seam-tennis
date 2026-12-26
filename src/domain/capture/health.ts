/** What to tell the player about battery, heat and storage, and only when it matters. */
import { bytesPerHour, CapturePlan, PhoneState, QUALITY } from './quality';

/**
 * Below this, video stops and scoring carries on. The score is saved on the same disk, and
 * losing the score to save another minute of video would be a bad trade.
 */
export const RESERVED_BYTES = 300_000_000;

export const hasRoomForVideo = (phone: PhoneState): boolean => phone.freeBytes == null || phone.freeBytes > RESERVED_BYTES;

/** Hours of video that still fit, or null when the phone doesn't say. */
export function hoursLeft(plan: Pick<CapturePlan, 'quality'>, phone: PhoneState): number | null {
  if (phone.freeBytes == null) return null;
  return Math.max(0, phone.freeBytes - RESERVED_BYTES) / bytesPerHour(plan.quality);
}

export interface HealthNotice {
  level: 'info' | 'warning';
  text: string;
}

const SHORT_OF_SPACE_HOURS = 1;
const LOW_BATTERY = 0.2;

const minutes = (hours: number): string => `${Math.max(1, Math.round(hours * 60))} min`;

export function healthNotice(plan: CapturePlan, phone: PhoneState): HealthNotice | null {
  if (!hasRoomForVideo(phone)) return { level: 'warning', text: 'Storage is full, so video has stopped. Your score is still being saved.' };
  if (phone.thermal === 'critical') return { level: 'warning', text: 'Your phone is very hot. Move it out of the sun if you can.' };
  const left = hoursLeft(plan, phone);
  if (left !== null && left < SHORT_OF_SPACE_HOURS) return { level: 'warning', text: `Room for about ${minutes(left)} more video.` };
  const battery = phone.battery ?? -1;
  if (!phone.charging && battery >= 0 && battery < LOW_BATTERY) {
    return { level: 'warning', text: `Battery at ${Math.round(battery * 100)}%. Everything is saved as you play.` };
  }
  if (plan.reason === 'heat') return { level: 'info', text: `Phone is warm, so recording at ${QUALITY[plan.quality].label}.` };
  if (plan.reason === 'battery') return { level: 'info', text: `Saving battery: recording at ${QUALITY[plan.quality].label}.` };
  return null;
}

/** Dim the screen when the phone needs it. The screen is one of its biggest sources of heat. */
export function shouldDim(phone: PhoneState): boolean {
  if (phone.thermal === 'serious' || phone.thermal === 'critical') return true;
  const battery = phone.battery ?? -1;
  return !phone.charging && (Boolean(phone.lowPowerMode) || (battery >= 0 && battery < 0.3));
}
