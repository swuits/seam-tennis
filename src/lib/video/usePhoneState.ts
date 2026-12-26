/** Battery, heat and free space, kept up to date while recording. */
import { BatteryState, getPowerStateAsync } from 'expo-battery';
import { useEffect, useState } from 'react';
import { PhoneState } from '@/domain/capture/quality';
import { onThermalState, thermalState } from '@/lib/video/cameraControl';
import { freeBytes } from '@/lib/video/videoStore';

const CHECK_MS = 30_000;

/**
 * Polled rather than using expo-battery's hook, which throws in browsers. Nothing here may ever
 * break a recording: whatever can't be read is simply left out.
 */
async function readPhone(): Promise<PhoneState> {
  const [power, free] = await Promise.all([getPowerStateAsync().catch(() => null), freeBytes().catch(() => null)]);
  return {
    battery: power && power.batteryLevel >= 0 ? power.batteryLevel : null,
    charging: power?.batteryState === BatteryState.CHARGING || power?.batteryState === BatteryState.FULL,
    lowPowerMode: power?.lowPowerMode ?? false,
    freeBytes: free,
  };
}

export function usePhoneState(): PhoneState {
  const [phone, setPhone] = useState<PhoneState>(() => ({ thermal: thermalState() }));

  useEffect(() => {
    let cancelled = false;
    const check = (): void => {
      readPhone()
        .then((next) => !cancelled && setPhone((old) => ({ ...old, ...next })))
        .catch(() => undefined);
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    const offThermal = onThermalState((thermal) => setPhone((old) => ({ ...old, thermal })));
    return () => {
      cancelled = true;
      clearInterval(timer);
      offThermal();
    };
  }, []);

  return phone;
}
