/** The posters' pictures: flat shapes in a few inks, drawn on a 320 × 452 sheet. */
import { G, ClipPath, Circle, Defs, Ellipse, Path, Rect } from 'react-native-svg';
import { Artwork } from '@/domain/posterArt';
import { mix, poster as C } from '@/theme/tokens';

const STRINGS = [...Array.from({ length: 13 }, (_, i) => `M${-60 + i * 10} -84V84`), ...Array.from({ length: 13 }, (_, i) => `M-66 ${-72 + i * 12}H66`)].join('');

/** A racket in true proportions; the strings are cut off by the head. */
function Racket({ x, y, turn, scale, frame, id }: { x: number; y: number; turn: number; scale: number; frame: string; id: string }) {
  return (
    <G transform={`translate(${x} ${y}) rotate(${turn}) scale(${scale})`}>
      <Defs>
        <ClipPath id={id}>
          <Ellipse rx={62} ry={80} />
        </ClipPath>
      </Defs>
      <Path d={STRINGS} stroke={C.white} strokeWidth={2.6} clipPath={`url(#${id})`} />
      <Ellipse rx={66} ry={84} fill="none" stroke={frame} strokeWidth={13} />
      <Path d="M-36 72L-9 132H9L36 72" fill="none" stroke={frame} strokeWidth={12} strokeLinejoin="round" />
      <Rect x={-11} y={128} width={22} height={104} rx={7} fill={frame} />
      <Path d="M-11 150h22M-11 168h22M-11 186h22M-11 204h22" stroke={C.white} strokeWidth={3.4} />
    </G>
  );
}

function Ball({ x, y, r, id }: { x: number; y: number; r: number; id: string }) {
  return (
    <G transform={`translate(${x} ${y}) scale(${r / 46})`}>
      <Defs>
        <ClipPath id={id}>
          <Circle r={46} />
        </ClipPath>
      </Defs>
      <Circle r={46} fill={C.sun} />
      <Path d="M-30 -52C14 -26 -14 26 30 52" fill="none" stroke={C.white} strokeWidth={7} clipPath={`url(#${id})`} />
    </G>
  );
}

const MOWN = Array.from({ length: 6 }, (_, i) => `M${i * 54} 452L${70 + i * 32} 230H${86 + i * 32}L${27 + i * 54} 452Z`).join('');

/** `id` must be unique on the page: SVG clip paths share one namespace on the web. */
export function Art({ art, tilt, shift, id }: { art: Artwork; tilt: number; shift: number; id: string }) {
  switch (art) {
    case 'clay':
      return (
        <>
          <Rect width={320} height={452} fill={C.red} />
          <Path d="M0 452L112 176H320V452Z" fill={C.redDeep} />
          <Path d="M34 452L128 214M128 214H320M96 296H320" stroke={C.white} strokeWidth={7} fill="none" />
          <Ellipse cx={236 + shift} cy={372} rx={58} ry={14} fill="#8F2410" />
          <Racket x={104} y={222} turn={-28 + tilt} scale={1.18} frame={C.blue} id={`${id}r`} />
          <Ball x={236 + shift} y={262 + shift} r={60} id={`${id}b`} />
        </>
      );
    case 'grass':
      return (
        <>
          <Rect width={320} height={452} fill={C.pink} />
          <Path d="M0 452L70 230H262L324 452Z" fill={C.green} />
          <Path d={MOWN} fill={C.greenLight} />
          <Path d="M120 452L140 230M204 452L188 230M36 340H292" stroke={C.white} strokeWidth={6} />
          <Ball x={160 + shift} y={232 + tilt} r={104 - Math.abs(shift)} id={`${id}b`} />
        </>
      );
    case 'indoor':
      return (
        <>
          <Rect width={320} height={452} fill={C.ink} />
          <Path d="M40 -10L-30 330H190Z" fill="#4A3A8C" />
          <Path d="M286 -10L120 330H352Z" fill="#6A4FB3" />
          <Path d="M0 318H320V452H0Z" fill={C.pink} />
          <Path d="M160 318V452" stroke={C.white} strokeWidth={7} />
          <Racket x={196} y={226} turn={22 + tilt} scale={1.14} frame={C.red} id={`${id}r`} />
          <Ball x={80 + shift} y={250} r={54} id={`${id}b`} />
        </>
      );
    default:
      return (
        <>
          <Rect width={320} height={452} fill={C.sky} />
          <Path d="M0 250H320V452H0Z" fill={C.blue} />
          <Path d="M160 250V452M0 330H320" stroke={C.white} strokeWidth={7} />
          <Circle cx={258} cy={96 + shift} r={58} fill={C.pink} />
          <Racket x={190} y={236} turn={24 + tilt} scale={1.12} frame={C.red} id={`${id}r`} />
          <Ball x={74 + shift} y={196} r={44} id={`${id}b`} />
        </>
      );
  }
}

/** Ink for the title on each picture. */
export const titleInk = (art: Artwork): string => (art === 'clay' || art === 'indoor' ? C.white : C.ink);

/** A tint of a poster ink for large quiet areas. */
export const tint = (ink: string): string => mix(ink, C.white, 0.8);
