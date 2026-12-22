import Svg, { Circle, ClipPath, Defs, Path } from 'react-native-svg';

interface Props {
  size?: number;
  ball?: string;
  ink?: string;
  dot?: string;
  /** Hide from screen readers when the word "Seam" sits next to it. */
  decorative?: boolean;
}

/**
 * The Seam mark: an optic tennis ball split by a single edge-to-edge seam, with a
 * red record dot. Geometry is shared with scripts/generate-icons.mjs.
 */
export const SEAM_PATH = 'M20 -2 C 64 24, 36 76, 80 102';

export function SeamMark({ size = 40, ball = '#D9F24A', ink = '#14202B', dot = '#E5372B', decorative }: Props) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      accessibilityLabel={decorative ? undefined : 'Seam logo'}
    >
      <Defs>
        <ClipPath id="seam-ball">
          <Circle cx={50} cy={50} r={46} />
        </ClipPath>
      </Defs>
      <Circle cx={50} cy={50} r={46} fill={ball} />
      <Path d={SEAM_PATH} stroke={ink} strokeWidth={7.5} strokeLinecap="round" fill="none" clipPath="url(#seam-ball)" />
      <Circle cx={74} cy={31} r={9} fill={dot} />
    </Svg>
  );
}
