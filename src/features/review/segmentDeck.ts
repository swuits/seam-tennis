/**
 * Two stacked players that behave like one continuous video made of several parts.
 *
 * One is on screen; the other waits, paused, on the frame most likely to be wanted next
 * (`setUpcoming`). Jumping there, or running into the next part, swaps the two instead of loading
 * a video, so the picture never goes blank. Times are "match time": seconds from the start of
 * the recording. No React here, so it is tested with fake players.
 */
import { latestSeek, nextSegment } from '@/domain/playback';
import { VideoSegment } from '@/domain/types';
import { locate } from '@/domain/video';

const MISSING = 'This part of the video is not on this device. Back it up from the device that recorded it.';
const READY_POLL_MS = 8;
/** Swap anyway after this long: a slow picture is better than ignoring the tap. */
const READY_TIMEOUT_MS = 4000;
/** Closer than this is the same frame. */
const SAME_FRAME_SEC = 0.02;
/** Marks a slot whose position isn't known, so it never matches a target. */
const MOVED = -1;

/** The part of expo-video's player this needs. */
export interface DeckPlayer {
  play(): void;
  pause(): void;
  replaceAsync(source: string): Promise<void>;
  currentTime: number;
  playbackRate: number;
  muted: boolean;
}

export type SlotId = 0 | 1;

export interface DeckHooks {
  /** A playable URL for a part, or null when this device doesn't have it. */
  source: (seg: VideoSegment) => Promise<string | null>;
  /** Can this player show the frame it was last sent to? */
  isReady: (id: SlotId) => boolean;
  onActive: (id: SlotId) => void;
  onTime: (t: number) => void;
  onPlaying: (playing: boolean) => void;
  onError: (message: string | null) => void;
}

interface Slot {
  segment: VideoSegment | null;
  /** Position it was last sent to, inside the part. */
  localT: number;
}

