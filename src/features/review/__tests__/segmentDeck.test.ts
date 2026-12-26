import { VideoSegment } from '@/domain/types';
import { DeckPlayer, SegmentDeck } from '../segmentDeck';

/** A player whose loads take time, like the native one. */
class FakePlayer implements DeckPlayer {
  source: string | null = null;
  playing = false;
  muted = false;
  playbackRate = 1;
  currentTime = 0;
  loads: string[] = [];
  constructor(private loadMs: (src: string) => number) {}
  play() { this.playing = true; }
  pause() { this.playing = false; }
  async replaceAsync(src: string) {
    this.loads.push(src);
    await new Promise((r) => setTimeout(r, this.loadMs(src)));
    this.source = src;
    this.currentTime = 0;
    this.playing = true; // the web player starts by itself
  }
}

const segments: VideoSegment[] = [0, 1, 2].map((i) => ({ index: i, uri: `part${i}`, offset: i * 60, duration: 60 }));

function setup(over: { loadMs?: (src: string) => number; source?: (s: VideoSegment) => Promise<string | null> } = {}) {
  const players: [FakePlayer, FakePlayer] = [new FakePlayer(over.loadMs ?? (() => 5)), new FakePlayer(over.loadMs ?? (() => 5))];
  const seen = { time: [] as number[], playing: [] as boolean[], errors: [] as (string | null)[] };
  const deck = new SegmentDeck(players, {
    source: over.source ?? (async (s) => s.uri),
    isReady: (id) => players[id].source !== null,
    onActive: () => undefined,
    onTime: (t) => seen.time.push(t),
    onPlaying: (p) => seen.playing.push(p),
    onError: (e) => seen.errors.push(e),
  });
  deck.setSegments(segments);
  return { deck, players, seen, shown: () => players[deck.active] };
}

test('opens on the right part, paused', async () => {
  const { deck, shown } = setup();
  await deck.seek(70, { play: false });
  expect(shown()).toMatchObject({ source: 'part1', currentTime: 10, playing: false, muted: false });
});

test('the picture stays up while another part loads, then swaps', async () => {
  const { deck, players, shown } = setup();
  await deck.seek(10, { play: true });
  const before = deck.active;
  const jump = deck.seek(130);
  expect(deck.active).toBe(before);
  expect(players[before].source).toBe('part0');
  await jump;
  expect(deck.active).not.toBe(before);
  expect(shown()).toMatchObject({ source: 'part2', currentTime: 10, playing: true });
  expect(players[before]).toMatchObject({ playing: false, muted: true });
});

test('a prepared jump loads nothing when it happens', async () => {
  const { deck, players, shown } = setup();
  await deck.seek(10, { play: true });
  deck.setUpcoming(75);
  await deck.settled();
  const loads = players[0].loads.length + players[1].loads.length;
  await deck.seek(75);
  expect(shown()).toMatchObject({ source: 'part1', currentTime: 15, playing: true });
  expect(players[0].loads.length + players[1].loads.length).toBe(loads);
});

test('quick jumps end on the last one asked for, even when an earlier part loads slowly', async () => {
  const { deck, shown } = setup({ loadMs: (s) => (s === 'part1' ? 60 : 2) });
  await deck.seek(0);
  await Promise.all([deck.seek(70), deck.seek(20), deck.seek(150)]);
  expect(shown()).toMatchObject({ source: 'part2', currentTime: 30 });
  expect(deck.now()).toBe(150);
});

test('pausing while a part is loading is respected', async () => {
  const { deck, shown } = setup();
  await deck.seek(10, { play: true });
  const jump = deck.seek(70);
  deck.pause();
  await jump;
  expect(shown()).toMatchObject({ source: 'part1', playing: false });
});

test('a player that has moved on is not mistaken for one waiting at its old position', async () => {
  const { deck, players, shown } = setup();
  await deck.seek(10, { play: true });
  const wasShown = deck.active;
  players[wasShown].currentTime = 25; // it played for a while
  await deck.seek(70);
  await deck.seek(10);
  expect(shown()).toMatchObject({ source: 'part0', currentTime: 10 });
});

