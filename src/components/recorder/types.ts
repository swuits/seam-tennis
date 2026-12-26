import { StyleProp, ViewStyle } from 'react-native';
import { HealthNotice } from '@/domain/capture/health';
import { CaptureQuality } from '@/domain/capture/quality';
import { LoopStatus } from '@/domain/capture/recordingLoop';
import { VideoSegment } from '@/domain/types';

export interface RecorderProps {
  /** Match or practice session id; segments are stored under it. */
  ownerId: string;
  /** Record video (false = audio listening only on web, nothing on native). */
  recordVideo: boolean;
  /** Whether recording / listening is currently running. */
  active: boolean;
  /** Epoch ms that represents t=0 for this recording (stable across pauses). */
  clockStartMs: number;
  /** Index to use for the next segment (continues after an app restart). */
  nextSegmentIndex: number;
  onSegment: (seg: VideoSegment) => void;
  /** A ball strike was heard (web live detection). Time is seconds on the recording clock. */
  onStrike?: (t: number) => void;
  /** 0..1 input level for the on-screen meter. */
  onLevel?: (level: number) => void;
  /** Something went wrong. Recording retries by itself; this is for showing, not for handling. */
  onError?: (message: string) => void;
  /** Whether video is really being captured right now, as opposed to merely switched on. */
  onStatus?: (status: LoopStatus) => void;
  /** Battery, heat or storage news worth showing, or null. */
  onNotice?: (notice: HealthNotice | null) => void;
  /**
   * Help place the phone: whole court in view, level and steady. 'setup' before play starts;
   * 'watch' during play, which only speaks up if the phone gets knocked.
   */
  checkFraming?: 'setup' | 'watch';
  /** The phone was knocked and needs looking at (true), or is fine again (false). */
  onKnocked?: (knocked: boolean) => void;
  style?: StyleProp<ViewStyle>;
}

/** Live strike detection runs only where we can analyse audio while recording. */
export interface RecorderCapabilities {
  liveDetection: boolean;
  video: boolean;
  /** Qualities this device's camera can record, lightest first. */
  qualities: () => CaptureQuality[];
}