const other = (id: SlotId): SlotId => (id === 0 ? 1 : 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class SegmentDeck {
  active: SlotId = 0;
  private slots: [Slot, Slot] = [{ segment: null, localT: MOVED }, { segment: null, localT: MOVED }];
  private segments: VideoSegment[] = [];
  private alive = true;
  private rate = 1;
  /** What the viewer asked for, which a swap in progress must respect. */
  private wantsPlay = false;
  /** Where a seek in progress will land; null when settled. */
  private pendingT: number | null = null;
  private upcoming: number | null = null;
  /** One lane for everything that touches the hidden player, so loads can't overlap. */
  private lane: Promise<void> = Promise.resolve();
  private readonly queued = latestSeek<number>((t) => this.go(t));

  constructor(
    private readonly players: readonly [DeckPlayer, DeckPlayer],
    private readonly hooks: DeckHooks,
  ) {}

  setSegments(segments: readonly VideoSegment[]): void {
    this.segments = [...segments].sort((a, b) => a.offset - b.offset);
  }

  hasVideo(): boolean {
    return this.slots[this.active].segment !== null;
  }

  /** Match time of the picture right now. */
  now(): number {
    const { segment } = this.slots[this.active];
    return this.pendingT ?? (segment ? segment.offset + this.players[this.active].currentTime : 0);
  }

  /** Go to a match time, switching part if needed. Calls made while one is running: last wins. */
  async seek(t: number, opts: { play?: boolean } = {}): Promise<void> {
    const loc = locate(this.segments, Math.max(0, t));
    if (!loc || !this.alive) return;
    const target = loc.segment.offset + loc.localT;
    if (opts.play !== undefined) this.wantsPlay = opts.play;
    this.pendingT = target;
    this.hooks.onTime(target);
    try {
      await this.queued(target);
      if (this.alive) this.hooks.onError(null);
    } catch (e) {
      if (this.alive) this.hooks.onError(e instanceof Error && e.message === MISSING ? MISSING : 'Could not load the video.');
    } finally {
      if (this.pendingT === target) {
        this.pendingT = null;
        this.prepare();
      }
    }
  }

  /** Say where playback will probably go next, so it can be loaded ahead. */
  setUpcoming(t: number | null): void {
    this.upcoming = t;
    this.prepare();
  }

  play(): void {
    this.wantsPlay = true;
    this.players[this.active].play();
  }

  pause(): void {
    this.wantsPlay = false;
    this.players[this.active].pause();
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.players[this.active].playbackRate = rate;
  }

  /** Resolves when nothing is being loaded into the hidden player. */
  settled(): Promise<void> {
    return this.lane;
  }

  dispose(): void {
    this.alive = false;
  }

  // Player events, reported with the player they came from.

  timeUpdate(id: SlotId, currentTime: number): void {
    const { segment } = this.slots[id];
    if (id === this.active && segment && this.pendingT === null) this.hooks.onTime(segment.offset + currentTime);
  }

  playingChange(id: SlotId, playing: boolean): void {
    if (id === this.active) this.hooks.onPlaying(playing);
  }

  async ended(id: SlotId): Promise<void> {
    const { segment } = this.slots[id];
    if (id !== this.active || !segment) return;
    const next = nextSegment(this.segments, segment);
    if (next) {
      await this.seek(next.offset, { play: true });
      return;
    }
    this.wantsPlay = false;
    this.hooks.onPlaying(false);
  }

  failed(id: SlotId, message?: string): void {
    if (id === this.active) this.hooks.onError(message ?? 'The video could not be played.');
  }

  private inLane(job: () => Promise<void>): Promise<void> {
    const run = this.lane.then(job);
    this.lane = run.catch(() => undefined);
    return run;
  }

  private prepare(): void {
    // Failures don't matter here: if the viewer really goes there, that seek reports them.
    this.inLane(async () => {
      // Read when the job runs, so a burst of changes only loads the last one.
      if (this.upcoming === null || !this.alive || this.pendingT !== null) return;
      const loc = locate(this.segments, this.upcoming);
      if (loc) await this.cue(other(this.active), loc.segment, loc.localT);
    }).catch(() => undefined);
  }

  /** Put a hidden player, paused, on a frame. */
  private async cue(id: SlotId, segment: VideoSegment, localT: number): Promise<void> {
    const player = this.players[id];
    const slot = this.slots[id];
    if (slot.segment?.index === segment.index) {
      if (Math.abs(slot.localT - localT) >= SAME_FRAME_SEC) player.currentTime = localT;
    } else {
      // Give up the old frame before waiting for anything, or a jump could bring this player on
      // screen while its video is about to be replaced.
      this.slots[id] = { segment: null, localT: MOVED };
      const src = await this.hooks.source(segment);
      if (!src) throw new Error(MISSING);
      // The web player starts by itself when its source changes: keep it silent, then stop it.
      player.muted = true;
      await player.replaceAsync(src);
      player.pause();
      player.currentTime = localT;
    }
    this.slots[id] = { segment, localT };
  }

  private show(id: SlotId): void {
    const player = this.players[id];
    const previous = this.players[this.active];
    // It has been playing, so its position is no longer the one it was sent to.
    this.slots[this.active] = { ...this.slots[this.active], localT: MOVED };
    this.active = id;
    previous.pause();
    previous.muted = true;
    player.muted = false;
    player.playbackRate = this.rate;
    if (this.wantsPlay) player.play();
    this.hooks.onActive(id);
    this.hooks.onPlaying(this.wantsPlay);
  }

  private async go(t: number): Promise<void> {
    const loc = locate(this.segments, t);
    if (!loc || !this.alive) return;
    const spare = other(this.active);
    const cued = this.slots[spare];
    const isCued = cued.segment?.index === loc.segment.index && Math.abs(cued.localT - loc.localT) < SAME_FRAME_SEC;
    if (isCued && this.hooks.isReady(spare)) {
      this.show(spare);
      return;
    }
    if (this.slots[this.active].segment?.index === loc.segment.index) {
      const player = this.players[this.active];
      player.currentTime = loc.localT;
      if (this.wantsPlay) player.play();
      return;
    }
    await this.inLane(async () => {
      await this.cue(spare, loc.segment, loc.localT);
      await this.frameReady(spare, loc.segment);
    });
    if (this.alive && !this.isPast(loc.segment)) this.show(spare);
  }

  /**
   * Has the viewer since asked for a different part? (A newer spot in the same part is no reason
   * to give up: showing this one first keeps the picture following a drag.)
   */
  private isPast(segment: VideoSegment): boolean {
    return this.pendingT !== null && locate(this.segments, this.pendingT)?.segment.index !== segment.index;
  }

  private async frameReady(id: SlotId, segment: VideoSegment): Promise<void> {
    const until = Date.now() + READY_TIMEOUT_MS;
    while (this.alive && !this.isPast(segment) && Date.now() < until && !this.hooks.isReady(id)) await sleep(READY_POLL_MS);
  }
}
