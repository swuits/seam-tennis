import { useState } from 'react';

/** Runs one user action at a time and keeps a sentence about how it went. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<string | null>): Promise<void> => {
    if (busy) return;
    setBusy(key);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };
  return { busy, message, run };
}