test('runs on into the next part, and stops at the end', async () => {
  const { deck, shown, seen } = setup();
  await deck.seek(59, { play: true });
  await deck.ended(deck.active);
  expect(shown()).toMatchObject({ source: 'part1', currentTime: 0, playing: true });
  await deck.seek(179, { play: true });
  await deck.ended(deck.active);
  expect(shown().source).toBe('part2');
  expect(seen.playing[seen.playing.length - 1]).toBe(false);
});

test('events from the hidden player are ignored', async () => {
  const { deck, seen } = setup();
  await deck.seek(10);
  const hidden = deck.active === 0 ? 1 : 0;
  const n = seen.time.length;
  deck.timeUpdate(hidden, 33);
  deck.timeUpdate(deck.active, 12);
  expect(seen.time.slice(n)).toEqual([12]);
});

test('a part missing from this device says so and leaves the picture alone', async () => {
  const { deck, shown, seen } = setup({ source: async (s) => (s.index === 1 ? null : s.uri) });
  await deck.seek(10);
  await deck.seek(70);
  expect(seen.errors[seen.errors.length - 1]).toMatch(/not on this device/);
  expect(shown().source).toBe('part0');
  await deck.seek(130);
  expect(seen.errors[seen.errors.length - 1]).toBeNull();
});

test('failing to prepare is silent', async () => {
  const { deck, seen } = setup({ source: async (s) => (s.index === 1 ? null : s.uri) });
  await deck.seek(10);
  deck.setUpcoming(70);
  await deck.settled();
  expect(seen.errors.filter(Boolean)).toEqual([]);
});

test('after closing, a load that finishes late does nothing', async () => {
  const { deck, players } = setup();
  await deck.seek(10, { play: true });
  const active = deck.active;
  const jump = deck.seek(70);
  deck.dispose();
  await jump;
  expect(deck.active).toBe(active);
  expect(players[active === 0 ? 1 : 0].playing).toBe(false);
});

test('a preload still fetching its address never replaces the video that just came on screen', async () => {
  let release: () => void = () => undefined;
  let asked = false;
  const { deck, shown } = setup({
    source: (s) => {
      if (s.index !== 2 || asked) return Promise.resolve(s.uri);
      asked = true;
      return new Promise((ok) => { release = () => ok(s.uri); });
    },
  });
  await deck.seek(10);
  deck.setUpcoming(70);
  await deck.settled(); // part 1 is waiting in the hidden player
  deck.setUpcoming(130); // now asked to load part 2 there, but its address is slow to arrive
  await new Promise((r) => setTimeout(r, 5));
  const jump = deck.seek(70);
  release();
  await jump;
  await deck.settled();
  expect(shown()).toMatchObject({ source: 'part1', currentTime: 10 });
});

test('a part the viewer has already skipped past is not waited for or shown', async () => {
  const players: [FakePlayer, FakePlayer] = [new FakePlayer(() => 5), new FakePlayer(() => 5)];
  const shownSources: (string | null)[] = [];
  // Part 1 never gets a frame ready (a stalled download).
  const deck = new SegmentDeck(players, {
    source: async (s) => s.uri,
    isReady: (id) => players[id].source !== null && players[id].source !== 'part1',
    onActive: (id) => shownSources.push(players[id].source),
    onTime: () => undefined, onPlaying: () => undefined, onError: () => undefined,
  });
  deck.setSegments(segments);
  await deck.seek(10);
  const started = Date.now();
  const first = deck.seek(70);
  await new Promise((r) => setTimeout(r, 30));
  await Promise.all([first, deck.seek(130)]);
  expect(Date.now() - started).toBeLessThan(1000);
  expect(shownSources).not.toContain('part1');
  expect(players[deck.active]).toMatchObject({ source: 'part2', currentTime: 10 });
});
