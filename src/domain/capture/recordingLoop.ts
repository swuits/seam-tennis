/**
 * Keeps a recording going for a whole match, whatever happens to the camera.
 *
 * Video is recorded as back-to-back parts. This loop owns the rules that make that safe:
 *  - a failed part never ends the recording: it retries, waiting a little longer each time;
 *  - while the camera can't record (app in the background) it waits instead of failing;
 *  - the next part starts straight away, while the previous one is still being saved;
 *  - `stop()` resolves only once every part is saved, so a screen can wait before closing.
 *
 * Pure: the camera, the clock and storage are passed in.
 */

export type LoopStatus = 'idle' | 'recording' | 'waiting' | 'retrying';

export interface RecordedPart<T> {
  index: number;
  data: T;
  /** When recording was requested, epoch ms. */
  startedAt: number;
  endedAt: number;
}

export interface LoopDriver<T> {
  /** Record one part. Resolves when the part is complete, whether it hit its limit or was stopped. */
  record: (index: number) => Promise<T | null | undefined>;
  /** Ask the part being recorded to finish. */
  stop: () => void;
  save: (part: RecordedPart<T>) => Promise<void>;
  /** False while the camera can't be used, for example in the background. */
  canRecord: () => boolean;
}

export interface LoopEvents {
  onStatus?: (status: LoopStatus) => void;
  /** A part failed to record or to save. The loop carries on by itself. */
  onProblem?: (message: string) => void;
}

const FIRST_RETRY_MS = 500;
const MAX_RETRY_MS = 8000;
/** A part that ends sooner than this without being stopped means the camera isn't really recording. */
const MIN_PART_MS = 400;

/** A stop sent before the camera has really started is ignored by it, so ask again until it ends. */
const STOP_AGAIN_MS = 500;

const messageOf = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'Recording failed');

export const retryDelay = (failures: number): number => Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** Math.max(0, failures - 1));

export class RecordingLoop<T> {
  private wanted = false;
  private failures = 0;
  private running: Promise<void> | null = null;
  private readonly saves = new Set<Promise<void>>();
  private wakeUp: (() => void) | null = null;
  private current: LoopStatus = 'idle';

  constructor(
    private readonly driver: LoopDriver<T>,
    private nextIndex: number,
    private readonly events: LoopEvents = {},
  ) {}

  get status(): LoopStatus {
    return this.current;
  }

  /** Never reuse an index that already has video. */
  reserveFrom(index: number): void {
    this.nextIndex = Math.max(this.nextIndex, index);
  }

  start(): void {
    this.wanted = true;
    this.running ??= this.run();
  }

  /** The camera may be usable again (app in the foreground, call ended): try now. */
  wake(): void {
    this.wakeUp?.();
  }

  async stop(): Promise<void> {
    this.wanted = false;
    this.wakeUp?.();
    this.driver.stop();
    const again = setInterval(() => !this.wanted && this.driver.stop(), STOP_AGAIN_MS);
    await this.running;
    clearInterval(again);
    await Promise.all(this.saves);
  }

  private setStatus(status: LoopStatus): void {
    if (status === this.current) return;
    this.current = status;
    this.events.onStatus?.(status);
  }

  private async run(): Promise<void> {
    while (this.wanted) {
      if (!this.driver.canRecord()) {
        this.setStatus('waiting');
        await this.pause(MAX_RETRY_MS);
        continue;
      }
      if (await this.recordPart()) continue;
      if (!this.wanted) break;
      this.failures += 1;
      this.setStatus(this.driver.canRecord() ? 'retrying' : 'waiting');
      await this.pause(retryDelay(this.failures));
    }
    this.running = null;
    this.setStatus('idle');
    // start() was called again while the last part was finishing.
    if (this.wanted) this.start();
  }

  /** True when the part was good and the next one can start at once. */
  private async recordPart(): Promise<boolean> {
    const index = this.nextIndex++;
    const startedAt = Date.now();
    if (this.failures === 0) this.setStatus('recording');
    try {
      const recording = this.driver.record(index);
      // After a failure, only claim to be recording once the camera has held on for a moment.
      const settled = this.failures > 0 ? setTimeout(() => this.setStatus('recording'), MIN_PART_MS) : null;
      const data = await recording.finally(() => settled && clearTimeout(settled));
      if (!data) return false;
      const endedAt = Date.now();
      this.save({ index, data, startedAt, endedAt });
      if (this.wanted && endedAt - startedAt < MIN_PART_MS) return false;
      this.failures = 0;
      return true;
    } catch (e) {
      // Losing the camera because the app went to the background is expected, not a problem.
      if (this.wanted && this.driver.canRecord()) this.events.onProblem?.(messageOf(e));
      return false;
    }
  }

  private save(part: RecordedPart<T>): void {
    const work: Promise<void> = this.driver
      .save(part)
      .catch((e: unknown) => this.events.onProblem?.(messageOf(e)))
      .finally(() => this.saves.delete(work));
    this.saves.add(work);
  }

  private pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        this.wakeUp = null;
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wakeUp = done;
    });
  }
}
