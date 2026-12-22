import { StyleProp, ViewStyle } from 'react-native';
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
  onError?: (message: string) => void;
  style?: StyleProp<ViewStyle>;
}

/** Live strike detection runs only where we can analyse audio while recording. */
export interface RecorderCapabilities {
  liveDetection: boolean;
  video: boolean;
}
