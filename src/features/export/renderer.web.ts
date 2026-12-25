/** Makes the video in the browser with its own codecs. Nothing is uploaded. */
import type { InputAudioTrack } from 'mediabunny';
import { Cut, focusAt, placeFrame } from '@/domain/exportPlan';
import { drawCaption } from './caption.web';
import { ExportCancelled, RenderVideo } from './types';

const SAMPLE_RATE = 48_000;
const AUDIO_BITRATE = 128_000;
const KEYFRAME_SEC = 2;
/** Fades each cut's sound in and out, so joins don't click. */
const FADE_SEC = 0.01;
const BARS = '#0B0C0E';

export const isExportSupported = (): boolean => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/** A cut's sound at exactly the cut's length; silence wherever the recording has none. */
async function cutAudio(mb: typeof import('mediabunny'), track: InputAudioTrack | null, cut: Cut): Promise<AudioBuffer> {
  const length = cut.to - cut.from;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(length * SAMPLE_RATE)), SAMPLE_RATE);
  const gain = ctx.createGain();
  gain.connect(ctx.destination);
  gain.gain.setValueAtTime(0, 0);
  gain.gain.linearRampToValueAtTime(1, FADE_SEC);
  gain.gain.setValueAtTime(1, Math.max(FADE_SEC, length - FADE_SEC));
  gain.gain.linearRampToValueAtTime(0, length);
  if (track && (await track.canDecode())) {
    for await (const { buffer, timestamp } of new mb.AudioBufferSink(track).buffers(cut.from, cut.to)) {
      const node = ctx.createBufferSource();
      node.buffer = buffer;
      node.connect(gain);
      const at = timestamp - cut.from;
      node.start(Math.max(0, at), Math.max(0, -at));
    }
  }
  return ctx.startRendering();
}

export const renderVideo: RenderVideo = async (plan, sources, { onProgress, signal } = {}) => {
  const mb = await import('mediabunny');
  const size = { width: plan.width, height: plan.height };
  const videoCodec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9'], { ...size, bitrate: plan.bitrate });
  const audioCodec = await mb.getFirstEncodableAudioCodec(['aac', 'opus'], { sampleRate: SAMPLE_RATE, numberOfChannels: 2, bitrate: AUDIO_BITRATE });
  if (!videoCodec) throw new Error('This browser can’t make videos. Try a current Chrome, Edge or Safari.');

  const canvas = new OffscreenCanvas(size.width, size.height);
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('This browser can’t draw the video.');
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const picture = new mb.CanvasSource(canvas, { codec: videoCodec, bitrate: plan.bitrate, keyFrameInterval: KEYFRAME_SEC });
  output.addVideoTrack(picture, { frameRate: plan.fps });
  const sound = audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: AUDIO_BITRATE }) : null;
  if (sound) output.addAudioTrack(sound);
  await output.start();

  const stopIfCancelled = (): void => {
    if (signal?.aborted) throw new ExportCancelled();
  };

  /** Draws one cut, starting at output frame `firstFrame`; returns the next free frame. */
  const drawCut = async (cut: Cut, firstFrame: number, startSec: number): Promise<number> => {
    const url = sources[cut.part];
    if (!url) throw new Error(`Video part ${cut.part + 1} isn’t on this device.`);
    const source = /^(blob|data):/.test(url) ? new mb.BlobSource(await (await fetch(url)).blob()) : new mb.UrlSource(url);
    const input = new mb.Input({ formats: mb.ALL_FORMATS, source });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error('This browser can’t read this recording’s format.');
      await sound?.add(await cutAudio(mb, await input.getPrimaryAudioTrack(), cut));

      // Frames are counted against the whole video, so rounding never adds up between cuts.
      const lastFrame = Math.round((startSec + cut.to - cut.from) * plan.fps);
      const first = await track.getFirstTimestamp();
      const times = Array.from({ length: lastFrame - firstFrame }, (_, k) => Math.max(first, cut.from + k / plan.fps));
      let k = 0;
      for await (const frame of new mb.CanvasSink(track, { poolSize: 2 }).canvasesAtTimestamps(times)) {
        stopIfCancelled();
        const t = k / plan.fps;
        if (frame) {
          const r = placeFrame(plan.frame, { width: frame.canvas.width, height: frame.canvas.height }, size, focusAt(cut.focus, t));
          ctx.fillStyle = BARS;
          ctx.fillRect(0, 0, size.width, size.height);
          ctx.drawImage(frame.canvas, r.x, r.y, r.width, r.height);
          if (cut.caption) drawCaption(ctx, cut.caption, plan.captionStyle, size.width);
        }
        await picture.add((firstFrame + k) / plan.fps, 1 / plan.fps);
        k += 1;
        onProgress?.(Math.min(1, (startSec + t) / plan.duration));
      }
      return firstFrame + k;
    } finally {
      input.dispose();
    }
  };

  try {
    let frame = 0;
    let at = 0;
    for (const cut of plan.cuts) {
      stopIfCancelled();
      frame = await drawCut(cut, frame, at);
      at += cut.to - cut.from;
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e;
  }
  const blob = new Blob([output.target.buffer as ArrayBuffer], { type: 'video/mp4' });
  onProgress?.(1);
  return { uri: URL.createObjectURL(blob), bytes: blob.size, blob };
};

