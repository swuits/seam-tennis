/**
 * A match, printed as its own tournament poster. The whole sheet is one drawing, lettering
 * included, so what you see is exactly what gets shared.
 */
import { Ref, useId } from 'react';
import { View } from 'react-native';
import Svg, { G, Rect, Text as SvgText } from 'react-native-svg';
import { POSTER, posterSpec, SCORE_TRACKING, TITLE_TRACKING } from '@/domain/posterArt';
import { Match } from '@/domain/types';
import { useTheme } from '@/theme';
import { family, poster as C } from '@/theme/tokens';
import { Art, titleInk } from './Art';

const { width: W, height: H, margin, band } = POSTER;

/** Marks the poster in the browser's page, so it can fly to the next one (lib/pageMotion). */
const hungAs = (id: string): object => ({ dataSet: { poster: id } });

/** `framed` draws an edge, for posters whose white strip would run into a white page. */
export function MatchPoster({ match, width, framed, ref }: { match: Match; width: number; framed?: boolean; ref?: Ref<Svg> }) {
  const t = useTheme();
  const id = `p${useId().replace(/\W/g, '')}`;
  const spec = posterSpec(match);
  const ink = titleInk(spec.art);
  const [first, second] = spec.title;
  // Two points on screen, whatever size the poster hangs at.
  const edge = (2 * W) / width;
  const frame = t.isHighContrast ? C.white : framed && !t.isDark ? C.ink : null;
  const top = 30 + first.size * 0.68;
  return (
    <View {...hungAs(match.id)}>
    <Svg ref={ref} width={width} height={(width * H) / W} viewBox={`0 0 ${W} ${H}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
      <G transform={spec.mirrored ? `translate(${W} 0) scale(-1 1)` : undefined}>
        <Art art={spec.art} tilt={spec.tilt} shift={spec.shift} id={id} />
      </G>
      <SvgText x={margin} y={top} fontFamily={family('SeamPoster')} fontSize={first.size} letterSpacing={first.size * TITLE_TRACKING} fill={ink}>
        {first.text}
      </SvgText>
      <SvgText x={margin} y={top + 10 + second.size * 0.7} fontFamily={family('SeamPoster')} fontSize={second.size} letterSpacing={second.size * TITLE_TRACKING} fill={ink}>
        {second.text}
      </SvgText>
      <Rect y={H - band} width={W} height={band + 1} fill={C.white} />
      <SvgText x={margin} y={H - band + 18 + spec.score.size * 0.7} fontFamily={family('SeamPosterNarrow')} fontSize={spec.score.size} letterSpacing={spec.score.size * SCORE_TRACKING} fill={C.ink}>
        {spec.score.text}
      </SvgText>
      <SvgText x={margin} y={H - 18} fontFamily={family('SeamTextBold')} fontSize={16} fill={C.ink}>
        {spec.caption.length > 36 ? `${spec.caption.slice(0, 35)}…` : spec.caption}
      </SvgText>
      {frame ? <Rect x={edge / 2} y={edge / 2} width={W - edge} height={H - edge} fill="none" stroke={frame} strokeWidth={edge} /> : null}
    </Svg>
    </View>
  );
}
