/** Text widths for the display faces, so names can be sized to fit before anything is drawn. */
import widths from './letterWidths.json';

export type Face = keyof typeof widths;

const FIRST = 0x20;
/** Letters outside plain ASCII: accented ones match their base letter, the rest take a full em. */
const advance = (face: Face, ch: string): number => {
  const code = ch.normalize('NFD').charCodeAt(0) - FIRST;
  return (widths[face][code] ?? 1000) / 1000;
};

/** Width of `text` in ems, with `tracking` ems added after each letter. */
export const textWidth = (text: string, face: Face, tracking = 0): number =>
  [...text].reduce((sum, ch) => sum + advance(face, ch) + tracking, 0);

/** The largest size, up to `max`, at which `text` fits in `width`. */
export const fitSize = (text: string, face: Face, width: number, max: number, tracking = 0): number =>
  Math.min(max, width / Math.max(0.1, textWidth(text, face, tracking)));
